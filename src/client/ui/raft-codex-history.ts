import { h } from './dom';

type Thread = { key: string; updatedAt: string; current: boolean; active: boolean };
type Entry = {
  kind: 'request' | 'reply' | 'tool' | 'completed' | 'failed' | 'interrupted' | 'summary';
  at: string;
  id?: string;
  requestId?: string;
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

function evidenceList(entries: Entry[]) {
  return h('ol.raft-codex-evidence', { 'aria-label': 'Recorded activity' }, ...entries.map(renderEntry));
}

function renderRequests(entries: Entry[], expanded: Set<string>) {
  const groups = new Map<string, { request: Entry; activity: Entry[] }>();
  const other: Entry[] = [];
  for (const entry of entries) {
    if (entry.kind === 'request' && entry.id) groups.set(entry.id, { request: entry, activity: [] });
  }
  for (const entry of entries) {
    if (entry.kind === 'request' && entry.id) continue;
    const group = entry.requestId && groups.get(entry.requestId);
    if (group) group.activity.push(entry);
    else other.push(entry);
  }

  const cards = [...groups.entries()].reverse().map(([id, { request, activity }]) => {
    const heading = (request.text ?? '').replace(/\s+/g, ' ').trim();
    const title = heading.length > 125 ? heading.slice(0, 122).trimEnd() + '…' : heading;
    const latestReply = activity.filter(entry => entry.kind === 'reply' && entry.text).at(-1);
    return h('li.raft-codex-request', {},
      h('details', { 'data-request': id, open: expanded.has(id) },
        h('summary', {}, h('strong', {}, title || 'Recorded request'),
          h('small', {}, dayAndTime.format(new Date(request.at)))),
        evidenceList([request, ...activity])),
      latestReply?.text ? h('p.raft-codex-reply-preview', {}, latestReply.text.slice(0, 220)
        + (latestReply.text.length > 220 ? '…' : '')) : null);
  });
  if (other.length) {
    cards.push(h('li.raft-codex-request', {},
      h('details', { 'data-request': 'unlinked', open: expanded.has('unlinked') },
        h('summary', {}, h('strong', {}, 'Activity without a verified request'),
          h('small', {}, String(other.length))),
        evidenceList(other))));
  }
  return cards;
}

export function subscribeCodexHistory(agent: string, panel: HTMLElement) {
  const status = h('p', { role: 'status' }, 'Loading Codex threads…');
  const select = h('select', { 'aria-label': 'Codex thread' });
  const threadPicker = h('label.raft-codex-thread-picker', { hidden: true }, h('span', {}, 'Thread'), select);
  const summary = h('p.raft-codex-summary-status');
  const byRequest = h('button.btn', { type: 'button', 'aria-pressed': 'true' }, 'By request');
  const byTime = h('button.btn', { type: 'button', 'aria-pressed': 'false' }, 'Timeline');
  const views = h('div.raft-codex-history-controls', { role: 'group', 'aria-label': 'History view', hidden: true }, byRequest, byTime);
  const timeline = h('ol.raft-codex-history', { 'aria-label': 'Codex thread history', tabindex: 0, hidden: true });
  panel.append(status, threadPicker, views, summary, timeline);

  let selection = '';
  let shown = '';
  let options = '';
  let rendered = '';
  let entries: Entry[] = [];
  let grouped = true;
  let expanded = new Set<string>();
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let closed = false;

  function renderEntries(reset = false) {
    const focused = timeline.contains(document.activeElement) && document.activeElement?.closest('summary')
      ?.parentElement?.dataset.request;
    if (reset) expanded = new Set();
    else if (grouped && timeline.classList.contains('by-request')) {
      expanded = new Set([...timeline.querySelectorAll<HTMLDetailsElement>('details[open]')]
        .flatMap(detail => detail.dataset.request ? [detail.dataset.request] : []));
    }
    const follow = !grouped && (reset || timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight < 40);
    const scrollTop = reset ? 0 : timeline.scrollTop;
    timeline.classList.toggle('by-request', grouped);
    timeline.replaceChildren(...(grouped ? renderRequests(entries, expanded) : entries.map(renderEntry)));
    timeline.scrollTop = follow ? timeline.scrollHeight : scrollTop;
    if (focused) {
      [...timeline.querySelectorAll<HTMLDetailsElement>('details')].find(detail => detail.dataset.request === focused)
        ?.querySelector('summary')?.focus({ preventScroll: true });
    }
  }

  function selectView(nextGrouped: boolean) {
    if (grouped === nextGrouped) return;
    if (grouped) {
      expanded = new Set([...timeline.querySelectorAll<HTMLDetailsElement>('details[open]')]
        .flatMap(detail => detail.dataset.request ? [detail.dataset.request] : []));
    }
    grouped = nextGrouped;
    byRequest.setAttribute('aria-pressed', String(grouped));
    byTime.setAttribute('aria-pressed', String(!grouped));
    renderEntries();
    timeline.scrollTop = grouped ? 0 : timeline.scrollHeight;
  }
  byRequest.addEventListener('click', () => selectView(true));
  byTime.addEventListener('click', () => selectView(false));

  function render(history: History) {
    const thread = history.threads.find(thread => thread.key === history.selected);
    status.textContent = thread
      ? `${thread.active ? 'Receiving updates' : 'Saved history'} · ${history.target}`
      : history.available ? 'No saved Codex threads reference this Raft conversation.'
        : 'Codex thread history is unavailable for this desk.';
    threadPicker.hidden = !thread;
    timeline.hidden = !thread;
    views.hidden = !thread;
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
      entries = history.entries;
      renderEntries(shown !== history.selected);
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
    views.hidden = true;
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
