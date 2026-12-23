import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { findPii, prepareDataset, toJsonl } from "../src/dataset.ts";

const execFileAsync = promisify(execFile);

function example(user: string, assistant: string, source: string): string {
  return JSON.stringify({
    messages: [
      { role: "user", content: user },
      { role: "assistant", content: assistant },
    ],
    source,
  });
}

test("dataset: valida formato e reporta linha do problema", () => {
  const jsonl = [
    example("oi", "olá", "a"),
    '{"messages":[{"role":"user","content":"sem resposta"}]}',
    "não é json",
    JSON.stringify({
      messages: [
        { role: "user", content: "x" },
        { role: "user", content: "y" },
      ],
    }),
  ].join("\n");
  const { report } = prepareDataset(jsonl);
  assert.equal(report.input_lines, 4);
  assert.equal(report.rejected_invalid, 3);
  assert.ok(report.issues.some((issue) => issue.line === 3));
  assert.ok(report.issues.some((issue) => /última mensagem/.test(issue.issue)));
});

test("dataset: PII é detectada e exemplo descartado por padrão", () => {
  assert.deepEqual(findPii("meu email é joao@exemplo.com"), ["email"]);
  assert.ok(findPii("cpf 123.456.789-09").includes("cpf"));
  assert.ok(findPii("chave sk-abcdefghijklmnopqrstuvwxyz").includes("api-key"));
  const jsonl = [
    example("meu email é joao@exemplo.com, me chama", "chamo sim", "a"),
    example("qual o horário?", "das 8h às 18h", "a"),
  ].join("\n");
  const rejected = prepareDataset(jsonl);
  assert.equal(rejected.report.rejected_pii, 1);
  assert.equal(rejected.report.accepted, 1);
  const flagged = prepareDataset(jsonl, { pii_policy: "flag" });
  assert.equal(flagged.report.accepted, 2);
  assert.equal(flagged.report.pii_findings[0]?.kind, "email");
});

test("dataset: dedup exato e hash estável", () => {
  const line = example("quanto custa a revisão?", "depende do modelo", "a");
  const { report } = prepareDataset(
    [line, line, example("outra", "resposta", "b")].join("\n"),
  );
  assert.equal(report.duplicates_removed, 1);
  assert.equal(report.accepted, 2);
  const again = prepareDataset(
    [line, example("outra", "resposta", "b")].join("\n"),
  );
  assert.equal(report.dataset_hash, again.report.dataset_hash);
});

test("dataset: split por origem não vaza origem entre treino e validação", () => {
  const lines: string[] = [];
  for (const source of [
    "origem-1",
    "origem-2",
    "origem-3",
    "origem-4",
    "origem-5",
    "origem-6",
  ]) {
    for (let i = 0; i < 10; i += 1) {
      lines.push(
        example(`pergunta ${source} ${i}`, `resposta ${source} ${i}`, source),
      );
    }
  }
  const { train, validation, report } = prepareDataset(lines.join("\n"), {
    validation_ratio: 0.34,
    seed: "teste",
  });
  assert.equal(report.split_by, "source");
  assert.ok(train.length > 0 && validation.length > 0);
  const trainSources = new Set(train.map((e) => e.source));
  assert.ok(validation.every((e) => !trainSources.has(e.source)));
  // Determinístico: mesma entrada e seed, mesmo split.
  const again = prepareDataset(lines.join("\n"), {
    validation_ratio: 0.34,
    seed: "teste",
  });
  assert.deepEqual(
    again.validation.map((e) => e.messages[0]?.content),
    validation.map((e) => e.messages[0]?.content),
  );
});

test("dataset: origem única declara fallback no relatório", () => {
  const lines = Array.from({ length: 20 }, (_, i) =>
    example(`p${i}`, `r${i}`, "única"),
  );
  const { report } = prepareDataset(lines.join("\n"));
  assert.equal(report.split_by, "example-fallback");
  assert.ok(report.train > 0 && report.validation > 0);
});

test("dataset: toJsonl faz round-trip", () => {
  const { train } = prepareDataset(example("oi", "olá", "a"));
  const reparsed = prepareDataset(toJsonl(train));
  assert.equal(reparsed.report.accepted, 1);
});

test("cli: prepara arquivos train/validation/report em diretório real", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ft-lab-"));
  const input = join(dir, "entrada.jsonl");
  const lines = Array.from({ length: 30 }, (_, i) =>
    example(
      `pergunta ${i}`,
      `resposta ${i}`,
      i % 2 === 0 ? "fonte-a" : "fonte-b",
    ),
  );
  await writeFile(input, lines.join("\n"));
  const cliPath = join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "src",
    "cli.ts",
  );
  const { stdout } = await execFileAsync(process.execPath, [
    cliPath,
    input,
    join(dir, "out"),
  ]);
  assert.match(stdout, /dataset sha256:/);
  const report = JSON.parse(
    await readFile(join(dir, "out", "report.json"), "utf8"),
  ) as {
    train: number;
    validation: number;
  };
  assert.equal(report.train + report.validation, 30);
  const trainText = await readFile(join(dir, "out", "train.jsonl"), "utf8");
  assert.equal(trainText.trim().split("\n").length, report.train);
});
