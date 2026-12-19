import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectDshProgress } from './dsh-progress.mjs';

const time = Date.parse('2026-10-01T12:00:00Z');
const frame = (type, role, content) => JSON.stringify({ type, time, data: { message: { role, content } } });
const text = text => ({ type: 'text', text });
const call = { type: 'tool-call', arguments: 'fixture tool arguments' };

test('includes pre-tool assistant text and skips other transcript material', () => {
  const result = collectDshProgress([
    frame('user/message', 'user', [text('fixture prompt')]),
    frame('assistant/message', 'assistant', [
      { type: 'reasoning', text: 'fixture reasoning' }, text('Checking the example.'), call, text('after the call'),
    ]),
    frame('assistant/message', 'assistant', [text('password: fixture-password'), call]),
    frame('assistant/message', 'assistant', [text('finished')]),
    frame('tool/result', 'tool', [text('fixture output')]),
    '{"type":"assistant/message"',
  ]);
  assert.deepEqual(result, [{ at: '2026-10-01T12:00:00.000Z', text: 'Checking the example.' }]);
});

test('bounds both text length and the number of recent entries', () => {
  const updates = Array.from({ length: 66 }, (_, i) =>
    frame('assistant/message', 'assistant', [text(`Update ${i}. ${'sample '.repeat(180)}`), call]));
  const result = collectDshProgress(updates);
  assert.equal(result.length, 60);
  assert.match(result[0].text, /^Update 6\./u);
  assert.equal(result[59].text.length, 1000);
});
