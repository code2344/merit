import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

describe("public system routes", () => {
  const app = (() => {
    process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:55433/merit_test";
    return createApp();
  })();
  it("returns the OpenAPI health envelope without a database connection", async () => {
    const response = await request(app).get("/api/v1/health");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: { status: "ok" } });
    expect(response.headers["x-request-id"]).toBeTruthy();
    expect(response.headers["cache-control"]).toBe("no-store");
  });
  it("serves the OpenAPI document", async () => {
    const response = await request(app).get("/api/v1/openapi.json");
    expect(response.status).toBe(200);
    expect(response.body.paths["/auth/login"].post).toBeDefined();
  });
});
