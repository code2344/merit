import { randomBytes, createHash } from "node:crypto";
import argon2 from "argon2";
import { transaction, closeDatabase } from "../src/db.js";

const [email, username, displayName] = process.argv.slice(2);
if (!email || !username || !displayName) {
  console.error("Usage: pnpm --filter @merit/api admin:bootstrap <email> <username> <display-name>");
  process.exit(1);
}
try {
  const reset = `merit_${randomBytes(32).toString("base64url")}`;
  await transaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock(849171)");
    const count = await client.query<{ count: string }>("SELECT count(*) FROM users");
    if (Number(count.rows[0]?.count ?? 0) !== 0) throw new Error("Bootstrap is available only before any account exists");
    const passwordHash = await argon2.hash(randomBytes(32).toString("base64url"), {
      type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1,
    });
    const user = await client.query<{ id: string }>(
      "INSERT INTO users (email,username,display_name,password_hash,role,must_change_password) VALUES ($1,$2,$3,$4,'admin',true) RETURNING id",
      [email, username, displayName, passwordHash]);
    const id = user.rows[0]!.id;
    await client.query("INSERT INTO password_reset_tokens (user_id,token_hash,expires_at,created_by) VALUES ($1,$2,now()+interval '24 hours',$1)",
      [id, createHash("sha256").update(reset).digest("hex")]);
  });
  console.log(`Administrator created. One-time setup token (expires in 24 hours): ${reset}`);
} finally {
  await closeDatabase();
}
