import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { loadCatalog } from '../lib/catalog.mjs';
import { scaffold, slugify } from '../lib/scaffold.mjs';

const execFileAsync = promisify(execFile);
const cliDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const templatesDir = path.resolve(cliDir, '..', 'templates');

async function readAll(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await readAll(full)));
    else if (entry.isFile()) out.push([full, await readFile(full, 'utf8')]);
  }
  return out;
}

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bp-test-'));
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

test('catalog: lê todos os manifests de templates', async () => {
  const catalog = await loadCatalog(templatesDir);
  const names = catalog.map((item) => item.name).sort();

  assert.deepEqual(names, ['angular', 'laravel', 'react', 'svelte', 'vue']);
  const react = catalog.find((item) => item.name === 'react');
  assert.equal(react?.status, '✅');
});

test('scaffold: gera projeto sem overlay e substitui tokens', async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, 'minha-api');
    const result = await scaffold({
      templatesDir,
      entry: await entry('react'),
      target,
      options: { withAi: false, force: false, install: false },
    });

    assert.equal(result.withAi, false);
    assert.ok(result.filesWritten > 0);

    const pkg = JSON.parse(await readFile(path.join(target, 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'minha-api');

    const readme = await readFile(path.join(target, 'README.md'), 'utf8');
    assert.match(readme, /Minha Api/);
    assert.doesNotMatch(readme, /\{\{/);

    const overlay = await stat(path.join(target, 'src', 'lib', 'ai.ts')).catch(() => null);
    assert.equal(overlay, null, 'overlay de IA não deve ser copiado sem --with-ai');
    const overlaysDir = await stat(path.join(target, 'overlays')).catch(() => null);
    assert.equal(overlaysDir, null, 'diretório overlays não deve ser copiado');
  });
});

test('scaffold: --with-ai aplica o overlay', async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, 'com-ia');
    await scaffold({
      templatesDir,
      entry: await entry('react'),
      target,
      options: { withAi: true, force: false, install: false },
    });

    const ai = await readFile(path.join(target, 'src', 'lib', 'ai.ts'), 'utf8');
    assert.match(ai, /streamChat/);

    const env = await readFile(path.join(target, '.env.example'), 'utf8');
    assert.match(env, /VITE_AI_GATEWAY_URL/);
  });
});

test('scaffold: recusa diretório não vazio sem --force', async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, 'ocupado');
    const react = await entry('react');
    const options = { withAi: false, force: false, install: false };

    await scaffold({ templatesDir, entry: react, target, options });

    await assert.rejects(() => scaffold({ templatesDir, entry: react, target, options }), /diretório não vazio/);
  });
});

test('scaffold: template stub também gera estrutura mínima', async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, 'app-vue');
    await scaffold({
      templatesDir,
      entry: await entry('vue'),
      target,
      options: { withAi: false, force: false, install: false },
    });

    const manifest = JSON.parse(await readFile(path.join(target, '.blueprint.json'), 'utf8'));
    assert.equal(manifest.generated_by, 'bp');
    assert.equal(manifest.with_ai, false);
  });
});

test('slugify: nome de diretório vira nome de pacote npm válido', () => {
  assert.equal(slugify('Meu App'), 'meu-app');
  assert.equal(slugify('Ação_Civil 2'), 'acao-civil-2');
  assert.equal(slugify('---'), 'app');
});

test('scaffold: diretório com espaço gera package.json instalável', async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, 'Meu App');
    await scaffold({
      templatesDir,
      entry: await entry('react'),
      target,
      options: { withAi: false, force: false, install: false },
    });

    const pkg = JSON.parse(await readFile(path.join(target, 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'meu-app');
    const index = await readFile(path.join(target, 'index.html'), 'utf8');
    assert.match(index, /<title>Meu App<\/title>/);
  });
});

test('scaffold: react consome o AETHER (aether-ds) sem token copiado', async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, 'com-aether');
    await scaffold({
      templatesDir,
      entry: await entry('react'),
      target,
      options: { withAi: false, force: false, install: false },
    });

    const pkg = JSON.parse(await readFile(path.join(target, 'package.json'), 'utf8'));
    assert.equal(pkg.dependencies['aether-ds'], '^1.4.0');

    const index = await readFile(path.join(target, 'index.html'), 'utf8');
    assert.match(index, /data-aether-language="(glass|fun|mdl|minimal)"/);
    assert.match(index, /data-aether-theme="(dark|light)"/);

    const main = await readFile(path.join(target, 'src', 'main.tsx'), 'utf8');
    assert.match(main, /import 'aether-ds\/css';/);
    assert.match(main, /import 'aether-ds\/components\.css';/);
    assert.match(main, /import 'aether-ds';/);

    const app = await readFile(path.join(target, 'src', 'App.tsx'), 'utf8');
    for (const tag of ['aet-button', 'aet-card', 'aet-badge']) {
      assert.match(app, new RegExp(`<${tag}[\\s>]`), `App.tsx deveria usar <${tag}>`);
    }

    const styles = await readFile(path.join(target, 'src', 'styles.css'), 'utf8');
    assert.match(styles, /var\(--aet-/);
    assert.doesNotMatch(styles, /#[0-9a-fA-F]{3,8}\b/, 'styles.css não pode ter hex literal (drift do AETHER)');

    for (const [file, content] of await readAll(target)) {
      assert.doesNotMatch(content, /\{\{\w+\}\}/, `placeholder não substituído em ${file}`);
    }
  });
});

test('scaffold: --with-ai traz proxy do gateway e contrato completo', async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, 'com-ia-proxy');
    await scaffold({
      templatesDir,
      entry: await entry('react'),
      target,
      options: { withAi: true, force: false, install: false },
    });

    const vite = await readFile(path.join(target, 'vite.config.ts'), 'utf8');
    assert.match(vite, /'\/api\/ai'/, 'overlay precisa do proxy /api/ai, senão cai no proxy da API');
    assert.match(vite, /localhost:8080/, 'alvo padrão é a porta do gateway');

    const ai = await readFile(path.join(target, 'src', 'lib', 'ai.ts'), 'utf8');
    assert.match(ai, /tool_call/, 'StreamEvent precisa cobrir todos os eventos do gateway');
  });
});

test('bp new: binário gera com --template=<nome> e recusa uso errado', async () => {
  await withTempDir(async (dir) => {
    const target = path.join(dir, 'via-bin');
    const { stdout } = await execFileAsync(process.execPath, [
      path.join(cliDir, 'bin', 'bp.mjs'),
      'new',
      target,
      '--template=react',
      '--no-install',
    ]);
    assert.match(stdout, /Projeto criado/);
    const pkg = JSON.parse(await readFile(path.join(target, 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'via-bin');

    await assert.rejects(
      execFileAsync(process.execPath, [path.join(cliDir, 'bin', 'bp.mjs'), 'new', path.join(dir, 'x'), '--template']),
      /informe o nome do template/,
    );
    await assert.rejects(
      execFileAsync(process.execPath, [
        path.join(cliDir, 'bin', 'bp.mjs'),
        'new',
        path.join(dir, 'y'),
        'extra',
        '--template',
        'react',
      ]),
      /argumentos a mais/,
    );
  });
});
