import { Router, type Request } from "express";
import { z } from "zod";
import { database, transaction } from "./db.js";
import { conflicted, empty, fail, fields, id, list, missing, one, owned, page, queryBoolean, record } from "./http.js";
import { input, uuid } from "./validation.js";

type Resource = "courses" | "assessments" | "results" | "criteria" | "submissions";
const definitions: Record<Resource, { create: string; update: string; parent?: "courses" | "assessments"; parentKey?: string; allowed: readonly string[] }> = {
  courses: { create: "CourseCreate", update: "CourseUpdate", allowed: ["name","course_code","academic_year","year_level","teacher","level","credit_points","colour","description","archived","grading_scale_id","semester"] },
  assessments: { create: "AssessmentCreate", update: "AssessmentUpdate", parent: "courses", parentKey: "course_id", allowed: ["course_id","title","description","assessment_type","status","assigned_date","due_at","max_marks","weighting","source_url","notes","student_reflection"] },
  results: { create: "ResultCreate", update: "ResultUpdate", parent: "assessments", parentKey: "assessment_id", allowed: ["marks_awarded","max_marks","grade","feedback","marker","marked_at","received_at","supersedes_id","category","rubric_id"] },
  criteria: { create: "CriterionCreate", update: "CriterionUpdate", parent: "assessments", parentKey: "assessment_id", allowed: ["code","title","description","max_marks","weighting","position","rubric_id","course_criterion_id","relative_weight"] },
  submissions: { create: "SubmissionCreate", update: "SubmissionUpdate", parent: "assessments", parentKey: "assessment_id", allowed: ["version","submission_type","submitted_at","submission_url","notes"] },
};

function actor(req: Request) { return req.actor!; }
function clean(table: Resource, row: Record<string, unknown>) {
  const output = record(row);
  if (table === "results") {
    const marks = output.marks_awarded;
    const max = output.max_marks;
    output.percentage = typeof marks === "number" && typeof max === "number" && max > 0 ? Math.round((marks / max) * 10000) / 100 : null;
  }
  return output;
}

async function create(table: Resource, req: Request, parentId?: string) {
  const definition = definitions[table];
  const body = input(definition.create).parse(req.body) as Record<string, unknown>;
  const userId = actor(req).id;
  const relation = definition.parentKey;
  const specifiedParent = parentId ?? (relation ? body[relation] : undefined);
  if (relation && typeof specifiedParent === "string") {
    uuid.parse(specifiedParent);
    await owned(definition.parent!, specifiedParent, userId);
  }
  if (table === "courses" && body.grading_scale_id) await owned("grading_scales", String(body.grading_scale_id), userId);
  if (table === "results" && body.rubric_id) {
    const rubric = await owned("rubrics", String(body.rubric_id), userId);
    if (rubric.assessment_id !== specifiedParent) conflicted();
  }
  if (table === "criteria" && body.rubric_id) {
    const rubric = await owned("rubrics", String(body.rubric_id), userId);
    if (rubric.assessment_id !== specifiedParent) conflicted();
  }
  if (table === "criteria" && body.course_criterion_id) {
    const courseCriterion = await owned("course_criteria", String(body.course_criterion_id), userId);
    const assessment = await owned("assessments", String(specifiedParent), userId);
    if (courseCriterion.course_id !== assessment.course_id) conflicted();
  }
  if (table === "results" && body.supersedes_id) {
    const previous = await owned("results", String(body.supersedes_id), userId);
    if (previous.assessment_id !== specifiedParent) conflicted();
    if (previous.category !== (body.category ?? "Overall") || previous.rubric_id !== (body.rubric_id ?? null)) conflicted();
    const superseded = await database().query("SELECT 1 FROM results WHERE supersedes_id=$1", [body.supersedes_id]);
    if (superseded.rowCount) conflicted();
  }
  if (table === "assessments" && !body.course_id) fail(400, "invalid_request", "Course required");
  const data = { ...body };
  if (parentId && relation) data[relation] = parentId;
  if (table === "courses") data.user_id = userId;
  const { keys, values } = fields(data, [...definition.allowed, ...(relation ? [relation] : []), ...(table === "courses" ? ["user_id"] : [])]);
  const placeholders = keys.map((_, i) => `$${i + 1}`).join(",");
  const statement = `INSERT INTO ${table} (${keys.join(",")}) VALUES (${placeholders}) RETURNING *`;
  if (table === "results" && body.supersedes_id) {
    return transaction(async client => {
      const result = await client.query<Record<string, unknown>>(statement, values);
      await client.query(
        `INSERT INTO criterion_results (result_id,criterion_id,assessment_id,rating,marks_awarded,feedback)
         SELECT $1,criterion_id,assessment_id,rating,marks_awarded,feedback FROM criterion_results WHERE result_id=$2`,
        [result.rows[0]!.id, body.supersedes_id]);
      return clean(table, result.rows[0]!);
    });
  }
  const result = await database().query<Record<string, unknown>>(statement, values);
  return clean(table, result.rows[0]!);
}

async function update(table: Resource, req: Request) {
  const definition = definitions[table];
  const body = input(definition.update).parse(req.body) as Record<string, unknown>;
  const recordId = id(req);
  const userId = actor(req).id;
  const existing = await owned(table, recordId, userId);
  if (definition.parentKey && body[definition.parentKey]) await owned(definition.parent!, String(body[definition.parentKey]), userId);
  if (table === "assessments" && body.course_id && body.course_id !== existing.course_id) {
    const linked = await database().query(
      `SELECT 1 FROM criteria cr JOIN course_criteria cc ON cc.id=cr.course_criterion_id
       WHERE cr.assessment_id=$1 AND cc.course_id<>$2 LIMIT 1`, [recordId, body.course_id]);
    if (linked.rowCount) conflicted();
  }
  if (table === "courses" && body.grading_scale_id) await owned("grading_scales", String(body.grading_scale_id), userId);
  if (table === "criteria") {
    if (body.rubric_id !== undefined && body.rubric_id !== existing.rubric_id) {
      const rated = await database().query("SELECT 1 FROM criterion_results WHERE criterion_id=$1 LIMIT 1", [recordId]);
      if (rated.rowCount) conflicted();
    }
    if (body.rubric_id) {
      const rubric = await owned("rubrics", String(body.rubric_id), userId);
      if (rubric.assessment_id !== existing.assessment_id) conflicted();
    }
    if (body.course_criterion_id) {
      const courseCriterion = await owned("course_criteria", String(body.course_criterion_id), userId);
      const assessment = await owned("assessments", String(existing.assessment_id), userId);
      if (courseCriterion.course_id !== assessment.course_id) conflicted();
    }
  }
  const { keys, values } = fields(body, definition.allowed);
  const setter = keys.map((key, i) => `${key}=$${i + 1}`).join(",");
  const updatedAt = table === "assessments" ? ",updated_at=now()" : "";
  const result = await database().query<Record<string, unknown>>(
    `UPDATE ${table} SET ${setter}${updatedAt} WHERE id=$${keys.length + 1} RETURNING *`, [...values, recordId]);
  return clean(table, result.rows[0]!);
}

async function remove(table: Resource, req: Request) {
  const recordId = id(req);
  await owned(table, recordId, actor(req).id);
  try {
    await database().query(`DELETE FROM ${table} WHERE id=$1`, [recordId]);
  } catch (error) {
    if ((error as { code?: string }).code === "23503") conflicted();
    throw error;
  }
}

async function fetchList(table: Resource, req: Request, parentId?: string) {
  const userId = actor(req).id;
  const { limit, offset } = page(req, table === "courses" ? ["year", "archived"] : table === "assessments" ? parentId ? ["status"] : ["status", "course_id", "year", "sort", "order", "search"] : []);
  const joins: Record<Resource, string> = {
    courses: "", assessments: "JOIN courses c ON c.id=t.course_id",
    results: "JOIN assessments a ON a.id=t.assessment_id JOIN courses c ON c.id=a.course_id",
    criteria: "JOIN assessments a ON a.id=t.assessment_id JOIN courses c ON c.id=a.course_id",
    submissions: "JOIN assessments a ON a.id=t.assessment_id JOIN courses c ON c.id=a.course_id",
  };
  const values: unknown[] = [userId];
  const where = [table === "courses" ? "t.user_id=$1" : "c.user_id=$1"];
  if (parentId) { values.push(parentId); where.push(`t.${definitions[table].parentKey}=$${values.length}`); }
  if (table === "courses") {
    const query = z.object({ year: z.coerce.number().int().optional(), archived: z.enum(["true","false"]).optional(), limit: z.unknown().optional(), offset: z.unknown().optional() }).strict().parse(req.query);
    if (query.year !== undefined) { values.push(query.year); where.push(`t.academic_year=$${values.length}`); }
    if (query.archived !== undefined) { values.push(queryBoolean(query.archived)); where.push(`t.archived=$${values.length}`); }
  }
  if (table === "assessments") {
    const query = z.object({ status: z.enum(["pending","in_progress","submitted","marked","exempt","cancelled"]).optional(), course_id: uuid.optional(), year: z.coerce.number().int().optional(), sort: z.enum(["due_at","created_at","title"]).optional(), order: z.enum(["asc","desc"]).optional(), search: z.string().max(255).optional(), limit: z.unknown().optional(), offset: z.unknown().optional() }).strict().parse(req.query);
    if (query.status) { values.push(query.status); where.push(`t.status=$${values.length}`); }
    if (query.course_id) { values.push(query.course_id); where.push(`t.course_id=$${values.length}`); }
    if (query.year !== undefined) { values.push(query.year); where.push(`c.academic_year=$${values.length}`); }
    if (query.search) { values.push(`%${query.search.replace(/[\\%_]/g, "\\$&")}%`); where.push(`(t.title ILIKE $${values.length} ESCAPE '\\' OR t.description ILIKE $${values.length} ESCAPE '\\')`); }
  }
  const clause = `FROM ${table} t ${joins[table]} WHERE ${where.join(" AND ")}`;
  const count = await database().query<{ count: string }>(`SELECT count(*) ${clause}`, values);
  let sort = "t.created_at DESC,t.id DESC";
  if (table === "assessments") {
    const query = req.query as Record<string, string>;
    const column = query.sort && ["due_at","created_at","title"].includes(query.sort) ? query.sort : "created_at";
    const direction = query.order === "asc" ? "ASC" : "DESC";
    sort = `t.${column} ${direction} NULLS LAST,t.id ${direction}`;
  } else if (table === "criteria") sort = "t.position ASC,t.id ASC";
  values.push(limit, offset);
  const result = await database().query<Record<string, unknown>>(`SELECT t.* ${clause} ORDER BY ${sort} LIMIT $${values.length - 1} OFFSET $${values.length}`, values);
  return { rows: result.rows.map(row => clean(table, row)), total: Number(count.rows[0]?.count ?? 0), limit, offset };
}

export function resourceRoutes() {
  const router = Router();
  for (const table of ["courses", "assessments"] as const) {
    router.get(`/${table}`, async (req, res) => { const result = await fetchList(table, req); list(res, result.rows, result.total, result.limit, result.offset); });
    router.post(`/${table}`, async (req, res) => one(res, await create(table, req), 201));
  }
  for (const table of Object.keys(definitions) as Resource[]) {
    router.get(`/${table}/:id`, async (req, res) => one(res, clean(table, await owned(table, id(req), actor(req).id))));
    router.patch(`/${table}/:id`, async (req, res) => one(res, await update(table, req)));
    router.delete(`/${table}/:id`, async (req, res) => { await remove(table, req); empty(res); });
  }
  const nested = [
    { path: "/courses/:id/assessments", parent: "courses", child: "assessments" },
    { path: "/assessments/:id/results", parent: "assessments", child: "results" },
    { path: "/assessments/:id/criteria", parent: "assessments", child: "criteria" },
    { path: "/assessments/:id/submissions", parent: "assessments", child: "submissions" },
  ] as const;
  for (const item of nested) {
    router.get(item.path, async (req, res) => {
      const parentId = id(req);
      await owned(item.parent, parentId, actor(req).id);
      const result = await fetchList(item.child, req, parentId);
      list(res, result.rows, result.total, result.limit, result.offset);
    });
    if (item.child !== "assessments") router.post(item.path, async (req, res) => {
      const parentId = id(req);
      await owned(item.parent, parentId, actor(req).id);
      one(res, await create(item.child, req, parentId), 201);
    });
  }
  router.get("/results/:id/criteria", async (req, res) => {
    const resultId = id(req);
    await owned("results", resultId, actor(req).id);
    const { limit, offset } = page(req);
    const count = await database().query<{ count: string }>("SELECT count(*) FROM criterion_results WHERE result_id=$1", [resultId]);
    const rows = await database().query<Record<string, unknown>>("SELECT id,result_id,criterion_id,rating,marks_awarded,feedback FROM criterion_results WHERE result_id=$1 ORDER BY id LIMIT $2 OFFSET $3", [resultId, limit, offset]);
    list(res, rows.rows.map(record), Number(count.rows[0]?.count ?? 0), limit, offset);
  });
  router.put("/results/:id/criteria", async (req, res) => {
    const body = input("CriterionResultsReplace").parse(req.body) as { criteria: Record<string, unknown>[] };
    const resultId = id(req);
    await transaction(async client => {
      const result = await owned("results", resultId, actor(req).id, client);
      const seen = new Set<string>();
      for (const item of body.criteria) {
        const criterionId = String(item.criterion_id);
        if (seen.has(criterionId)) conflicted();
        seen.add(criterionId);
        const criterion = await owned("criteria", criterionId, actor(req).id, client);
        if (criterion.assessment_id !== result.assessment_id) conflicted();
        if (result.rubric_id && criterion.rubric_id !== result.rubric_id) conflicted();
        if (item.rating !== undefined && item.rating !== null) {
          const scale = await client.query<{ scale_id: string | null }>(
            `SELECT COALESCE(ru.grading_scale_id,c.grading_scale_id) AS scale_id FROM assessments a
             JOIN courses c ON c.id=a.course_id LEFT JOIN rubrics ru ON ru.id=$2 WHERE a.id=$1`,
            [result.assessment_id, criterion.rubric_id]);
          if (scale.rows[0]?.scale_id) {
            const allowed = await client.query("SELECT 1 FROM grading_scale_values WHERE scale_id=$1 AND label=$2", [scale.rows[0].scale_id, item.rating]);
            if (!allowed.rowCount) fail(400, "invalid_rating", "Rating is not in this grading scale");
          }
        }
      }
      await client.query("DELETE FROM criterion_results WHERE result_id=$1", [resultId]);
      for (const item of body.criteria) await client.query(
        "INSERT INTO criterion_results (result_id,criterion_id,assessment_id,rating,marks_awarded,feedback) VALUES ($1,$2,$3,$4,$5,$6)",
        [resultId,item.criterion_id,result.assessment_id,item.rating ?? null,item.marks_awarded ?? null,item.feedback ?? null]);
    });
    empty(res);
  });
  return router;
}
