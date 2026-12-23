/**
 * Pipeline de dataset para fine-tuning — a parte que roda em qualquer
 * máquina, sem GPU: validar, limpar, barrar PII, deduplicar, dividir
 * treino/validação por origem e versionar por hash.
 *
 * Formato de entrada (JSONL, um exemplo por linha):
 *   {"messages":[{"role":"system","content":"..."},
 *                {"role":"user","content":"..."},
 *                {"role":"assistant","content":"..."}],
 *    "source":"atendimento-2026-11"}
 * `source` (origem) é o que permite split sem vazamento: exemplos da
 * mesma origem nunca caem dos dois lados.
 *
 * O treino em si NÃO roda aqui — receita honesta em docs/qlora.md.
 *
 * @module @blueprints/ai-fine-tuning-lab/dataset
 */

import { createHash } from "node:crypto";

export interface ChatExampleMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface ChatExample {
  readonly messages: readonly ChatExampleMessage[];
  readonly source: string;
}

export interface DatasetIssue {
  readonly line: number;
  readonly issue: string;
}

export interface PrepareOptions {
  /** Fração alvo de validação (0–0.5). Default 0.1. */
  readonly validation_ratio?: number;
  /** Seed do split — mesmo dataset + mesma seed = mesmo split. */
  readonly seed?: string;
  /** `reject` (default) descarta exemplo com PII; `flag` mantém e reporta. */
  readonly pii_policy?: "reject" | "flag";
  readonly max_chars_per_example?: number;
}

export interface PrepareReport {
  readonly input_lines: number;
  readonly accepted: number;
  readonly rejected_invalid: number;
  readonly rejected_pii: number;
  readonly duplicates_removed: number;
  readonly train: number;
  readonly validation: number;
  readonly sources: readonly string[];
  readonly split_by: "source" | "example-fallback";
  readonly pii_findings: readonly {
    readonly line: number;
    readonly kind: string;
  }[];
  readonly issues: readonly DatasetIssue[];
  /** sha256 do dataset limpo completo — a versão do dataset. */
  readonly dataset_hash: string;
}

export interface PreparedDataset {
  readonly train: readonly ChatExample[];
  readonly validation: readonly ChatExample[];
  readonly report: PrepareReport;
}

const PII_PATTERNS: readonly {
  readonly kind: string;
  readonly pattern: RegExp;
}[] = [
  { kind: "email", pattern: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i },
  { kind: "cpf", pattern: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/ },
  { kind: "cnpj", pattern: /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/ },
  {
    kind: "telefone-br",
    pattern: /(?:\+55\s?)?\(?\d{2}\)?\s?9\d{4}[- ]\d{4}\b/,
  },
  { kind: "cartao", pattern: /\b(?:\d[ -]?){13,16}\b/ },
  {
    kind: "api-key",
    pattern:
      /\b(?:sk-[a-z0-9_-]{16,}|sk-or-[a-z0-9_-]{16,}|ghp_[a-z0-9]{20,})\b/i,
  },
];

export function findPii(text: string): readonly string[] {
  return PII_PATTERNS.filter(({ pattern }) => pattern.test(text)).map(
    ({ kind }) => kind,
  );
}

function cleanContent(content: string): string {
  return content
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseExample(
  raw: unknown,
  line: number,
  maxChars: number,
): {
  readonly example?: ChatExample;
  readonly issues: readonly DatasetIssue[];
} {
  const issues: DatasetIssue[] = [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { issues: [{ line, issue: "linha não é um objeto JSON" }] };
  }
  const record = raw as Record<string, unknown>;
  const messagesRaw = record["messages"];
  if (!Array.isArray(messagesRaw) || messagesRaw.length < 2) {
    return {
      issues: [
        { line, issue: "messages deve ter pelo menos user + assistant" },
      ],
    };
  }
  const messages: ChatExampleMessage[] = [];
  for (const entry of messagesRaw) {
    if (typeof entry !== "object" || entry === null) {
      issues.push({ line, issue: "mensagem não é objeto" });
      continue;
    }
    const message = entry as Record<string, unknown>;
    const role = message["role"];
    const content = message["content"];
    if (role !== "system" && role !== "user" && role !== "assistant") {
      issues.push({ line, issue: `role inválido: ${String(role)}` });
      continue;
    }
    if (typeof content !== "string" || content.trim().length === 0) {
      issues.push({ line, issue: `content vazio em mensagem ${role}` });
      continue;
    }
    messages.push({ role, content: cleanContent(content) });
  }
  if (issues.length > 0) return { issues };
  if (!messages.some((m) => m.role === "user")) {
    return { issues: [{ line, issue: "sem mensagem de usuário" }] };
  }
  if (messages.at(-1)?.role !== "assistant") {
    return {
      issues: [
        {
          line,
          issue: "última mensagem deve ser do assistant (é o alvo do treino)",
        },
      ],
    };
  }
  if (messages.filter((m) => m.role === "system").length > 1) {
    return { issues: [{ line, issue: "mais de uma mensagem system" }] };
  }
  const totalChars = messages.reduce((sum, m) => sum + m.content.length, 0);
  if (totalChars > maxChars) {
    return {
      issues: [
        {
          line,
          issue: `exemplo com ${totalChars} chars acima do teto ${maxChars}`,
        },
      ],
    };
  }
  const source =
    typeof record["source"] === "string" && record["source"].trim().length > 0
      ? record["source"].trim()
      : "sem-origem";
  return { example: { messages, source }, issues: [] };
}

function exampleKey(example: ChatExample): string {
  return createHash("sha256")
    .update(
      example.messages
        .map((m) => `${m.role}:${m.content.toLowerCase()}`)
        .join("\n"),
    )
    .digest("hex");
}

function hashBucket(seed: string, value: string): number {
  const digest = createHash("sha256").update(`${seed}:${value}`).digest();
  return (digest.readUInt32BE(0) % 10_000) / 10_000;
}

/**
 * Prepara o dataset a partir do texto JSONL. Determinístico: mesma entrada
 * e mesmas opções produzem o mesmo split e o mesmo hash.
 */
export function prepareDataset(
  jsonl: string,
  options: PrepareOptions = {},
): PreparedDataset {
  const validationRatio = options.validation_ratio ?? 0.1;
  if (validationRatio <= 0 || validationRatio > 0.5) {
    throw new Error("validation_ratio deve estar entre 0 (exclusivo) e 0.5");
  }
  const seed = options.seed ?? "blueprints-v1";
  const piiPolicy = options.pii_policy ?? "reject";
  const maxChars = options.max_chars_per_example ?? 16_000;

  const lines = jsonl.split("\n").filter((line) => line.trim().length > 0);
  const issues: DatasetIssue[] = [];
  const piiFindings: { line: number; kind: string }[] = [];
  const accepted: ChatExample[] = [];
  let rejectedInvalid = 0;
  let rejectedPii = 0;

  lines.forEach((line, index) => {
    const lineNumber = index + 1;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      rejectedInvalid += 1;
      issues.push({ line: lineNumber, issue: "JSON inválido" });
      return;
    }
    const { example, issues: exampleIssues } = parseExample(
      parsed,
      lineNumber,
      maxChars,
    );
    if (example === undefined) {
      rejectedInvalid += 1;
      issues.push(...exampleIssues);
      return;
    }
    const kinds = new Set<string>();
    for (const message of example.messages) {
      for (const kind of findPii(message.content)) kinds.add(kind);
    }
    for (const kind of kinds) piiFindings.push({ line: lineNumber, kind });
    if (kinds.size > 0 && piiPolicy === "reject") {
      rejectedPii += 1;
      issues.push({
        line: lineNumber,
        issue: `PII detectada (${[...kinds].join(", ")}) — exemplo descartado`,
      });
      return;
    }
    accepted.push(example);
  });

  // Dedup exato sobre conteúdo normalizado: duplicado ensina memorização.
  const seen = new Set<string>();
  const deduped: ChatExample[] = [];
  let duplicates = 0;
  for (const example of accepted) {
    const key = exampleKey(example);
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    deduped.push(example);
  }

  // Split por origem: a origem inteira vai para um lado só. Com uma origem
  // só, cai para split por exemplo — e o relatório declara o vazamento.
  const sources = [...new Set(deduped.map((example) => example.source))].sort();
  const splitBy: PrepareReport["split_by"] =
    sources.length > 1 ? "source" : "example-fallback";
  const train: ChatExample[] = [];
  const validation: ChatExample[] = [];
  for (const example of deduped) {
    const bucket =
      splitBy === "source"
        ? hashBucket(seed, example.source)
        : hashBucket(seed, exampleKey(example));
    (bucket < validationRatio ? validation : train).push(example);
  }
  // Garantia mínima: com exemplos suficientes, nenhum lado fica vazio.
  if (deduped.length >= 10 && validation.length === 0) {
    validation.push(train.pop() as ChatExample);
  }
  if (deduped.length >= 10 && train.length === 0) {
    train.push(validation.pop() as ChatExample);
  }

  const datasetHash = createHash("sha256")
    .update(
      deduped
        .map((example) => exampleKey(example))
        .sort()
        .join("\n"),
    )
    .digest("hex");

  return {
    train,
    validation,
    report: {
      input_lines: lines.length,
      accepted: deduped.length,
      rejected_invalid: rejectedInvalid,
      rejected_pii: rejectedPii,
      duplicates_removed: duplicates,
      train: train.length,
      validation: validation.length,
      sources,
      split_by: splitBy,
      pii_findings: piiFindings,
      issues,
      dataset_hash: datasetHash,
    },
  };
}

/** Serializa exemplos no formato que os trainers consomem (messages JSONL). */
export function toJsonl(examples: readonly ChatExample[]): string {
  return examples
    .map((example) =>
      JSON.stringify({ messages: example.messages, source: example.source }),
    )
    .join("\n")
    .concat(examples.length > 0 ? "\n" : "");
}
