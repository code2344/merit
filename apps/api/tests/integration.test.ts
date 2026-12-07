import { createHash } from "node:crypto";
import argon2 from "argon2";
import request from "supertest";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { input } from "../src/validation.js";

const testUrl = process.env.TEST_DATABASE_URL;
describe.skipIf(!testUrl)("API integration on a disposable database", () => {
  let app: ReturnType<typeof import("../src/app.js").createApp>;
  let db: typeof import("../src/db.js");
  let first: string;
  let second: string;
  let firstToken: string;
  let secondToken: string;
  const password = "correct horse battery staple";
  beforeAll(async () => {
    const name = new URL(testUrl!).pathname.slice(1);
    if (!name.endsWith("_test")) throw new Error("TEST_DATABASE_URL must name a disposable database ending in _test");
    process.env.DATABASE_URL = testUrl;
    process.env.DATABASE_TRANSPORT = "tcp";
    process.env.R2_ACCOUNT_ID = "00000000000000000000000000000000";
    process.env.R2_ACCESS_KEY_ID = "test-key";
    process.env.R2_SECRET_ACCESS_KEY = "test-secret";
    process.env.R2_BUCKET = "merit-test";
    db = await import("../src/db.js");
    const { createApp } = await import("../src/app.js");
    app = createApp();
    await db.database().query("TRUNCATE audit_events,auth_rate_limits,attachments,criterion_descriptors,criterion_results,criteria,results,submissions,rubric_template_versions,rubric_templates,rubrics,course_criteria,grading_scale_values,grading_scales,assessments,courses,password_reset_tokens,sessions,users CASCADE");
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const a = await db.database().query<{ id: string }>("INSERT INTO users (email,username,display_name,password_hash) VALUES ('first@example.test','first','First',$1) RETURNING id", [passwordHash]);
    const b = await db.database().query<{ id: string }>("INSERT INTO users (email,username,display_name,password_hash) VALUES ('second@example.test','second','Second',$1) RETURNING id", [passwordHash]);
    first = a.rows[0]!.id;
    second = b.rows[0]!.id;
    firstToken = (await request(app).post("/api/v1/auth/login").send({ email: "first@example.test", password })).body.data.access_token;
    secondToken = (await request(app).post("/api/v1/auth/login").send({ email: "second@example.test", password })).body.data.access_token;
  });
  afterAll(async () => { if (db) await db.closeDatabase(); });

  it("uses generic login failures and validates bearer tokens", async () => {
    const wrong = await request(app).post("/api/v1/auth/login").send({ email: "first@example.test", password: "wrong" });
    const missing = await request(app).post("/api/v1/auth/login").send({ email: "missing@example.test", password: "wrong" });
    expect(wrong.status).toBe(401);
    expect(missing.body.error.message).toBe(wrong.body.error.message);
    expect((await request(app).get("/api/v1/me").set("Authorization", "Bearer merit_invalid")).status).toBe(401);
  });
  it("isolates academic records for reads, writes and deletes", async () => {
    const created = await request(app).post("/api/v1/courses").set("Authorization", `Bearer ${firstToken}`).send({ name: "Maths", academic_year: 2026 });
    expect(created.status).toBe(201);
    expect(() => input("Course").parse(created.body.data)).not.toThrow();
    const courseId = created.body.data.id;
    expect((await request(app).get(`/api/v1/courses/${courseId}`).set("Authorization", `Bearer ${secondToken}`)).status).toBe(404);
    expect((await request(app).patch(`/api/v1/courses/${courseId}`).set("Authorization", `Bearer ${secondToken}`).send({ name: "Changed" })).status).toBe(404);
    expect((await request(app).delete(`/api/v1/courses/${courseId}`).set("Authorization", `Bearer ${secondToken}`)).status).toBe(404);
    expect((await request(app).post("/api/v1/assessments").set("Authorization", `Bearer ${secondToken}`).send({ course_id: courseId, title: "Exam" })).status).toBe(404);
    expect((await request(app).post("/api/v1/courses").set("Authorization", `Bearer ${firstToken}`).send({ name: "Physics", academic_year: 2026, user_id: second })).status).toBe(400);
  });
  it("rejects cross-assessment links and keeps criterion replacement atomic", async () => {
    const own = `Bearer ${firstToken}`;
    const firstCourse = await request(app).post("/api/v1/courses").set("Authorization", own).send({ name: "Chemistry", academic_year: 2026 });
    const secondCourse = await request(app).post("/api/v1/courses").set("Authorization", own).send({ name: "Biology", academic_year: 2026 });
    const a = await request(app).post("/api/v1/assessments").set("Authorization", own).send({ course_id: firstCourse.body.data.id, title: "Lab" });
    const b = await request(app).post("/api/v1/assessments").set("Authorization", own).send({ course_id: secondCourse.body.data.id, title: "Exam" });
    const result = await request(app).post(`/api/v1/assessments/${a.body.data.id}/results`).set("Authorization", own).send({});
    const criterionA = await request(app).post(`/api/v1/assessments/${a.body.data.id}/criteria`).set("Authorization", own).send({ title: "Method" });
    const criterionB = await request(app).post(`/api/v1/assessments/${b.body.data.id}/criteria`).set("Authorization", own).send({ title: "Theory" });
    expect((await request(app).put(`/api/v1/results/${result.body.data.id}/criteria`).set("Authorization", own).send({ criteria: [{ criterion_id: criterionA.body.data.id }] })).status).toBe(204);
    expect((await request(app).put(`/api/v1/results/${result.body.data.id}/criteria`).set("Authorization", own).send({ criteria: [{ criterion_id: criterionB.body.data.id }] })).status).toBe(409);
    const after = await request(app).get(`/api/v1/results/${result.body.data.id}/criteria`).set("Authorization", own);
    expect(after.body.data).toHaveLength(1);
    expect(after.body.data[0].criterion_id).toBe(criterionA.body.data.id);
  });
  it("denies cross-user attachment downloads before contacting R2", async () => {
    const course = await request(app).post("/api/v1/courses").set("Authorization", `Bearer ${firstToken}`).send({ name: "Art", academic_year: 2026 });
    const assessment = await request(app).post("/api/v1/assessments").set("Authorization", `Bearer ${firstToken}`).send({ course_id: course.body.data.id, title: "Portfolio" });
    const row = await db.database().query<{ id: string }>(
      "INSERT INTO attachments (assessment_id,filename,storage_key,mime_type,size_bytes,category) VALUES ($1,'work.pdf','test/unique','application/pdf',100,'submission') RETURNING id",
      [assessment.body.data.id]);
    const response = await request(app).get(`/api/v1/attachments/${row.rows[0]!.id}/download`).set("Authorization", `Bearer ${secondToken}`);
    expect(response.status).toBe(404);
  });
  it("enforces upload size and quota before issuing a URL", async () => {
    const course = await request(app).post("/api/v1/courses").set("Authorization", `Bearer ${firstToken}`).send({ name: "Music", academic_year: 2026 });
    const assessment = await request(app).post("/api/v1/assessments").set("Authorization", `Bearer ${firstToken}`).send({ course_id: course.body.data.id, title: "Performance" });
    const path = `/api/v1/assessments/${assessment.body.data.id}/attachments`;
    const payload = { filename: "recording.mp3", mime_type: "audio/mpeg", size_bytes: 52428801, sha256: "a".repeat(64), category: "supporting_evidence" };
    expect((await request(app).post(path).set("Authorization", `Bearer ${firstToken}`).send(payload)).status).toBe(400);
    await db.database().query(
      "INSERT INTO attachments (assessment_id,filename,storage_key,mime_type,size_bytes,sha256,category,status,completed_at) VALUES ($1,'old','test/quota','application/octet-stream',$2,$3,'other','ready',now())",
      [assessment.body.data.id, 1024 * 1024 * 1024 - 100, "b".repeat(64)]);
    expect((await request(app).post(path).set("Authorization", `Bearer ${firstToken}`).send({ ...payload, size_bytes: 101 })).status).toBe(413);
  });
  it("rolls back database work when a transaction fails", async () => {
    const before = await db.database().query<{ count: string }>("SELECT count(*) FROM courses WHERE user_id=$1", [first]);
    await expect(db.transaction(async client => {
      await client.query("INSERT INTO courses (user_id,name,academic_year) VALUES ($1,'Rollback',2026)", [first]);
      throw new Error("abort");
    })).rejects.toThrow("abort");
    const after = await db.database().query<{ count: string }>("SELECT count(*) FROM courses WHERE user_id=$1", [first]);
    expect(after.rows[0]?.count).toBe(before.rows[0]?.count);
  });
  it("enforces administrator permissions and reset token single use", async () => {
    expect((await request(app).get("/api/v1/admin/users").set("Authorization", `Bearer ${firstToken}`)).status).toBe(403);
    await db.database().query("UPDATE users SET role='admin' WHERE id=$1", [first]);
    const issued = await request(app).post(`/api/v1/admin/users/${second}/reset-password`).set("Authorization", `Bearer ${firstToken}`);
    expect(issued.status).toBe(200);
    const resetToken = issued.body.data.reset_token;
    const changed = await request(app).post("/api/v1/auth/reset-password").send({ reset_token: resetToken, new_password: "new correct horse battery" });
    expect(changed.status).toBe(204);
    expect((await request(app).post("/api/v1/auth/reset-password").send({ reset_token: resetToken, new_password: "another correct horse battery" })).status).toBe(400);
    expect((await request(app).get("/api/v1/me").set("Authorization", `Bearer ${secondToken}`)).status).toBe(401);
    secondToken = (await request(app).post("/api/v1/auth/login").send({ email: "second@example.test", password: "new correct horse battery" })).body.data.access_token;
  });
  it("rejects expired reset tokens and limits repeated login attempts", async () => {
    const expired = `merit_${"A".repeat(43)}`;
    await db.database().query(
      "INSERT INTO password_reset_tokens (user_id,token_hash,created_at,expires_at,created_by) VALUES ($1,$2,now()-interval '1 day',now()-interval '1 minute',$3)",
      [second, createHash("sha256").update(expired).digest("hex"), first]);
    expect((await request(app).post("/api/v1/auth/reset-password").send({ reset_token: expired, new_password: "another correct horse battery" })).status).toBe(400);
    for (let i = 0; i < 10; i++) await request(app).post("/api/v1/auth/login").send({ email: "missing2@example.test", password: "wrong" });
    expect((await request(app).post("/api/v1/auth/login").send({ email: "missing2@example.test", password: "wrong" })).status).toBe(429);
  });
  it("restricts forced password changes", async () => {
    await db.database().query("UPDATE users SET must_change_password=true WHERE id=$1", [second]);
    expect((await request(app).get("/api/v1/me").set("Authorization", `Bearer ${secondToken}`)).status).toBe(403);
    expect((await request(app).post("/api/v1/auth/change-password").set("Authorization", `Bearer ${secondToken}`).send({ current_password: "new correct horse battery", new_password: "third correct horse battery" })).status).toBe(204);
    expect((await request(app).get("/api/v1/me").set("Authorization", `Bearer ${secondToken}`)).status).toBe(401);
    secondToken = (await request(app).post("/api/v1/auth/login").send({ email: "second@example.test", password: "third correct horse battery" })).body.data.access_token;
  });
  it("keeps named results and rubric revisions independent", async () => {
    const own = `Bearer ${firstToken}`;
    const scale = await request(app).post("/api/v1/grading-scales").set("Authorization", own).send({ name: "School ratings" });
    expect(scale.status).toBe(201);
    expect(() => input("GradingScale").parse(scale.body.data)).not.toThrow();
    const scaleId = scale.body.data.id;
    expect((await request(app).put(`/api/v1/grading-scales/${scaleId}/values`).set("Authorization", own).send({ values: ["A", "B", "C", "D", "E"].map((label, position) => ({ label, position })) })).status).toBe(204);
    const course = await request(app).post("/api/v1/courses").set("Authorization", own).send({ name: "Science", academic_year: 2026, year_level: 9, grading_scale_id: scaleId });
    expect(course.status).toBe(201);
    const courseId = course.body.data.id;
    const courseCriterion = await request(app).post(`/api/v1/courses/${courseId}/criteria`).set("Authorization", own).send({ title: "Questioning and Predicting" });
    expect(() => input("CourseCriterion").parse(courseCriterion.body.data)).not.toThrow();
    const assessment = await request(app).post("/api/v1/assessments").set("Authorization", own).send({ course_id: courseId, title: "Cellular respiration" });
    const assessmentId = assessment.body.data.id;
    const inquiry = await request(app).post(`/api/v1/assessments/${assessmentId}/rubrics`).set("Authorization", own).send({ name: "Science Inquiry" });
    const understanding = await request(app).post(`/api/v1/assessments/${assessmentId}/rubrics`).set("Authorization", own).send({ name: "Science Understanding" });
    expect(inquiry.status).toBe(201);
    expect(understanding.status).toBe(201);
    expect(() => input("Rubric").parse(inquiry.body.data)).not.toThrow();
    const rowIds: string[] = [];
    for (const title of ["Testable hypothesis", "Scientific reasoning"]) {
      const row = await request(app).post(`/api/v1/assessments/${assessmentId}/criteria`).set("Authorization", own).send({ title, rubric_id: inquiry.body.data.id, course_criterion_id: courseCriterion.body.data.id, relative_weight: 1 });
      expect(row.status).toBe(201);
      expect(() => input("Criterion").parse(row.body.data)).not.toThrow();
      rowIds.push(row.body.data.id);
    }
    expect((await request(app).patch(`/api/v1/assessments/${assessmentId}`).set("Authorization", own).send({ course_id: (await request(app).post("/api/v1/courses").set("Authorization", own).send({ name: "Other science", academic_year: 2026 })).body.data.id })).status).toBe(409);
    expect((await request(app).put(`/api/v1/criteria/${rowIds[0]}/descriptors`).set("Authorization", own).send({ descriptors: [{ rating: "C", description: "A partly supported hypothesis" }] })).status).toBe(204);
    expect((await request(app).put(`/api/v1/criteria/${rowIds[0]}/descriptors`).set("Authorization", own).send({ descriptors: [{ rating: "Z", description: "Invalid rating" }] })).status).toBe(400);
    const inquiryResult = await request(app).post(`/api/v1/assessments/${assessmentId}/results`).set("Authorization", own).send({ rubric_id: inquiry.body.data.id, category: "Overall", grade: "C−" });
    expect(inquiryResult.status).toBe(201);
    expect((await request(app).put(`/api/v1/results/${inquiryResult.body.data.id}/criteria`).set("Authorization", own).send({ criteria: rowIds.map((criterion_id, index) => ({ criterion_id, rating: index ? "D" : "C" })) })).status).toBe(204);
    expect((await request(app).patch(`/api/v1/criteria/${rowIds[0]}`).set("Authorization", own).send({ rubric_id: understanding.body.data.id })).status).toBe(409);
    expect((await request(app).put(`/api/v1/results/${inquiryResult.body.data.id}/criteria`).set("Authorization", own).send({ criteria: [{ criterion_id: rowIds[0], rating: "Z" }] })).status).toBe(400);
    const revisedRubric = await request(app).post(`/api/v1/assessments/${assessmentId}/results`).set("Authorization", own).send({ rubric_id: inquiry.body.data.id, category: "Overall", grade: "B", supersedes_id: inquiryResult.body.data.id });
    expect(revisedRubric.status).toBe(201);
    const inheritedRatings = await request(app).get(`/api/v1/results/${revisedRubric.body.data.id}/criteria`).set("Authorization", own);
    expect(inheritedRatings.body.data.map((row: { rating: string }) => row.rating).sort()).toEqual(["C", "D"]);
    const achievement = await request(app).post(`/api/v1/assessments/${assessmentId}/results`).set("Authorization", own).send({ category: "Achievement", grade: "C−" });
    const sepep = await request(app).post(`/api/v1/assessments/${assessmentId}/results`).set("Authorization", own).send({ category: "SEPEP", grade: "B+" });
    expect((await request(app).post(`/api/v1/assessments/${assessmentId}/results`).set("Authorization", own).send({ category: "SEPEP", grade: "A", supersedes_id: achievement.body.data.id })).status).toBe(409);
    const revisedAchievement = await request(app).post(`/api/v1/assessments/${assessmentId}/results`).set("Authorization", own).send({ category: "Achievement", grade: "C", supersedes_id: achievement.body.data.id });
    expect(revisedAchievement.status).toBe(201);
    expect(() => input("Result").parse(revisedAchievement.body.data)).not.toThrow();
    const numeric = await request(app).post(`/api/v1/assessments/${assessmentId}/results`).set("Authorization", own).send({ category: "Numeric", marks_awarded: 18, max_marks: 20 });
    expect(numeric.status).toBe(201);
    const rubricNumeric = await request(app).post(`/api/v1/assessments/${assessmentId}/results`).set("Authorization", own).send({ rubric_id: understanding.body.data.id, category: "Numeric", marks_awarded: 1, max_marks: 10 });
    expect(rubricNumeric.status).toBe(201);
    const stats = await request(app).get(`/api/v1/courses/${courseId}/stats`).set("Authorization", own);
    expect(stats.body.data.average_percentage).toBe(90);
    const analysis = await request(app).get("/api/v1/me/analysis").set("Authorization", own);
    expect(analysis.status).toBe(200);
    expect(analysis.body.data.results.map((row: { id: string }) => row.id)).toContain(sepep.body.data.id);
    expect(analysis.body.data.results.map((row: { id: string }) => row.id)).toContain(revisedAchievement.body.data.id);
    expect(analysis.body.data.results.map((row: { id: string }) => row.id)).not.toContain(achievement.body.data.id);
    expect(analysis.body.data.ratings.filter((row: { result_id: string }) => row.result_id === revisedRubric.body.data.id)).toHaveLength(2);
    expect((await request(app).get(`/api/v1/rubrics/${inquiry.body.data.id}`).set("Authorization", `Bearer ${secondToken}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/courses/${courseId}/criteria`).set("Authorization", `Bearer ${secondToken}`)).status).toBe(404);
  });
  it("saves versioned rubric templates and copies rows and descriptors", async () => {
    const own = `Bearer ${firstToken}`;
    const course = await request(app).post("/api/v1/courses").set("Authorization", own).send({ name: "Template science", academic_year: 2025, semester: 2 });
    const source = await request(app).post("/api/v1/assessments").set("Authorization", own).send({ course_id: course.body.data.id, title: "Source", student_reflection: "I should explain the evidence" });
    expect(source.body.data.student_reflection).toBe("I should explain the evidence");
    const target = await request(app).post("/api/v1/assessments").set("Authorization", own).send({ course_id: course.body.data.id, title: "Target" });
    const rubric = await request(app).post(`/api/v1/assessments/${source.body.data.id}/rubrics`).set("Authorization", own).send({ name: "Inquiry" });
    const row = await request(app).post(`/api/v1/assessments/${source.body.data.id}/criteria`).set("Authorization", own).send({ title: "Planning", rubric_id: rubric.body.data.id });
    await request(app).put(`/api/v1/criteria/${row.body.data.id}/descriptors`).set("Authorization", own).send({ descriptors: [{ rating: "C", description: "Plans a fair test" }] });
    const saved = await request(app).post("/api/v1/rubric-templates").set("Authorization", own).send({ name: "Science inquiry", rubric_id: rubric.body.data.id });
    expect(saved.status).toBe(201);
    const templateId = saved.body.data.id;
    expect((await request(app).get(`/api/v1/rubric-templates/${templateId}/versions`).set("Authorization", `Bearer ${secondToken}`)).status).toBe(404);
    await request(app).patch(`/api/v1/criteria/${row.body.data.id}`).set("Authorization", own).send({ title: "Revised planning" });
    const revised = await request(app).post(`/api/v1/rubric-templates/${templateId}/versions`).set("Authorization", own).send({ rubric_id: rubric.body.data.id });
    expect(revised.status).toBe(201);
    expect(revised.body.data.version).toBe(2);
    const versions = await request(app).get(`/api/v1/rubric-templates/${templateId}/versions`).set("Authorization", own);
    const originalId = versions.body.data.find((item: { version: number }) => item.version === 1).id;
    const copied = await request(app).post(`/api/v1/assessments/${target.body.data.id}/rubrics/from-template`).set("Authorization", own).send({ version_id: originalId });
    expect(copied.status).toBe(201);
    const copiedRows = await request(app).get(`/api/v1/assessments/${target.body.data.id}/criteria`).set("Authorization", own);
    expect(copiedRows.body.data).toHaveLength(1);
    expect(copiedRows.body.data[0].title).toBe("Planning");
    const descriptions = await request(app).get(`/api/v1/criteria/${copiedRows.body.data[0].id}/descriptors`).set("Authorization", own);
    expect(descriptions.body.data[0].description).toBe("Plans a fair test");
    const exportData = await request(app).get("/api/v1/me/export").set("Authorization", own);
    expect(exportData.body.data.rubric_template_versions.filter((item: { template_id: string }) => item.template_id === templateId)).toHaveLength(2);
    expect((await request(app).post(`/api/v1/assessments/${target.body.data.id}/rubrics/from-template`).set("Authorization", `Bearer ${secondToken}`).send({ version_id: originalId })).status).toBe(404);
  });
  it("revokes sessions and denies disabled users", async () => {
    expect((await request(app).post("/api/v1/auth/logout").set("Authorization", `Bearer ${secondToken}`)).status).toBe(204);
    expect((await request(app).get("/api/v1/me").set("Authorization", `Bearer ${secondToken}`)).status).toBe(401);
    await db.database().query("UPDATE users SET enabled=false WHERE id=$1", [first]);
    expect((await request(app).get("/api/v1/me").set("Authorization", `Bearer ${firstToken}`)).status).toBe(401);
  });
});
