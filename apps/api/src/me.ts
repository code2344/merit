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
    `SELECT avg(r.marks_awarded/r.max_marks*100) AS average_percentage FROM results r
       JOIN assessments a ON a.id=r.assessment_id JOIN courses c ON c.id=a.course_id
       WHERE c.user_id=$1 ${scope} AND r.rubric_id IS NULL AND r.marks_awarded IS NOT NULL AND r.max_marks>0
         AND NOT EXISTS (SELECT 1 FROM results newer WHERE newer.supersedes_id=r.id)`, values);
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
  router.get("/me/analysis", async (req, res) => {
    const userId = getActor(req).id;
    const results = await database().query<Record<string, unknown>>(
      `SELECT r.*,a.title AS assessment_title,c.id AS course_id,c.name AS course_name,c.academic_year,
         ru.name AS rubric_name
       FROM results r JOIN assessments a ON a.id=r.assessment_id JOIN courses c ON c.id=a.course_id
       LEFT JOIN rubrics ru ON ru.id=r.rubric_id
       WHERE c.user_id=$1 AND NOT EXISTS (SELECT 1 FROM results newer WHERE newer.supersedes_id=r.id)
       ORDER BY COALESCE(r.marked_at::timestamptz,r.received_at,r.created_at),r.id`, [userId]);
    const ratings = await database().query<Record<string, unknown>>(
      `SELECT cr.id,cr.result_id,cr.criterion_id,cr.rating,cr.marks_awarded,cr.feedback,
         ct.title AS criterion_title,ct.course_criterion_id,cc.title AS course_criterion_title,
         ru.name AS rubric_name,r.category,c.id AS course_id,c.name AS course_name,c.academic_year,
         a.id AS assessment_id,a.title AS assessment_title
       FROM criterion_results cr JOIN criteria ct ON ct.id=cr.criterion_id
       JOIN results r ON r.id=cr.result_id JOIN assessments a ON a.id=r.assessment_id
       JOIN courses c ON c.id=a.course_id LEFT JOIN rubrics ru ON ru.id=ct.rubric_id
       LEFT JOIN course_criteria cc ON cc.id=ct.course_criterion_id
       WHERE c.user_id=$1 AND NOT EXISTS (SELECT 1 FROM results newer WHERE newer.supersedes_id=r.id)
       ORDER BY c.academic_year,a.id,cr.id`, [userId]);
    one(res, { results: results.rows.map(row => {
      const result = record(row);
      const marks = result.marks_awarded, max = result.max_marks;
      result.percentage = typeof marks === "number" && typeof max === "number" && max > 0 ? Math.round(marks / max * 10000) / 100 : null;
      return result;
    }), ratings: ratings.rows.map(record) });
  });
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
    const [scales, scaleValues, courseCriteria, rubrics, descriptors, templates, templateVersions] = await Promise.all([
      database().query<Record<string, unknown>>("SELECT * FROM grading_scales WHERE user_id=$1 ORDER BY id", [userId]),
      database().query<Record<string, unknown>>("SELECT v.* FROM grading_scale_values v JOIN grading_scales s ON s.id=v.scale_id WHERE s.user_id=$1 ORDER BY v.scale_id,v.position", [userId]),
      database().query<Record<string, unknown>>("SELECT cc.* FROM course_criteria cc JOIN courses c ON c.id=cc.course_id WHERE c.user_id=$1 ORDER BY cc.course_id,cc.position", [userId]),
      database().query<Record<string, unknown>>("SELECT ru.* FROM rubrics ru JOIN assessments a ON a.id=ru.assessment_id JOIN courses c ON c.id=a.course_id WHERE c.user_id=$1 ORDER BY ru.assessment_id,ru.position", [userId]),
      database().query<Record<string, unknown>>("SELECT d.* FROM criterion_descriptors d JOIN criteria cr ON cr.id=d.criterion_id JOIN assessments a ON a.id=cr.assessment_id JOIN courses c ON c.id=a.course_id WHERE c.user_id=$1 ORDER BY d.criterion_id,d.rating", [userId]),
      database().query<Record<string, unknown>>(`SELECT t.id,t.name,t.created_at,COALESCE(max(v.version),0) AS latest_version
        FROM rubric_templates t LEFT JOIN rubric_template_versions v ON v.template_id=t.id
        WHERE t.user_id=$1 GROUP BY t.id ORDER BY t.id`, [userId]),
      database().query<Record<string, unknown>>("SELECT v.* FROM rubric_template_versions v JOIN rubric_templates t ON t.id=v.template_id WHERE t.user_id=$1 ORDER BY v.template_id,v.version", [userId]),
    ]);
    one(res, { courses: course.rows.map(record), assessments: assessment.rows.map(record), results, criteria, criterion_results, submissions, attachments,
      grading_scales: scales.rows.map(record), grading_scale_values: scaleValues.rows.map(record), course_criteria: courseCriteria.rows.map(record), rubrics: rubrics.rows.map(record), criterion_descriptors: descriptors.rows.map(record), rubric_templates: templates.rows.map(row => ({ ...record(row), latest_version: Number(row.latest_version) })), rubric_template_versions: templateVersions.rows.map(record), exported_at: new Date().toISOString() });
  });
  router.get("/courses/:id/stats", async (req, res) => {
    const id = uuid.parse(req.params.id);
    await owned("courses", id, getActor(req).id);
    one(res, await stats(getActor(req).id, id));
  });
  return router;
}
