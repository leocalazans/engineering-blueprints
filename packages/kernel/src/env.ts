/**
 * Configuração de ambiente tipada, validada na inicialização e com erro agregado.
 *
 * Regra: todo campo sem `default` é obrigatório. Falhar rápido e com todos os erros de uma vez
 * é melhor que descobrir `undefined` em produção às 3h.
 *
 * @module @blueprints/kernel/env
 */

export type FieldSpec =
  | {
      readonly type: 'string';
      readonly default?: string;
      readonly pattern?: RegExp;
      readonly min_length?: number;
      readonly secret?: boolean;
    }
  | {
      readonly type: 'url';
      readonly default?: string;
      /** Whitelist de protocolos, ex.: `['https:']`. Ausente = qualquer protocolo absoluto. */
      readonly protocols?: readonly string[];
      readonly secret?: boolean;
    }
  | {
      readonly type: 'number';
      readonly default?: number;
      readonly min?: number;
      readonly max?: number;
      readonly integer?: boolean;
      readonly secret?: boolean;
    }
  | { readonly type: 'boolean'; readonly default?: boolean; readonly secret?: boolean }
  | {
      readonly type: 'enum';
      readonly values: readonly string[];
      readonly default?: string;
      readonly secret?: boolean;
    };

export type EnvShape = Readonly<Record<string, FieldSpec>>;

type ValueOf<S extends FieldSpec> = S extends { type: 'enum'; values: readonly (infer V)[] }
  ? V
  : S extends { type: 'number' }
    ? number
    : S extends { type: 'boolean' }
      ? boolean
      : string;

export type EnvValues<T extends EnvShape> = { -readonly [K in keyof T]: ValueOf<T[K]> };

export interface EnvIssue {
  readonly key: string;
  readonly issue: string;
}

export class EnvError extends Error {
  readonly issues: readonly EnvIssue[];

  constructor(issues: readonly EnvIssue[]) {
    super(`Configuração inválida: ${issues.map((i) => `${i.key} (${i.issue})`).join('; ')}`);
    this.name = 'EnvError';
    this.issues = issues;
  }
}

const TRUE_VALUES = new Set(['1', 'true', 'yes', 'on']);
const FALSE_VALUES = new Set(['0', 'false', 'no', 'off']);

function parseField(key: string, spec: FieldSpec, raw: string | undefined): string | number | boolean {
  const missing = raw === undefined || raw.trim() === '';
  const value = missing ? undefined : raw.trim();

  switch (spec.type) {
    case 'string': {
      if (value === undefined) return spec.default ?? fail(key, 'ausente');
      if (spec.min_length !== undefined && value.length < spec.min_length) {
        return fail(key, `menor que ${spec.min_length} caracteres`);
      }
      if (spec.pattern !== undefined && !spec.pattern.test(value)) {
        return fail(key, `não corresponde a ${String(spec.pattern)}`);
      }
      return value;
    }
    case 'url': {
      if (value === undefined) return spec.default ?? fail(key, 'ausente');
      let parsed: URL;
      try {
        parsed = new URL(value);
      } catch {
        return fail(key, 'não é uma URL válida');
      }
      if (spec.protocols !== undefined && !spec.protocols.includes(parsed.protocol)) {
        return fail(key, `protocolo deve ser ${spec.protocols.join('/')}`);
      }
      return value;
    }
    case 'number': {
      if (value === undefined) return spec.default ?? fail(key, 'ausente');
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) return fail(key, 'não é um número');
      if (spec.integer === true && !Number.isInteger(parsed)) return fail(key, 'deve ser inteiro');
      if (spec.min !== undefined && parsed < spec.min) return fail(key, `menor que ${spec.min}`);
      if (spec.max !== undefined && parsed > spec.max) return fail(key, `maior que ${spec.max}`);
      return parsed;
    }
    case 'boolean': {
      if (value === undefined) return spec.default ?? fail(key, 'ausente');
      const lowered = value.toLowerCase();
      if (TRUE_VALUES.has(lowered)) return true;
      if (FALSE_VALUES.has(lowered)) return false;
      return fail(key, `booleano inválido ("${value}")`);
    }
    case 'enum': {
      if (value === undefined) return spec.default ?? fail(key, 'ausente');
      if (!spec.values.includes(value)) {
        return fail(key, `deve ser um de: ${spec.values.join(', ')}`);
      }
      return value;
    }
  }
}

class InvalidField extends Error {}

function fail(key: string, issue: string): never {
  throw new InvalidField(`${key}: ${issue}`);
}

/**
 * Valida e tipa o ambiente. Lança `EnvError` com **todos** os problemas encontrados.
 *
 * ```ts
 * const env = defineEnv({
 *   PORT: { type: 'number', default: 3000, min: 1, max: 65535 },
 *   DATABASE_URL: { type: 'url' },
 *   NODE_ENV: { type: 'enum', values: ['development', 'test', 'production'], default: 'development' },
 * } as const);
 * env.PORT satisfies number;
 * ```
 */
export function defineEnv<T extends EnvShape>(
  schema: T,
  source: Readonly<Record<string, string | undefined>> = process.env,
): EnvValues<T> {
  const out: Record<string, string | number | boolean> = {};
  const issues: EnvIssue[] = [];

  for (const [key, spec] of Object.entries(schema)) {
    try {
      out[key] = parseField(key, spec, source[key]);
    } catch (error) {
      if (error instanceof InvalidField) {
        issues.push({
          key,
          issue: error.message.replace(`${key}: `, ''),
        });
      } else {
        throw error;
      }
    }
  }

  if (issues.length > 0) throw new EnvError(issues);
  return out as EnvValues<T>;
}
