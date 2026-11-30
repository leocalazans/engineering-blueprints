import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadCatalog } from '../lib/catalog.mjs';
import { scaffold } from '../lib/scaffold.mjs';

const templatesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates');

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
