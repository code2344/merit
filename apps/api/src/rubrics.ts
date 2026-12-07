import { Router, type Request } from "express";
import { database, transaction, type DbClient } from "./db.js";
import { conflicted, empty, fail, id, list, one, owned, page, record } from "./http.js";
import { input } from "./validation.js";

type Table = "grading_scales" | "course_criteria" | "rubrics";
type ListTable = Table | "grading_scale_values" | "criterion_descriptors";
const allowed: Record<Table, readonly string[]> = {
  grading_scales: ["name"],
  course_criteria: ["code", "title", "description", "position"],
  rubrics: ["name", "position", "relative_weight", "grading_scale_id"],
};
const response = (row: Record<string, unknown>) => record(row);
const actor = (req: Request) => req.actor!.id;

async function create(table: Table, data: Record<string, unknown>, parentColumn: string, parentId: string) {
  const keys = [...Object.keys(data), parentColumn];
  const values = [...Object.values(data), parentId];
  const result = await database().query<Record<string, unknown>>(
    `INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")}) RETURNING *`, values);
  return response(result.rows[0]!);
}
async function update(table: Table, req: Request, schema: string) {
  const body = input(schema).parse(req.body) as Record<string, unknown>;
  const recordId = id(req);
  await owned(table, recordId, actor(req));
  if (table === "rubrics" && body.grading_scale_id) await owned("grading_scales", String(body.grading_scale_id), actor(req));
  const keys = Object.keys(body);
  if (keys.some(key => !allowed[table].includes(key))) fail(400, "invalid_request", "Unexpected field");
  const result = await database().query<Record<string, unknown>>(
    `UPDATE ${table} SET ${keys.map((key, i) => `${key}=$${i + 1}`).join(",")} WHERE id=$${keys.length + 1} RETURNING *`, [...Object.values(body), recordId]);
  return response(result.rows[0]!);
}
async function remove(table: Table, req: Request) {
  const recordId = id(req);
  await owned(table, recordId, actor(req));
  await database().query(`DELETE FROM ${table} WHERE id=$1`, [recordId]);
}
async function listed(table: ListTable, parentColumn: string, parentId: string, req: Request, order: string) {
  const { limit, offset } = page(req);
  const count = await database().query<{ count: string }>(`SELECT count(*) FROM ${table} WHERE ${parentColumn}=$1`, [parentId]);
  const rows = await database().query<Record<string, unknown>>(
    `SELECT * FROM ${table} WHERE ${parentColumn}=$1 ORDER BY ${order} LIMIT $2 OFFSET $3`, [parentId, limit, offset]);
  return { rows: rows.rows.map(response), total: Number(count.rows[0]?.count ?? 0), limit, offset };
}
async function scaleForCriterion(criterion: Record<string, unknown>, db: DbClient) {
  const result = await db.query<{ scale_id: string | null }>(
    `SELECT COALESCE(ru.grading_scale_id,c.grading_scale_id) AS scale_id
     FROM assessments a JOIN courses c ON c.id=a.course_id
     LEFT JOIN rubrics ru ON ru.id=$2 WHERE a.id=$1`,
    [criterion.assessment_id, criterion.rubric_id]);
  return result.rows[0]?.scale_id ?? null;
}

export function rubricRoutes() {
  const router = Router();
  router.get("/grading-scales", async (req, res) => {
    const result = await listed("grading_scales", "user_id", actor(req), req, "created_at,id");
    list(res, result.rows, result.total, result.limit, result.offset);
  });
  router.post("/grading-scales", async (req, res) => {
    const body = input("GradingScaleCreate").parse(req.body) as Record<string, unknown>;
    one(res, await create("grading_scales", body, "user_id", actor(req)), 201);
  });
  router.get("/grading-scales/:id", async (req, res) => one(res, response(await owned("grading_scales", id(req), actor(req)))));
  router.patch("/grading-scales/:id", async (req, res) => one(res, await update("grading_scales", req, "GradingScaleUpdate")));
  router.delete("/grading-scales/:id", async (req, res) => { await remove("grading_scales", req); empty(res); });
  router.get("/grading-scales/:id/values", async (req, res) => {
    const scaleId = id(req);
    await owned("grading_scales", scaleId, actor(req));
    const result = await listed("grading_scale_values", "scale_id", scaleId, req, "position,id");
    list(res, result.rows, result.total, result.limit, result.offset);
  });
  router.put("/grading-scales/:id/values", async (req, res) => {
    const body = input("GradingScaleValuesReplace").parse(req.body) as { values: { label: string; position: number }[] };
    const scaleId = id(req);
    await transaction(async db => {
      await owned("grading_scales", scaleId, actor(req), db);
      const labels = new Set(body.values.map(value => value.label));
      const positions = new Set(body.values.map(value => value.position));
      if (labels.size !== body.values.length || positions.size !== body.values.length) conflicted();
      await db.query("DELETE FROM grading_scale_values WHERE scale_id=$1", [scaleId]);
      for (const value of body.values) await db.query(
        "INSERT INTO grading_scale_values (scale_id,label,position) VALUES ($1,$2,$3)", [scaleId, value.label, value.position]);
    });
    empty(res);
  });
  router.get("/courses/:id/criteria", async (req, res) => {
    const courseId = id(req); await owned("courses", courseId, actor(req));
    const result = await listed("course_criteria", "course_id", courseId, req, "position,id");
    list(res, result.rows, result.total, result.limit, result.offset);
  });
  router.post("/courses/:id/criteria", async (req, res) => {
    const courseId = id(req); await owned("courses", courseId, actor(req));
    const body = input("CourseCriterionCreate").parse(req.body) as Record<string, unknown>;
    one(res, await create("course_criteria", body, "course_id", courseId), 201);
  });
  router.get("/course-criteria/:id", async (req, res) => one(res, response(await owned("course_criteria", id(req), actor(req)))));
  router.patch("/course-criteria/:id", async (req, res) => one(res, await update("course_criteria", req, "CourseCriterionUpdate")));
  router.delete("/course-criteria/:id", async (req, res) => { await remove("course_criteria", req); empty(res); });
  router.get("/assessments/:id/rubrics", async (req, res) => {
    const assessmentId = id(req); await owned("assessments", assessmentId, actor(req));
    const result = await listed("rubrics", "assessment_id", assessmentId, req, "position,id");
    list(res, result.rows, result.total, result.limit, result.offset);
  });
  router.post("/assessments/:id/rubrics", async (req, res) => {
    const assessmentId = id(req); await owned("assessments", assessmentId, actor(req));
    const body = input("RubricCreate").parse(req.body) as Record<string, unknown>;
    if (body.grading_scale_id) await owned("grading_scales", String(body.grading_scale_id), actor(req));
    one(res, await create("rubrics", body, "assessment_id", assessmentId), 201);
  });
  router.get("/rubrics/:id", async (req, res) => one(res, response(await owned("rubrics", id(req), actor(req)))));
  router.patch("/rubrics/:id", async (req, res) => one(res, await update("rubrics", req, "RubricUpdate")));
  router.delete("/rubrics/:id", async (req, res) => { await remove("rubrics", req); empty(res); });
  router.get("/criteria/:id/descriptors", async (req, res) => {
    const criterionId = id(req); await owned("criteria", criterionId, actor(req));
    const result = await listed("criterion_descriptors", "criterion_id", criterionId, req, "rating");
    list(res, result.rows, result.total, result.limit, result.offset);
  });
  router.put("/criteria/:id/descriptors", async (req, res) => {
    const body = input("CriterionDescriptorsReplace").parse(req.body) as { descriptors: { rating: string; description: string }[] };
    const criterionId = id(req);
    await transaction(async db => {
      const criterion = await owned("criteria", criterionId, actor(req), db);
      const ratings = new Set(body.descriptors.map(item => item.rating));
      if (ratings.size !== body.descriptors.length) conflicted();
      const scaleId = await scaleForCriterion(criterion, db);
      if (scaleId && body.descriptors.length) {
        const allowed = await db.query<{ label: string }>("SELECT label FROM grading_scale_values WHERE scale_id=$1", [scaleId]);
        if (body.descriptors.some(item => !allowed.rows.some(value => value.label === item.rating))) fail(400, "invalid_rating", "Rating is not in this grading scale");
      }
      await db.query("DELETE FROM criterion_descriptors WHERE criterion_id=$1", [criterionId]);
      for (const item of body.descriptors) await db.query(
        "INSERT INTO criterion_descriptors (criterion_id,rating,description) VALUES ($1,$2,$3)", [criterionId,item.rating,item.description]);
    });
    empty(res);
  });
  return router;
}
