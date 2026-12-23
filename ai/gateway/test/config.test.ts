import assert from "node:assert/strict";
import test from "node:test";

import { loadConfig, parseAppKeys, parseRouteTable } from "../src/config.ts";

const validKey = {
  key: "dev_app_key_change_me_0001",
  app_id: "web",
  tenant_id: "tenant_dev",
  scopes: ["chat"],
  budget_usd: 5,
};

test("config: chave válida é normalizada com budget e scopes", () => {
  const keys = parseAppKeys(JSON.stringify([validKey]));
  assert.equal(keys[0]?.tenant_id, "tenant_dev");
  assert.equal(keys[0]?.budget_usd, 5);
});

test("config: budget_usd ausente reprova no boot (não vira teto infinito)", () => {
  const { budget_usd: _omitido, ...semBudget } = validKey;
  assert.throws(() => parseAppKeys(JSON.stringify([semBudget])), /budget_usd/);
});

test("config: chave duplicada e scopes vazios reprovam no boot", () => {
  assert.throws(
    () => parseAppKeys(JSON.stringify([validKey, validKey])),
    /duplicada/,
  );
  assert.throws(
    () => parseAppKeys(JSON.stringify([{ ...validKey, scopes: [] }])),
    /scopes/,
  );
});

test("config: tabela de rotas vazia reprova; rota válida passa", () => {
  assert.throws(() => parseRouteTable("{}"), /ROUTES/);
  assert.deepEqual(
    parseRouteTable('{"chat":[{"provider":"local","model":"qwen"}]}'),
    {
      chat: [{ provider: "local", model: "qwen" }],
    },
  );
});

test("config: loadConfig sem provider sobe com providers vazio (readyz reprova, não o boot)", () => {
  const config = loadConfig({ GATEWAY_KEYS: JSON.stringify([validKey]) });
  assert.deepEqual(config.providers, {});
  assert.equal(config.port, 8080);
});

test("config: loadConfig monta provider local e openrouter só quando configurados", () => {
  const config = loadConfig({
    GATEWAY_KEYS: JSON.stringify([validKey]),
    LOCAL_BASE_URL: "http://127.0.0.1:11434/v1",
    OPENROUTER_API_KEY: "sk-or-teste",
  });
  assert.deepEqual(Object.keys(config.providers).sort(), [
    "local",
    "openrouter",
  ]);
});

test("config: base_url de provider inválida reprova no boot, não na primeira requisição", () => {
  assert.throws(
    () =>
      loadConfig({
        GATEWAY_KEYS: JSON.stringify([validKey]),
        OPENROUTER_API_KEY: "sk-or-teste",
        OPENROUTER_BASE_URL: "não é url",
      }),
    /OPENROUTER_BASE_URL/,
  );
  assert.throws(
    () =>
      loadConfig({
        GATEWAY_KEYS: JSON.stringify([validKey]),
        LOCAL_BASE_URL: "ftp://localhost/v1",
      }),
    /LOCAL_BASE_URL/,
  );
});
