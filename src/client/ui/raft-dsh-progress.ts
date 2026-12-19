import { h } from './dom';

interface ProgressEntry {
  at: string;
  text: string;
}

export function subscribeDshProgress(agent: string, section: HTMLElement) {
  const endpoint = `/raft-dsh-progress.json?agent=${encodeURIComponent(agent)}`;
  const heading = h('h3', {}, 'Live progress');
  const entries = h('ul.raft-dsh-progress');
  const status = h('p', { role: 'status' }, 'Loading progress…');
  const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });
  const controller = new AbortController();
  let timer: number | undefined;
  let previous = '';
  section.append(heading, status, entries);

  const refresh = async () => {
    try {
      const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error('Progress request failed');
      const projection = await response.json() as { entries: ProgressEntry[]; available?: boolean };
      const next = JSON.stringify(projection);
      if (previous !== next) {
        previous = next;
        status.hidden = projection.entries.length > 0;
        status.textContent = projection.available === false ? 'Progress is temporarily unavailable.' : 'No progress updates yet.';
        entries.replaceChildren(...projection.entries.map(entry => h('li', {},
          h('time', { dateTime: entry.at }, clock.format(new Date(entry.at))),
          h('p', {}, entry.text))));
      }
    } catch {
      if (controller.signal.aborted) return;
      previous = '';
      status.hidden = false;
      status.textContent = 'Progress is temporarily unavailable.';
      entries.replaceChildren();
    }
    if (!controller.signal.aborted) timer = window.setTimeout(() => { void refresh(); }, 3000);
  };
  void refresh();
  return () => {
    controller.abort();
    window.clearTimeout(timer);
  };
}
