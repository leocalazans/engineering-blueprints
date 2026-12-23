/**
 * CLI do eval:
 *   node src/cli.ts [dataset.jsonl ...] [--provider fake|openai]
 *                   [--min-score 0.8] [--report relatorio.md]
 * Default: provider fake (custo zero), datasets/example.jsonl, gate 1.0
 * para o fake (ele é determinístico: se cair, o runner regrediu).
 * Com --provider openai usa AI_BASE_URL/AI_MODEL/AI_API_KEY
 * (Ollama local ou OpenRouter BYOK) e o gate default cai para 0.6 —
 * modelo real varia; ajuste com --min-score.
 */
import { readFile, writeFile } from "node:fs/promises";
import { parseDataset } from "./dataset.ts";
import type { EvalCase } from "./dataset.ts";
import { FakeEvalProvider, OpenAICompatibleEvalProvider } from "./providers.ts";
import { assertScore, renderMarkdownReport, runEval } from "./runner.ts";

const args = process.argv.slice(2);
const files: string[] = [];
let providerKind: "fake" | "openai" = "fake";
let minScore: number | undefined;
let reportPath: string | undefined;
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i] as string;
  if (arg === "--provider")
    providerKind = args[i + 1] === "openai" ? "openai" : "fake";
  else if (arg === "--min-score") minScore = Number(args[i + 1]);
  else if (arg === "--report") reportPath = args[i + 1];
  else if (!arg.startsWith("--")) files.push(arg);
}
if (files.length === 0) files.push("datasets/example.jsonl");

const cases: EvalCase[] = [];
for (const file of files) {
  cases.push(...parseDataset(await readFile(file, "utf8")));
}
const provider =
  providerKind === "openai"
    ? OpenAICompatibleEvalProvider.fromEnv()
    : new FakeEvalProvider();
const report = await runEval(cases, provider);
const markdown = renderMarkdownReport(report);
console.log(markdown);
if (reportPath !== undefined) await writeFile(reportPath, markdown);
try {
  assertScore(report, minScore ?? (providerKind === "fake" ? 1 : 0.6));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
