/**
 * Validação de argumentos de tool contra o JSON Schema declarado.
 *
 * Subconjunto deliberado (type/properties/required/items/enum/limites):
 * suficiente para fronteira de agente, sem dependência. Argumento inválido
 * NÃO executa a tool — vira resultado de erro que o modelo pode corrigir.
 *
 * @module @blueprints/ai-harness/schema
 */

import type { JsonSchema } from "./types.ts";

function typeOf(value: unknown): string {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

function check(
  schema: JsonSchema,
  value: unknown,
  path: string,
  errors: string[],
): void {
  if (
    schema.enum !== undefined &&
    !schema.enum.some((allowed) => allowed === value)
  ) {
    errors.push(`${path}: valor fora do enum permitido`);
    return;
  }
  if (schema.type !== undefined) {
    const actual = typeOf(value);
    const ok =
      schema.type === "integer"
        ? actual === "number" && Number.isInteger(value)
        : actual === schema.type;
    if (!ok) {
      errors.push(`${path}: esperado ${schema.type}, recebido ${actual}`);
      return;
    }
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push(`${path}: abaixo do mínimo ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      errors.push(`${path}: acima do máximo ${schema.maximum}`);
    }
  }
  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(`${path}: texto curto demais (mín. ${schema.minLength})`);
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      errors.push(`${path}: texto longo demais (máx. ${schema.maxLength})`);
    }
  }
  if (Array.isArray(value) && schema.items !== undefined) {
    value.forEach((item, i) =>
      check(schema.items as JsonSchema, item, `${path}[${i}]`, errors),
    );
  }
  if (typeOf(value) === "object") {
    const record = value as Record<string, unknown>;
    for (const required of schema.required ?? []) {
      if (!(required in record))
        errors.push(`${path}.${required}: obrigatório ausente`);
    }
    const properties = schema.properties ?? {};
    for (const [key, entry] of Object.entries(record)) {
      const propertySchema = properties[key];
      if (propertySchema === undefined) {
        if (schema.additionalProperties === false) {
          errors.push(`${path}.${key}: propriedade não declarada`);
        }
      } else {
        check(propertySchema, entry, `${path}.${key}`, errors);
      }
    }
  }
}

/** Devolve lista de erros (vazia = válido). */
export function validateArguments(
  schema: JsonSchema,
  args: unknown,
): readonly string[] {
  const errors: string[] = [];
  check(schema, args, "arguments", errors);
  return errors;
}
