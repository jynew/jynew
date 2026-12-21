import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ModPackageSchema } from '../src/core/schema/modSchema';

type JsonSchema = Record<string, unknown>;

function zodToJsonSchema(schema: z.core.$ZodType): JsonSchema {
  if (schema instanceof z.ZodString) return { type: 'string' };
  if (schema instanceof z.ZodNumber) return { type: schema.isInt ? 'integer' : 'number' };
  if (schema instanceof z.ZodBoolean) return { type: 'boolean' };
  if (schema instanceof z.ZodLiteral) return { const: schema.value };
  if (schema instanceof z.ZodEnum) return { type: 'string', enum: schema.options };
  if (schema instanceof z.ZodUnknown || schema instanceof z.ZodAny) return {};
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) {
    return zodToJsonSchema(schema.def.innerType);
  }
  if (schema instanceof z.ZodDefault) {
    return { ...zodToJsonSchema(schema.def.innerType), default: schema.def.defaultValue };
  }
  // `z.preprocess(fn, inner)`: document what the field holds after preprocessing.
  if (schema instanceof z.ZodPipe) return zodToJsonSchema(schema.def.out);
  if (schema instanceof z.ZodArray) {
    return { type: 'array', items: zodToJsonSchema(schema.def.element) };
  }
  if (schema instanceof z.ZodTuple) {
    const items = schema.def.items.map(zodToJsonSchema);
    return { type: 'array', prefixItems: items, minItems: items.length, maxItems: items.length };
  }
  if (schema instanceof z.ZodRecord) {
    return { type: 'object', additionalProperties: zodToJsonSchema(schema.def.valueType) };
  }
  if (schema instanceof z.ZodUnion) {
    return { anyOf: schema.def.options.map(zodToJsonSchema) };
  }
  if (schema instanceof z.ZodObject) {
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];
    for (const [key, field] of Object.entries(schema.def.shape)) {
      properties[key] = zodToJsonSchema(field);
      const inner = field instanceof z.ZodPipe ? field.def.out : field;
      if (!(inner instanceof z.ZodOptional) && !(inner instanceof z.ZodDefault)) required.push(key);
    }
    return { type: 'object', properties, ...(required.length > 0 ? { required } : {}) };
  }
  // Fail loudly: an unhandled type would otherwise export as "anything goes".
  throw new Error(`Unsupported Zod type in ModPackageSchema: ${schema._zod.def.type}`);
}

const outSchema: JsonSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'JYX3 ModPackage Schema v1.0.0',
  ...zodToJsonSchema(ModPackageSchema),
};

const outDir = path.resolve(process.cwd(), 'schemas');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'mod.schema.json');
fs.writeFileSync(outFile, JSON.stringify(outSchema, null, 2), 'utf-8');
console.log(`✓ Exported JSON Schema to ${outFile}`);
