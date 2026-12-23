/**
 * CLI do pipeline de dataset:
 *   node src/cli.ts <entrada.jsonl> <diretório-saída> [--validation 0.1] [--seed x]
 * Escreve train.jsonl, validation.jsonl e report.json no diretório.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { prepareDataset, toJsonl } from "./dataset.ts";

const [input, outputDir, ...rest] = process.argv.slice(2);
if (input === undefined || outputDir === undefined) {
  console.error(
    "uso: node src/cli.ts <entrada.jsonl> <diretório-saída> [--validation 0.1] [--seed x]",
  );
  process.exit(2);
}
let validationRatio: number | undefined;
let seed: string | undefined;
for (let i = 0; i < rest.length; i += 1) {
  if (rest[i] === "--validation") validationRatio = Number(rest[i + 1]);
  if (rest[i] === "--seed") seed = rest[i + 1];
}

const jsonl = await readFile(input, "utf8");
const prepared = prepareDataset(jsonl, {
  ...(validationRatio === undefined
    ? {}
    : { validation_ratio: validationRatio }),
  ...(seed === undefined ? {} : { seed }),
});
await mkdir(outputDir, { recursive: true });
await writeFile(join(outputDir, "train.jsonl"), toJsonl(prepared.train));
await writeFile(
  join(outputDir, "validation.jsonl"),
  toJsonl(prepared.validation),
);
await writeFile(
  join(outputDir, "report.json"),
  `${JSON.stringify(prepared.report, null, 2)}\n`,
);
console.log(
  `dataset sha256:${prepared.report.dataset_hash.slice(0, 12)}… ` +
    `train=${prepared.report.train} validation=${prepared.report.validation} ` +
    `rejeitados=${prepared.report.rejected_invalid + prepared.report.rejected_pii} ` +
    `duplicados=${prepared.report.duplicates_removed} split=${prepared.report.split_by}`,
);
if (prepared.report.split_by === "example-fallback") {
  console.log(
    'aviso: uma origem só — split por exemplo pode vazar quase-idênticos. Adicione "source" variado.',
  );
}
