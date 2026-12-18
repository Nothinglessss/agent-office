import type { RaftBoardScope } from '../../shared/protocol/queue';
import { h } from './dom';

export function createRaftBoardScope(board: 'issues' | 'queue') {
  const select = h('select.btn', { 'aria-label': board === 'issues' ? 'Issues scope' : 'Queue scope' }) as HTMLSelectElement;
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
