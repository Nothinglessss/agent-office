import type { WorkerInfo } from '../../shared/protocol';
import { store } from '../state';
import { h, openModal, STATUS_LABEL } from './dom';

export function openRaftSession(worker: WorkerInfo) {
  const title = h('h2');
  const body = h('div.body');
  const el = h('div.modal', { role: 'dialog', 'aria-label': `${worker.name} Raft session`, style: 'width:min(36rem,100%)' },
    h('header', {}, title), body);
  const render = () => {
    const current = store.workers.get(worker.id);
    const label = current?.raft?.sessionLabel;
    title.textContent = `${worker.name} · ${label ?? 'Raft agent'}`;
    const activity = current ? STATUS_LABEL[current.status] ?? current.status : 'Unavailable';
    body.replaceChildren(h('p', {}, `Raft status · ${activity}`));
    if (!label) return;
    const command = `raft-office-session ${worker.id}`;
    body.append(
      h('p', {}, 'Run this in your SSH session on the agent’s Computer to find the current native conversation.'),
      h('pre', {}, command),
      h('button.btn', { type: 'button', onclick: async () => {
        try {
          await navigator.clipboard.writeText(command);
          feedback.textContent = 'SSH command copied';
        } catch {
          feedback.textContent = 'Select the SSH command above to copy it';
        }
      } }, 'Copy SSH command'),
      feedback,
    );
  };
  const feedback = h('p', { role: 'status' });
  const unsubscribe = store.on('workers', render);
  openModal(el, { onClose: unsubscribe });
  render();
}

document.addEventListener('raft-office:open-session', (event) => {
  if (!(event instanceof CustomEvent) || typeof event.detail !== 'string') return;
  const worker = store.workers.get(event.detail);
  if (worker?.raft) openRaftSession(worker);
});
