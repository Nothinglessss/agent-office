import { h } from './dom';

type Thread = { key: string; updatedAt: string; current: boolean; active: boolean };
type Entry = {
  kind: 'request' | 'reply' | 'tool' | 'completed' | 'failed' | 'interrupted' | 'summary';
  at: string;
  author?: string;
  text?: string;
  durationMs?: number;
};
type History = {
  available: boolean;
  target?: string;
  threads: Thread[];
  selected?: string;
  entries: Entry[];
};

const labels: Record<Entry['kind'], string> = {
  request: 'Request', reply: 'Codex reply', tool: 'Tool activity',
  completed: 'Turn completed', failed: 'Turn failed', interrupted: 'Turn interrupted',
  summary: 'Reasoning summary',
};

const dayAndTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const timeOnly = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function renderEntry(entry: Entry) {
  const clock = h('time', { datetime: entry.at }, timeOnly.format(new Date(entry.at)));
  const caption = entry.author ? `${labels[entry.kind]} · @${entry.author}` : labels[entry.kind];
  return h('li.raft-codex-entry', { 'data-kind': entry.kind },
    h('header.raft-codex-entry-meta', {}, h('strong', {}, caption), clock,
      entry.durationMs === undefined ? null : h('span', {}, `${(entry.durationMs / 1000).toFixed(1)} s`)),
    entry.text ? h('p', {}, entry.text) : null);
}

export function subscribeCodexHistory(agent: string, panel: HTMLElement) {
  const status = h('p', { role: 'status' }, 'Loading Codex threads…');
  const select = h('select', { 'aria-label': 'Codex thread' });
  const threadPicker = h('label.raft-codex-thread-picker', { hidden: true }, h('span', {}, 'Thread'), select);
  const summary = h('p.raft-codex-summary-status');
  const timeline = h('ol.raft-codex-history', { 'aria-label': 'Codex thread history', tabindex: 0, hidden: true });
  panel.append(status, threadPicker, summary, timeline);

  let selection = '';
  let shown = '';
  let options = '';
  let rendered = '';
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let closed = false;

  function render(history: History) {
    const thread = history.threads.find(thread => thread.key === history.selected);
    status.textContent = thread
      ? `${thread.active ? 'Receiving updates' : 'Saved history'} · ${history.target}`
      : history.available ? 'No saved Codex threads reference this Raft conversation.'
        : 'Codex thread history is unavailable for this desk.';
    threadPicker.hidden = !thread;
    timeline.hidden = !thread;
    const nextOptions = JSON.stringify(history.threads);
    if (nextOptions !== options) {
      select.replaceChildren(...history.threads.map(thread => h('option', { value: thread.key },
        `${thread.current ? 'Current thread' : 'Saved thread'} · ${dayAndTime.format(new Date(thread.updatedAt))}`)));
      options = nextOptions;
    }
    select.value = history.selected ?? '';
    summary.textContent = thread && !history.entries.some(entry => entry.kind === 'summary')
      ? 'No saved reasoning summaries in this thread history.' : '';

    const nextEntries = JSON.stringify(history.entries);
    if (nextEntries !== rendered || shown !== history.selected) {
      const follow = shown !== history.selected || timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight < 40;
      const scrollTop = timeline.scrollTop;
      timeline.replaceChildren(...history.entries.map(renderEntry));
      timeline.scrollTop = follow ? timeline.scrollHeight : scrollTop;
      rendered = nextEntries;
      shown = history.selected ?? '';
    }
  }

  async function update() {
    if (closed) return;
    clearTimeout(timer);
    request?.abort();
    const current = new AbortController();
    request = current;
    const params = new URLSearchParams({ agent });
    if (selection) params.set('thread', selection);
    try {
      const response = await fetch(`/raft-codex-history.json?${params}`, { signal: current.signal, cache: 'no-store' });
      if (current.signal.aborted) return;
      if (response.status === 404 && selection) {
        selection = '';
        void update();
        return;
      }
      if (!response.ok) throw new Error('Codex thread history is unavailable');
      const history = await response.json() as History;
      if (!current.signal.aborted) render(history);
    } catch {
      if (!current.signal.aborted) render({ available: false, threads: [], entries: [] });
    } finally {
      if (!closed && !current.signal.aborted) timer = setTimeout(update, 2300);
    }
  }

  select.addEventListener('change', () => {
    selection = select.value;
    status.textContent = 'Loading thread…';
    timeline.hidden = true;
    summary.textContent = '';
    void update();
  });
  void update();
  return () => {
    closed = true;
    clearTimeout(timer);
    request?.abort();
  };
}
