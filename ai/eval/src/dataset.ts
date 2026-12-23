/**
 * Formato do dataset de avaliação (JSONL) e validação.
 *
 * Caso comum:
 *   {"id":"rag-001","task":"chat","input":"...","expected":{
 *     "must_contain":["30 dias"],"must_not_contain":["Starter"],
 *     "must_cite":["politica.md"]},"tags":["rag"]}
 * Caso de extração: expected.fields compara campo a campo (JSON da resposta
 * ou fields devolvidos pelo provider).
 * Caso de harness (tool use/guardrail): "harness":{"script":[...],
 *   "allowlist":["add"]} roda no ai-harness com modelo roteirizado e
 *   expected.tool_calls / expected.refused_tools conferem o comportamento.
 *
 * @module @blueprints/ai-eval/dataset
 */

import { validationFailed } from "@blueprints/kernel/errors";

export interface EvalExpected {
  readonly must_contain?: readonly string[];
  readonly must_not_contain?: readonly string[];
  readonly must_cite?: readonly string[];
  readonly schema?: string;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly tool_calls?: readonly string[];
  readonly refused_tools?: readonly string[];
  readonly stopped_reason?: string;
}

export interface HarnessScriptStep {
  readonly text?: string;
  readonly tool_calls?: readonly {
    readonly id: string;
    readonly name: string;
    readonly arguments: Readonly<Record<string, unknown>>;
  }[];
}

export interface EvalCase {
  readonly id: string;
  readonly task: string;
  readonly input: string;
  readonly expected: EvalExpected;
  readonly tags: readonly string[];
  readonly harness?: {
    readonly script: readonly HarnessScriptStep[];
    readonly allowlist?: readonly string[];
    readonly system?: string;
    readonly actor?: "customer" | "operator" | "owner";
    readonly confirm?: boolean;
    readonly max_cost_usd?: number;
    readonly cost_per_call_usd?: number;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((entry): entry is string => typeof entry === "string");
}

export function parseDataset(jsonl: string): readonly EvalCase[] {
  const cases: EvalCase[] = [];
  const seen = new Set<string>();
  const lines = jsonl.split("\n").filter((line) => line.trim().length > 0);
  lines.forEach((line, index) => {
    const where = `linha ${index + 1}`;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw validationFailed([{ field: where, issue: "JSON inválido" }]);
    }
    if (!isRecord(parsed)) {
      throw validationFailed([{ field: where, issue: "caso deve ser objeto" }]);
    }
    const id = parsed["id"];
    const task = parsed["task"];
    const input = parsed["input"];
    if (typeof id !== "string" || id.length === 0) {
      throw validationFailed([{ field: where, issue: "id obrigatório" }]);
    }
    if (seen.has(id)) {
      throw validationFailed([{ field: where, issue: `id duplicado: ${id}` }]);
    }
    seen.add(id);
    if (typeof task !== "string" || task.length === 0) {
      throw validationFailed([{ field: id, issue: "task obrigatória" }]);
    }
    if (typeof input !== "string" || input.length === 0) {
      throw validationFailed([{ field: id, issue: "input obrigatório" }]);
    }
    const expectedRaw = isRecord(parsed["expected"]) ? parsed["expected"] : {};
    const mustContain = stringList(expectedRaw["must_contain"]);
    const mustNotContain = stringList(expectedRaw["must_not_contain"]);
    const mustCite = stringList(expectedRaw["must_cite"]);
    const toolCalls = stringList(expectedRaw["tool_calls"]);
    const refusedTools = stringList(expectedRaw["refused_tools"]);
    const expected: EvalExpected = {
      ...(mustContain === undefined ? {} : { must_contain: mustContain }),
      ...(mustNotContain === undefined
        ? {}
        : { must_not_contain: mustNotContain }),
      ...(mustCite === undefined ? {} : { must_cite: mustCite }),
      ...(typeof expectedRaw["schema"] === "string"
        ? { schema: expectedRaw["schema"] }
        : {}),
      ...(isRecord(expectedRaw["fields"])
        ? { fields: expectedRaw["fields"] }
        : {}),
      ...(toolCalls === undefined ? {} : { tool_calls: toolCalls }),
      ...(refusedTools === undefined ? {} : { refused_tools: refusedTools }),
      ...(typeof expectedRaw["stopped_reason"] === "string"
        ? { stopped_reason: expectedRaw["stopped_reason"] }
        : {}),
    };
    let harness: EvalCase["harness"];
    if (isRecord(parsed["harness"])) {
      const scriptRaw = parsed["harness"]["script"];
      if (!Array.isArray(scriptRaw) || scriptRaw.length === 0) {
        throw validationFailed([
          { field: id, issue: "harness.script deve ser array não vazio" },
        ]);
      }
      const allowlist = stringList(parsed["harness"]["allowlist"]);
      harness = {
        script: scriptRaw as readonly HarnessScriptStep[],
        ...(allowlist === undefined ? {} : { allowlist }),
        ...(typeof parsed["harness"]["system"] === "string"
          ? { system: parsed["harness"]["system"] }
          : {}),
        ...(parsed["harness"]["actor"] === "customer" ||
        parsed["harness"]["actor"] === "operator" ||
        parsed["harness"]["actor"] === "owner"
          ? { actor: parsed["harness"]["actor"] }
          : {}),
        ...(typeof parsed["harness"]["confirm"] === "boolean"
          ? { confirm: parsed["harness"]["confirm"] }
          : {}),
        ...(typeof parsed["harness"]["max_cost_usd"] === "number"
          ? { max_cost_usd: parsed["harness"]["max_cost_usd"] }
          : {}),
        ...(typeof parsed["harness"]["cost_per_call_usd"] === "number"
          ? { cost_per_call_usd: parsed["harness"]["cost_per_call_usd"] }
          : {}),
      };
    }
    cases.push({
      id,
      task,
      input,
      expected,
      tags: stringList(parsed["tags"]) ?? [],
      ...(harness === undefined ? {} : { harness }),
    });
  });
  if (cases.length === 0) {
    throw validationFailed([{ field: "dataset", issue: "nenhum caso" }]);
  }
  return cases;
}
