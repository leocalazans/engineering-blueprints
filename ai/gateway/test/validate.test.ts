import assert from 'node:assert/strict';
import test from 'node:test';

import { AppError } from '@blueprints/kernel/errors';

import { parseChatRequest } from '../src/validate.ts';

const base = {
  model: 'auto',
  messages: [{ role: 'user', content: [{ type: 'text', text: 'oi' }] }],
};

function issuesOf(input: unknown): readonly { field?: string; issue: string }[] {
  try {
    parseChatRequest(input);
  } catch (error) {
    assert.ok(error instanceof AppError);
    assert.equal(error.code, 'validation_failed');
    return error.details;
  }
  throw new Error('esperava validation_failed');
}

test('validate: aceita requisição mínima e normaliza stream', () => {
  const request = parseChatRequest(base);
  assert.equal(request.model, 'auto');
  assert.equal(request.stream, false);
  assert.equal(request.messages.length, 1);
});

test('validate: agrega model e messages ausentes numa única resposta', () => {
  const issues = issuesOf({});
  const fields = issues.map((issue) => issue.field).sort();

  assert.deepEqual(fields, ['messages', 'model']);
});

test('validate: rejeita role desconhecido', () => {
  const issues = issuesOf({
    model: 'auto',
    messages: [{ role: 'root', content: [{ type: 'text', text: 'x' }] }],
  });

  assert.deepEqual(issues.map((i) => i.field), ['messages[0].role']);
});

test('validate: audio é aceito quando vem com transcript', () => {
  const request = parseChatRequest({
    model: 'auto',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'audio', url: 'https://cdn/a.ogg', transcript: 'bom dia' },
          { type: 'text', text: 'resuma' },
        ],
      },
    ],
  });

  assert.equal(request.messages[0]?.content.length, 2);
});

test('validate: budget inválido não passa', () => {
  const issues = issuesOf({ ...base, budget: { max_cost_usd: -1, timeout_ms: 10 } });
  const fields = issues.map((i) => i.field).sort();

  assert.deepEqual(fields, ['budget.max_cost_usd', 'budget.timeout_ms']);
});

test('validate: tools exige o formato de função', () => {
  const issues = issuesOf({ ...base, tools: [{ name: 'buscar' }] });
  assert.deepEqual(issues.map((i) => i.field), ['tools[0]']);
});

test('validate: corpo não-objeto é bad shape, mas código continua validation_failed', () => {
  assert.throws(
    () => parseChatRequest('texto'),
    (error: unknown) => error instanceof AppError && error.code === 'validation_failed',
  );
});
