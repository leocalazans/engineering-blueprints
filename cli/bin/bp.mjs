#!/usr/bin/env node
/**
 * bp — gerador de projetos do ecossistema Engineering Blueprints.
 */
import { fileURLToPath } from "node:url";
import path from "node:path";

import { loadCatalog } from "../lib/catalog.mjs";
import { scaffold } from "../lib/scaffold.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const templatesDir = path.join(repoRoot, "templates");

const HELP = `
bp — Engineering Blueprints

Uso:
  bp list                                  lista templates e features
  bp new <dir> --template <nome> [opções]  cria um projeto

Opções de new:
  --template <nome>   obrigatório (veja \`bp list\`)
  --with-ai           adiciona integração com o AI Gateway
  --force             sobrescreve diretório não vazio
  --no-install        aceito por compatibilidade (o bp nunca instala:
                      npm install é o passo explícito seguinte)

Exemplos:
  bp new ../meu-saas --template react --with-ai
  bp new . --template vue
`.trim();

function parseArgs(argv) {
  const options = {
    template: undefined,
    withAi: false,
    force: false,
    install: true,
  };
  const positional = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--template=")) {
      options.template = arg.slice("--template=".length);
      continue;
    }
    switch (arg) {
      case "--template":
      case "-t": {
        const value = argv[i + 1];
        if (value === undefined || value.startsWith("-")) {
          throw new Error("informe o nome do template: --template <nome>");
        }
        options.template = value;
        i += 1;
        break;
      }
      case "--with-ai":
        options.withAi = true;
        break;
      case "--force":
        options.force = true;
        break;
      case "--no-install":
        options.install = false;
        break;
      default:
        if (arg.startsWith("-")) {
          throw new Error(`opção desconhecida: ${arg}`);
        }
        positional.push(arg);
    }
  }

  return { options, positional };
}

function printCatalog(catalog) {
  const rows = catalog.map((entry) => {
    const features =
      entry.features.length > 0 ? entry.features.join(", ") : "—";
    const status = entry.status ?? "—";
    return `  ${entry.name.padEnd(10)} ${status.padEnd(4)} ${(entry.stack ?? "").padEnd(34)} ${features}`;
  });
  console.log(`\nTemplates disponíveis (${catalog.length})\n`);
  console.log(
    `  ${"NOME".padEnd(10)} ${"ST.".padEnd(4)} ${"STACK".padEnd(34)} FEATURES`,
  );
  console.log(rows.join("\n"));
  console.log("");
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);

  if (
    !command ||
    command === "--help" ||
    command === "-h" ||
    command === "help"
  ) {
    console.log(HELP);
    return 0;
  }

  if (command === "list") {
    printCatalog(await loadCatalog(templatesDir));
    return 0;
  }

  if (command === "new") {
    const { options, positional } = parseArgs(rest);
    const targetArg = positional[0];
    if (!targetArg)
      throw new Error(
        "informe o diretório do projeto: bp new <dir> --template <nome>",
      );
    if (positional.length > 1)
      throw new Error(`argumentos a mais: ${positional.slice(1).join(" ")}`);
    if (!options.template)
      throw new Error("informe o template: --template <nome>");

    const catalog = await loadCatalog(templatesDir);
    const entry = catalog.find((item) => item.name === options.template);
    if (!entry) {
      throw new Error(
        `template "${options.template}" não existe. Disponíveis: ${catalog.map((i) => i.name).join(", ")}`,
      );
    }

    const target = path.resolve(process.cwd(), targetArg);
    const result = await scaffold({ templatesDir, entry, target, options });
    console.log(`\nProjeto criado em ${target}`);
    console.log(`  template: ${entry.name}${result.withAi ? " (+ai)" : ""}`);
    console.log(`  arquivos: ${result.filesWritten}`);
    console.log("\nPróximos passos:");
    if (result.nextSteps.length > 0) {
      // Template com fluxo próprio (ex.: Laravel/composer, Angular sem .env).
      for (const step of result.nextSteps) console.log(`  ${step}`);
      console.log("");
    } else {
      console.log(
        result.withAi
          ? `  cd ${targetArg} && cp .env.example .env   # configure VITE_AI_GATEWAY_URL / VITE_AI_APP_KEY`
          : `  cd ${targetArg} && cp .env.example .env`,
      );
      console.log("  npm install && npm run dev\n");
    }
    return 0;
  }

  throw new Error(`comando desconhecido: ${command}`);
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(
      `\nbp: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  },
);
