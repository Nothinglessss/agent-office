import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error The standalone adapter is plain JavaScript.
import { createBrowserCodex } from '../integrations/raft/browser-codex.mjs';

test('browser threads project verified history and only explicit scoped summaries', async () => {
  const target = '#agent-office:12345678';
  const key = '1'.repeat(32);
  const at = '2026-12-16T10:24:00Z';
  let isPublic = true;
  const get = createBrowserCodex({
    handle: 'Carnation', target, isPublic: () => isPublic,
    read: async () => [{
      key, current: true,
      candidates: [
        { id: 'aaaaaaaa', kind: 'request' }, { id: 'bbbbbbbb', kind: 'request' },
        { id: 'cccccccc', kind: 'reply' }, { id: 'dddddddd', kind: 'reply' },
      ],
      activity: [
        { at, kind: 'summary', source: 'aaaaaaaa', text: 'Checked the viewer', raw: 'private' },
        { at, kind: 'reply', source: 'cccccccc', requestId: 'aaaaaaaa' },
        { at, kind: 'reply', source: 'dddddddd', requestId: 'bbbbbbbb' },
        { at, kind: 'summary', source: 'bbbbbbbb', text: 'Scoped to a DM' },
        { at, kind: 'reasoning', source: 'aaaaaaaa', text: 'Raw reasoning' },
      ],
    }, {
      key: '2'.repeat(32),
      candidates: [{ id: 'bbbbbbbb', kind: 'request' }],
      activity: [],
    }],
    resolveMessage: async (id: string) => {
      const reply = id === 'cccccccc' || id === 'dddddddd';
      return `[target=${id === 'bbbbbbbb' ? 'dm:@owner' : target} msg=${id} time=2026-12-16 10:24:00Z type=${reply ? 'agent' : 'human'}] ${reply ? '@Carnation: Reply' : '@owner: Request'}`;
    },
  });

  const history = await get('Carnation', key);
  assert.deepEqual(history.threads.map((thread: { key: string }) => thread.key), [key]);
  assert.deepEqual(history.entries, [
    { id: 'aaaaaaaa', at, author: 'owner', kind: 'request', text: 'Request' },
    { id: 'cccccccc', at, author: 'Carnation', kind: 'reply', text: 'Reply', requestId: 'aaaaaaaa' },
    { id: 'dddddddd', at, author: 'Carnation', kind: 'reply', text: 'Reply' },
    { kind: 'summary', at, text: 'Checked the viewer', requestId: 'aaaaaaaa' },
  ]);
  assert.equal(await get('Oscar', key), null);
  assert.equal(await get('Carnation', '2'.repeat(32)), null);
  isPublic = false;
  assert.deepEqual(await get('Carnation', key), { available: false, threads: [], entries: [] });
});
