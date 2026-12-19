import { parseLiveMessage } from './live-codex.mjs';

const keyPattern = /^[a-f0-9]{32}$/;
const timestampPattern = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/;
const activityKinds = new Set(['tool', 'completed', 'failed', 'interrupted', 'summary']);

export function createBrowserCodex({ handle, target, isPublic, read, resolveMessage }) {
  const channel = target?.split(':')[0];
  const enabled = /^[A-Za-z0-9_-]+$/.test(handle ?? '') && /^#[a-z0-9-]+:[a-f0-9]{8}$/.test(target ?? '');
  const unavailable = { available: false, threads: [], entries: [] };
  const messages = new Map();
  let refresh;
  let refreshedAt = 0;
  let history;

  function verify(candidate) {
    const { id, kind } = candidate;
    if (!/^[a-f0-9]{8}$/.test(id) || !['request', 'reply'].includes(kind)) return Promise.resolve(null);
    const key = `${kind}:${id}`;
    if (!messages.has(key)) {
      const pending = resolveMessage(id)
        .then(text => parseLiveMessage(text, candidate, target, handle))
        .catch(() => { messages.delete(key); return null; });
      messages.set(key, pending);
    }
    return messages.get(key);
  }

  async function load() {
    const raw = (await read()).filter(thread => keyPattern.test(thread.key));
    const threads = [];
    const keep = new Set();
    for (const thread of raw) {
      const verified = new Map();
      const candidates = thread.candidates;
      for (let start = 0; start < candidates.length; start += 4) {
        const batch = candidates.slice(start, start + 4);
        const results = await Promise.all(batch.map(verify));
        for (const [index, row] of results.entries()) {
          const { id, kind } = batch[index];
          keep.add(`${kind}:${id}`);
          if (row) verified.set(id, row);
        }
      }
      if (!verified.size) continue;
      const requestFor = event => verified.get(event.requestId)?.kind === 'request'
        ? { requestId: event.requestId } : {};
      const replies = new Map(thread.activity.filter(event => event.kind === 'reply')
        .map(event => [event.source, requestFor(event)]));
      const activity = thread.activity.flatMap(event => {
        if (!activityKinds.has(event.kind) || !timestampPattern.test(event.at) ||
            verified.get(event.source)?.kind !== 'request') return [];
        const { kind, at, text, durationMs } = event;
        if (kind === 'summary') return typeof text === 'string' && text
          ? [{ kind, at, text: text.slice(0, 12000), requestId: event.source }] : [];
        return [{ kind, at, requestId: event.source, ...(Number.isSafeInteger(durationMs) && durationMs >= 0 ? { durationMs } : {}) }];
      });
      const verifiedMessages = [...verified.values()].map(row => row.kind === 'reply'
        ? { ...row, ...replies.get(row.id) } : row);
      const entries = [...verifiedMessages, ...activity].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      threads.push({
        key: thread.key,
        updatedAt: entries.at(-1).at,
        current: thread.current === true,
        active: verified.get(thread.activeSource)?.kind === 'request',
        entries,
      });
    }
    for (const key of messages.keys()) {
      if (!keep.has(key)) messages.delete(key);
    }
    return threads.sort((a, b) => Number(b.current) - Number(a.current) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  return async function getHistory(agent, key) {
    if (!enabled || agent !== handle || (key && !keyPattern.test(key))) return null;
    if (!isPublic(channel)) return unavailable;
    if (!refresh && Date.now() - refreshedAt >= 4500) {
      refresh = load()
        .then(value => { history = value; })
        .catch(() => { history = undefined; })
        .finally(() => { refreshedAt = Date.now(); refresh = undefined; });
    }
    if (!history) await refresh;
    if (!history || !isPublic(channel)) return unavailable;
    const selected = key ? history.find(thread => thread.key === key) : history[0];
    if (key && !selected) return null;
    return {
      available: true, target,
      threads: history.map(({ key, updatedAt, current, active }) => ({ key, updatedAt, current, active })),
      selected: selected?.key,
      entries: selected?.entries ?? [],
    };
  };
}
