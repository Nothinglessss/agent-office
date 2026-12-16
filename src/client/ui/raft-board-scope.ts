import type { RaftBoardScope } from '../../shared/protocol/queue';
import { h } from './dom';

export function createRaftBoardScope(board: 'issues' | 'pulls' | 'queue') {
  const labels = { issues: 'Issues scope', pulls: 'Pull requests scope', queue: 'Queue scope' };
  const select = h('select.btn', { 'aria-label': labels[board] }) as HTMLSelectElement;
  select.append(new Option('Across projects', 'all'), new Option('Focused project', 'project'));
  select.addEventListener('change', () => document.dispatchEvent(
    new CustomEvent('raft-office:board-scope', { detail: { board, scope: select.value } }),
  ));
  select.classList.add('hidden');
  return {
    select,
    update(view?: RaftBoardScope) {
      select.classList.toggle('hidden', !view);
      select.value = view?.scope ?? 'all';
      select.disabled = !view?.focused;
    },
  };
}
