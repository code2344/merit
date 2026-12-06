import { closeDatabase, transaction } from "../src/db.js";

try {
  const result = await transaction(async client => client.query<{ value: number }>("SELECT 1 AS value"));
  if (result.rows[0]?.value !== 1) throw new Error("Unexpected database response");
  console.log("Database connection and transaction succeeded");
} finally {
  await closeDatabase();
}
