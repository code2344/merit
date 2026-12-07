import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import pino from "pino";
import { pinoHttp } from "pino-http";
import { ZodError } from "zod";
import { getConfig } from "./config.js";
import { authRoutes, adminRoutes, requireAuth } from "./auth.js";
import { meRoutes } from "./me.js";
import { resourceRoutes } from "./resources.js";
import { attachmentRoutes } from "./attachments.js";
import { rubricRoutes } from "./rubrics.js";
import { templateRoutes } from "./templates.js";
import { database } from "./db.js";
import { createHash } from "node:crypto";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: { paths: ["req.headers.authorization", "req.headers.cookie", "req.body", "res.body"], remove: true },
});

export function createApp() {
  const config = getConfig();
  const app = express();
  app.disable("x-powered-by");
  if (config.NODE_ENV === "production") app.set("trust proxy", 1);
  app.use(helmet());
  app.use((req, res, next) => {
    const requestId = req.header("x-request-id")?.match(/^[a-zA-Z0-9_-]{1,80}$/)?.[0] ?? randomUUID();
    res.setHeader("x-request-id", requestId);
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use((req, _res, next) => {
    if (["POST", "PATCH", "PUT"].includes(req.method) && Number(req.header("content-length") ?? 0) > 0 && !req.is("application/json"))
      return next(new ApiError(415, "unsupported_media_type", "JSON required"));
    next();
  });
  const origins = config.WEB_ORIGINS.split(",").map(x => x.trim()).filter(Boolean);
  app.use(cors({ origin: origins, credentials: false }));
  app.use(express.json({ limit: "32kb", strict: true }));
  app.use((req, _res, next) => {
    if (["GET", "DELETE"].includes(req.method) && req.body !== undefined && (Array.isArray(req.body) || Object.keys(req.body).length > 0))
      return next(new ApiError(400, "invalid_request", "Unexpected request body"));
    next();
  });
  app.use(pinoHttp({ logger, autoLogging: true, serializers: { req: req => ({ method: req.method, path: req.url?.split("?")[0] }), res: res => ({ statusCode: res.statusCode }) } }));

  const router = express.Router();
  router.get("/health", (_req, res) => res.json({ data: { status: "ok" } }));
  router.get("/version", (_req, res) => res.json({ data: { version: process.env.npm_package_version ?? "0.1.0" } }));
  router.get("/openapi.json", (_req, res) => {
    const spec = fileURLToPath(new URL("../../../docs/merit-openapi.json", import.meta.url));
    res.type("json").send(readFileSync(spec, "utf8"));
  });
  router.get("/docs", (_req, res) => res.type("html").send('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Merit API</title></head><body><a href="/api/v1/openapi.json">OpenAPI specification</a></body></html>'));
  router.use(async (req, _res, next) => {
    try {
      const key = createHash("sha256").update(`request\0${req.ip ?? "unknown"}`).digest("hex");
      const result = await database().query<{ attempts: number }>(
        `INSERT INTO auth_rate_limits (key_hash,attempts,window_start) VALUES ($1,1,now())
         ON CONFLICT (key_hash) DO UPDATE SET
           attempts=CASE WHEN auth_rate_limits.window_start<now()-interval '1 minute' THEN 1 ELSE auth_rate_limits.attempts+1 END,
           window_start=CASE WHEN auth_rate_limits.window_start<now()-interval '1 minute' THEN now() ELSE auth_rate_limits.window_start END
         RETURNING attempts`, [key]);
      if (result.rows[0]!.attempts > 120) throw new ApiError(429, "rate_limited", "Too many requests");
      next();
    } catch (error) { next(error); }
  });
  router.use("/auth", authRoutes());
  router.use(requireAuth);
  router.use(meRoutes());
  router.use(resourceRoutes());
  router.use(rubricRoutes());
  router.use(templateRoutes());
  router.use(attachmentRoutes());
  router.use("/admin", adminRoutes());
  app.use("/api/v1", router);
  app.use((_req, _res, next) => next(new ApiError(404, "not_found", "Not found")));
  const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    const status = typeof error === "object" && error && "status" in error ? Number(error.status) : 0;
    const known = error instanceof ApiError ? error : status === 413
      ? new ApiError(413, "payload_too_large", "Request body too large")
      : error instanceof ZodError || status === 400 || code === "22P02"
      ? new ApiError(400, "invalid_request", "Invalid request")
      : ["23505", "23503"].includes(code) ? new ApiError(409, "conflict", "Conflicting record")
      : code === "23514" ? new ApiError(400, "invalid_request", "Invalid request")
      : new ApiError(500, "internal_error", "Internal server error");
    if (known.status >= 500) logger.error({ error_type: error instanceof Error ? error.name : "unknown" }, "request failed");
    res.status(known.status).json({ error: { code: known.code, message: known.message, request_id: res.getHeader("x-request-id") } });
  };
  app.use(errorHandler);
  return app;
}

export default createApp;
