/**
 * Composition root + borda HTTP do exemplo.
 *
 * Um artefato de deploy, três módulos (catalog, orders, billing) falando
 * só pelas APIs públicas e por evento. Borda HTTP traduz claims do kernel
 * (headers `x-sub`, `x-tenant-id`, `x-scopes` neste exemplo — em produção,
 * JWT validado virando as mesmas claims) e erro para o envelope do kernel.
 *
 * Rotas:
 *   GET  /healthz | /readyz
 *   POST /catalog/items        GET /catalog/items
 *   POST /orders               GET /orders        GET /orders/:id
 *   GET  /billing/invoices
 *
 * @module example-modular-monolith/app
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Claims } from "@blueprints/kernel/auth";
import { parseClaims } from "@blueprints/kernel/auth";
import {
  methodNotAllowed,
  notFound,
  toEnvelope,
  validationFailed,
} from "@blueprints/kernel/errors";
import {
  healthReport,
  httpStatusForReport,
  liveness,
} from "@blueprints/kernel/health";
import { createBillingApi } from "./modules/billing/api/billing-api.ts";
import { MemoryBillingRepository } from "./modules/billing/infra/memory-repo.ts";
import { createCatalogApi } from "./modules/catalog/api/catalog-api.ts";
import { MemoryCatalogRepository } from "./modules/catalog/infra/memory-repo.ts";
import { createOrdersApi } from "./modules/orders/api/orders-api.ts";
import { MemoryOrdersRepository } from "./modules/orders/infra/memory-repo.ts";
import { EventBus } from "./platform/events.ts";

export interface ModularMonolith {
  readonly catalog: ReturnType<typeof createCatalogApi>;
  readonly orders: ReturnType<typeof createOrdersApi>;
  readonly billing: ReturnType<typeof createBillingApi>;
  readonly events: EventBus;
  readonly handler: (
    request: IncomingMessage,
    response: ServerResponse,
  ) => Promise<void>;
}

const SERVICE = "example-modular-monolith";
const VERSION = "0.1.0";

function claimsOf(request: IncomingMessage): Claims {
  const header = (name: string): string => {
    const value = request.headers[name];
    return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
  };
  return parseClaims({
    sub: header("x-sub"),
    tenant_id: header("x-tenant-id"),
    scopes: header("x-scopes")
      .split(",")
      .map((scope) => scope.trim())
      .filter(Boolean),
    exp: Math.floor(Date.now() / 1000) + 3600,
    iss: "example-modular-monolith",
  });
}

async function readJson(
  request: IncomingMessage,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (raw.trim().length === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw validationFailed([{ field: "body", issue: "JSON inválido" }]);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw validationFailed([{ field: "body", issue: "objeto esperado" }]);
  }
  return parsed as Record<string, unknown>;
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

export function createApp(): ModularMonolith {
  const events = new EventBus();
  const catalog = createCatalogApi(new MemoryCatalogRepository());
  const billing = createBillingApi(new MemoryBillingRepository());
  const orders = createOrdersApi({
    repo: new MemoryOrdersRepository(),
    catalog,
    events,
  });
  events.subscribe("order.placed.v1", billing.onOrderPlaced);
  const startedAt = performance.now();

  const handler = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const path = url.pathname;
    const method = request.method ?? "GET";
    const requestId = `req_${Math.random().toString(36).slice(2, 10)}`;
    try {
      if (path === "/healthz") {
        sendJson(response, 200, liveness(SERVICE, VERSION));
        return;
      }
      if (path === "/readyz") {
        const report = await healthReport({
          service: SERVICE,
          version: VERSION,
          started_at: startedAt,
          checks: [{ name: "event-bus", run: async () => undefined }],
        });
        sendJson(response, httpStatusForReport(report), report);
        return;
      }
      const claims = claimsOf(request);
      if (path === "/catalog/items" && method === "POST") {
        const body = await readJson(request);
        const item = catalog.createItem(claims, {
          name: typeof body["name"] === "string" ? body["name"] : "",
          price_cents:
            typeof body["price_cents"] === "number" ? body["price_cents"] : -1,
          stock: typeof body["stock"] === "number" ? body["stock"] : -1,
        });
        sendJson(response, 201, item);
        return;
      }
      if (path === "/catalog/items" && method === "GET") {
        sendJson(response, 200, { items: catalog.listItems(claims) });
        return;
      }
      if (path === "/orders" && method === "POST") {
        const body = await readJson(request);
        const lines = Array.isArray(body["lines"])
          ? body["lines"].map((line) => {
              const record =
                typeof line === "object" && line !== null
                  ? (line as Record<string, unknown>)
                  : {};
              return {
                item_id:
                  typeof record["item_id"] === "string"
                    ? record["item_id"]
                    : "",
                quantity:
                  typeof record["quantity"] === "number"
                    ? record["quantity"]
                    : 0,
              };
            })
          : [];
        const order = await orders.placeOrder(claims, { lines });
        sendJson(response, 201, order);
        return;
      }
      if (path === "/orders" && method === "GET") {
        sendJson(response, 200, { orders: orders.listOrders(claims) });
        return;
      }
      const orderMatch = path.match(/^\/orders\/([^/]+)$/);
      if (orderMatch !== null && method === "GET") {
        sendJson(
          response,
          200,
          orders.getOrder(claims, orderMatch[1] as string),
        );
        return;
      }
      if (path === "/billing/invoices" && method === "GET") {
        sendJson(response, 200, { invoices: billing.listInvoices(claims) });
        return;
      }
      if (
        path === "/catalog/items" ||
        path === "/orders" ||
        path === "/billing/invoices" ||
        orderMatch !== null
      ) {
        throw methodNotAllowed(`Método ${method} não permitido em ${path}.`);
      }
      throw notFound("Rota");
    } catch (error) {
      const envelope = toEnvelope(error, {
        service: SERVICE,
        version: VERSION,
        request_id: requestId,
      });
      const status =
        envelope.error.code === "validation_failed"
          ? 422
          : envelope.error.code === "unauthorized"
            ? 401
            : envelope.error.code === "forbidden"
              ? 403
              : envelope.error.code === "not_found"
                ? 404
                : envelope.error.code === "conflict"
                  ? 409
                  : envelope.error.code === "method_not_allowed"
                    ? 405
                    : 500;
      sendJson(response, status, envelope);
    }
  };

  return { catalog, orders, billing, events, handler };
}
