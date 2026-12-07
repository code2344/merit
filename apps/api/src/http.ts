import { type Request, type Response } from "express";
import { z } from "zod";
import { ApiError } from "./app.js";
import { database, type DbClient } from "./db.js";
import { pagination, uuid } from "./validation.js";

export type Actor = { id: string; role: "user" | "admin"; must_change_password: boolean; session_id: string };
declare global {
  namespace Express {
    interface Request { actor?: Actor }
  }
}
export const getActor = (req: Request): Actor => req.actor!;
export const fail = (status: number, code: string, message: string): never => { throw new ApiError(status, code, message); };
export const id = (req: Request): string => uuid.parse(req.params.id);
export const page = (req: Request, extra: readonly string[] = []) => {
  const allowed = new Set(["limit", "offset", ...extra]);
  if (Object.keys(req.query).some(key => !allowed.has(key))) fail(400, "invalid_request", "Unexpected query parameter");
  return pagination.parse({ limit: req.query.limit, offset: req.query.offset });
};
export const one = (res: Response, value: unknown, status = 200) => res.status(status).json({ data: value });
export const list = (res: Response, rows: unknown[], total: number, limit: number, offset: number) => res.json({ data: rows, pagination: { limit, offset, total } });
export const empty = (res: Response) => res.status(204).end();
export const noBody = (req: Request) => {
  if (req.body !== undefined && (Array.isArray(req.body) || typeof req.body !== "object" || Object.keys(req.body).length > 0))
    fail(400, "invalid_request", "Unexpected request body");
};
export const missing = (): never => fail(404, "not_found", "Not found");
export const conflicted = (): never => fail(409, "conflict", "Conflicting record");

export async function owned(table: "courses" | "assessments" | "submissions" | "results" | "criteria" | "criterion_results" | "attachments" | "rubrics" | "course_criteria" | "grading_scales", recordId: string, userId: string, client: DbClient = database()): Promise<Record<string, unknown>> {
  const joins: Record<typeof table, string> = {
    courses: "",
    assessments: "JOIN courses c ON c.id=t.course_id",
    submissions: "JOIN assessments a ON a.id=t.assessment_id JOIN courses c ON c.id=a.course_id",
    results: "JOIN assessments a ON a.id=t.assessment_id JOIN courses c ON c.id=a.course_id",
    criteria: "JOIN assessments a ON a.id=t.assessment_id JOIN courses c ON c.id=a.course_id",
    criterion_results: "JOIN results r ON r.id=t.result_id JOIN assessments a ON a.id=r.assessment_id JOIN courses c ON c.id=a.course_id",
    attachments: "JOIN assessments a ON a.id=t.assessment_id JOIN courses c ON c.id=a.course_id",
    rubrics: "JOIN assessments a ON a.id=t.assessment_id JOIN courses c ON c.id=a.course_id",
    course_criteria: "JOIN courses c ON c.id=t.course_id",
    grading_scales: "",
  };
  const owner = table === "courses" || table === "grading_scales" ? "t.user_id" : "c.user_id";
  const result = await client.query(`SELECT t.* FROM ${table} t ${joins[table]} WHERE t.id=$1 AND ${owner}=$2`, [recordId, userId]);
  return result.rows[0] ?? missing();
}

export function fields(data: Record<string, unknown>, allowed: readonly string[]) {
  const keys = Object.keys(data);
  if (keys.some(key => !allowed.includes(key))) fail(400, "invalid_request", "Unexpected field");
  return { keys, values: keys.map(key => data[key]) };
}

export function record(row: Record<string, unknown>): Record<string, unknown> {
  const output = { ...row };
  delete output.user_id;
  delete output.storage_key;
  delete output.password_hash;
  delete output.token_hash;
  for (const [key, value] of Object.entries(output)) {
    if (value instanceof Date) output[key] = ["assigned_date", "marked_at"].includes(key)
      ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`
      : value.toISOString();
    else if (typeof value === "string" && /^\d+(\.\d+)?$/.test(value) && ["marks_awarded", "max_marks", "weighting", "relative_weight", "percentage", "size_bytes"].includes(key)) output[key] = Number(value);
  }
  return output;
}

export function queryBoolean(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  return z.enum(["true", "false"]).parse(value) === "true";
}
