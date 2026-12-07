import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import pg from "pg";
import { PostgresInstance } from "pg-embedded";

const port = await new Promise<number>((resolve, reject) => {
  const server = createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    if (typeof address === "string" || address === null) {
      server.close();
      reject(new Error("Could not allocate a PostgreSQL port"));
      return;
    }
    server.close(() => resolve(address.port));
  });
});
const postgres = new PostgresInstance({ port, username: "postgres", password: "postgres", persistent: false });
if (process.platform === "darwin") {
  const openssl = [join(homedir(), ".brew/opt/openssl@3/lib"), "/opt/homebrew/opt/openssl@3/lib"].find(existsSync);
  process.env.DYLD_LIBRARY_PATH = [openssl, process.env.DYLD_LIBRARY_PATH].filter(Boolean).join(":");
}
try {
  await postgres.start();
  await postgres.createDatabase("merit_test");
  const url = new URL(postgres.connectionInfo.connectionString);
  url.pathname = "/merit_test";
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    const schema = fileURLToPath(new URL("../../../database/schema.sql", import.meta.url));
    const migration = fileURLToPath(new URL("../../../database/migrations/001_api_support.sql", import.meta.url));
    const rubricMigration = fileURLToPath(new URL("../../../database/migrations/002_rubrics_and_grading.sql", import.meta.url));
    await client.query(readFileSync(schema, "utf8"));
    await client.query(readFileSync(migration, "utf8"));
    await client.query(readFileSync(rubricMigration, "utf8"));
  } finally { await client.end(); }
  const child = spawn("pnpm", ["exec", "vitest", "run"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, DATABASE_URL: url.toString(), TEST_DATABASE_URL: url.toString(), DATABASE_TRANSPORT: "tcp" },
    stdio: "inherit",
  });
  const code = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", value => resolve(value ?? 1));
  });
  if (code !== 0) process.exitCode = code;
} finally {
  if (postgres.isHealthy()) await postgres.stop();
}
