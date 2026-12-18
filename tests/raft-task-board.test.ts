import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTaskBoard, readPublicTaskBoard } from '../integrations/raft/raft-tasks.mjs';

const heading = '## Task Board for #office (2 tasks)';
const boardText = [
  heading,
  '#office:#2 [in_progress] → @Carnation (by @owner) source=1a2b3c4d rev=1 Current title: Verify the office',
  '  Current description: This is not part of the queue card.',
  '#office:#3 [todo] (by @owner) source=2a3b4c5d rev=0 Current title: Review the board',
].join('\n');

test('a Raft board projects public task titles, exact statuses and assignees', () => {
  assert.deepEqual(parseTaskBoard('#office', boardText), [
    { ref: '#office:#2', title: 'Verify the office', status: 'in_progress', assignee: '@Carnation' },
    { ref: '#office:#3', title: 'Review the board', status: 'todo', assignee: undefined },
  ]);
  assert.throws(() => parseTaskBoard('#office', boardText.replace(heading, heading.replace('2', '3'))), /Incomplete/);
  assert.throws(() => parseTaskBoard('#different', boardText), /Unexpected/);
});

test('a Raft board stops showing projected tasks when its public visibility changes', async () => {
  const answers = ['#office [public, joined]', boardText, '#office [private, joined]'];
  await assert.rejects(readPublicTaskBoard('#office', async () => answers.shift()), /unavailable/);
  assert.equal(answers.length, 0);
});

test('framed task listings expose titles without descriptions', () => {
  const output = [heading,
    '#office:#2 [in_progress] → @Carnation (by @owner) source=1a2b3c4d',
    '  title:', '  │ Verify the office', '  description:', '  │ Ignore this description',
    '#office:#3 [todo] (by @owner) source=2a3b4c5d', '  │ Review the board',
  ].join('\n');
  assert.deepEqual(parseTaskBoard('#office', output), parseTaskBoard('#office', boardText));
});
