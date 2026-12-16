import type { QueueState, RaftQueueItem, RaftTaskStatus } from './protocol/queue.js';

export const RAFT_TASK_LABEL: Record<RaftTaskStatus, string> = {
  in_progress: 'In progress',
  in_review: 'In review',
  todo: 'To do',
  backlog: 'Backlog',
  done: 'Done',
  closed: 'Closed',
};

const priority = Object.keys(RAFT_TASK_LABEL) as RaftTaskStatus[];

export function activeRaftTasks(items: RaftQueueItem[]) {
  return items.filter(task => !['done', 'closed'].includes(task.status)).sort(
    (a, b) => priority.indexOf(a.status) - priority.indexOf(b.status),
  );
}

export function queueOpenCount(state: QueueState) {
  return state.raftBoard ? activeRaftTasks(state.raftBoard.items).length : state.tasks.filter(task => task.status !== 'done').length;
}
