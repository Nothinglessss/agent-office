import type { RaftQueueItem } from '../../shared/protocol/queue';
import { activeRaftTasks, RAFT_TASK_LABEL } from '../../shared/raft-queue';
import { store } from '../state';
import { h, openModal } from './dom';
import { createRaftBoardScope } from './raft-board-scope';

export function openRaftQueue() {
  const body = h('div.body.queue');
  const scope = createRaftBoardScope('queue');
  const header = h('h2', {}, 'Raft task queue');
  const boardLink = h('a.btn', { target: '_blank', rel: 'noopener noreferrer' }, 'Open Raft Tasks ↗') as HTMLAnchorElement;
  const el = h('div.modal', { role: 'dialog', 'aria-label': 'Raft task queue', style: 'width:min(800px,100%)' },
    h('header', {}, header, scope.select), body,
    h('footer', {}, boardLink));
  const completed = h('details');
  completed.append(h('summary', {}, 'Completed and closed'));
  function list(items: RaftQueueItem[]) {
    return h('ul.queue-list', {}, ...items.map(task => {
      const copy = h('button.btn.small', { type: 'button', 'aria-label': `Copy Raft task reference ${task.ref}`, onclick: async () => {
        try {
          await navigator.clipboard.writeText(task.ref);
          copy.textContent = 'Copied';
        } catch {
          copy.textContent = 'Select reference to copy';
        }
      } }, 'Copy reference');
      const url = store.queue.raftBoard?.tasksUrl;
      const search = url ? new URL(url) : null;
      search?.searchParams.set('q', task.title);
      return h('li.queue-task',
        {},
        h('div.queue-title', {}, search ? h('a', { href: search.href, target: '_blank', rel: 'noopener noreferrer' }, task.title) : task.title),
        h('div.queue-meta', {}, h('code', {}, task.ref), ` · ${RAFT_TASK_LABEL[task.status]} · ${task.assignee ?? 'Unassigned'}`),
        copy);
    }));
  }
  const render = () => {
    const board = store.queue.raftBoard;
    scope.update(board?.workView);
    boardLink.href = board?.tasksUrl ?? 'https://app.raft.build/';
    header.textContent = board?.channel ? `Raft task queue · ${board.channel}` : 'Raft task queue · All projects';
    if (!board?.channel && !board?.channels?.length) {
      body.replaceChildren(h('p', {}, board?.unavailable ? 'Raft task board unavailable' : 'Loading the Raft task board…'));
      return;
    }
    const live = activeRaftTasks(board.items);
    body.replaceChildren(live.length ? list(live) : h('p', {}, 'No open Raft tasks'));
    if (board.unavailable) body.prepend(h('p', {}, 'Some project boards are unavailable.'));
    const past = board.items.filter(task => ['done', 'closed'].includes(task.status));
    if (past.length) {
      completed.querySelector('ul')?.remove();
      completed.append(list(past));
      body.append(completed);
    }
  };
  const unsubscribe = store.on('queue', render);
  openModal(el, { onClose: unsubscribe });
  render();
}
