/**
 * Log estruturado (NDJSON) com redação de segredos.
 *
 * Contrato: toda linha tem `level`, `time`, `service`, `version`, `msg`.
 * Nada de `console.log` espalhado, nada de segredo no log.
 *
 * @module @blueprints/kernel/logger
 */

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** Novo logger com campos fixos (ex.: `request_id`, `tenant_id`). */
  child(fields: LogFields): Logger;
}

export interface LoggerOptions {
  readonly service: string;
  readonly version: string;
  readonly level?: LogLevel;
  readonly sink?: (line: string) => void;
  readonly now?: () => Date;
}

const SENSITIVE_KEY =
  /pass(word|wd)?|secret|token|auth|api[_-]?key|private[_-]?key|access[_-]?key|credential|cookie|session|bearer/i;
const MAX_DEPTH = 4;

export function redact(fields: LogFields): LogFields {
  return redactObject(fields, 0) as LogFields;
}

function redactObject(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return "[depth]";
  if (Array.isArray(value))
    return value.map((item) => redactObject(item, depth + 1));
  if (value instanceof Error) {
    const code = (value as { code?: unknown }).code;
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
      ...(typeof code === "string" ? { code } : {}),
      ...(value.cause === undefined
        ? {}
        : { cause: redactObject(value.cause, depth + 1) }),
    };
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = SENSITIVE_KEY.test(key)
        ? "[redacted]"
        : redactObject(inner, depth + 1);
    }
    return out;
  }
  return value;
}

const SEVERITY: Readonly<Record<LogLevel, number>> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export function createLogger(options: LoggerOptions): Logger {
  const minLevel = SEVERITY[options.level ?? "info"];
  const sink =
    options.sink ?? ((line: string) => process.stdout.write(`${line}\n`));
  const now = options.now ?? (() => new Date());

  function emit(
    level: LogLevel,
    bound: LogFields,
    msg: string,
    fields?: LogFields,
  ): void {
    if (SEVERITY[level] < minLevel) return;
    // Campos do chamador primeiro: o contrato da linha (level/time/service/
    // version/msg) nunca é sobrescrito por um campo com o mesmo nome.
    const record = {
      ...redact({ ...bound, ...(fields ?? {}) }),
      level,
      time: now().toISOString(),
      service: options.service,
      version: options.version,
      msg,
    };
    sink(JSON.stringify(record));
  }

  function make(bound: LogFields): Logger {
    return {
      debug: (msg, fields) => emit("debug", bound, msg, fields),
      info: (msg, fields) => emit("info", bound, msg, fields),
      warn: (msg, fields) => emit("warn", bound, msg, fields),
      error: (msg, fields) => emit("error", bound, msg, fields),
      child: (extra) => make({ ...bound, ...extra }),
    };
  }

  return make({});
}

/** Logger silencioso, para testes. */
export function silentLogger(): Logger {
  const noop = (): void => {};
  const make = (): Logger => ({
    debug: noop,
    info: noop,
    warn: noop,
    error: noop,
    child: make,
  });
  return make();
}
