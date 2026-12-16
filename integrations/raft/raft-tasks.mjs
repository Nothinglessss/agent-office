const statuses = 'backlog|todo|in_progress|in_review|done|closed';
export const taskChannelPattern = /^#[a-z0-9-]+$/i;

// This reads the CLI’s bounded public-board listing, never task bodies or runtime notes.
export function parseTaskBoard(channel, stdout) {
  const lines = stdout.trimEnd().split('\n');
  if (lines[0] === `No tasks in ${channel}.` || lines[0] === `## Task Board for ${channel} (0 tasks)`) return [];
  const heading = lines[0].match(/^## Task Board for (#[a-z0-9-]+) \((\d+) tasks?\)$/i);
  if (heading?.[1] !== channel) throw new Error('Unexpected Raft task board');
  const prefix = new RegExp(`^(#[a-zA-Z0-9-]+):#(\\d+) \\[(${statuses})\\](?: → (@[^\\s]+))? `);
  const tasks = lines.flatMap(line => {
    const match = line.match(prefix);
    if (match?.[1] !== channel) return [];
    const titleIndex = line.indexOf(' Current title: ', match[0].length - 1);
    if (titleIndex < 0) return [];
    const [, , number, status, assignee] = match;
    return [{ ref: `${channel}:#${number}`, title: line.slice(titleIndex + ' Current title: '.length), status, assignee }];
  });
  if (tasks.length !== Number(heading[2]) || new Set(tasks.map(task => task.ref)).size !== tasks.length) {
    throw new Error('Incomplete Raft task board');
  }
  return tasks;
}

export async function readPublicTaskBoard(channel, read) {
  if (!taskChannelPattern.test(channel)) throw new Error('Invalid Raft task channel');
  const isPublic = async () => {
    const channels = await read(['server', 'info', '--channels', '--query', channel.slice(1)]);
    return channels.split('\n').some(line => line.startsWith(`${channel} [public,`));
  };
  if (!await isPublic()) throw new Error('Raft board is unavailable');
  const items = parseTaskBoard(channel, await read(['task', 'list', '--target', channel, '--status', 'all']));
  if (!await isPublic()) throw new Error('Raft board is unavailable');
  return { channel, items };
}
