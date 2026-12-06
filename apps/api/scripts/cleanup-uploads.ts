import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getConfig } from "../src/config.js";
import { database, closeDatabase, transaction } from "../src/db.js";

const config = getConfig();
if (!config.R2_ACCOUNT_ID || !config.R2_ACCESS_KEY_ID || !config.R2_SECRET_ACCESS_KEY || !config.R2_BUCKET)
  throw new Error("R2 storage is not configured");
const storage = new S3Client({ region: "auto", endpoint: `https://${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: config.R2_ACCESS_KEY_ID, secretAccessKey: config.R2_SECRET_ACCESS_KEY } });
try {
  const old = await database().query<{ id: string; storage_key: string }>(
    "SELECT id,storage_key FROM attachments WHERE status IN ('pending','failed') AND uploaded_at<now()-interval '1 hour' ORDER BY uploaded_at LIMIT 100");
  for (const row of old.rows) {
    await transaction(async db => {
      const locked = await db.query<{ storage_key: string }>(
        "SELECT storage_key FROM attachments WHERE id=$1 AND status IN ('pending','failed') AND uploaded_at<now()-interval '1 hour' FOR UPDATE", [row.id]);
      if (!locked.rows[0]) return;
      await storage.send(new DeleteObjectCommand({ Bucket: config.R2_BUCKET, Key: locked.rows[0].storage_key }));
      await db.query("DELETE FROM attachments WHERE id=$1", [row.id]);
    });
  }
  await database().query("DELETE FROM sessions WHERE expires_at<now()");
  await database().query("DELETE FROM password_reset_tokens WHERE expires_at<now()-interval '1 day'");
  await database().query("DELETE FROM auth_rate_limits WHERE window_start<now()-interval '1 day' AND (blocked_until IS NULL OR blocked_until<now())");
  console.log(`Processed ${old.rows.length} abandoned uploads`);
} finally {
  storage.destroy();
  await closeDatabase();
}
