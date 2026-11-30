import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AppError,
  asAppError,
  httpStatusFor,
  isRetryableCode,
  notFound,
  rateLimited,
  toEnvelope,
  validationFailed,
} from '../src/errors.ts';

const ctx = {
  service: 'api',
  version: '1.2.3',
  request_id: 'req_abc',
  at: '2026-11-30T12:00:00.000Z',
} as const;

test('envelope: preserva code, request_id e meta', () => {
  const envelope = toEnvelope(notFound('Pedido'), ctx);

  assert.equal(envelope.error.code, 'not_found');
  assert.equal(envelope.error.request_id, 'req_abc');
  assert.equal(envelope.error.retryable, false);
  assert.deepEqual(envelope.meta, {
    service: 'api',
    version: '1.2.3',
    at: '2026-11-30T12:00:00.000Z',
  });
});

test('envelope: erro desconhecido vira internal_error sem vazar a mensagem', () => {
  const envelope = toEnvelope(new Error('relation "users" does not exist'), ctx);

  assert.equal(envelope.error.code, 'internal_error');
  assert.equal(envelope.error.message, 'Erro interno. Tente novamente mais tarde.');
  assert.ok(!JSON.stringify(envelope).includes('relation "users"'));
});

test('envelope: expose_internal revela a mensagem em ambiente de debug', () => {
  const envelope = toEnvelope(new Error('detalhe técnico'), { ...ctx, expose_internal: true });

  assert.equal(envelope.error.message, 'detalhe técnico');
});

test('envelope: publicMessage tem precedência sobre message', () => {
  const error = new AppError('forbidden', 'scope reports:write ausente', {
    publicMessage: 'Você não tem permissão para esta ação.',
  });
  const envelope = toEnvelope(error, ctx);

  assert.equal(envelope.error.message, 'Você não tem permissão para esta ação.');
});

test('envelope: detalhes de validação sobrevivem', () => {
  const envelope = toEnvelope(
    validationFailed([
      { field: 'email', issue: 'formato inválido' },
      { field: 'age', issue: 'deve ser inteiro' },
    ]),
    ctx,
  );

  assert.equal(envelope.error.code, 'validation_failed');
  assert.equal(envelope.error.details.length, 2);
  assert.equal(httpStatusFor('validation_failed'), 422);
});

test('retryable: só rate_limited e upstream_error', () => {
  assert.equal(isRetryableCode('rate_limited'), true);
  assert.equal(isRetryableCode('upstream_error'), true);
  assert.equal(isRetryableCode('internal_error'), false);
  assert.equal(isRetryableCode('not_found'), false);
});

test('rateLimited: expõe Retry-After e é retryable', () => {
  const error = rateLimited(30);

  assert.equal(error.status, 429);
  assert.equal(error.retryable, true);
  assert.equal(error.headers?.['retry-after'], '30');
  assert.equal(toEnvelope(error, ctx).error.retryable, true);
});

test('asAppError: normaliza string e Error', () => {
  assert.equal(asAppError('falhou').code, 'internal_error');
  assert.equal(asAppError(new TypeError('x')).code, 'internal_error');
  assert.equal(asAppError(notFound()).code, 'not_found');
});

test('AppError: status derivado do code', () => {
  assert.equal(new AppError('unauthorized', 'x').status, 401);
  assert.equal(new AppError('conflict', 'x').status, 409);
  assert.equal(new AppError('internal_error', 'x').status, 500);
});
