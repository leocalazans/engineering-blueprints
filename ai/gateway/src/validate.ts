/**
 * Validação da requisição de chat.
 *
 * A borda valida tudo e devolve **todos** os problemas de uma vez (não para no primeiro).
 * O cliente recebe `validation_failed` com `details[]` — o mesmo formato em todo o ecossistema.
 *
 * @module @blueprints/ai-gateway/validate
 */

import type {
  CanonicalMessage,
  Channel,
  ChatRequest,
  ContentPart,
  ResponseFormat,
  Role,
  ToolDefinition,
} from "@blueprints/ai-sdk/types";
import { CHANNELS, ROLES } from "@blueprints/ai-sdk/types";
import type { ErrorDetail } from "@blueprints/kernel/errors";
import { validationFailed } from "@blueprints/kernel/errors";

export interface ParsedChatRequest extends ChatRequest {
  readonly stream: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRole(value: unknown): value is Role {
  return (
    typeof value === "string" && (ROLES as readonly string[]).includes(value)
  );
}

function parsePart(
  raw: unknown,
  index: number,
  issues: ErrorDetail[],
): ContentPart | undefined {
  if (!isRecord(raw)) {
    issues.push({
      field: `messages[${index}].content`,
      issue: "parte deve ser objeto",
    });
    return undefined;
  }

  const type = raw["type"];
  switch (type) {
    case "text": {
      const text = raw["text"];
      if (typeof text !== "string") {
        issues.push({
          field: `messages[${index}].content`,
          issue: "text deve ser string",
        });
        return undefined;
      }
      return { type: "text", text };
    }
    case "image":
    case "audio":
    case "file": {
      const url = raw["url"];
      const mimeType = raw["mime_type"];
      if (typeof url !== "string" || url.length === 0) {
        issues.push({
          field: `messages[${index}].content`,
          issue: `${type} exige url`,
        });
        return undefined;
      }
      if (type === "image") {
        const alt = raw["alt"];
        return {
          type: "image",
          url,
          ...(typeof mimeType === "string" ? { mime_type: mimeType } : {}),
          ...(typeof alt === "string" ? { alt } : {}),
        };
      }
      if (type === "audio") {
        const transcript = raw["transcript"];
        const durationS = raw["duration_s"];
        return {
          type: "audio",
          url,
          ...(typeof mimeType === "string" ? { mime_type: mimeType } : {}),
          ...(typeof durationS === "number" &&
          Number.isFinite(durationS) &&
          durationS >= 0
            ? { duration_s: durationS }
            : {}),
          ...(typeof transcript === "string" ? { transcript } : {}),
        };
      }
      const filename = raw["filename"];
      return {
        type: "file",
        url,
        ...(typeof filename === "string" ? { filename } : {}),
        ...(typeof mimeType === "string" ? { mime_type: mimeType } : {}),
      };
    }
    case "tool_call": {
      const { id, name, arguments: args } = raw;
      if (
        typeof id !== "string" ||
        typeof name !== "string" ||
        !isRecord(args)
      ) {
        issues.push({
          field: `messages[${index}].content`,
          issue: "tool_call exige id, name e arguments",
        });
        return undefined;
      }
      return { type: "tool_call", id, name, arguments: args };
    }
    case "tool_result": {
      const { tool_call_id: callId, content, is_error: isError } = raw;
      if (typeof callId !== "string" || typeof content !== "string") {
        issues.push({
          field: `messages[${index}].content`,
          issue: "tool_result exige tool_call_id e content",
        });
        return undefined;
      }
      return {
        type: "tool_result",
        tool_call_id: callId,
        content,
        ...(typeof isError === "boolean" ? { is_error: isError } : {}),
      };
    }
    default:
      issues.push({
        field: `messages[${index}].content`,
        issue: `tipo de parte desconhecido: ${String(type)}`,
      });
      return undefined;
  }
}

function parseMessages(
  raw: unknown,
  issues: ErrorDetail[],
): readonly CanonicalMessage[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    issues.push({ field: "messages", issue: "array não vazio é obrigatório" });
    return [];
  }

  const out: CanonicalMessage[] = [];
  raw.forEach((item, index) => {
    if (!isRecord(item)) {
      issues.push({ field: `messages[${index}]`, issue: "deve ser objeto" });
      return;
    }
    if (!isRole(item["role"])) {
      issues.push({
        field: `messages[${index}].role`,
        issue: `deve ser um de: ${ROLES.join(", ")}`,
      });
      return;
    }
    const content = item["content"];
    if (!Array.isArray(content) || content.length === 0) {
      issues.push({
        field: `messages[${index}].content`,
        issue: "array não vazio é obrigatório",
      });
      return;
    }
    const parts: ContentPart[] = [];
    for (const part of content) {
      const parsed = parsePart(part, index, issues);
      if (parsed !== undefined) parts.push(parsed);
    }
    if (parts.length === 0) return;

    // Rastreio multicanal da mensagem canônica: preserva, não descarta em silêncio.
    const channel = item["channel"];
    if (
      channel !== undefined &&
      !(CHANNELS as readonly string[]).includes(channel as string)
    ) {
      issues.push({
        field: `messages[${index}].channel`,
        issue: `deve ser um de: ${CHANNELS.join(", ")}`,
      });
      return;
    }
    const channelUserId = item["channel_user_id"];
    const createdAt = item["created_at"];
    out.push({
      role: item["role"],
      content: parts,
      ...(channel === undefined ? {} : { channel: channel as Channel }),
      ...(typeof channelUserId === "string"
        ? { channel_user_id: channelUserId }
        : {}),
      ...(typeof createdAt === "string" ? { created_at: createdAt } : {}),
    });
  });

  return out;
}

function parseTools(
  raw: unknown,
  issues: ErrorDetail[],
): readonly ToolDefinition[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    issues.push({ field: "tools", issue: "deve ser array" });
    return undefined;
  }
  const out: ToolDefinition[] = [];
  raw.forEach((item, index) => {
    if (!isRecord(item)) {
      issues.push({ field: `tools[${index}]`, issue: "deve ser objeto" });
      return;
    }
    const { name, description, parameters } = item;
    if (
      typeof name !== "string" ||
      typeof description !== "string" ||
      !isRecord(parameters)
    ) {
      issues.push({
        field: `tools[${index}]`,
        issue: "exige name, description e parameters (objeto)",
      });
      return;
    }
    out.push({ name, description, parameters });
  });
  return out;
}

function parseResponseFormat(
  raw: unknown,
  issues: ErrorDetail[],
): ResponseFormat | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    issues.push({ field: "response_format", issue: "deve ser objeto" });
    return undefined;
  }
  const type = raw["type"];
  if (type !== "text" && type !== "json_object" && type !== "json_schema") {
    issues.push({
      field: "response_format.type",
      issue: "text | json_object | json_schema",
    });
    return undefined;
  }
  const schema = raw["schema"];
  const name = raw["name"];
  if (type === "json_schema") {
    if (!isRecord(schema)) {
      issues.push({
        field: "response_format.schema",
        issue: "obrigatório para json_schema (objeto)",
      });
    }
    if (typeof name !== "string" || name.length === 0) {
      issues.push({
        field: "response_format.name",
        issue: "obrigatório para json_schema",
      });
    }
  }
  return {
    type,
    ...(isRecord(schema) ? { schema } : {}),
    ...(typeof name === "string" ? { name } : {}),
  };
}

export function parseChatRequest(input: unknown): ParsedChatRequest {
  if (!isRecord(input)) {
    throw validationFailed([
      { field: "body", issue: "corpo deve ser um objeto JSON" },
    ]);
  }

  const issues: ErrorDetail[] = [];

  const model = input["model"];
  if (typeof model !== "string" || model.trim().length === 0) {
    issues.push({
      field: "model",
      issue: 'obrigatório ("auto" ou "provider:model")',
    });
  }

  const messages = parseMessages(input["messages"], issues);
  const tools = parseTools(input["tools"], issues);
  const responseFormat = parseResponseFormat(input["response_format"], issues);

  const task = input["task"];
  if (task !== undefined && (typeof task !== "string" || task.length === 0)) {
    issues.push({ field: "task", issue: "deve ser string não vazia" });
  }

  const stream = input["stream"];
  if (stream !== undefined && typeof stream !== "boolean") {
    issues.push({ field: "stream", issue: "deve ser booleano" });
  }

  const budget = input["budget"];
  let maxCost: number | undefined;
  let timeout: number | undefined;
  if (budget !== undefined) {
    if (!isRecord(budget)) {
      issues.push({ field: "budget", issue: "deve ser objeto" });
    } else {
      const maxCostUsd = budget["max_cost_usd"];
      if (maxCostUsd !== undefined) {
        if (
          typeof maxCostUsd !== "number" ||
          !Number.isFinite(maxCostUsd) ||
          maxCostUsd < 0
        ) {
          issues.push({ field: "budget.max_cost_usd", issue: "número >= 0" });
        } else {
          maxCost = maxCostUsd;
        }
      }
      const timeoutMs = budget["timeout_ms"];
      if (timeoutMs !== undefined) {
        if (
          typeof timeoutMs !== "number" ||
          !Number.isInteger(timeoutMs) ||
          timeoutMs < 100
        ) {
          issues.push({ field: "budget.timeout_ms", issue: "inteiro >= 100" });
        } else {
          timeout = timeoutMs;
        }
      }
    }
  }

  const temperature = input["temperature"];
  if (
    temperature !== undefined &&
    (typeof temperature !== "number" ||
      !Number.isFinite(temperature) ||
      temperature < 0 ||
      temperature > 2)
  ) {
    issues.push({ field: "temperature", issue: "número entre 0 e 2" });
  }

  const maxTokens = input["max_tokens"];
  if (
    maxTokens !== undefined &&
    (typeof maxTokens !== "number" ||
      !Number.isInteger(maxTokens) ||
      maxTokens < 1)
  ) {
    issues.push({ field: "max_tokens", issue: "inteiro >= 1" });
  }

  const requestId = input["request_id"];
  if (
    requestId !== undefined &&
    (typeof requestId !== "string" ||
      requestId.length === 0 ||
      requestId.length > 128)
  ) {
    issues.push({ field: "request_id", issue: "string de 1 a 128 caracteres" });
  }

  const metadata = input["metadata"];
  if (
    metadata !== undefined &&
    (!isRecord(metadata) ||
      !Object.values(metadata).every((v) => typeof v === "string"))
  ) {
    issues.push({ field: "metadata", issue: "objeto de strings" });
  }

  if (issues.length > 0) throw validationFailed(issues);

  return {
    model: model as string,
    messages,
    stream: stream === true,
    ...(task === undefined ? {} : { task: task as string }),
    ...(tools === undefined ? {} : { tools }),
    ...(responseFormat === undefined
      ? {}
      : { response_format: responseFormat }),
    ...(typeof temperature === "number" ? { temperature } : {}),
    ...(typeof maxTokens === "number" ? { max_tokens: maxTokens } : {}),
    ...(typeof requestId === "string" ? { request_id: requestId } : {}),
    ...(isRecord(metadata)
      ? { metadata: metadata as Record<string, string> }
      : {}),
    ...(maxCost === undefined && timeout === undefined
      ? {}
      : {
          budget: {
            ...(maxCost === undefined ? {} : { max_cost_usd: maxCost }),
            ...(timeout === undefined ? {} : { timeout_ms: timeout }),
          },
        }),
  };
}

// ── Embeddings ───────────────────────────────────────────────────────────────

export interface ParsedEmbeddingRequest {
  readonly model: string;
  readonly input: readonly string[];
  readonly task?: string;
  readonly dimensions?: number;
  readonly request_id?: string;
  readonly budget?: {
    readonly max_cost_usd?: number;
    readonly timeout_ms?: number;
  };
  readonly metadata?: Readonly<Record<string, string>>;
}

export const MAX_EMBEDDING_INPUTS = 128;
export const MAX_EMBEDDING_INPUT_CHARS = 32_000;

export function parseEmbeddingRequest(input: unknown): ParsedEmbeddingRequest {
  if (!isRecord(input)) {
    throw validationFailed([
      { field: "body", issue: "corpo deve ser um objeto JSON" },
    ]);
  }

  const issues: ErrorDetail[] = [];

  const model = input["model"];
  if (typeof model !== "string" || model.trim().length === 0) {
    issues.push({
      field: "model",
      issue: 'obrigatório ("auto" ou "provider:model")',
    });
  }

  const rawInput = input["input"];
  const inputs: string[] =
    typeof rawInput === "string"
      ? [rawInput]
      : Array.isArray(rawInput)
        ? (rawInput as string[])
        : [];
  if (
    inputs.length === 0 ||
    inputs.length > MAX_EMBEDDING_INPUTS ||
    !inputs.every(
      (text) =>
        typeof text === "string" &&
        text.length > 0 &&
        text.length <= MAX_EMBEDDING_INPUT_CHARS,
    )
  ) {
    issues.push({
      field: "input",
      issue: `string ou array de 1 a ${MAX_EMBEDDING_INPUTS} strings não vazias (máx. ${MAX_EMBEDDING_INPUT_CHARS} caracteres cada)`,
    });
  }

  const task = input["task"];
  if (task !== undefined && (typeof task !== "string" || task.length === 0)) {
    issues.push({ field: "task", issue: "deve ser string não vazia" });
  }

  const dimensions = input["dimensions"];
  if (
    dimensions !== undefined &&
    (typeof dimensions !== "number" ||
      !Number.isInteger(dimensions) ||
      dimensions < 1 ||
      dimensions > 8192)
  ) {
    issues.push({ field: "dimensions", issue: "inteiro entre 1 e 8192" });
  }

  const requestId = input["request_id"];
  if (
    requestId !== undefined &&
    (typeof requestId !== "string" ||
      requestId.length === 0 ||
      requestId.length > 128)
  ) {
    issues.push({ field: "request_id", issue: "string de 1 a 128 caracteres" });
  }

  const budget = input["budget"];
  let maxCost: number | undefined;
  let timeout: number | undefined;
  if (budget !== undefined) {
    if (!isRecord(budget)) {
      issues.push({ field: "budget", issue: "deve ser objeto" });
    } else {
      const maxCostUsd = budget["max_cost_usd"];
      if (maxCostUsd !== undefined) {
        if (
          typeof maxCostUsd !== "number" ||
          !Number.isFinite(maxCostUsd) ||
          maxCostUsd < 0
        ) {
          issues.push({ field: "budget.max_cost_usd", issue: "número >= 0" });
        } else {
          maxCost = maxCostUsd;
        }
      }
      const timeoutMs = budget["timeout_ms"];
      if (timeoutMs !== undefined) {
        if (
          typeof timeoutMs !== "number" ||
          !Number.isInteger(timeoutMs) ||
          timeoutMs < 100
        ) {
          issues.push({ field: "budget.timeout_ms", issue: "inteiro >= 100" });
        } else {
          timeout = timeoutMs;
        }
      }
    }
  }

  const metadata = input["metadata"];
  if (
    metadata !== undefined &&
    (!isRecord(metadata) ||
      !Object.values(metadata).every((v) => typeof v === "string"))
  ) {
    issues.push({ field: "metadata", issue: "objeto de strings" });
  }

  if (issues.length > 0) throw validationFailed(issues);

  return {
    model: model as string,
    input: inputs,
    ...(task === undefined ? {} : { task: task as string }),
    ...(typeof dimensions === "number" ? { dimensions } : {}),
    ...(typeof requestId === "string" ? { request_id: requestId } : {}),
    ...(isRecord(metadata)
      ? { metadata: metadata as Record<string, string> }
      : {}),
    ...(maxCost === undefined && timeout === undefined
      ? {}
      : {
          budget: {
            ...(maxCost === undefined ? {} : { max_cost_usd: maxCost }),
            ...(timeout === undefined ? {} : { timeout_ms: timeout }),
          },
        }),
  };
}
