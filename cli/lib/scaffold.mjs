import {
  cp,
  mkdir,
  readdir,
  readFile,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

const TEXT_EXTENSIONS = new Set([
  ".md",
  ".json",
  ".ts",
  ".tsx",
  ".mts",
  ".js",
  ".mjs",
  ".jsx",
  ".vue",
  ".svelte",
  ".css",
  ".html",
  ".yml",
  ".yaml",
  ".env",
  ".example",
  ".txt",
  ".tf",
  ".tfvars",
  ".php",
]);

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".angular",
  ".svelte-kit",
  ".vite",
  "vendor", // composer (Laravel): dependência instalada nunca é template
]);

async function isEmpty(dir) {
  try {
    const items = await readdir(dir);
    return items.length === 0;
  } catch {
    return true;
  }
}

const TEXT_BASENAMES = new Set([
  ".env.example",
  ".gitignore",
  ".dockerignore",
  "Dockerfile",
  "artisan",
]);

function isTextFile(file) {
  if (TEXT_BASENAMES.has(path.basename(file))) return true;
  return TEXT_EXTENSIONS.has(path.extname(file));
}

/**
 * Nome de pacote npm válido a partir do diretório: `Meu App` viraria um
 * `package.json` que o `npm install` recusa. O título mantém o nome humano.
 */
export function slugify(name) {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "app";
}

async function walk(dir) {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      out.push(...(await walk(full)));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function applyTokens(content, tokens) {
  return content.replace(/\{\{(\w+)\}\}/g, (match, key) =>
    Object.hasOwn(tokens, key) ? tokens[key] : match,
  );
}

/**
 * Copia o template, aplica overlay de IA quando pedido e reescreve tokens.
 */
export async function scaffold({ templatesDir, entry, target, options }) {
  if (!options.force && !(await isEmpty(target))) {
    throw new Error(
      `diretório não vazio: ${target} (use --force para sobrescrever)`,
    );
  }

  const slug = slugify(path.basename(target));
  const title = slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

  await mkdir(target, { recursive: true });
  await cp(entry.dir, target, {
    recursive: true,
    filter: (source) => {
      const base = path.basename(source);
      // `overlays` é catálogo interno: só entra quando pedido explicitamente.
      if (base === "overlays") return false;
      return !IGNORED_DIRS.has(base);
    },
  });

  const withAi = options.withAi === true;
  const overlay = entry.overlays?.ai;
  if (withAi) {
    if (overlay) {
      await cp(path.join(entry.dir, overlay), target, { recursive: true });
    } else {
      await writeAiNotice(target, slug);
    }
  }

  const tokens = {
    project_name: slug,
    project_slug: slug,
    project_title: title,
    template: entry.name,
    ai: withAi ? "enabled" : "disabled",
  };

  const files = await walk(target);
  for (const file of files) {
    if (!isTextFile(file)) continue;
    const original = await readFile(file, "utf8");
    const replaced = applyTokens(original, tokens);
    if (replaced !== original) await writeFile(file, replaced, "utf8");
  }
  const filesWritten = files.length;

  const manifestPath = path.join(target, ".blueprint.json");
  const manifest = JSON.parse(
    await readFile(manifestPath, "utf8").catch(() => "{}"),
  );
  await writeFile(
    manifestPath,
    `${JSON.stringify({ ...manifest, generated_by: "bp", generated_at: new Date().toISOString(), with_ai: withAi }, null, 2)}\n`,
    "utf8",
  );

  // `options.install` é aceito por compatibilidade, mas o bp nunca instala:
  // dependência é passo explícito de quem gera (o CI do template faz
  // `npm install && npm run build` no projeto gerado). Ver cli/README.md.

  const exists = await stat(target)
    .then((s) => s.isDirectory())
    .catch(() => false);
  if (!exists) throw new Error("falha ao criar o diretório do projeto");

  // Passos do manifesto com os mesmos tokens dos arquivos já substituídos.
  const nextSteps = (entry.nextSteps ?? []).map((step) =>
    applyTokens(step, tokens),
  );

  return { filesWritten, withAi, nextSteps };
}

async function writeAiNotice(target, slug) {
  await writeFile(
    path.join(target, "AI-INTEGRATION.md"),
    [
      `# Integração de IA — ${slug}`,
      "",
      "Este template ainda não possui overlay de IA. Para integrar:",
      "",
      "1. Adicione `@blueprints/ai-sdk` às dependências.",
      "2. Crie `src/ai/client.ts` com `createGatewayClient({ base_url: env.AI_GATEWAY_URL, api_key: env.AI_APP_KEY })`.",
      "3. Chame `client.chatStream(...)` e renderize os `delta` com o componente de chat do AETHER.",
      "4. A chave do provider **nunca** vai para o front: só a chave da aplicação no gateway.",
      "",
      "Contrato completo: `packages/ai-sdk/src/types.ts`.",
      "",
    ].join("\n"),
    "utf8",
  );
}
