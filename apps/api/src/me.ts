import { Router } from "express";
import { database } from "./db.js";
import { getActor, one, owned, record } from "./http.js";
import { input, uuid } from "./validation.js";

export const storageQuota = 1024 * 1024 * 1024;

export async function storageUsage(userId: string) {
  const usage = await database().query<{ used_bytes: string; pending_bytes: string }>(
    `SELECT COALESCE(sum(size_bytes) FILTER (WHERE status='ready'),0) AS used_bytes,
      COALESCE(sum(size_bytes) FILTER (WHERE status='pending'),0) AS pending_bytes
     FROM attachments t JOIN assessments a ON a.id=t.assessment_id JOIN courses c ON c.id=a.course_id
     WHERE c.user_id=$1`, [userId]);
  return { used_bytes: Number(usage.rows[0]?.used_bytes ?? 0), pending_bytes: Number(usage.rows[0]?.pending_bytes ?? 0), quota_bytes: storageQuota };
}

export async function stats(userId: string, courseId?: string) {
  const values = [userId, ...(courseId ? [courseId] : [])];
  const scope = courseId ? "AND c.id=$2" : "";
  const counts = await database().query<{ course_count: string; assessment_count: string; marked_count: string; pending_count: string }>(
    `SELECT count(DISTINCT c.id) AS course_count,count(DISTINCT a.id) AS assessment_count,
      count(DISTINCT a.id) FILTER (WHERE a.status='marked') AS marked_count,
      count(DISTINCT a.id) FILTER (WHERE a.status IN ('pending','in_progress','submitted')) AS pending_count
     FROM courses c LEFT JOIN assessments a ON a.course_id=c.id WHERE c.user_id=$1 ${scope}`, values);
  const average = await database().query<{ average_percentage: string | null }>(
    `SELECT avg(latest.marks_awarded/latest.max_marks*100) AS average_percentage FROM (
       SELECT DISTINCT ON (a.id) r.marks_awarded,r.max_marks FROM results r
       JOIN assessments a ON a.id=r.assessment_id JOIN courses c ON c.id=a.course_id
       WHERE c.user_id=$1 ${scope} AND r.marks_awarded IS NOT NULL AND r.max_marks>0
         AND NOT EXISTS (SELECT 1 FROM results newer WHERE newer.supersedes_id=r.id)
       ORDER BY a.id,r.created_at DESC,r.id DESC
     ) latest`, values);
  const row = counts.rows[0]!;
  return {
    course_count: Number(row.course_count), assessment_count: Number(row.assessment_count),
    marked_count: Number(row.marked_count), pending_count: Number(row.pending_count),
    average_percentage: average.rows[0]?.average_percentage == null ? null : Number(average.rows[0].average_percentage),
  };
}

export function meRoutes() {
  const router = Router();
  router.get("/me", async (req, res) => {
    const result = await database().query<Record<string, unknown>>(
      "SELECT id,email,username,display_name,role,enabled,must_change_password,created_at,updated_at FROM users WHERE id=$1",
      [getActor(req).id]);
    one(res, record(result.rows[0]!));
  });
  router.patch("/me", async (req, res) => {
    const body = input("ProfileUpdate").parse(req.body) as Record<string, unknown>;
    const keys = Object.keys(body);
    const setter = keys.map((key, index) => `${key}=$${index + 1}`).join(",");
    const result = await database().query<Record<string, unknown>>(
      `UPDATE users SET ${setter},updated_at=now() WHERE id=$${keys.length + 1} RETURNING id,email,username,display_name,role,enabled,must_change_password,created_at,updated_at`,
      [...keys.map(k => body[k]), getActor(req).id]);
    one(res, record(result.rows[0]!));
  });
  router.get("/me/stats", async (req, res) => one(res, await stats(getActor(req).id)));
  router.get("/me/storage", async (req, res) => one(res, await storageUsage(getActor(req).id)));
  router.get("/me/export", async (req, res) => {
    const userId = getActor(req).id;
    const course = await database().query<Record<string, unknown>>("SELECT * FROM courses WHERE user_id=$1 ORDER BY created_at,id", [userId]);
    const assessment = await database().query<Record<string, unknown>>("SELECT a.* FROM assessments a JOIN courses c ON c.id=a.course_id WHERE c.user_id=$1 ORDER BY a.created_at,a.id", [userId]);
    const nested = async (table: "results" | "criteria" | "criterion_results" | "submissions" | "attachments") => {
      const joins = table === "criterion_results"
        ? "JOIN results r ON r.id=t.result_id JOIN assessments a ON a.id=r.assessment_id"
        : "JOIN assessments a ON a.id=t.assessment_id";
      const selected = table === "criterion_results" ? "t.id,t.result_id,t.criterion_id,t.rating,t.marks_awarded,t.feedback" : "t.*";
      const rows = await database().query<Record<string, unknown>>(`SELECT ${selected} FROM ${table} t ${joins} JOIN courses c ON c.id=a.course_id WHERE c.user_id=$1 ORDER BY t.id`, [userId]);
      return rows.rows.map(record);
    };
    const [results, criteria, criterion_results, submissions, attachments] = await Promise.all([
      nested("results"), nested("criteria"), nested("criterion_results"), nested("submissions"), nested("attachments")]);
    one(res, { courses: course.rows.map(record), assessments: assessment.rows.map(record), results, criteria, criterion_results, submissions, attachments, exported_at: new Date().toISOString() });
  });
  router.get("/courses/:id/stats", async (req, res) => {
    const id = uuid.parse(req.params.id);
    await owned("courses", id, getActor(req).id);
    one(res, await stats(getActor(req).id, id));
  });
  return router;
}
