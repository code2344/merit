import { describe, expect, it } from "vitest";
import { input } from "../src/validation.js";

describe("OpenAPI write validation", () => {
  it("rejects ownership and internal storage fields", () => {
    expect(() => input("CourseCreate").parse({ name: "Maths", academic_year: 2026, user_id: crypto.randomUUID() })).toThrow();
    expect(() => input("AttachmentCreate").parse({ filename: "work.pdf", mime_type: "application/pdf", size_bytes: 100, category: "submission", storage_key: "other/key" })).toThrow();
  });
  it("preserves the distinction between omitted and null PATCH properties", () => {
    expect(input("AssessmentUpdate").parse({ description: null })).toEqual({ description: null });
    expect(input("AssessmentUpdate").parse({ title: "Exam" })).toEqual({ title: "Exam" });
    expect(() => input("AssessmentUpdate").parse({})).toThrow();
  });
  it("rejects invalid identifiers and injection-shaped input", () => {
    expect(() => input("AssessmentCreate").parse({ course_id: "' OR 1=1 --", title: "Exam" })).toThrow();
    expect(() => input("CourseCreate").parse({ name: "", academic_year: 2026 })).toThrow();
  });
});
