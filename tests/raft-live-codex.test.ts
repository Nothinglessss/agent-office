import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveCodex, parseLiveMessage } from '../integrations/raft/live-codex.mjs';

const target = '#agent-office:c65aeccc';
const message = (scope: string, id: string, type: string, author: string, text: string) =>
  `[target=${scope} msg=${id} time=2026-12-16 09:45:18Z type=${type}] @${author}: ${text}`;

test('live Codex only displays canonical messages from the approved channel thread', async () => {
  let visible = false;
  let calls = 0;
  const get = createLiveCodex({
    handle: 'Carnation', target, serverUrl: 'https://app.raft.build/s/test',
    isPublic: (channel: string) => visible && channel === '#agent-office',
    read: async () => ({
      available: true, target, active: true,
      candidates: [{ id: '11111111', kind: 'request' }, { id: '22222222', kind: 'reply' }],
    }),
    resolveMessage: async (id: string) => {
      calls++;
      return id === '11111111'
        ? message(target, id, 'human', 'jamesie', 'What changed?\n  │ Is the queue live?')
        : message('dm:@owner', id, 'agent', 'Carnation', 'A private reply');
    },
  });
  assert.equal(await get('Oscar'), null);
  assert.deepEqual(await get('Carnation'), { available: false, active: false, messages: [] });
  assert.equal(calls, 0);
  visible = true;
  const [first, second] = await Promise.all([get('Carnation'), get('Carnation')]);
  assert.deepEqual(first, second);
  assert.equal(calls, 2);
  assert.equal(first.active, true);
  assert.deepEqual(first.messages.map((item: { text: string }) => item.text), ['What changed?\nIs the queue live?']);
  visible = false;
  assert.deepEqual(await get('Carnation'), { available: false, active: false, messages: [] });
});

test('live Codex rejects an unrelated sender and masks credential-shaped text', () => {
  const candidate = { id: '11111111', kind: 'reply' };
  assert.equal(parseLiveMessage(message(target, candidate.id, 'agent', 'Oscar', 'Unrelated reply'), candidate, target, 'Carnation'), null);
  const messageWithSecret = message(target, candidate.id, 'agent', 'Carnation', 'api key: synthetic-secret-test');
  assert.equal(parseLiveMessage(messageWithSecret, candidate, target, 'Carnation')?.text, '[Open Raft to read this message.]');
});
