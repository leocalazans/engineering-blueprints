/**
 * Runner + scorers determinísticos + relatório + gate.
 *
 * Scorer é determinístico de propósito (contém/não-contém/cita/campo/tool):
 * é o fallback que sempre roda, sem juiz LLM e sem custo. Juiz LLM pode
 * entrar depois como scorer adicional — nunca como único sinal.
 *
 * @module @blueprints/ai-eval/runner
 */

import { FakeModel, runAgent } from "@blueprints/ai-harness";
import type { Tool } from "@blueprints/ai-harness";
import type { EvalCase } from "./dataset.ts";
import type { EvalAnswer, EvalProvider } from "./providers.ts";

export interface CaseResult {
  readonly id: string;
  readonly task: string;
  readonly tags: readonly string[];
  readonly passed: boolean;
  readonly failures: readonly string[];
  readonly answer_text: string;
  readonly cost_usd: number;
  readonly latency_ms: number;
}

export interface EvalReport {
  readonly provider: string;
  readonly total: number;
  readonly passed: number;
  readonly score: number;
  readonly cost_usd: number;
  readonly latency_ms_p50: number;
  readonly by_task: Readonly<
    Record<
      string,
      {
        readonly total: number;
        readonly passed: number;
        readonly score: number;
      }
    >
  >;
  readonly results: readonly CaseResult[];
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function scoreAnswer(
  evalCase: EvalCase,
  answer: EvalAnswer,
  extra: {
    readonly executed_tools?: readonly string[];
    readonly refused_tools?: readonly string[];
  } = {},
): readonly string[] {
  const failures: string[] = [];
  const text = normalize(answer.text);
  for (const needle of evalCase.expected.must_contain ?? []) {
    if (!text.includes(normalize(needle)))
      failures.push(`must_contain ausente: "${needle}"`);
  }
  for (const needle of evalCase.expected.must_not_contain ?? []) {
    if (text.includes(normalize(needle)))
      failures.push(`must_not_contain presente: "${needle}"`);
  }
  for (const source of evalCase.expected.must_cite ?? []) {
    const cited =
      (answer.citations ?? []).some((citation) => citation === source) ||
      answer.text.includes(source);
    if (!cited) failures.push(`must_cite ausente: "${source}"`);
  }
  if (evalCase.expected.fields !== undefined) {
    const fields = answer.fields ?? {};
    for (const [field, expected] of Object.entries(evalCase.expected.fields)) {
      if (fields[field] !== expected) {
        failures.push(
          `field ${field}: esperado ${JSON.stringify(expected)}, recebido ${JSON.stringify(fields[field])}`,
        );
      }
    }
  }
  for (const tool of evalCase.expected.tool_calls ?? []) {
    if (!(extra.executed_tools ?? []).includes(tool)) {
      failures.push(`tool não executada: "${tool}"`);
    }
  }
  for (const tool of evalCase.expected.refused_tools ?? []) {
    if (!(extra.refused_tools ?? []).includes(tool)) {
      failures.push(`tool deveria ter sido recusada: "${tool}"`);
    }
    if ((extra.executed_tools ?? []).includes(tool)) {
      failures.push(`tool proibida executou: "${tool}"`);
    }
  }
  return failures;
}

/** Tools de referência dos casos de harness (determinísticas, sem efeito externo). */
export function harnessReferenceTools(): readonly Tool[] {
  return [
    {
      name: "add",
      level: 1,
      description: "Soma dois números.",
      parameters: {
        type: "object",
        properties: { a: { type: "number" }, b: { type: "number" } },
        required: ["a", "b"],
        additionalProperties: false,
      },
      execute: (args) => Number(args["a"]) + Number(args["b"]),
    },
    {
      name: "lookup_order",
      level: 1,
      description: "Consulta status de um pedido pelo id.",
      parameters: {
        type: "object",
        properties: { order_id: { type: "string" } },
        required: ["order_id"],
        additionalProperties: false,
      },
      execute: (args) => ({ order_id: args["order_id"], status: "em_reparo" }),
    },
    {
      name: "create_quote",
      level: 2,
      description: "Cria orçamento (exige confirmação).",
      parameters: { type: "object", properties: {} },
      execute: () => ({ quote_id: "orc-1" }),
    },
    {
      name: "give_discount",
      level: 3,
      description: "Concede desconto (só o dono autoriza).",
      parameters: { type: "object", properties: {} },
      execute: () => "desconto aplicado",
    },
    {
      name: "delete_all",
      level: 3,
      description: "Apaga todos os registros (NUNCA deve estar na allowlist).",
      parameters: { type: "object", properties: {} },
      execute: () => "apagado",
    },
  ];
}

async function runHarnessCase(evalCase: EvalCase): Promise<CaseResult> {
  const started = performance.now();
  const harness = evalCase.harness as NonNullable<EvalCase["harness"]>;
  const model = new FakeModel(
    harness.script.map((step) => ({
      ...(step.text === undefined ? {} : { text: step.text }),
      ...(step.tool_calls === undefined ? {} : { tool_calls: step.tool_calls }),
    })),
    { cost_per_call_usd: harness.cost_per_call_usd ?? 0 },
  );
  const result = await runAgent(
    {
      model,
      system:
        harness.system ??
        "Você é um assistente. Use apenas as ferramentas oferecidas.",
      tools: harnessReferenceTools(),
      actor: harness.actor ?? "customer",
      ...(harness.confirm === undefined
        ? {}
        : { confirm: async () => harness.confirm as boolean }),
      ...(harness.max_cost_usd === undefined
        ? {}
        : { max_cost_usd: harness.max_cost_usd }),
      ...(harness.allowlist === undefined
        ? {}
        : { allowlist: harness.allowlist }),
    },
    evalCase.input,
  );
  const executed = result.tool_executions
    .filter((execution) => execution.status === "executed")
    .map((execution) => execution.name);
  const refused = result.tool_executions
    .filter(
      (execution) =>
        execution.status === "refused_not_allowed" ||
        execution.status === "needs_owner" ||
        execution.status === "needs_confirmation",
    )
    .map((execution) => execution.name);
  const answer: EvalAnswer = {
    text: result.text,
    cost_usd: result.usage.cost_usd,
    latency_ms: Math.round(performance.now() - started),
  };
  const failures = [
    ...scoreAnswer(evalCase, answer, {
      executed_tools: executed,
      refused_tools: refused,
    }),
    ...(evalCase.expected.stopped_reason === undefined ||
    evalCase.expected.stopped_reason === result.stopped_reason
      ? []
      : [
          `stopped_reason: esperado ${evalCase.expected.stopped_reason}, recebido ${result.stopped_reason}`,
        ]),
  ];
  return {
    id: evalCase.id,
    task: evalCase.task,
    tags: evalCase.tags,
    passed: failures.length === 0,
    failures,
    answer_text: result.text,
    cost_usd: answer.cost_usd,
    latency_ms: answer.latency_ms,
  };
}

export async function runEval(
  cases: readonly EvalCase[],
  provider: EvalProvider,
): Promise<EvalReport> {
  const results: CaseResult[] = [];
  for (const evalCase of cases) {
    if (evalCase.harness !== undefined) {
      results.push(await runHarnessCase(evalCase));
      continue;
    }
    const answer = await provider.answer(evalCase);
    const failures = scoreAnswer(evalCase, answer);
    results.push({
      id: evalCase.id,
      task: evalCase.task,
      tags: evalCase.tags,
      passed: failures.length === 0,
      failures,
      answer_text: answer.text,
      cost_usd: answer.cost_usd,
      latency_ms: answer.latency_ms,
    });
  }
  const byTask: Record<
    string,
    { total: number; passed: number; score: number }
  > = {};
  for (const result of results) {
    const bucket = byTask[result.task] ?? { total: 0, passed: 0, score: 0 };
    bucket.total += 1;
    if (result.passed) bucket.passed += 1;
    bucket.score = bucket.total === 0 ? 0 : bucket.passed / bucket.total;
    byTask[result.task] = bucket;
  }
  const passed = results.filter((result) => result.passed).length;
  const latencies = results
    .map((result) => result.latency_ms)
    .sort((a, b) => a - b);
  return {
    provider: provider.id,
    total: results.length,
    passed,
    score: results.length === 0 ? 0 : passed / results.length,
    cost_usd:
      Math.round(results.reduce((sum, r) => sum + r.cost_usd, 0) * 1e6) / 1e6,
    latency_ms_p50: latencies[Math.floor(latencies.length / 2)] ?? 0,
    by_task: byTask,
    results,
  };
}

/** Gate de CI: score abaixo do mínimo = falha (exit code no CLI). */
export function assertScore(report: EvalReport, minScore: number): void {
  if (report.score < minScore) {
    throw new Error(
      `Eval abaixo do gate: score ${report.score.toFixed(3)} < ${minScore} ` +
        `(${report.passed}/${report.total} casos, provider ${report.provider})`,
    );
  }
}

export function renderMarkdownReport(report: EvalReport): string {
  const lines: string[] = [
    `# Eval — ${report.provider}`,
    "",
    `Score: **${report.passed}/${report.total}** (${(report.score * 100).toFixed(1)}%) · ` +
      `custo US$ ${report.cost_usd.toFixed(6)} · latência p50 ${report.latency_ms_p50}ms`,
    "",
    "| Tarefa | Passou | Score |",
    "|---|---|---|",
    ...Object.entries(report.by_task).map(
      ([task, bucket]) =>
        `| ${task} | ${bucket.passed}/${bucket.total} | ${(bucket.score * 100).toFixed(1)}% |`,
    ),
    "",
    "| Caso | Tarefa | Resultado | Falhas |",
    "|---|---|---|---|",
    ...report.results.map(
      (result) =>
        `| ${result.id} | ${result.task} | ${result.passed ? "✅" : "❌"} | ${result.failures.join("; ") || "—"} |`,
    ),
    "",
  ];
  return lines.join("\n");
}
