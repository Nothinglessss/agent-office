const statuses = 'backlog|todo|in_progress|in_review|done|closed';
export const taskChannelPattern = /^#[a-z0-9-]+$/i;

// This reads the CLI’s bounded public-board listing, never task bodies or runtime notes.
export function parseTaskBoard(channel, stdout) {
  const lines = stdout.trimEnd().split('\n');
  if (lines[0] === `No tasks in ${channel}.` || lines[0] === `## Task Board for ${channel} (0 tasks)`) return [];
  const heading = lines[0].match(/^## Task Board for (#[a-z0-9-]+) \((\d+) tasks?\)$/i);
  if (heading?.[1] !== channel) throw new Error('Unexpected Raft task board');
  const prefix = new RegExp(`^(#[a-zA-Z0-9-]+):#(\\d+) \\[(${statuses})\\](?: → (@[^\\s]+))? `);
  const tasks = lines.flatMap((line, index) => {
    const match = line.match(prefix);
    if (match?.[1] !== channel) return [];
    const titleIndex = line.indexOf(' Current title: ', match[0].length - 1);
    const next = lines[index + 1];
    const title = titleIndex >= 0 ? line.slice(titleIndex + ' Current title: '.length)
      : lines[index + (next === '  title:' ? 2 : 1)]?.match(/^  │ (.*)$/u)?.[1];
    if (!title) return [];
    const [, , number, status, assignee] = match;
    return [{ ref: `${channel}:#${number}`, title, status, assignee }];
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

async function listPublicChannels(read) {
  const publicChannels = new Set();
  let offset = 0;
  do {
    const args = ['server', 'info', '--channels'];
    if (offset) args.push('--offset', String(offset));
    const snapshot = await read(args);
    const page = snapshot.match(/^Showing (\d+)-(\d+) of (\d+)\./m);
    if (!page || Number(page[1]) !== offset + 1 || Number(page[2]) < Number(page[1]) || Number(page[2]) > Number(page[3])) {
      throw new Error('Incomplete Raft channel inventory');
    }
    for (const match of snapshot.matchAll(/^(#[a-zA-Z0-9-]+) \[public,/gm)) publicChannels.add(match[1]);
    offset = Number(page[2]) === Number(page[3]) ? 0 : Number(page[2]);
  } while (offset);
  return publicChannels;
}

export async function readPublicTaskBoards(channels, read) {
  try {
    const before = await listPublicChannels(read);
    const eligible = channels.filter(channel => taskChannelPattern.test(channel) && before.has(channel));
    const boards = [];
    for (let offset = 0; offset < eligible.length; offset += 3) {
      const results = await Promise.allSettled(eligible.slice(offset, offset + 3).map(async channel => ({
        channel,
        items: parseTaskBoard(channel, await read(['task', 'list', '--target', channel, '--status', 'all'])),
      })));
      for (const result of results) if (result.status === 'fulfilled') boards.push(result.value);
    }
    const after = await listPublicChannels(read);
    return boards.filter(({ channel }) => after.has(channel));
  } catch {
    return [];
  }
}
