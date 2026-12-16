import { readPublicTaskBoards, taskChannelPattern } from './raft-tasks.mjs';

export function createRaftProjects(primaryChannel, config, read) {
  const projects = new Map();
  if (primaryChannel) projects.set(primaryChannel, { channel: primaryChannel, label: 'Agent Office' });
  const additional = config ? JSON.parse(config) : [];
  if (!Array.isArray(additional)) throw new Error('RAFT_OFFICE_PROJECTS must be an array');
  for (const { channel, label } of additional) {
    if (typeof channel !== 'string' || !taskChannelPattern.test(channel) ||
        typeof label !== 'string' || !label.trim() || label.length > 80 || projects.has(channel)) {
      throw new Error('Invalid or repeated Raft project source');
    }
    projects.set(channel, { channel, label });
  }

  let boards = new Map();
  let verifiedAt = 0;

  return {
    enabled: projects.size > 0,
    available: () => [...projects.values()].filter(({ channel }) => boards.has(channel)),
    focus(view) {
      const channel = view === 'project' ? primaryChannel : view;
      return boards.has(channel) ? channel : null;
    },
    isPublic: (channel) => boards.has(channel) && Date.now() - verifiedAt < 45000,
    async refresh() {
      const next = await readPublicTaskBoards([...projects.keys()], read);
      boards = new Map(next.map(board => [board.channel, board]));
      verifiedAt = Date.now();
    },
    board(channel) {
      if (channel) return boards.get(channel) ?? { items: [], unavailable: true };
      if (projects.size === 1 && boards.size === 1) return boards.values().next().value;
      return {
        channels: [...boards.keys()],
        items: [...boards.values()].flatMap(board => board.items),
        unavailable: Boolean(verifiedAt) && boards.size < projects.size,
      };
    },
  };
}
