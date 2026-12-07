import { Router } from "express";
import { database, transaction, type DbClient } from "./db.js";
import { empty, id, list, missing, one, owned, page, record } from "./http.js";
import { input, uuid } from "./validation.js";

type Snapshot = {
  name: string; grading_scale_id: string | null; relative_weight: number | null;
  criteria: {
    code: string | null; title: string; description: string | null; max_marks: number | null;
    weighting: number | null; relative_weight: number | null; position: number;
    course_criterion_id: string | null; descriptors: { rating: string; description: string }[];
  }[];
};
async function template(templateId: string, userId: string, db: DbClient = database()) {
  const result = await db.query<Record<string, unknown>>("SELECT * FROM rubric_templates WHERE id=$1 AND user_id=$2", [templateId, userId]);
  return result.rows[0] ?? missing();
}
async function capture(rubricId: string, userId: string, db: DbClient): Promise<Snapshot> {
  const rubric = await owned("rubrics", rubricId, userId, db);
  const rows = await db.query<Record<string, unknown>>("SELECT * FROM criteria WHERE rubric_id=$1 ORDER BY position,id", [rubricId]);
  const criteria = await Promise.all(rows.rows.map(async row => {
    const descriptors = await db.query<{ rating: string; description: string }>("SELECT rating,description FROM criterion_descriptors WHERE criterion_id=$1 ORDER BY rating", [row.id]);
    return {
      code: row.code as string | null, title: String(row.title), description: row.description as string | null,
      max_marks: row.max_marks == null ? null : Number(row.max_marks), weighting: row.weighting == null ? null : Number(row.weighting),
      relative_weight: row.relative_weight == null ? null : Number(row.relative_weight), position: Number(row.position),
      course_criterion_id: row.course_criterion_id as string | null, descriptors: descriptors.rows,
    };
  }));
  return { name: String(rubric.name), grading_scale_id: rubric.grading_scale_id as string | null,
    relative_weight: rubric.relative_weight == null ? null : Number(rubric.relative_weight), criteria };
}
export function templateRoutes() {
  const router = Router();
  router.get("/rubric-templates", async (req, res) => {
    const { limit, offset } = page(req);
    const userId = req.actor!.id;
    const count = await database().query<{ count: string }>("SELECT count(*) FROM rubric_templates WHERE user_id=$1", [userId]);
    const rows = await database().query<Record<string, unknown>>(
      `SELECT t.id,t.name,t.created_at,COALESCE(max(v.version),0) AS latest_version FROM rubric_templates t
       LEFT JOIN rubric_template_versions v ON v.template_id=t.id WHERE t.user_id=$1
       GROUP BY t.id ORDER BY t.name LIMIT $2 OFFSET $3`, [userId,limit,offset]);
    list(res, rows.rows.map(row => ({ ...record(row), latest_version: Number(row.latest_version) })), Number(count.rows[0]?.count ?? 0), limit, offset);
  });
  router.post("/rubric-templates", async (req, res) => {
    const body = input("RubricTemplateCreate").parse(req.body) as { name: string; rubric_id: string };
    const userId = req.actor!.id;
    const created = await transaction(async db => {
      const snapshot = await capture(body.rubric_id, userId, db);
      const template = await db.query<Record<string, unknown>>(
        "INSERT INTO rubric_templates (user_id,name) VALUES ($1,$2) RETURNING id,name,created_at", [userId, body.name]);
      await db.query("INSERT INTO rubric_template_versions (template_id,version,snapshot) VALUES ($1,1,$2)", [template.rows[0]!.id, JSON.stringify(snapshot)]);
      return { ...record(template.rows[0]!), latest_version: 1 };
    });
    one(res, created, 201);
  });
  router.get("/rubric-templates/:id/versions", async (req, res) => {
    const templateId = id(req); await template(templateId, req.actor!.id);
    const { limit, offset } = page(req);
    const count = await database().query<{ count: string }>("SELECT count(*) FROM rubric_template_versions WHERE template_id=$1", [templateId]);
    const rows = await database().query<Record<string, unknown>>(
      "SELECT id,template_id,version,created_at FROM rubric_template_versions WHERE template_id=$1 ORDER BY version DESC LIMIT $2 OFFSET $3", [templateId,limit,offset]);
    list(res, rows.rows.map(record), Number(count.rows[0]?.count ?? 0), limit, offset);
  });
  router.post("/rubric-templates/:id/versions", async (req, res) => {
    const body = input("RubricTemplateVersionCreate").parse(req.body) as { rubric_id: string };
    const templateId = id(req);
    const created = await transaction(async db => {
      const existing = await db.query("SELECT id FROM rubric_templates WHERE id=$1 AND user_id=$2 FOR UPDATE", [templateId,req.actor!.id]);
      if (!existing.rowCount) missing();
      const snapshot = await capture(body.rubric_id, req.actor!.id, db);
      const latest = await db.query<{ version: number }>("SELECT COALESCE(max(version),0)+1 AS version FROM rubric_template_versions WHERE template_id=$1", [templateId]);
      const row = await db.query<Record<string, unknown>>(
        "INSERT INTO rubric_template_versions (template_id,version,snapshot) VALUES ($1,$2,$3) RETURNING id,template_id,version,created_at",
        [templateId,latest.rows[0]!.version,JSON.stringify(snapshot)]);
      return record(row.rows[0]!);
    });
    one(res, created, 201);
  });
  router.delete("/rubric-templates/:id", async (req, res) => {
    const templateId = id(req); await template(templateId, req.actor!.id);
    await database().query("DELETE FROM rubric_templates WHERE id=$1 AND user_id=$2", [templateId,req.actor!.id]);
    empty(res);
  });
  router.post("/assessments/:id/rubrics/from-template", async (req, res) => {
    const body = input("RubricFromTemplate").parse(req.body) as { version_id: string };
    const assessmentId = id(req);
    const versionId = uuid.parse(body.version_id);
    const userId = req.actor!.id;
    const created = await transaction(async db => {
      const assessment = await owned("assessments", assessmentId, userId, db);
      const version = await db.query<{ snapshot: Snapshot }>(
        "SELECT v.snapshot FROM rubric_template_versions v JOIN rubric_templates t ON t.id=v.template_id WHERE v.id=$1 AND t.user_id=$2",
        [versionId,userId]);
      if (!version.rows[0]) missing();
      const snapshot = version.rows[0]!.snapshot;
      const scale = snapshot.grading_scale_id
        ? await db.query("SELECT id FROM grading_scales WHERE id=$1 AND user_id=$2", [snapshot.grading_scale_id,userId]) : null;
      const position = await db.query<{ position: number }>("SELECT COALESCE(max(position),-1)+1 AS position FROM rubrics WHERE assessment_id=$1", [assessmentId]);
      const rubric = await db.query<Record<string, unknown>>(
        "INSERT INTO rubrics (assessment_id,name,position,relative_weight,grading_scale_id) VALUES ($1,$2,$3,$4,$5) RETURNING *",
        [assessmentId,snapshot.name,position.rows[0]!.position,snapshot.relative_weight,scale?.rowCount ? snapshot.grading_scale_id : null]);
      for (const item of snapshot.criteria) {
        const link = item.course_criterion_id ? await db.query(
          "SELECT id FROM course_criteria WHERE id=$1 AND course_id=$2", [item.course_criterion_id,assessment.course_id]) : null;
        const row = await db.query<{ id: string }>(
          `INSERT INTO criteria (assessment_id,rubric_id,course_criterion_id,code,title,description,max_marks,weighting,relative_weight,position)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [assessmentId,rubric.rows[0]!.id,link?.rowCount ? item.course_criterion_id : null,item.code,item.title,item.description,item.max_marks,item.weighting,item.relative_weight,item.position]);
        for (const descriptor of item.descriptors) await db.query(
          "INSERT INTO criterion_descriptors (criterion_id,rating,description) VALUES ($1,$2,$3)", [row.rows[0]!.id,descriptor.rating,descriptor.description]);
      }
      return record(rubric.rows[0]!);
    });
    one(res, created, 201);
  });
  return router;
}
