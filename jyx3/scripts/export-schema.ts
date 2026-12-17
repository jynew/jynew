import fs from 'node:fs';
import path from 'node:path';
import type { ZodTypeAny } from 'zod';
import { ModPackageSchema } from '../src/core/schema/modSchema';

type JsonSchema = Record<string, unknown>;

function zodToJsonSchema(schema: ZodTypeAny): JsonSchema {
  const def = schema._def as Record<string, unknown>;
  const typeName = def.typeName as string;

  switch (typeName) {
    case 'ZodString':
      return { type: 'string' };
    case 'ZodNumber': {
      const checks = (def.checks as Array<{ kind: string; value?: number }>) ?? [];
      const isInt = checks.some((c) => c.kind === 'int');
      return { type: isInt ? 'integer' : 'number' };
    }
    case 'ZodBoolean':
      return { type: 'boolean' };
    case 'ZodLiteral':
      return { const: def.value };
    case 'ZodEnum':
      return { type: 'string', enum: def.values as string[] };
    case 'ZodUnknown':
    case 'ZodAny':
      return {};
    case 'ZodOptional':
    case 'ZodNullable':
      return zodToJsonSchema(def.innerType as ZodTypeAny);
    case 'ZodDefault':
      return {
        ...zodToJsonSchema(def.innerType as ZodTypeAny),
        default: typeof def.defaultValue === 'function' ? (def.defaultValue as () => unknown)() : undefined,
      };
    case 'ZodArray':
      return {
        type: 'array',
        items: zodToJsonSchema(def.type as ZodTypeAny),
      };
    case 'ZodRecord':
      return {
        type: 'object',
        additionalProperties: zodToJsonSchema(def.valueType as ZodTypeAny),
      };
    case 'ZodUnion':
      return {
        anyOf: (def.options as ZodTypeAny[]).map(zodToJsonSchema),
      };
    case 'ZodObject': {
      const shapeFn = def.shape as () => Record<string, ZodTypeAny>;
      const shape = shapeFn();
      const properties: Record<string, JsonSchema> = {};
      const required: string[] = [];
      for (const [key, fieldSchema] of Object.entries(shape)) {
        properties[key] = zodToJsonSchema(fieldSchema);
        const fType = (fieldSchema._def as Record<string, unknown>).typeName;
        if (fType !== 'ZodOptional' && fType !== 'ZodDefault') {
          required.push(key);
        }
      }
      return {
        type: 'object',
        properties,
        ...(required.length > 0 ? { required } : {}),
      };
    }
    default:
      return {};
  }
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
