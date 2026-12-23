import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { textMessage } from "@blueprints/ai-sdk/types";
import { createWebhookHandler } from "../src/handler.ts";
import { signPayload, verifySignature } from "../src/signature.ts";
import {
  InMemoryIdentityResolver,
  MessageDedup,
  splitText,
} from "../src/types.ts";
import { WebhookChannelAdapter } from "../src/webhook.ts";
import { WhatsAppChannelAdapter } from "../src/whatsapp.ts";

test("assinatura: HMAC válido passa, adulterado e ausente falham", () => {
  const body = JSON.stringify({ id: "1", text: "oi" });
  const signature = signPayload("segredo", body);
  assert.equal(verifySignature("segredo", body, signature), true);
  assert.equal(verifySignature("segredo", `${body} `, signature), false);
  assert.equal(verifySignature("outro", body, signature), false);
  assert.equal(verifySignature("segredo", body, undefined), false);
});

test("webhook: traduz entrada e divide saída pelo limite", () => {
  const adapter = new WebhookChannelAdapter({ max_chars: 50 });
  const [inbound] = adapter.toCanonical({
    id: "m1",
    user_id: "u1",
    text: "qual o prazo?",
  });
  assert.equal(inbound?.message.channel, "api");
  assert.equal(inbound?.conversation_id, "u1");
  assert.throws(
    () => adapter.toCanonical({ id: "m2", text: "sem usuário" }),
    /validation|Dados/,
  );
  const out = adapter.toChannel(
    textMessage("assistant", "palavra ".repeat(30).trim()),
    {
      channel_user_id: "u1",
    },
  ) as readonly { to: string; text: string }[];
  assert.ok(out.length > 1);
  assert.ok(out.every((part) => part.text.length <= 50 && part.to === "u1"));
});

test("whatsapp: traduz payload Meta, ignora status, monta saída Graph", () => {
  const adapter = new WhatsAppChannelAdapter();
  const inbound = adapter.toCanonical({
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  id: "wamid.1",
                  from: "5511999999999",
                  timestamp: "1766000000",
                  type: "text",
                  text: { body: "meu carro não liga" },
                },
                {
                  id: "wamid.2",
                  from: "5511999999999",
                  timestamp: "1766000060",
                  type: "audio",
                  audio: { id: "media-1", mime_type: "audio/ogg" },
                },
              ],
              statuses: [{ id: "wamid.0", status: "delivered" }],
            },
          },
        ],
      },
    ],
  });
  assert.equal(inbound.length, 2);
  assert.equal(inbound[0]?.message.channel, "whatsapp");
  assert.equal(inbound[0]?.channel_user_id, "5511999999999");
  assert.equal(inbound[1]?.message.content[0]?.type, "audio");
  assert.deepEqual(
    adapter.toCanonical({
      entry: [{ changes: [{ value: { statuses: [] } }] }],
    }),
    [],
  );
  const out = adapter.toChannel(
    textMessage("assistant", "Pode ser bateria. Traga amanhã."),
    {
      channel_user_id: "5511999999999",
    },
  ) as readonly Record<string, unknown>[];
  assert.equal(out[0]?.["messaging_product"], "whatsapp");
  assert.deepEqual(out[0]?.["text"], {
    body: "Pode ser bateria. Traga amanhã.",
  });
});

test("dedup e split: entrega repetida e texto longo", () => {
  const dedup = new MessageDedup(2);
  assert.equal(dedup.firstSeen("a"), true);
  assert.equal(dedup.firstSeen("a"), false);
  assert.deepEqual(splitText("curto", 100), ["curto"]);
  const parts = splitText(
    "linha um\nlinha dois bem mais longa que o limite",
    20,
  );
  assert.ok(parts.every((part) => part.length <= 20));
});

test("handler HTTP real: assinatura, dedup, identidade e resposta via transporte fake", async () => {
  const sent: unknown[] = [];
  const identities = new InMemoryIdentityResolver();
  identities.link("api", "u1", { sub: "user-1", tenant_id: "oficina-1" });
  let engineCalls = 0;
  const handler = createWebhookHandler({
    adapter: new WebhookChannelAdapter(),
    transport: {
      send: async (payload) => {
        sent.push(payload);
      },
    },
    identity_resolver: identities,
    secret: "segredo-do-webhook",
    engine: async ({ inbound, identity }) => {
      engineCalls += 1;
      assert.equal(identity.tenant_id, "oficina-1");
      const text = inbound.message.content[0];
      return textMessage(
        "assistant",
        `recebido: ${text?.type === "text" ? text.text : ""}`,
      );
    },
  });
  const server = createServer((request, response) => {
    void handler(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}/webhook`;
  const post = async (body: unknown, secret?: string): Promise<Response> => {
    const raw = JSON.stringify(body);
    return fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(secret === undefined
          ? {}
          : { "x-signature": signPayload(secret, raw) }),
      },
      body: raw,
    });
  };
  try {
    // Sem assinatura: 401 no envelope do kernel, motor não roda.
    const unsigned = await post({ id: "m1", user_id: "u1", text: "oi" });
    assert.equal(unsigned.status, 401);
    assert.equal(engineCalls, 0);

    // Assinado: processa e responde pelo transporte.
    const ok = await post(
      { id: "m1", user_id: "u1", text: "oi" },
      "segredo-do-webhook",
    );
    assert.equal(ok.status, 200);
    assert.equal(engineCalls, 1);
    assert.deepEqual(sent, [{ to: "u1", text: "recebido: oi" }]);

    // Reentrega do mesmo id: 200, mas não processa de novo.
    const duplicate = await post(
      { id: "m1", user_id: "u1", text: "oi" },
      "segredo-do-webhook",
    );
    assert.equal(duplicate.status, 200);
    assert.equal(engineCalls, 1);
    assert.equal(sent.length, 1);

    // Usuário sem identidade vinculada: 200, não processa, não responde.
    const unknown = await post(
      { id: "m2", user_id: "desconhecido", text: "oi" },
      "segredo-do-webhook",
    );
    assert.equal(unknown.status, 200);
    assert.equal(engineCalls, 1);
  } finally {
    server.close();
  }
});
