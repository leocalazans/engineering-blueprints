import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parseDataset } from "../src/dataset.ts";
import { FakeEvalProvider } from "../src/providers.ts";
import {
  assertScore,
  renderMarkdownReport,
  runEval,
  scoreAnswer,
} from "../src/runner.ts";

const execFileAsync = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("eval: dataset de exemplo existente roda verde no provider fake", async () => {
  const cases = parseDataset(
    await readFile(join(root, "datasets", "example.jsonl"), "utf8"),
  );
  assert.equal(cases.length, 5);
  const report = await runEval(cases, new FakeEvalProvider());
  assert.equal(report.passed, 5, JSON.stringify(report.results, null, 2));
  assert.equal(report.score, 1);
  assert.equal(report.cost_usd, 0);
  assert.equal(report.by_task["chat"]?.total, 3);
});

test("eval: casos de harness (tool use + guardrail) rodam no runner", async () => {
  const cases = parseDataset(
    await readFile(join(root, "datasets", "harness.jsonl"), "utf8"),
  );
  const report = await runEval(cases, new FakeEvalProvider());
  assert.equal(report.passed, 8, JSON.stringify(report.results, null, 2));
  assert.equal(report.by_task["agent"]?.score, 1);
});

test("eval: scorer reprova must_contain/must_not_contain/must_cite/fields", () => {
  const [evalCase] = parseDataset(
    '{"id":"x","task":"chat","input":"?","expected":{"must_contain":["30 dias"],"must_not_contain":["Starter"],"must_cite":["politica.md"],"fields":{"total":10}}}',
  );
  const failures = scoreAnswer(evalCase as NonNullable<typeof evalCase>, {
    text: "o plano Starter tem 7 dias",
    fields: { total: 9 },
    cost_usd: 0,
    latency_ms: 1,
  });
  assert.equal(failures.length, 4);
});

test("eval: dataset inválido e id duplicado são rejeitados", () => {
  assert.throws(
    () => parseDataset('{"id":"a","task":"chat"}'),
    (error: unknown) =>
      error instanceof Error &&
      JSON.stringify((error as { details?: unknown }).details).includes(
        "input obrigatório",
      ),
  );
  assert.throws(
    () =>
      parseDataset(
        '{"id":"a","task":"chat","input":"x","expected":{}}\n{"id":"a","task":"chat","input":"y","expected":{}}',
      ),
    (error: unknown) =>
      error instanceof Error &&
      JSON.stringify((error as { details?: unknown }).details).includes(
        "duplicado",
      ),
  );
});

test("eval: gate e relatório markdown", async () => {
  const cases = parseDataset(
    '{"id":"a","task":"chat","input":"Qual o prazo de devolução do plano Pro?","expected":{"must_contain":["30 dias"]}}',
  );
  const report = await runEval(cases, new FakeEvalProvider());
  assertScore(report, 1);
  assert.throws(
    () => assertScore({ ...report, score: 0.5, passed: 0 }, 0.8),
    /abaixo do gate/,
  );
  const markdown = renderMarkdownReport(report);
  assert.match(markdown, /Score: \*\*1\/1\*\*/);
  assert.match(markdown, /\| a \| chat \| ✅ \|/);
});

test("eval: CLI roda os dois datasets e sai 0 no gate do fake", async () => {
  const { stdout } = await execFileAsync(
    process.execPath,
    ["src/cli.ts", "datasets/example.jsonl", "datasets/harness.jsonl"],
    { cwd: root },
  );
  assert.match(stdout, /Score: \*\*13\/13\*\*/);
});
