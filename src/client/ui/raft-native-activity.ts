import { h } from './dom';

const labels = {
  request: 'Request received',
  tool: 'Tool work started',
  reply: 'Reply sent to Raft',
  completed: 'Turn completed',
  failed: 'Turn failed',
  interrupted: 'Turn interrupted',
};

export type NativeActivity = { kind: keyof typeof labels; at: string; durationMs?: number };

export function renderNativeActivity(
  panel: HTMLElement, available: boolean, active: boolean, target: string | undefined, events: NativeActivity[],
) {
  const status = available ? active ? 'Codex is working' : 'Waiting for the next request' : 'Live Codex activity is unavailable';
  const rows = events.map(event => {
    const date = new Date(event.at);
    const clock = Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString(
      [], { hour: '2-digit', minute: '2-digit', second: '2-digit' },
    );
    const duration = event.durationMs === undefined ? undefined : `${(event.durationMs / 1000).toFixed(1)}s`;
    return h('li.raft-native-event', {},
      h('time', { datetime: event.at }, clock),
      h('strong', {}, labels[event.kind]),
      duration === undefined ? undefined : h('span.raft-native-duration', {}, duration),
    );
  });
  const oldLog = panel.querySelector('ol');
  const scroll = oldLog?.scrollTop ?? 0;
  const atEnd = !oldLog || oldLog.scrollHeight - scroll - oldLog.clientHeight < 40;
  const children: HTMLElement[] = [h('p.raft-native-status', { role: 'status' }, status)];
  if (target) children.push(h('p.raft-live-scope', {}, target));
  if (rows.length) {
    children.push(h('ol.raft-native-events', { 'aria-label': 'Native Codex events' }, ...rows));
  } else if (available) {
    children.push(h('p', {}, 'Codex activity from this Raft thread will appear here.'));
  }
  panel.replaceChildren(...children);
  const log = panel.querySelector('ol');
  if (log) log.scrollTop = atEnd ? log.scrollHeight : scroll;
}
