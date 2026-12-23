import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { loadCatalog } from "../lib/catalog.mjs";
import { scaffold, slugify } from "../lib/scaffold.mjs";

const execFileAsync = promisify(execFile);
const cliDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const templatesDir = path.resolve(cliDir, "..", "templates");

async function readAll(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await readAll(full)));
    else if (entry.isFile()) out.push([full, await readFile(full, "utf8")]);
  }
  return out;
}

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "bp-test-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function entry(name) {
  const catalog = await loadCatalog(templatesDir);
  const found = catalog.find((item) => item.name === name);
  assert.ok(found, `template ${name} deveria existir`);
  return found;
}

test("catalog: lê todos os manifests de templates", async () => {
  const catalog = await loadCatalog(templatesDir);
  const names = catalog.map((item) => item.name).sort();

  assert.deepEqual(names, ["angular", "laravel", "react", "svelte", "vue"]);
  const react = catalog.find((item) => item.name === "react");
  assert.equal(react?.status, "✅");
  // Vue/Svelte/Angular têm app real provado com build; Laravel é 🚧 até o
  // boot PHP ser provado numa máquina com PHP/composer (ver README dele).
  for (const name of ["vue", "svelte", "angular"]) {
    assert.equal(
      catalog.find((item) => item.name === name)?.status,
      "✅",
      name,
    );
  }
  assert.equal(catalog.find((item) => item.name === "laravel")?.status, "🚧");
});

test("scaffold: gera projeto sem overlay e substitui tokens", async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, "minha-api");
    const result = await scaffold({
      templatesDir,
      entry: await entry("react"),
      target,
      options: { withAi: false, force: false, install: false },
    });

    assert.equal(result.withAi, false);
    assert.ok(result.filesWritten > 0);

    const pkg = JSON.parse(
      await readFile(path.join(target, "package.json"), "utf8"),
    );
    assert.equal(pkg.name, "minha-api");

    const readme = await readFile(path.join(target, "README.md"), "utf8");
    assert.match(readme, /Minha Api/);
    assert.doesNotMatch(readme, /\{\{/);

    const overlay = await stat(path.join(target, "src", "lib", "ai.ts")).catch(
      () => null,
    );
    assert.equal(
      overlay,
      null,
      "overlay de IA não deve ser copiado sem --with-ai",
    );
    const overlaysDir = await stat(path.join(target, "overlays")).catch(
      () => null,
    );
    assert.equal(overlaysDir, null, "diretório overlays não deve ser copiado");
  });
});

test("scaffold: --with-ai aplica o overlay", async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, "com-ia");
    await scaffold({
      templatesDir,
      entry: await entry("react"),
      target,
      options: { withAi: true, force: false, install: false },
    });

    const ai = await readFile(path.join(target, "src", "lib", "ai.ts"), "utf8");
    assert.match(ai, /streamChat/);

    const env = await readFile(path.join(target, ".env.example"), "utf8");
    assert.match(env, /VITE_AI_GATEWAY_URL/);
  });
});

test("scaffold: recusa diretório não vazio sem --force", async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, "ocupado");
    const react = await entry("react");
    const options = { withAi: false, force: false, install: false };

    await scaffold({ templatesDir, entry: react, target, options });

    await assert.rejects(
      () => scaffold({ templatesDir, entry: react, target, options }),
      /diretório não vazio/,
    );
  });
});

test("scaffold: vue gera app real (não stub) com manifesto carimbado", async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, "app-vue");
    await scaffold({
      templatesDir,
      entry: await entry("vue"),
      target,
      options: { withAi: false, force: false, install: false },
    });

    const manifest = JSON.parse(
      await readFile(path.join(target, ".blueprint.json"), "utf8"),
    );
    assert.equal(manifest.generated_by, "bp");
    assert.equal(manifest.with_ai, false);

    const pkg = JSON.parse(
      await readFile(path.join(target, "package.json"), "utf8"),
    );
    assert.equal(pkg.name, "app-vue");
    assert.ok(pkg.dependencies.vue, "vue precisa ser dependência real");
  });
});

test("slugify: nome de diretório vira nome de pacote npm válido", () => {
  assert.equal(slugify("Meu App"), "meu-app");
  assert.equal(slugify("Ação_Civil 2"), "acao-civil-2");
  assert.equal(slugify("---"), "app");
});

test("scaffold: diretório com espaço gera package.json instalável", async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, "Meu App");
    await scaffold({
      templatesDir,
      entry: await entry("react"),
      target,
      options: { withAi: false, force: false, install: false },
    });

    const pkg = JSON.parse(
      await readFile(path.join(target, "package.json"), "utf8"),
    );
    assert.equal(pkg.name, "meu-app");
    const index = await readFile(path.join(target, "index.html"), "utf8");
    assert.match(index, /<title>Meu App<\/title>/);
  });
});

test("scaffold: react consome o AETHER (aether-ds) sem token copiado", async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, "com-aether");
    await scaffold({
      templatesDir,
      entry: await entry("react"),
      target,
      options: { withAi: false, force: false, install: false },
    });

    const pkg = JSON.parse(
      await readFile(path.join(target, "package.json"), "utf8"),
    );
    assert.equal(pkg.dependencies["aether-ds"], "^1.4.0");

    const index = await readFile(path.join(target, "index.html"), "utf8");
    assert.match(index, /data-aether-language="(glass|fun|mdl|minimal)"/);
    assert.match(index, /data-aether-theme="(dark|light)"/);

    const main = await readFile(path.join(target, "src", "main.tsx"), "utf8");
    assert.match(main, /import ["\']aether-ds\/css["\'];/);
    assert.match(main, /import ["\']aether-ds\/components\.css["\'];/);
    assert.match(main, /import ["\']aether-ds["\'];/);

    const app = await readFile(path.join(target, "src", "App.tsx"), "utf8");
    for (const tag of ["aet-button", "aet-card", "aet-badge"]) {
      assert.match(
        app,
        new RegExp(`<${tag}[\\s>]`),
        `App.tsx deveria usar <${tag}>`,
      );
    }

    const styles = await readFile(
      path.join(target, "src", "styles.css"),
      "utf8",
    );
    assert.match(styles, /var\(--aet-/);
    assert.doesNotMatch(
      styles,
      /#[0-9a-fA-F]{3,8}\b/,
      "styles.css não pode ter hex literal (drift do AETHER)",
    );

    for (const [file, content] of await readAll(target)) {
      assert.doesNotMatch(
        content,
        /\{\{\w+\}\}/,
        `placeholder não substituído em ${file}`,
      );
    }
  });
});

test("scaffold: --with-ai traz proxy do gateway e contrato completo", async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, "com-ia-proxy");
    await scaffold({
      templatesDir,
      entry: await entry("react"),
      target,
      options: { withAi: true, force: false, install: false },
    });

    const vite = await readFile(path.join(target, "vite.config.ts"), "utf8");
    assert.match(
      vite,
      /["\']\/api\/ai["\']/,
      "overlay precisa do proxy /api/ai, senão cai no proxy da API",
    );
    assert.match(vite, /localhost:8080/, "alvo padrão é a porta do gateway");

    const ai = await readFile(path.join(target, "src", "lib", "ai.ts"), "utf8");
    assert.match(
      ai,
      /tool_call/,
      "StreamEvent precisa cobrir todos os eventos do gateway",
    );
  });
});

test("bp new: binário gera com --template=<nome> e recusa uso errado", async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, "via-bin");
    const { stdout } = await execFileAsync(process.execPath, [
      path.join(cliDir, "bin", "bp.mjs"),
      "new",
      target,
      "--template=react",
      "--no-install",
    ]);
    assert.match(stdout, /Projeto criado/);
    const pkg = JSON.parse(
      await readFile(path.join(target, "package.json"), "utf8"),
    );
    assert.equal(pkg.name, "via-bin");

    await assert.rejects(
      execFileAsync(process.execPath, [
        path.join(cliDir, "bin", "bp.mjs"),
        "new",
        path.join(dir, "x"),
        "--template",
      ]),
      /informe o nome do template/,
    );
    await assert.rejects(
      execFileAsync(process.execPath, [
        path.join(cliDir, "bin", "bp.mjs"),
        "new",
        path.join(dir, "y"),
        "extra",
        "--template",
        "react",
      ]),
      /argumentos a mais/,
    );
  });
});

// Contrato comum dos templates com AETHER: dependência real, atributos
// data-aether-* no HTML/Blade, componentes aet-*, CSS só com tokens --aet-*
// (zero hex literal) e nenhum placeholder {{token}} sobrando.
const AETHER_TEMPLATES = [
  {
    name: "vue",
    html: "index.html",
    styles: "src/styles.css",
    entry: "src/main.ts",
    entryImports: [
      /import ["\']aether-ds\/css["\'];/,
      /import ["\']aether-ds\/components\.css["\'];/,
      /import ["\']aether-ds["\'];/,
    ],
    page: "src/App.vue",
  },
  {
    name: "svelte",
    html: "src/app.html",
    styles: "src/styles.css",
    entry: "src/routes/+layout.svelte",
    entryImports: [
      /import ["\']aether-ds\/css["\'];/,
      /import ["\']aether-ds\/components\.css["\'];/,
      /import\('aether-ds'\)/,
    ],
    page: "src/routes/+page.svelte",
  },
  {
    name: "angular",
    html: "src/index.html",
    styles: "src/styles.css",
    entry: "src/main.ts",
    entryImports: [/import ["\']aether-ds["\'];/],
    page: "src/app/app.component.html",
  },
  {
    name: "laravel",
    html: "resources/views/layouts/app.blade.php",
    styles: "resources/css/app.css",
    entry: "resources/js/app.js",
    entryImports: [/import ["\']aether-ds["\'];/],
    page: "resources/views/welcome.blade.php",
  },
];

for (const spec of AETHER_TEMPLATES) {
  test(`scaffold: ${spec.name} consome o AETHER (aether-ds) sem token copiado`, async () => {
    await withTempDir(async (dir) => {
      const target = path.join(dir, `app-${spec.name}`);
      const result = await scaffold({
        templatesDir,
        entry: await entry(spec.name),
        target,
        options: { withAi: false, force: false, install: false },
      });
      assert.ok(
        result.filesWritten > 10,
        `${spec.name} deveria gerar um app, não um stub`,
      );

      const pkg = JSON.parse(
        await readFile(path.join(target, "package.json"), "utf8"),
      );
      assert.equal(pkg.name, `app-${spec.name}`);
      assert.equal(pkg.dependencies["aether-ds"], "^1.4.0");
      assert.ok(pkg.scripts.build, `${spec.name} precisa de script build`);

      const html = await readFile(path.join(target, spec.html), "utf8");
      assert.match(html, /data-aether-language="(glass|fun|mdl|minimal)"/);
      assert.match(html, /data-aether-theme="(dark|light)"/);
      assert.match(html, /data-aether-density="(comfortable|compact)"/);

      const entryFile = await readFile(path.join(target, spec.entry), "utf8");
      for (const pattern of spec.entryImports) assert.match(entryFile, pattern);

      const page = await readFile(path.join(target, spec.page), "utf8");
      for (const tag of ["aet-button", "aet-card", "aet-badge"]) {
        // aet-badge do Laravel é criado via JS (estado do health), não no Blade.
        const haystack =
          spec.name === "laravel" && tag === "aet-badge" ? entryFile : page;
        assert.match(
          haystack,
          new RegExp(
            `<${tag}[\\s>]|createElement\\(["\']${tag}["\']\\)|["\']${tag}["\']`,
          ),
          `${spec.name} deveria usar <${tag}>`,
        );
      }

      const styles = await readFile(path.join(target, spec.styles), "utf8");
      assert.match(styles, /var\(--aet-/);
      assert.doesNotMatch(
        styles,
        /#[0-9a-fA-F]{3,8}\b/,
        "CSS não pode ter hex literal (drift do AETHER)",
      );

      for (const [file, content] of await readAll(target)) {
        assert.doesNotMatch(
          content,
          /\{\{(project_name|project_slug|project_title|template|ai)\}\}/,
          `placeholder não substituído em ${file}`,
        );
      }
    });
  });
}

test("scaffold: laravel traz Blade, rotas, envelope e next_steps de composer", async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, "app-laravel");
    const result = await scaffold({
      templatesDir,
      entry: await entry("laravel"),
      target,
      options: { withAi: false, force: false, install: false },
    });

    // next_steps do manifesto com token já substituído (fluxo composer/artisan).
    assert.match(result.nextSteps.join("\n"), /composer install/);
    assert.match(result.nextSteps.join("\n"), /cd app-laravel/);
    assert.doesNotMatch(result.nextSteps.join("\n"), /\{\{/);

    const composer = JSON.parse(
      await readFile(path.join(target, "composer.json"), "utf8"),
    );
    assert.equal(composer.name, "blueprints/app-laravel");
    assert.equal(composer.require["laravel/framework"], "^12.0");

    const layout = await readFile(
      path.join(target, "resources/views/layouts/app.blade.php"),
      "utf8",
    );
    assert.match(
      layout,
      /@vite\(\['resources\/css\/app\.css', 'resources\/js\/app\.js'\]\)/,
    );
    // Echo do Blade não pode ser comido pela substituição de tokens do bp.
    assert.match(layout, /\{\{ config\('app\.name'\) \}\}/);

    const api = await readFile(path.join(target, "routes/api.php"), "utf8");
    assert.match(api, /Route::get\('\/healthz'/);

    const renderer = await readFile(
      path.join(target, "app/Support/ApiExceptionRenderer.php"),
      "utf8",
    );
    assert.match(renderer, /'request_id'/);
    assert.match(renderer, /'retryable'/);

    const readme = await readFile(path.join(target, "README.md"), "utf8");
    assert.match(readme, /Falta provar/);
  });
});

test("scaffold: angular libera aet-* via CUSTOM_ELEMENTS_SCHEMA e traduz erro no interceptor", async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, "app-angular");
    const result = await scaffold({
      templatesDir,
      entry: await entry("angular"),
      target,
      options: { withAi: false, force: false, install: false },
    });
    assert.match(result.nextSteps.join("\n"), /npm install && npm run dev/);

    const component = await readFile(
      path.join(target, "src/app/app.component.ts"),
      "utf8",
    );
    assert.match(component, /CUSTOM_ELEMENTS_SCHEMA/);
    assert.match(component, /standalone: true/);

    const interceptor = await readFile(
      path.join(target, "src/app/core/error.interceptor.ts"),
      "utf8",
    );
    assert.match(interceptor, /new ApiError/);

    const angularJson = JSON.parse(
      await readFile(path.join(target, "angular.json"), "utf8"),
    );
    assert.ok(
      angularJson.projects["app-angular"],
      "nome do projeto no angular.json segue o diretório",
    );
  });
});

test("bp new: laravel imprime próximos passos de composer, não o padrão npm", async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, "via-bin-laravel");
    const { stdout } = await execFileAsync(process.execPath, [
      path.join(cliDir, "bin", "bp.mjs"),
      "new",
      target,
      "--template=laravel",
      "--no-install",
    ]);
    assert.match(stdout, /composer install/);
    assert.match(stdout, /php artisan serve/);
    assert.doesNotMatch(
      stdout,
      /cp \.env\.example \.env\n  npm install && npm run dev/,
    );
  });
});
