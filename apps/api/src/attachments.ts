import { randomBytes } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Router, type Request } from "express";
import { getConfig } from "./config.js";
import { database, transaction } from "./db.js";
import { conflicted, empty, fail, id, list, missing, noBody, one, owned, page, record } from "./http.js";
import { storageQuota } from "./me.js";
import { input } from "./validation.js";

let client: S3Client | undefined;
function storage() {
  const config = getConfig();
  if (!config.R2_ACCOUNT_ID || !config.R2_ACCESS_KEY_ID || !config.R2_SECRET_ACCESS_KEY || !config.R2_BUCKET)
    throw new Error("R2 storage is not configured");
  client ??= new S3Client({ region: "auto", endpoint: `https://${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.R2_ACCESS_KEY_ID, secretAccessKey: config.R2_SECRET_ACCESS_KEY } });
  return { client, bucket: config.R2_BUCKET };
}
const actor = (req: Request) => req.actor!;
const clean = (row: Record<string, unknown>) => record(row);

export function attachmentRoutes() {
  const router = Router();
  router.get("/assessments/:id/attachments", async (req, res) => {
    const assessmentId = id(req);
    await owned("assessments", assessmentId, actor(req).id);
    const { limit, offset } = page(req);
    const count = await database().query<{ count: string }>("SELECT count(*) FROM attachments WHERE assessment_id=$1", [assessmentId]);
    const rows = await database().query<Record<string, unknown>>("SELECT * FROM attachments WHERE assessment_id=$1 ORDER BY uploaded_at DESC,id DESC LIMIT $2 OFFSET $3", [assessmentId,limit,offset]);
    list(res, rows.rows.map(clean), Number(count.rows[0]?.count ?? 0),limit,offset);
  });
  router.post("/assessments/:id/attachments", async (req, res) => {
    const body = input("AttachmentCreate").parse(req.body) as {
      filename: string; mime_type: string; size_bytes: number; sha256?: string | null;
      category: string; description?: string | null; submission_id?: string | null; result_id?: string | null;
    };
    if (!body.sha256) fail(400, "checksum_required", "SHA-256 checksum required");
    if (body.submission_id && body.result_id) fail(400, "invalid_request", "Only one linked record is allowed");
    const assessmentId = id(req);
    const userId = actor(req).id;
    const key = `attachments/${userId}/${randomBytes(24).toString("hex")}`;
    const { client, bucket } = storage();
    const attachment = await transaction(async db => {
      await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [userId]);
      await owned("assessments", assessmentId, userId, db);
      if (body.submission_id) {
        const linked = await owned("submissions", body.submission_id, userId, db);
        if (linked.assessment_id !== assessmentId) conflicted();
      }
      if (body.result_id) {
        const linked = await owned("results", body.result_id, userId, db);
        if (linked.assessment_id !== assessmentId) conflicted();
      }
      const usage = await db.query<{ bytes: string }>(
        `SELECT COALESCE(sum(t.size_bytes),0) AS bytes FROM attachments t
         JOIN assessments a ON a.id=t.assessment_id JOIN courses c ON c.id=a.course_id
         WHERE c.user_id=$1 AND t.status IN ('pending','ready')`, [userId]);
      if (Number(usage.rows[0]?.bytes ?? 0) + body.size_bytes > storageQuota) fail(413, "quota_exceeded", "Storage quota exceeded");
      const result = await db.query<Record<string, unknown>>(
        `INSERT INTO attachments (assessment_id,submission_id,result_id,filename,storage_key,mime_type,size_bytes,sha256,category,description)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [assessmentId,body.submission_id ?? null,body.result_id ?? null,body.filename,key,body.mime_type,body.size_bytes,body.sha256!.toLowerCase(),body.category,body.description ?? null]);
      return result.rows[0]!;
    });
    const checksum = Buffer.from(body.sha256!, "hex").toString("base64");
    const command = new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: body.mime_type, ContentLength: body.size_bytes,
      ChecksumSHA256: checksum, IfNoneMatch: "*" });
    const uploadUrl = await getSignedUrl(client, command, { expiresIn: 300,
      unhoistableHeaders: new Set(["x-amz-checksum-sha256"]),
      signableHeaders: new Set(["content-type", "content-length", "if-none-match"]) });
    const expiresAt = new Date(Date.now() + 300000).toISOString();
    one(res, { attachment: clean(attachment), upload_url: uploadUrl, method: "PUT",
      headers: { "content-type": body.mime_type, "x-amz-checksum-sha256": checksum, "if-none-match": "*" }, expires_at: expiresAt }, 201);
  });
  router.post("/attachments/:id/complete", async (req, res) => {
    noBody(req);
    const attachmentId = id(req);
    const { client, bucket } = storage();
    const outcome = await transaction(async db => {
      await owned("attachments", attachmentId, actor(req).id, db);
      const locked = await db.query<Record<string, unknown>>("SELECT * FROM attachments WHERE id=$1 FOR UPDATE", [attachmentId]);
      const attachment = locked.rows[0]!;
      if (attachment.status !== "pending") conflicted();
      let head;
      try { head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: String(attachment.storage_key), ChecksumMode: "ENABLED" })); }
      catch { return { error: "upload_missing" as const }; }
      const received = head.ChecksumSHA256 ? Buffer.from(head.ChecksumSHA256, "base64").toString("hex") : null;
      if (head.ContentLength !== Number(attachment.size_bytes) || received !== String(attachment.sha256).trim().toLowerCase()) {
        await db.query("UPDATE attachments SET status='failed' WHERE id=$1", [attachmentId]);
        return { error: "invalid_upload" as const };
      }
      const result = await db.query<Record<string, unknown>>("UPDATE attachments SET status='ready',completed_at=now() WHERE id=$1 RETURNING *", [attachmentId]);
      return { attachment: result.rows[0]! };
    });
    if ("error" in outcome) fail(409, outcome.error!, outcome.error === "upload_missing" ? "Upload is missing" : "Uploaded object does not match its metadata");
    one(res, clean(outcome.attachment!));
  });
  router.get("/attachments/:id", async (req, res) => one(res, clean(await owned("attachments", id(req), actor(req).id))));
  router.patch("/attachments/:id", async (req, res) => {
    const body = input("AttachmentUpdate").parse(req.body) as Record<string, unknown>;
    const attachmentId = id(req);
    await owned("attachments", attachmentId, actor(req).id);
    const keys = Object.keys(body);
    const set = keys.map((key, index) => `${key}=$${index + 1}`).join(",");
    const result = await database().query<Record<string, unknown>>(`UPDATE attachments SET ${set} WHERE id=$${keys.length + 1} RETURNING *`, [...keys.map(k => body[k]),attachmentId]);
    one(res, clean(result.rows[0]!));
  });
  router.delete("/attachments/:id", async (req, res) => {
    const attachmentId = id(req);
    const attachment = await owned("attachments", attachmentId, actor(req).id);
    const { client, bucket } = storage();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: String(attachment.storage_key) }));
    await database().query("DELETE FROM attachments WHERE id=$1", [attachmentId]);
    empty(res);
  });
  router.get("/attachments/:id/download", async (req, res) => {
    const attachment = await owned("attachments", id(req), actor(req).id);
    if (attachment.status !== "ready") missing();
    const { client, bucket } = storage();
    const filename = String(attachment.filename).replace(/[\r\n]/g, "");
    const disposition = `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`;
    const downloadUrl = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: String(attachment.storage_key),
      ResponseContentDisposition: disposition, ResponseContentType: "application/octet-stream" }), { expiresIn: 300 });
    one(res, { download_url: downloadUrl, expires_at: new Date(Date.now() + 300000).toISOString() });
  });
  return router;
}
