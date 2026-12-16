import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import { test } from 'node:test';
import { createGitHubIssueFeed } from '../integrations/raft/github-issues.mjs';

test('the Raft issue board reads paged public issues and keeps its last snapshot on failure', async (t) => {
  const changes = new EventEmitter();
  const requests: URL[] = [];
  const fetchedAt = 1_800_000_000_000;
  const clock = t.mock.method(Date, 'now', () => fetchedAt);
  const issue = {
    number: 7,
    title: 'Track the office roster',
    state: 'open',
    user: { login: 'helper' },
    labels: [{ name: 'bug', color: 'abc123' }],
    assignees: [],
    created_at: '2026-12-01T12:00:00Z',
    updated_at: '2026-12-01T12:00:00Z',
    body: 'Issue description',
    comments: 1,
  };
  let unavailable = false;
  t.mock.method(globalThis, 'fetch', async (input: URL, init) => {
    const url = new URL(input);
    requests.push(url);
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(url.pathname, '/repos/example/office/issues');
    assert.equal(new Headers(init?.headers).has('authorization'), false);
    if (unavailable) return new Response('', { status: 503 });
    if (url.searchParams.get('state') === 'closed') return Response.json([]);
    if (url.searchParams.get('page') === '1') {
      return Response.json([{ ...issue, number: 6, pull_request: {} }], {
        headers: { link: '<https://api.github.com/repos/example/office/issues?page=2>; rel="next"' },
      });
    }
    return Response.json([issue]);
  });

  const update = once(changes, 'snapshot');
  const feed = createGitHubIssueFeed('example/office', (state) => changes.emit('snapshot', state));
  assert.equal(feed.snapshot().loading, true);
  const [loaded] = await update;
  assert.equal(loaded.items.length, 1);
  assert.equal(loaded.items[0].url, 'https://github.com/example/office/issues/7');
  assert.equal(loaded.items[0].labels[0].color, '#abc123');
  assert.equal(loaded.readOnly, true);
  assert.equal(loaded.fetchedAt, fetchedAt);
  assert.equal(requests.length, 3);

  await feed.refresh();
  assert.equal(requests.length, 3);
  clock.mock.mockImplementation(() => fetchedAt + 60_000);
  unavailable = true;
  const failure = once(changes, 'snapshot');
  await feed.refresh();
  const [stale] = await failure;
  assert.deepEqual(stale.items, loaded.items);
  assert.equal(stale.fetchedAt, fetchedAt);
  assert.ok(stale.error);
});
