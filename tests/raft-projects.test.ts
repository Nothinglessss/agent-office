import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRaftProjects } from '../integrations/raft/raft-projects.mjs';

test('project views combine verified public boards and drop a board that becomes private', async () => {
  const visibility = new Map([['#agent-office', 'public'], ['#Casey', 'public'], ['#internal', 'private']]);
  const taskReads: string[] = [];
  const read = async (args: string[]) => {
    if (args[0] === 'server') {
      return [...visibility].map(([name, state]) => `${name} [${state}, joined]`)
        .concat(`Showing 1-${visibility.size} of ${visibility.size}.`).join('\n');
    }
    const name = args[3];
    taskReads.push(name);
    return `## Task Board for ${name} (1 task)\n${name}:#1 [todo] (by @owner) Current title: ${name} task`;
  };
  const projects = createRaftProjects('#agent-office', JSON.stringify([
    { channel: '#Casey', label: 'Casey' },
    { channel: '#internal', label: 'Internal' },
  ]), read);

  await projects.refresh();
  assert.deepEqual(projects.available().map(project => project.channel), ['#agent-office', '#Casey']);
  assert.equal(projects.focus('project'), '#agent-office');
  assert.equal(projects.focus('#Casey'), '#Casey');
  assert.equal(projects.focus('#internal'), null);
  assert.deepEqual(projects.board(null).items.map(item => item.ref), ['#agent-office:#1', '#Casey:#1']);
  assert.deepEqual(projects.board('#Casey').items.map(item => item.ref), ['#Casey:#1']);
  assert.ok(!taskReads.includes('#internal'));

  visibility.set('#Casey', 'private');
  await projects.refresh();
  assert.equal(projects.focus('#Casey'), null);
  assert.deepEqual(projects.board('#Casey'), { items: [], unavailable: true });
  assert.deepEqual(projects.board(null).items.map(item => item.ref), ['#agent-office:#1']);
});
