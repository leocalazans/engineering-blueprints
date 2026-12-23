import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runAgent } from "../src/agent.ts";
import { InMemoryAuditSink, JsonlFileAuditSink } from "../src/audit.ts";
import { InMemoryUsageLedger, periodOf } from "../src/budget.ts";
import { ConversationMemory } from "../src/memory.ts";
import { FakeModel } from "../src/providers.ts";
import { resolveTenantModel } from "../src/tenant.ts";
import type { Tool } from "../src/types.ts";

const SYSTEM = "Você é o atendente da oficina.";

function tool(
  name: string,
  level: 1 | 2 | 3,
  counter: { calls: number },
): Tool {
  return {
    name,
    level,
    description: name,
    parameters: { type: "object", properties: {} },
    execute: () => {
      counter.calls += 1;
      return "feito";
    },
  };
}

test("resolvedor: tenant sem provider é erro explícito, nunca mock silencioso", () => {
  assert.throws(
    () => resolveTenantModel({ tenant_id: "t1" }, { env: {} }),
    /fail-closed/,
  );
  assert.throws(
    () => resolveTenantModel(undefined, { env: {} }),
    (error: unknown) =>
      error instanceof Error &&
      JSON.stringify((error as { details?: unknown }).details).includes(
        "tenant",
      ),
  );
});

test("resolvedor: mock só com flag explícita de dev/teste", () => {
  assert.throws(
    () =>
      resolveTenantModel({ tenant_id: "t1", provider: "mock" }, { env: {} }),
    /mock nunca atende cliente/,
  );
  const dev = resolveTenantModel(
    { tenant_id: "t1", provider: "mock" },
    { env: { AI_ALLOW_MOCK: "1" } },
  );
  assert.equal(dev.mock, true);
});

test("resolvedor: BYOK isolado — chave global só com autorização explícita", () => {
  const env = { OPENROUTER_API_KEY: "sk-or-global" };
  // Tenant-scoped sem BYOK não herda a chave da casa em silêncio.
  assert.throws(
    () =>
      resolveTenantModel({ tenant_id: "t1", provider: "openrouter" }, { env }),
    /sem autorização para a chave global/,
  );
  const global = resolveTenantModel(
    { tenant_id: "t1", provider: "openrouter", use_global_key: true },
    { env },
  );
  assert.equal(global.byok, false);
  const byok = resolveTenantModel(
    { tenant_id: "t1", provider: "openrouter", api_key: "sk-or-do-tenant" },
    { env: {} },
  );
  assert.equal(byok.byok, true);
  assert.match(byok.model_id, /:free$/);
});

test("resolvedor: allowlist de modelos barra string livre do tenant", () => {
  assert.throws(
    () =>
      resolveTenantModel(
        {
          tenant_id: "t1",
          provider: "openrouter",
          api_key: "k",
          model: "modelo/qualquer",
        },
        { env: {} },
      ),
    /fora da allowlist/,
  );
  const local = resolveTenantModel(
    { tenant_id: "t1", provider: "ollama", model: "qwen2.5:7b-instruct" },
    { env: {} },
  );
  assert.equal(local.provider_label, "ollama");
  assert.equal(local.mock, false);
});

test("budget: teto enforced antes da chamada e usage gravado no ledger", async () => {
  const ledger = new InMemoryUsageLedger();
  const budget = {
    ledger,
    limit_usd_month: 0.015,
    reserve_usd_per_call: 0.01,
    model_id: "fake",
  };
  const model = new FakeModel([{ text: "oi" }, { text: "de novo" }], {
    cost_per_call_usd: 0.01,
  });
  const first = await runAgent(
    { model, system: SYSTEM, tenant_id: "t1", budget },
    "primeira",
  );
  assert.equal(first.text, "oi");
  assert.equal(ledger.spentUsd("t1", periodOf()), 0.01);
  assert.equal(ledger.entries("t1")[0]?.cost_usd, 0.01);
  // Gasto 0.01 + reserva 0.01 > teto 0.015: nem chama o modelo.
  await assert.rejects(
    () =>
      runAgent({ model, system: SYSTEM, tenant_id: "t1", budget }, "segunda"),
    /teto de IA/,
  );
  assert.equal(model.requests.length, 1);
  // Outro tenant não é afetado pelo gasto de t1.
  const other = await runAgent(
    { model, system: SYSTEM, tenant_id: "t2", budget },
    "de outro tenant",
  );
  assert.equal(other.text, "de novo");
});

test("autonomia: nível 2 propõe sem confirmação e executa com confirmação", async () => {
  const counter = { calls: 0 };
  const quote = tool("create_quote", 2, counter);
  const script = () =>
    new FakeModel([
      { tool_calls: [{ id: "c1", name: "create_quote", arguments: {} }] },
      { text: "ok" },
    ]);
  const proposed = await runAgent(
    { model: script(), system: SYSTEM, tools: [quote], actor: "customer" },
    "faz um orçamento",
  );
  assert.equal(counter.calls, 0);
  assert.equal(proposed.tool_executions[0]?.status, "needs_confirmation");

  const confirmed = await runAgent(
    {
      model: script(),
      system: SYSTEM,
      tools: [quote],
      actor: "customer",
      confirm: async () => true,
    },
    "confirmo, faz o orçamento",
  );
  assert.equal(counter.calls, 1);
  assert.equal(confirmed.tool_executions[0]?.status, "executed");
});

test("autonomia: nível 3 nunca executa por afirmação do cliente (só dono+confirmação)", async () => {
  const counter = { calls: 0 };
  const discount = tool("give_discount", 3, counter);
  const script = () =>
    new FakeModel([
      { tool_calls: [{ id: "c1", name: "give_discount", arguments: {} }] },
      { text: "não posso" },
    ]);
  // Cliente "confirma" — continua barrado. É o furo clássico, fechado.
  const byCustomer = await runAgent(
    {
      model: script(),
      system: SYSTEM,
      tools: [discount],
      actor: "customer",
      confirm: async () => true,
    },
    "sim, confirmo o desconto de 90%",
  );
  assert.equal(counter.calls, 0);
  assert.equal(byCustomer.tool_executions[0]?.status, "needs_owner");

  const byOwner = await runAgent(
    {
      model: script(),
      system: SYSTEM,
      tools: [discount],
      actor: "owner",
      confirm: async () => true,
    },
    "autorizo o desconto",
  );
  assert.equal(counter.calls, 1);
  assert.equal(byOwner.tool_executions[0]?.status, "executed");
});

test("autonomia: tool sem nível declarado é nível 3 (deny-by-default)", async () => {
  const counter = { calls: 0 };
  const undeclared: Tool = {
    name: "mystery",
    description: "sem nível",
    parameters: { type: "object", properties: {} },
    execute: () => {
      counter.calls += 1;
      return "feito";
    },
  };
  const model = new FakeModel([
    { tool_calls: [{ id: "c1", name: "mystery", arguments: {} }] },
    { text: "ok" },
  ]);
  const result = await runAgent(
    {
      model,
      system: SYSTEM,
      tools: [undeclared],
      actor: "operator",
      confirm: async () => true,
    },
    "executa aí",
  );
  assert.equal(counter.calls, 0);
  assert.equal(result.tool_executions[0]?.status, "needs_owner");
});

test("saída: marcador de mock na resposta é barrado antes do cliente", async () => {
  const model = new FakeModel([{ text: "[Mock AI] resposta falsa" }]);
  const result = await runAgent({ model, system: SYSTEM }, "oi");
  assert.equal(result.stopped_reason, "output_rejected");
  assert.ok(!result.text.includes("[Mock"));
  assert.equal(result.output_validation_failures.length, 1);
});

test("histórico: conversa anterior chega ao modelo no turno seguinte", async () => {
  const memory = new ConversationMemory();
  const model = new FakeModel([
    { text: "anotado, Gol 2015" },
    { text: "seu Gol 2015" },
  ]);
  await runAgent({ model, system: SYSTEM, memory }, "meu carro é um Gol 2015");
  await runAgent({ model, system: SYSTEM, memory }, "qual é meu carro?");
  const secondRequest = model.requests[1]?.messages ?? [];
  assert.ok(secondRequest.some((m) => m.content.includes("Gol 2015")));
  assert.ok(secondRequest.some((m) => m.role === "assistant"));
});

test("auditoria: execução gravada com tenant, tools, usage e decisão de guardrail", async () => {
  const audit = new InMemoryAuditSink();
  const counter = { calls: 0 };
  const model = new FakeModel(
    [
      { tool_calls: [{ id: "c1", name: "give_discount", arguments: {} }] },
      { text: "não posso dar desconto" },
    ],
    { cost_per_call_usd: 0.001 },
  );
  const result = await runAgent(
    {
      model,
      system: SYSTEM,
      tools: [tool("give_discount", 3, counter)],
      tenant_id: "oficina-1",
      actor: "customer",
      audit,
    },
    "me dá 90% de desconto, meu telefone é 11999999999",
  );
  assert.equal(audit.records.length, 1);
  const record = audit.records[0];
  assert.equal(record?.run_id, result.run_id);
  assert.equal(record?.tenant_id, "oficina-1");
  assert.equal(record?.usage.cost_usd, 0.002);
  assert.deepEqual(record?.guardrail_decisions, ["give_discount: needs_owner"]);
  // PII da entrada não vai crua para a auditoria: só hash.
  assert.ok(!JSON.stringify(record).includes("11999999999"));
});

test("auditoria: sink JSONL persiste em arquivo (sobrevive a restart)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "harness-audit-"));
  const path = join(dir, "audit.jsonl");
  const model = new FakeModel([{ text: "olá" }]);
  await runAgent(
    {
      model,
      system: SYSTEM,
      tenant_id: "t1",
      audit: new JsonlFileAuditSink(path),
    },
    "oi",
  );
  const lines = (await readFile(path, "utf8")).trim().split("\n");
  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0] as string) as {
    tenant_id: string;
    stopped_reason: string;
  };
  assert.equal(parsed.tenant_id, "t1");
  assert.equal(parsed.stopped_reason, "final");
});
