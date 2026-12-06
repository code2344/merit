import pg from "pg";
import { Pool as NeonPool, neonConfig } from "@neondatabase/serverless";
import WebSocket from "ws";
import { getConfig } from "./config.js";

type QueryResult<T> = { rows: T[]; rowCount: number | null };
export type DbClient = { query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<QueryResult<T>> };
type PoolLike = DbClient & { connect(): Promise<DbClient & { release(): void }> };
let pool: PoolLike | undefined;

export function database(): PoolLike {
  if (pool) return pool;
  const config = getConfig();
  const options = {
    connectionString: config.DATABASE_URL,
    max: 3,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
    query_timeout: 10000,
    statement_timeout: 10000,
  };
  if (config.DATABASE_TRANSPORT === "websocket") {
    const proxy = new URL(config.DATABASE_WS_PROXY!);
    if (proxy.protocol !== "wss:") throw new Error("DATABASE_WS_PROXY must use wss");
    neonConfig.wsProxy = `${proxy.host}${proxy.pathname}`;
    neonConfig.useSecureWebSocket = true;
    neonConfig.pipelineConnect = false;
    const id = config.CF_ACCESS_CLIENT_ID!;
    const secret = config.CF_ACCESS_CLIENT_SECRET!;
    neonConfig.webSocketConstructor = class extends WebSocket {
      constructor(address: string | URL, protocols?: string | string[]) {
        super(address, protocols, { headers: { "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret } });
      }
    } as typeof WebSocket;
    pool = new NeonPool(options) as unknown as PoolLike;
  } else {
    pool = new pg.Pool(options) as unknown as PoolLike;
  }
  return pool;
}

export async function transaction<T>(work: (client: DbClient) => Promise<T>): Promise<T> {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function closeDatabase(): Promise<void> {
  if (pool && "end" in pool) await (pool as PoolLike & { end(): Promise<void> }).end();
  pool = undefined;
}
