const knownStates = new Set(['online', 'idle', 'starting', 'working', 'thinking', 'offline', 'blocked', 'error']);

export function parseRoster(stdout) {
  const agents = [];
  const seen = new Set();
  const lines = stdout.split('\n');
  for (const line of lines) {
    if (!line.startsWith('@')) continue;
    const start = line.match(/^@([^\s]+)\s+\((active|inactive);\s*([\w-]+)(?=[:)])/u);
    if (!start) throw new Error('Unexpected roster format');
    const [, handle, accountState, token] = start;
    if (seen.has(handle)) throw new Error('Repeated agent');
    seen.add(handle);
    // The text format does not guarantee a delimiter inside status details. Project
    // optional metadata only if the recognized token leads directly to the closing header.
    const computer = line.slice(start[0].length)
      .match(/^\) \[computer: "([^"\r\n]*)"\](?:$| — )/u)?.[1] ?? null;
    const reported = token.toLowerCase();
    const rawStateRecognized = knownStates.has(reported);
    const runtimeState = accountState === 'inactive' && reported === 'offline' ? 'inactive'
      : rawStateRecognized ? reported : 'unknown';
    agents.push({ id: handle, handle, accountState, computer, runtimeState, rawStateRecognized });
  }
  const page = stdout.match(/^Showing (\d+)-(\d+) of (\d+)\./m);
  const complete = page && Number(page[1]) === (agents.length ? 1 : 0)
    && Number(page[2]) === agents.length && Number(page[3]) === agents.length;
  if (!complete) throw new Error('Incomplete Raft roster');
  return agents;
}

const colors = {
  starting: '#adb5bd', idle: '#168965', working: '#c48b29', offline: '#697587',
};

export function createDeskProjection(avatarHandle) {
  const desks = new Map();
  return ({ agents, feedHealth }) => {
    const ids = new Set(agents.map(({ id }) => id));
    for (const id of desks.keys()) if (!ids.has(id)) desks.delete(id);
    const available = Array.from({ length: 16 }, (_, i) => i + 1)
      .filter((desk) => ![...desks.values()].includes(desk));
    for (const { id } of agents) {
      if (!desks.has(id) && available.length) desks.set(id, available.shift());
    }
    return agents.flatMap(({ id, handle, runtimeState, sessionLabel }) => {
      // The stock client renders other status labels in its neutral resting pose.
      const state = feedHealth === 'fresh' ? runtimeState : 'unknown';
      const status = state === 'thinking' ? 'working' : state;
      const desk = desks.get(id);
      if (!desk) return [];
      const raft = { ...(sessionLabel ? { sessionLabel } : {}), ...(handle === avatarHandle ? { customAvatar: true } : {}) };
      return [{ id, raft, kind: 'agent', deskId: `desk-${desk}`, name: `@${handle}`, color: colors[status] ?? colors.starting,
        status, acked: true, createdBy: 'Raft', createdAt: 0, cols: 80, rows: 24, viewers: [], viewerIds: [] }];
    });
  };
}
