import type { WorkerInfo } from '../../shared/protocol';
import { store } from '../state';
import { h, openModal, STATUS_LABEL } from './dom';
import { raftCodexTabs } from './raft-codex-tabs';
import { subscribeRaftLiveCodex } from './raft-live-codex';

export function openRaftSession(worker: WorkerInfo) {
  const title = h('h2');
  const body = h('div.body');
  const messages = h('section.raft-live-codex.raft-codex-pane');
  const native = h('section.raft-codex-native', { 'aria-label': 'Live native Codex activity' });
  const isCodex = worker.raft?.sessionLabel?.startsWith('Codex');
  const handoff = h('details', {}, h('summary', {}, isCodex ? 'Open thread viewer over SSH' : 'SSH handoff'), body);
  const ide = h('section.raft-codex-pane', {}, native, handoff);
  if (!isCodex) handoff.open = true;
  const sessionViews = isCodex ? [raftCodexTabs(ide, messages), ide, messages] : [handoff];
  const el = h('div.modal', { role: 'dialog', 'aria-label': `${worker.name} Raft session`, style: 'width:min(42rem,100%)' },
    h('header', {}, title), ...sessionViews);
  const render = () => {
    const current = store.workers.get(worker.id);
    const label = current?.raft?.sessionLabel;
    title.textContent = `${worker.name} · ${label ?? 'Raft agent'}`;
    const activity = current ? STATUS_LABEL[current.status] ?? current.status : 'Unavailable';
    body.replaceChildren(h('p', {}, `Raft status · ${activity}`));
    if (!label || !/^[A-Za-z0-9_-]+$/.test(worker.id)) return;
    const command = isCodex ? `raft-office-session --view ${worker.id}` : `raft-office-session ${worker.id}`;
    body.append(
      h('p', {}, isCodex
        ? 'Run this in your SSH session on the agent’s Computer to read Codex threads, messages, and any available reasoning summaries.'
        : 'Run this in your SSH session on the agent’s Computer to find the current native conversation.'),
      h('pre', {}, command),
      h('button.btn', { type: 'button', onclick: async () => {
        try {
          await navigator.clipboard.writeText(command);
          feedback.textContent = 'SSH command copied';
        } catch {
          feedback.textContent = 'Select the SSH command above to copy it';
        }
      } }, isCodex ? 'Copy TUI command' : 'Copy SSH command'),
      feedback,
    );
  };
  const feedback = h('p', { role: 'status' });
  const unsubscribe = store.on('workers', render);
  const stopStream = isCodex ? subscribeRaftLiveCodex(worker.id, messages, native) : undefined;
  openModal(el, { onClose: () => { unsubscribe(); stopStream?.(); } });
  render();
}

document.addEventListener('raft-office:open-session', (event) => {
  if (!(event instanceof CustomEvent) || typeof event.detail !== 'string') return;
  const worker = store.workers.get(event.detail);
  if (worker?.raft) openRaftSession(worker);
});
