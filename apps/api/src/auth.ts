import { createHash, randomBytes } from "node:crypto";
import argon2 from "argon2";
import { Router, type RequestHandler } from "express";
import { database, transaction, type DbClient } from "./db.js";
import { getActor, empty, fail, id, list, missing, noBody, one, page, record } from "./http.js";
import { input } from "./validation.js";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const token = () => `merit_${randomBytes(32).toString("base64url")}`;
const safeUser = (row: Record<string, unknown>) => record(row);
const sessionSeconds = 30 * 86400;
const passwordOptions = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

async function audit(client: DbClient, event: string, actorId: string | null, subjectId: string | null) {
  await client.query("INSERT INTO audit_events (event,actor_id,subject_id) VALUES ($1,$2,$3)", [event, actorId, subjectId]);
}

async function checkLoginRate(email: string, ip: string) {
  const key = hash(`${email.toLowerCase()}\0${ip}`);
  const result = await database().query<{ attempts: number; blocked: boolean }>(
    `INSERT INTO auth_rate_limits (key_hash,attempts,window_start) VALUES ($1,1,now())
     ON CONFLICT (key_hash) DO UPDATE SET
       attempts=CASE WHEN auth_rate_limits.window_start < now()-interval '15 minutes' THEN 1 ELSE auth_rate_limits.attempts+1 END,
       window_start=CASE WHEN auth_rate_limits.window_start < now()-interval '15 minutes' THEN now() ELSE auth_rate_limits.window_start END,
       blocked_until=CASE WHEN auth_rate_limits.window_start >= now()-interval '15 minutes' AND auth_rate_limits.attempts >= 9 THEN now()+interval '15 minutes' ELSE NULL END
     RETURNING attempts,blocked_until > now() AS blocked`, [key]);
  if (result.rows[0]?.blocked) fail(429, "rate_limited", "Too many attempts");
  return key;
}

export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const header = req.header("authorization") ?? "";
    const match = /^Bearer (merit_[A-Za-z0-9_-]{43})$/.exec(header);
    if (!match) fail(401, "unauthorized", "Authentication required");
    const rows = await database().query<{ id: string; role: "admin" | "user"; must_change_password: boolean; session_id: string }>(
      `SELECT u.id,u.role,u.must_change_password,s.id AS session_id FROM sessions s
       JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.enabled=true`, [hash(match![1]!)]);
    const actor = rows.rows[0];
    if (!actor) fail(401, "unauthorized", "Authentication required");
    if (actor!.must_change_password && !["/change-password", "/logout"].includes(req.path))
      fail(403, "password_change_required", "Password change required");
    req.actor = actor!;
    await database().query("UPDATE sessions SET last_seen_at=now() WHERE id=$1 AND last_seen_at<now()-interval '5 minutes'", [actor!.session_id]);
    next();
  } catch (error) { next(error); }
};

export function authRoutes() {
  const router = Router();
  router.post("/login", async (req, res) => {
    const body = input("Login").parse(req.body) as { email: string; password: string };
    const key = await checkLoginRate(body.email, req.ip ?? "unknown");
    const result = await database().query<Record<string, unknown>>("SELECT * FROM users WHERE lower(email)=lower($1) AND enabled=true", [body.email]);
    const user = result.rows[0];
    const valid = user && await argon2.verify(String(user.password_hash), body.password).catch(() => false);
    if (!valid) fail(401, "invalid_credentials", "Invalid email or password");
    const access = token();
    await transaction(async client => {
      await client.query("INSERT INTO sessions (user_id,token_hash,expires_at,user_agent) VALUES ($1,$2,now()+interval '30 days',$3)", [user!.id, hash(access), req.header("user-agent")?.slice(0, 500) ?? null]);
      await client.query("DELETE FROM auth_rate_limits WHERE key_hash=$1", [key]);
      await audit(client, "login", String(user!.id), String(user!.id));
    });
    one(res, { access_token: access, token_type: "Bearer", expires_in: sessionSeconds, user: safeUser(user!) });
  });
  router.post("/reset-password", async (req, res) => {
    const body = input("ResetPassword").parse(req.body) as { reset_token: string; new_password: string };
    await transaction(async client => {
      const result = await client.query<{ id: string; user_id: string }>(
        `UPDATE password_reset_tokens SET used_at=now() WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now()
         RETURNING id,user_id`, [hash(body.reset_token)]);
      const ticket = result.rows[0];
      if (!ticket) fail(400, "invalid_token", "Invalid or expired reset token");
      const passwordHash = await argon2.hash(body.new_password, passwordOptions);
      const updated = await client.query("UPDATE users SET password_hash=$1,must_change_password=false,updated_at=now() WHERE id=$2 AND enabled=true", [passwordHash, ticket!.user_id]);
      if (!updated.rowCount) fail(400, "invalid_token", "Invalid or expired reset token");
      await client.query("DELETE FROM sessions WHERE user_id=$1", [ticket!.user_id]);
      await audit(client, "password_reset", ticket!.user_id, ticket!.user_id);
    });
    empty(res);
  });
  router.use(requireAuth);
  router.post("/logout", async (req, res) => {
    noBody(req);
    const actor = getActor(req);
    await transaction(async client => {
      await client.query("DELETE FROM sessions WHERE id=$1 AND user_id=$2", [actor.session_id, actor.id]);
      await audit(client, "logout", actor.id, actor.id);
    });
    empty(res);
  });
  router.post("/logout-all", async (req, res) => {
    noBody(req);
    const actor = getActor(req);
    await transaction(async client => {
      await client.query("DELETE FROM sessions WHERE user_id=$1", [actor.id]);
      await audit(client, "logout_all", actor.id, actor.id);
    });
    empty(res);
  });
  router.post("/change-password", async (req, res) => {
    const body = input("ChangePassword").parse(req.body) as { current_password: string; new_password: string };
    const actor = getActor(req);
    await transaction(async client => {
      const user = await client.query<{ password_hash: string }>("SELECT password_hash FROM users WHERE id=$1 FOR UPDATE", [actor.id]);
      if (!user.rows[0] || !(await argon2.verify(user.rows[0].password_hash, body.current_password))) fail(401, "invalid_credentials", "Invalid email or password");
      await client.query("UPDATE users SET password_hash=$1,must_change_password=false,updated_at=now() WHERE id=$2", [await argon2.hash(body.new_password, passwordOptions), actor.id]);
      await client.query("DELETE FROM sessions WHERE user_id=$1", [actor.id]);
      await audit(client, "password_change", actor.id, actor.id);
    });
    empty(res);
  });
  router.get("/sessions", async (req, res) => {
    const actor = getActor(req);
    const { limit, offset } = page(req);
    const count = await database().query<{ count: string }>("SELECT count(*) FROM sessions WHERE user_id=$1 AND expires_at>now()", [actor.id]);
    const result = await database().query<Record<string, unknown>>(
      "SELECT id,created_at,expires_at,last_seen_at,user_agent,id=$4 AS current FROM sessions WHERE user_id=$1 AND expires_at>now() ORDER BY created_at DESC LIMIT $2 OFFSET $3",
      [actor.id, limit, offset, actor.session_id]);
    list(res, result.rows.map(record), Number(count.rows[0]?.count ?? 0), limit, offset);
  });
  router.delete("/sessions/:id", async (req, res) => {
    const actor = getActor(req);
    await transaction(async client => {
      const result = await client.query("DELETE FROM sessions WHERE id=$1 AND user_id=$2", [id(req), actor.id]);
      if (!result.rowCount) missing();
      await audit(client, "session_revoke", actor.id, actor.id);
    });
    empty(res);
  });
  return router;
}

export function adminRoutes() {
  const router = Router();
  router.use((req, _res, next) => {
    if (getActor(req).role !== "admin") fail(403, "forbidden", "Forbidden");
    next();
  });
  router.get("/users", async (req, res) => {
    const { limit, offset } = page(req);
    const count = await database().query<{ count: string }>("SELECT count(*) FROM users");
    const rows = await database().query<Record<string, unknown>>("SELECT id,email,username,display_name,role,enabled,must_change_password,created_at,updated_at FROM users ORDER BY created_at DESC LIMIT $1 OFFSET $2", [limit, offset]);
    list(res, rows.rows.map(safeUser), Number(count.rows[0]?.count ?? 0), limit, offset);
  });
  router.post("/users", async (req, res) => {
    const body = input("UserCreate").parse(req.body) as { email: string; username: string; display_name: string; role?: string };
    const actor = getActor(req);
    const result = await transaction(async client => {
      const randomPassword = await argon2.hash(randomBytes(32).toString("base64url"), passwordOptions);
      const user = await client.query<Record<string, unknown>>(
        "INSERT INTO users (email,username,display_name,role,password_hash,must_change_password) VALUES ($1,$2,$3,$4,$5,true) RETURNING id,email,username,display_name,role,enabled,must_change_password,created_at,updated_at",
        [body.email, body.username, body.display_name, body.role ?? "user", randomPassword]);
      const reset = token();
      const ticket = await client.query<{ expires_at: Date }>(
        "INSERT INTO password_reset_tokens (user_id,token_hash,expires_at,created_by) VALUES ($1,$2,now()+interval '24 hours',$3) RETURNING expires_at",
        [user.rows[0]!.id, hash(reset), actor.id]);
      await audit(client, "user_create", actor.id, String(user.rows[0]!.id));
      return { user: safeUser(user.rows[0]!), setup: { reset_token: reset, expires_at: ticket.rows[0]!.expires_at.toISOString() } };
    });
    one(res, result, 201);
  });
  router.get("/users/:id", async (req, res) => {
    const user = await database().query<Record<string, unknown>>("SELECT id,email,username,display_name,role,enabled,must_change_password,created_at,updated_at FROM users WHERE id=$1", [id(req)]);
    one(res, user.rows[0] ? safeUser(user.rows[0]) : missing());
  });
  router.patch("/users/:id", async (req, res) => {
    const body = input("UserUpdate").parse(req.body) as Record<string, unknown>;
    const actor = getActor(req);
    const keys = Object.keys(body);
    const updates = keys.map((key, index) => `${key}=$${index + 1}`).join(",");
    const user = await transaction(async client => {
      const result = await client.query<Record<string, unknown>>(
        `UPDATE users SET ${updates},updated_at=now() WHERE id=$${keys.length + 1} RETURNING id,email,username,display_name,role,enabled,must_change_password,created_at,updated_at`,
        [...keys.map(k => body[k]), id(req)]);
      if (!result.rows[0]) missing();
      if (body.enabled === false) await client.query("DELETE FROM sessions WHERE user_id=$1", [id(req)]);
      await audit(client, "user_update", actor.id, id(req));
      return result.rows[0]!;
    });
    one(res, safeUser(user));
  });
  router.post("/users/:id/reset-password", async (req, res) => {
    noBody(req);
    const target = id(req);
    const actor = getActor(req);
    const reset = token();
    const ticket = await transaction(async client => {
      const exists = await client.query("SELECT id FROM users WHERE id=$1 AND enabled=true FOR UPDATE", [target]);
      if (!exists.rowCount) missing();
      await client.query("UPDATE password_reset_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL", [target]);
      const result = await client.query<{ expires_at: Date }>(
        "INSERT INTO password_reset_tokens (user_id,token_hash,expires_at,created_by) VALUES ($1,$2,now()+interval '24 hours',$3) RETURNING expires_at",
        [target, hash(reset), actor.id]);
      await audit(client, "reset_issue", actor.id, target);
      return { reset_token: reset, expires_at: result.rows[0]!.expires_at.toISOString() };
    });
    one(res, ticket);
  });
  router.delete("/users/:id/sessions", async (req, res) => {
    const target = id(req);
    await transaction(async client => {
      const exists = await client.query("SELECT id FROM users WHERE id=$1", [target]);
      if (!exists.rowCount) missing();
      await client.query("DELETE FROM sessions WHERE user_id=$1", [target]);
      await audit(client, "admin_session_revoke", getActor(req).id, target);
    });
    empty(res);
  });
  return router;
}
