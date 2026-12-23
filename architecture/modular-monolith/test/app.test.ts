import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { Claims } from "@blueprints/kernel/auth";
import { createApp } from "../src/app.ts";
import { makeEvent } from "../src/platform/events.ts";

function claims(
  tenantId: string,
  scopes: readonly string[] = ["catalog:*", "orders:*", "billing:*"],
): Claims {
  return {
    sub: "user-1",
    tenant_id: tenantId,
    scopes,
    exp: Math.floor(Date.now() / 1000) + 3600,
    iss: "test",
  };
}

test("fluxo ponta a ponta: catalog reserva → orders → evento → billing cobra", async () => {
  const app = createApp();
  const tenant = claims("oficina-1");
  const item = app.catalog.createItem(tenant, {
    name: "Pastilha de freio",
    price_cents: 18_990,
    stock: 4,
  });
  const order = await app.orders.placeOrder(tenant, {
    lines: [{ item_id: item.id, quantity: 2 }],
  });
  assert.equal(order.total_cents, 37_980);
  // Estoque debitado pela API pública do catalog.
  assert.equal(app.catalog.listItems(tenant)[0]?.stock, 2);
  // Billing cobrou ao consumir o evento — sem orders conhecer billing.
  const invoices = app.billing.listInvoices(tenant);
  assert.equal(invoices.length, 1);
  assert.equal(invoices[0]?.order_id, order.id);
  assert.equal(invoices[0]?.amount_cents, 37_980);
  assert.equal(invoices[0]?.status, "pending");
});

test("evento reentregue não cobra duas vezes (idempotência do consumidor)", async () => {
  const app = createApp();
  const tenant = claims("oficina-1");
  const item = app.catalog.createItem(tenant, {
    name: "Óleo 5W30",
    price_cents: 4_500,
    stock: 10,
  });
  const order = await app.orders.placeOrder(tenant, {
    lines: [{ item_id: item.id, quantity: 1 }],
  });
  // Relay caiu após entregar e reentrega o mesmo fato:
  await app.events.redeliver(
    makeEvent("order.placed.v1", "oficina-1", "orders", {
      order_id: order.id,
      total_cents: order.total_cents,
    }),
  );
  assert.equal(app.billing.listInvoices(tenant).length, 1);
});

test("isolamento entre tenants: item/pedido/cobrança de A são invisíveis para B", async () => {
  const app = createApp();
  const a = claims("oficina-a");
  const b = claims("oficina-b");
  const item = app.catalog.createItem(a, {
    name: "Amortecedor",
    price_cents: 35_000,
    stock: 2,
  });
  const order = await app.orders.placeOrder(a, {
    lines: [{ item_id: item.id, quantity: 1 }],
  });
  assert.deepEqual(app.catalog.listItems(b), []);
  assert.deepEqual(app.orders.listOrders(b), []);
  assert.deepEqual(app.billing.listInvoices(b), []);
  // Leitura por id cruzando tenant: not_found, nunca 403 que confirma existência.
  assert.throws(() => app.orders.getOrder(b, order.id), /não encontrado/);
  await assert.rejects(
    () =>
      app.orders.placeOrder(b, { lines: [{ item_id: item.id, quantity: 1 }] }),
    /não encontrado/,
  );
});

test("estoque insuficiente e scope ausente falham com erro do kernel", async () => {
  const app = createApp();
  const tenant = claims("oficina-1");
  const item = app.catalog.createItem(tenant, {
    name: "Correia",
    price_cents: 9_000,
    stock: 1,
  });
  await assert.rejects(
    () =>
      app.orders.placeOrder(tenant, {
        lines: [{ item_id: item.id, quantity: 5 }],
      }),
    /Estoque insuficiente/,
  );
  const semScope = claims("oficina-1", ["catalog:read"]);
  assert.throws(
    () =>
      app.catalog.createItem(semScope, { name: "X", price_cents: 1, stock: 1 }),
    /Scope ausente/,
  );
});

test("HTTP real: health, criação, pedido, cobrança e envelope de erro", async () => {
  const app = createApp();
  const server = createServer((request, response) => {
    void app.handler(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const headers = {
    "content-type": "application/json",
    "x-sub": "user-1",
    "x-tenant-id": "oficina-http",
    "x-scopes": "catalog:*,orders:*,billing:*",
  };
  try {
    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
    assert.equal(((await health.json()) as { status: string }).status, "ok");

    const created = await fetch(`${base}/catalog/items`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Filtro de óleo",
        price_cents: 2_500,
        stock: 3,
      }),
    });
    assert.equal(created.status, 201);
    const item = (await created.json()) as { id: string };

    const placed = await fetch(`${base}/orders`, {
      method: "POST",
      headers,
      body: JSON.stringify({ lines: [{ item_id: item.id, quantity: 2 }] }),
    });
    assert.equal(placed.status, 201);
    const order = (await placed.json()) as { id: string; total_cents: number };
    assert.equal(order.total_cents, 5_000);

    const invoices = await fetch(`${base}/billing/invoices`, { headers });
    const invoiceBody = (await invoices.json()) as {
      invoices: { amount_cents: number }[];
    };
    assert.equal(invoiceBody.invoices[0]?.amount_cents, 5_000);

    // Sem claims: 401 no envelope único do kernel.
    const anonymous = await fetch(`${base}/catalog/items`);
    assert.equal(anonymous.status, 401);
    const envelope = (await anonymous.json()) as {
      error: { code: string; request_id: string };
    };
    assert.equal(envelope.error.code, "unauthorized");
    assert.ok(envelope.error.request_id.length > 0);

    const missing = await fetch(`${base}/rota-que-nao-existe`, { headers });
    assert.equal(missing.status, 404);
  } finally {
    server.close();
  }
});
