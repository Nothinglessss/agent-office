const sensitive = /(?:sk[-_][\w-]{16,}|gh[pousr]_[a-z0-9]{16,}|github_pat_[a-z0-9_]+|xox[baprs]-[a-z0-9-]+|AKIA[A-Z0-9]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:authorization|api[ _-]?key|access[ _-]?token|password)\s*[:=]\s*\S+)/i;

export function parseLiveMessage(text, candidate, target, handle) {
  const [first, ...rest] = text.trimEnd().split('\n');
  const header = first.match(/^\[target=(\S+) msg=([a-f0-9]{8}) time=(\d{4}-\d\d-\d\d \d\d:\d\d:\d\dZ) type=(human|agent)( frames=1)?\] @([^\s:]+)(?: \([^\n]+?\))?(?::(.*))?$/u);
  if (!header || header[1] !== target || header[2] !== candidate.id) return null;
  const [, , id, at, type, framed, author, firstLine] = header;
  if (candidate.kind === 'request' ? type !== 'human' : type !== 'agent' || author !== handle) return null;
  const parts = [firstLine?.replace(/^ /, '') ?? ''];
  for (const line of rest) {
    if (framed && /^\[raft [a-z-]+\b/.test(line)) break;
    if (!line.startsWith('  │')) return null;
    parts.push(line.slice(3).replace(/^ /, ''));
  }
  const body = parts.join('\n').trim();
  if (!body) return null;
  return {
    id, at: at.replace(' ', 'T'), author, kind: candidate.kind,
    text: sensitive.test(body) ? '[Open Raft to read this message.]' : body.slice(0, 2400),
  };
}

const sourceKinds = { request: 'request', tool: 'request', completed: 'request', failed: 'request', interrupted: 'request', reply: 'reply' };

function publicActivity(events, cache) {
  if (!Array.isArray(events)) return [];
  return events.flatMap(event => {
    if (!event || !Object.hasOwn(sourceKinds, event.kind)) return [];
    if (cache.get(event.source)?.kind !== sourceKinds[event.kind]) return [];
    if (typeof event.at !== 'string' ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(event.at)) return [];
    return [{
      at: event.at, kind: event.kind,
      ...(Number.isSafeInteger(event.durationMs) && event.durationMs >= 0
        ? { durationMs: event.durationMs } : {}),
    }];
  }).slice(-18);
}

export function createLiveCodex({ handle, target, isPublic, read, resolveMessage, serverUrl }) {
  const enabled = /^[A-Za-z0-9_-]+$/.test(handle ?? '') && /^#[a-z0-9-]+:[a-f0-9]{8}$/.test(target ?? '');
  const empty = { available: false, active: false, messages: [], activity: [] };
  const cache = new Map();
  let reading;
  let recent;
  let readAt = 0;

  async function poll() {
    const value = await read();
    if (!value.available || value.target !== target) return empty;
    const candidates = value.candidates.filter(row =>
      /^[a-f0-9]{8}$/.test(row.id) && ['request', 'reply'].includes(row.kind)).slice(-15);
    for (const id of cache.keys()) {
      if (!candidates.some(candidate => candidate.id === id)) cache.delete(id);
    }
    for (const row of candidates) {
      if (cache.has(row.id)) continue;
      // Raft is authoritative for the audience and content of a message.
      const text = await resolveMessage(row.id);
      cache.set(row.id, parseLiveMessage(text, row, target, handle));
    }
    return {
      available: true, active: cache.get(value.activeSource)?.kind === 'request', target, serverUrl,
      activity: publicActivity(value.activity, cache),
      messages: candidates.map(row => cache.get(row.id)).filter(Boolean)
        .sort((a, b) => a.at.localeCompare(b.at)),
    };
  }

  return async function getLiveCodex(agent) {
    if (!enabled || agent !== handle) return null;
    if (!isPublic(target.split(':')[0])) return empty;
    if (!reading && Date.now() - readAt >= 1400) {
      reading = poll()
        .then(value => { recent = value; })
        .catch(() => { recent = empty; })
        .finally(() => { readAt = Date.now(); reading = undefined; });
    }
    await reading;
    return isPublic(target.split(':')[0]) ? recent ?? empty : empty;
  };
}
