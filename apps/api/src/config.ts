import "dotenv/config";
import { z } from "zod";

const environment = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url(),
  DATABASE_TRANSPORT: z.enum(["tcp", "websocket"]).default("tcp"),
  DATABASE_WS_PROXY: z.string().optional(),
  CF_ACCESS_CLIENT_ID: z.string().optional(),
  CF_ACCESS_CLIENT_SECRET: z.string().optional(),
  WEB_ORIGINS: z.string().default(""),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
});

export type Config = z.infer<typeof environment>;
export function getConfig(): Config {
  const result = environment.safeParse(process.env);
  if (!result.success) throw new Error(`Invalid environment: ${result.error.issues.map(i => i.path.join(".")).join(", ")}`);
  if (result.data.DATABASE_TRANSPORT === "websocket" &&
      (!result.data.DATABASE_WS_PROXY || !result.data.CF_ACCESS_CLIENT_ID || !result.data.CF_ACCESS_CLIENT_SECRET)) {
    throw new Error("WebSocket database transport requires proxy and Cloudflare Access credentials");
  }
  return result.data;
}
