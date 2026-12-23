import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

/**
 * Teste de arquitetura: a fronteira entre módulos é verificada por código,
 * não por revisão manual. Regras:
 * 1. Módulo X só importa de módulo Y pela pasta `api/` de Y.
 * 2. `domain/` não importa `infra/` (nem do próprio módulo) nem outro módulo.
 * 3. `infra/` não importa outro módulo.
 * A composition root (src/app.ts) é a única exceção: ela monta os módulos.
 */

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const MODULES = ["catalog", "orders", "billing"] as const;

async function tsFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await tsFiles(path)));
    else if (entry.name.endsWith(".ts")) files.push(path);
  }
  return files;
}

function importsOf(source: string): string[] {
  return [...source.matchAll(/from\s+'([^']+)'/g)].map(
    (match) => match[1] as string,
  );
}

test("fronteiras: nenhum módulo importa domain/infra de outro módulo", async () => {
  const violations: string[] = [];
  for (const file of await tsFiles(join(srcRoot, "modules"))) {
    const rel = relative(srcRoot, file).replaceAll("\\", "/");
    const [ownModule, layer] = rel.split("/").slice(1) as [string, string];
    const source = await readFile(file, "utf8");
    for (const specifier of importsOf(source)) {
      if (!specifier.startsWith(".")) continue; // kernel/node: permitidos
      // Resolve o alvo em termos de caminho relativo a src/
      const target = join(dirname(file), specifier);
      const targetRel = relative(srcRoot, target).replaceAll("\\", "/");
      const targetParts = targetRel.split("/");
      if (targetParts[0] === "modules") {
        const targetModule = targetParts[1];
        const targetLayer = targetParts[2];
        if (targetModule !== ownModule && targetLayer !== "api") {
          violations.push(
            `${rel} importa ${specifier} (módulo ${targetModule}/${targetLayer} — só api/ é público)`,
          );
        }
        if (layer === "domain" && targetModule !== ownModule) {
          violations.push(`${rel} (domain) importa outro módulo: ${specifier}`);
        }
      }
      if (layer === "domain" && targetParts.includes("infra")) {
        violations.push(`${rel} (domain) importa infra: ${specifier}`);
      }
    }
  }
  assert.deepEqual(violations, []);
  // Sanidade: os três módulos existem de verdade.
  for (const moduleName of MODULES) {
    const files = await tsFiles(join(srcRoot, "modules", moduleName));
    assert.ok(
      files.length >= 3,
      `módulo ${moduleName} deveria ter api/domain/infra`,
    );
  }
});
