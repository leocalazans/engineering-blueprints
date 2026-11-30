import assert from 'node:assert/strict';
import test from 'node:test';

import { createGatewayClient } from '../src/client.ts';
import { messageText, textMessage } from '../src/types.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function sseResponse(frames: readonly string[]): Response {
  const body = frames.map((frame) => `data: ${frame}\n\n`).join('');
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

const request = {
  model: 'auto',
  messages: [textMessage('user', 'resuma este contrato')],
  task: 'summarize',
  metadata: { tenant_id: 't1' },
} as const;

test('chat: devolve resposta tipada com uso e custo', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const client = createGatewayClient({
    base_url: 'https://ai.internal/v1/',
    api_key: 'app_key',
    fetch: async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return jsonResponse({
        id: 'cmpl_1',
        model: 'deepseek/v4',
        provider: 'openrouter',
        message: textMessage('assistant', 'Resumo curto.'),
        finish_reason: 'stop',
        usage: { input_tokens: 120, output_tokens: 30, cost_usd: 0.00042 },
        latency_ms: 812,
        request_id: 'req_1',
      });
    },
  });

  const response = await client.chat(request);

  assert.equal(calls[0]?.url, 'https://ai.internal/v1/chat');
  assert.equal(response.message.role, 'assistant');
  assert.equal(messageText(response.message), 'Resumo curto.');
  assert.equal(response.usage.cost_usd, 0.00042);

  const sentHeaders = new Headers(calls[0]?.init.headers);
  assert.equal(sentHeaders.get('authorization'), 'Bearer app_key');
});

test('chat: envelope de erro do kernel vira AppError com o mesmo code', async () => {
  const client = createGatewayClient({
    base_url: 'http://localhost:8787/v1',
    api_key: 'k',
    fetch: async () =>
      jsonResponse(
        {
          error: {
            code: 'rate_limited',
            message: 'consome cota do tenant',
            request_id: 'req_2',
            retryable: true,
            details: [],
          },
          meta: { service: 'gateway', version: '0.1.0', at: '2026-11-30T12:00:00.000Z' },
        },
        429,
      ),
  });

  await assert.rejects(
    () => client.chat(request),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal((error as { code?: string }).code, 'rate_limited');
      assert.equal((error as { retryable?: boolean }).retryable, true);
      return true;
    },
  );
});

test('chat: resposta 500 sem envelope vira upstream_error', async () => {
  const client = createGatewayClient({
    base_url: 'http://localhost:8787/v1',
    api_key: 'k',
    fetch: async () => new Response('<html>boom</html>', { status: 500 }),
  });

  await assert.rejects(
    () => client.chat(request),
    (error: unknown) => (error as { code?: string }).code === 'upstream_error',
  );
});

test('chatStream: entrega deltas, uso e done em ordem', async () => {
  const client = createGatewayClient({
    base_url: 'http://localhost:8787/v1',
    api_key: 'k',
    fetch: async () =>
      sseResponse([
        JSON.stringify({ type: 'delta', text: 'Olá' }),
        JSON.stringify({ type: 'delta', text: ', mundo' }),
        JSON.stringify({
          type: 'usage',
          usage: { input_tokens: 10, output_tokens: 2, cost_usd: 0.00001 },
        }),
        JSON.stringify({ type: 'done', id: 'cmpl_2', model: 'x/y' }),
        '[DONE]',
      ]),
  });

  const events = [];
  for await (const event of client.chatStream(request)) events.push(event);

  assert.deepEqual(
    events.map((event) => event.type),
    ['delta', 'delta', 'usage', 'done'],
  );
  const text = events
    .filter((event): event is Extract<typeof event, { type: 'delta' }> => event.type === 'delta')
    .map((event) => event.text)
    .join('');
  assert.equal(text, 'Olá, mundo');
});

test('chatStream: frame inválido gera evento de erro, não exceção', async () => {
  const client = createGatewayClient({
    base_url: 'http://localhost:8787/v1',
    api_key: 'k',
    fetch: async () => sseResponse(['{quebrado']),
  });

  const events = [];
  for await (const event of client.chatStream(request)) events.push(event);

  assert.equal(events[0]?.type, 'error');
});

test('types: messageText ignora partes não textuais', () => {
  const message = {
    role: 'user' as const,
    content: [
      { type: 'text' as const, text: 'descreva' },
      { type: 'image' as const, url: 'https://cdn/x.png' },
    ],
  };
  assert.equal(messageText(message), 'descreva');
});
