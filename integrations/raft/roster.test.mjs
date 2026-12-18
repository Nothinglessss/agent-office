import assert from 'node:assert/strict';
import test from 'node:test';
import { createDeskProjection } from './roster.mjs';

test('a listed agent keeps its desk through activity changes and a feed outage', () => {
  const project = createDeskProjection();
  const projectAgent = (runtimeState, feedHealth = 'fresh') => project({
    feedHealth,
    agents: [{ id: 'agent', handle: 'agent', runtimeState }],
  });
  const [first] = projectAgent('working');
  for (const status of ['idle', 'online', 'offline', 'inactive', 'blocked', 'error']) {
    const [worker] = projectAgent(status);
    assert.equal(worker.deskId, first.deskId);
    assert.equal(worker.status, status);
  }
  const [stale] = projectAgent('working', 'stale');
  assert.equal(stale.deskId, first.deskId);
  assert.equal(stale.status, 'unknown');
  assert.equal(projectAgent('thinking')[0].status, 'working');
  assert.deepEqual(project({ agents: [], feedHealth: 'fresh' }), []);
});
