import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z, type ZodType } from "zod";

const spec = JSON.parse(readFileSync(fileURLToPath(new URL("../../../docs/merit-openapi.json", import.meta.url)), "utf8")) as {
  components: { schemas: Record<string, JsonSchema> };
};
type JsonSchema = {
  $ref?: string; type?: string; format?: string; enum?: string[]; const?: string;
  anyOf?: JsonSchema[]; properties?: Record<string, JsonSchema>; required?: string[];
  items?: JsonSchema; minLength?: number; maxLength?: number; pattern?: string;
  minimum?: number; maximum?: number; exclusiveMinimum?: number; minProperties?: number;
};
const cache = new Map<string, ZodType>();

function convert(schema: JsonSchema): ZodType {
  if (schema.$ref) return input(schema.$ref.split("/").at(-1)!);
  if (schema.anyOf) {
    const nonNull = schema.anyOf.filter(s => s.type !== "null");
    if (schema.anyOf.some(s => s.type === "null") && nonNull.length === 1) return convert(nonNull[0]!).nullable();
    return z.union(schema.anyOf.map(convert) as [ZodType, ZodType, ...ZodType[]]);
  }
  if (schema.enum) return z.enum(schema.enum as [string, ...string[]]);
  if (schema.const !== undefined) return z.literal(schema.const);
  if (schema.type === "null") return z.null();
  if (schema.type === "boolean") return z.boolean();
  if (schema.type === "integer" || schema.type === "number") {
    let value = z.number();
    if (schema.type === "integer") value = value.int();
    if (schema.minimum !== undefined) value = value.min(schema.minimum);
    if (schema.maximum !== undefined) value = value.max(schema.maximum);
    if (schema.exclusiveMinimum !== undefined) value = value.gt(schema.exclusiveMinimum);
    return value;
  }
  if (schema.type === "string") {
    let value = z.string();
    if (schema.minLength !== undefined) value = value.min(schema.minLength);
    if (schema.maxLength !== undefined) value = value.max(schema.maxLength);
    if (schema.pattern) value = value.regex(new RegExp(schema.pattern));
    if (schema.format === "uuid") value = value.uuid();
    if (schema.format === "email") value = value.email();
    if (schema.format === "date") value = value.date();
    if (schema.format === "date-time") value = value.datetime({ offset: true });
    if (schema.format === "uri") value = value.url();
    return value;
  }
  if (schema.type === "array") return z.array(convert(schema.items!));
  if (schema.type === "object") {
    const shape: Record<string, ZodType> = {};
    for (const [key, property] of Object.entries(schema.properties ?? {})) {
      const parsed = convert(property);
      shape[key] = schema.required?.includes(key) ? parsed : parsed.optional();
    }
    let value = z.strictObject(shape);
    if (schema.minProperties) value = value.refine(v => Object.keys(v).length >= schema.minProperties!, "At least one property is required") as typeof value;
    return value;
  }
  throw new Error(`Unsupported OpenAPI schema: ${JSON.stringify(schema)}`);
}

export function input(name: string): ZodType {
  if (!cache.has(name)) cache.set(name, convert(spec.components.schemas[name]!));
  return cache.get(name)!;
}

export const uuid = z.uuid();
export const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
}).strict();
