import assert from 'node:assert/strict';
import test from 'node:test';

import { CHANNELS, ROLES, messageText, textMessage } from '../src/types.ts';
import type { CanonicalMessage } from '../src/types.ts';

test('types: textMessage monta mensagem canônica de um part', () => {
  assert.deepEqual(textMessage('user', 'oi'), {
    role: 'user',
    content: [{ type: 'text', text: 'oi' }],
  });
});

test('types: messageText concatena textos na ordem e ignora vazios e não-texto', () => {
  const message: CanonicalMessage = {
    role: 'assistant',
    content: [
      { type: 'text', text: 'primeiro' },
      { type: 'image', url: 'https://cdn/x.png' },
      { type: 'text', text: '' },
      { type: 'tool_call', id: 'c1', name: 'buscar', arguments: {} },
      { type: 'text', text: 'segundo' },
    ],
  };
  assert.equal(messageText(message), 'primeiro\nsegundo');
});

test('types: vocabulário de roles e canais é fechado', () => {
  assert.deepEqual([...ROLES], ['system', 'user', 'assistant', 'tool']);
  assert.ok(CHANNELS.includes('whatsapp'));
  assert.equal(new Set(CHANNELS).size, CHANNELS.length);
});
