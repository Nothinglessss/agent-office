import { watch } from 'node:fs';
import { homedir } from 'node:os';
import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createBrowserCodex } from './browser-codex.mjs';
import { createLiveCodex } from './live-codex.mjs';
import { createGitHubIssueFeed } from './github-issues.mjs';
import { createDeskProjection, parseRoster } from './roster.mjs';
import { createRosterStream } from './roster-stream.mjs';
import { readPublicTaskBoard } from './raft-tasks.mjs';
import { WebSocketServer } from 'ws';

const exec = promisify(execFile);
const base = fileURLToPath(new URL('.', import.meta.url));
const publicDir = resolve(base, '../../dist/public');
const welcome = JSON.parse(await readFile(resolve(base, 'welcome.json'), 'utf8'));
const raft = process.argv[2] ?? 'raft';
const sessionAgents = process.env.RAFT_OFFICE_SESSION_AGENTS;
const avatarModel = process.env.RAFT_OFFICE_AVATAR_GLB;
const avatarHandle = avatarModel && process.env.RAFT_OFFICE_AVATAR_HANDLE;
const taskChannel = process.env.RAFT_OFFICE_TASK_CHANNEL;
const raftServerSlug = process.env.RAFT_OFFICE_SERVER_SLUG;
const tasksUrl = raftServerSlug && /^[a-z0-9-]+$/.test(raftServerSlug)
  ? `https://app.raft.build/s/${raftServerSlug}/tasks`
  : undefined;
const readRaft = async args => (await exec(raft, args, { timeout: 8000, maxBuffer: 256 * 1024 })).stdout;
async function readSessionLabels() {
  if (!sessionAgents) return {};
  try {
    const { stdout } = await exec('python3', [resolve(base, 'raft-office-session'), '--viewer', '--agents', sessionAgents], {
      timeout: 3500, maxBuffer: 16 * 1024,
    });
    return JSON.parse(stdout);
  } catch {
    return {};
  }
}
const port = Number(process.env.RAFT_OFFICE_PORT ?? 48600);
const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
const sockets = new WebSocketServer({ noServer: true, maxPayload: 16384 });
const reconcileMs = 30000;
const minReadGapMs = 5000;
const harnessStatePath = resolve(process.env.RAFT_OFFICE_HARNESS_STATE ??
  resolve(homedir(), '.codex/semantic-development/v34-state.json'));
let snapshot = { schemaVersion: 1, agents: [], observedAt: null, feedHealth: 'stale' };
const projectDesks = createDeskProjection(avatarHandle);
const rosterStream = createRosterStream(snapshot);
setInterval(() => rosterStream.keepAlive(), 20000).unref();

function send(ws, message) {
  if (ws.readyState !== 1) return;
  if (ws.bufferedAmount > 256 * 1024) { ws.terminate(); return; }
  ws.send(JSON.stringify(message));
}

const workViews = new WeakMap();
const unconnectedPulls = { ...welcome.pulls, readOnly: true, emptyNote: 'GitHub pull requests are not connected.' };
let raftBoard;
let boardVerifiedAt = 0;
const liveCodexHandle = process.env.RAFT_OFFICE_CODEX_LIVE_HANDLE;
const liveCodexTarget = process.env.RAFT_OFFICE_CODEX_LIVE_TARGET;
const sessionScope = {
  handle: liveCodexHandle,
  target: liveCodexTarget,
  isPublic: channel => taskChannel === channel && raftBoard?.channel === channel && Date.now() - boardVerifiedAt < 45000,
  resolveMessage: id => readRaft(['message', 'resolve', id]),
};
const codexHistory = createBrowserCodex({
  ...sessionScope,
  read: async () => {
    if (!sessionAgents) return [];
    const { stdout } = await exec('python3',
      [resolve(base, 'browser_codex.py'), sessionAgents, liveCodexHandle, liveCodexTarget],
      { timeout: 6000, maxBuffer: 2 * 1024 * 1024 });
    return JSON.parse(stdout);
  },
});
const liveCodex = createLiveCodex({
  ...sessionScope,
  serverUrl: tasksUrl?.replace(/\/tasks$/, ''),
  read: async () => {
    if (!sessionAgents) return { available: false };
    const { stdout } = await exec('python3',
      [resolve(base, 'live_codex.py'), sessionAgents, liveCodexHandle, liveCodexTarget],
      { timeout: 2200, maxBuffer: 128 * 1024 });
    return JSON.parse(stdout);
  },
});
function boardView(ws, board) {
  if (!taskChannel) return undefined;
  const view = workViews.get(ws);
  const focused = view?.focus === 'project';
  return { scope: focused && !view.across.has(board) ? 'project' : 'all', focused };
}
function issueState(ws) {
  return { ...(issues?.snapshot() ?? welcome.issues), workView: boardView(ws, 'issues') };
}
function queueState(ws) {
  if (!taskChannel) return welcome.queue;
  return { ...welcome.queue, raftBoard: { ...(raftBoard ?? { items: [] }), workView: boardView(ws, 'queue') } };
}
function pushWorkView(ws) {
  send(ws, { t: 'gh.issues', state: issueState(ws) });
  send(ws, { t: 'queue', state: queueState(ws) });
}
function updateQueue() {
  for (const ws of sockets.clients) send(ws, { t: 'queue', state: queueState(ws) });
}
async function refreshTaskBoard() {
  if (!taskChannel) return;
  try {
    raftBoard = { ...await readPublicTaskBoard(taskChannel, readRaft), tasksUrl };
    boardVerifiedAt = Date.now();
  } catch {
    // Drop cached task metadata whenever the public board cannot be verified.
    raftBoard = { items: [], unavailable: true };
  }
  updateQueue();
}

const issues = createGitHubIssueFeed(process.env.RAFT_OFFICE_GITHUB_REPO, () => {
  for (const ws of sockets.clients) send(ws, { t: 'gh.issues', state: issueState(ws) });
});

let busy = false;
let pending = false;
let timer;
let lastReadStartedAt = 0;

function schedule(delay) {
  clearTimeout(timer);
  timer = setTimeout(refresh, delay);
  timer.unref();
}

function notifyChange() {
  if (pending) return;
  pending = true;
  if (!busy) schedule(Math.max(250, lastReadStartedAt + minReadGapMs - Date.now()));
}

async function refresh() {
  if (busy) return;
  busy = true;
  pending = false;
  lastReadStartedAt = Date.now();
  const priorWorkers = projectDesks(snapshot);
  try {
    const [stdout, labels] = await Promise.all([
      readRaft(['server', 'info', '--agents']),
      readSessionLabels(),
      refreshTaskBoard(),
    ]);
    const agents = parseRoster(stdout).map(agent => {
      const label = Object.hasOwn(labels, agent.handle) ? labels[agent.handle] : undefined;
      return agent.accountState === 'active' && label ? { ...agent, sessionLabel: label } : agent;
    });
    snapshot = {
      schemaVersion: 1, agents, observedAt: new Date().toISOString(), feedHealth: 'fresh',
      ...(raftBoard?.channel ? { workViewChannel: raftBoard.channel } : {}),
    };
  } catch {
    if (snapshot.feedHealth !== 'stale' || snapshot.observedAt === null) console.error('Raft roster refresh failed');
    snapshot = {
      ...snapshot,
      agents: snapshot.agents.map(({ sessionLabel: _, ...agent }) => agent),
      workViewChannel: raftBoard?.channel,
      feedHealth: 'stale',
    };
  } finally {
    const workers = projectDesks(snapshot);
    const ids = new Set(workers.map(({ id }) => id));
    const previousById = new Map(priorWorkers.map((worker) => [worker.id, worker]));
    for (const ws of sockets.clients) {
      for (const worker of workers) {
        if (JSON.stringify(worker) !== JSON.stringify(previousById.get(worker.id))) {
          send(ws, { t: 'worker.update', worker });
        }
      }
      for (const { id } of priorWorkers) {
        if (!ids.has(id)) send(ws, { t: 'worker.remove', workerId: id });
      }
    }
    rosterStream.update(snapshot);
    busy = false;
    if (pending) {
      pending = false;
      notifyChange();
    } else {
      schedule(reconcileMs);
    }
  }
}

const mimes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.png': 'image/png',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const viewFiles = new Map([['/raft-view.js', 'raft-view.js'], ['/raft-view.css', 'raft-view.css']]);
const avatarFiles = new Map();
if (avatarHandle) {
  avatarFiles.set('/raft-avatar.glb', resolve(avatarModel));
  const preview = process.env.RAFT_OFFICE_AVATAR_PREVIEW;
  if (preview) avatarFiles.set('/raft-avatar-preview.png', resolve(preview));
}

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), display-capture=()');
  res.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws://127.0.0.1:${port} ws://localhost:${port}; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'`);
  if (!allowedHosts.has(req.headers.host)) return res.writeHead(403).end();
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();

  try {
    const url = new URL(req.url, 'http://local');
    const path = decodeURIComponent(url.pathname);
    if (path === '/raft-codex-history.json') {
      const history = await codexHistory(url.searchParams.get('agent'), url.searchParams.get('thread'));
      if (!history) return res.writeHead(404).end();
      return res.writeHead(200, { 'content-type': mimes['.json'], 'cache-control': 'no-store' })
        .end(req.method === 'HEAD' ? '' : JSON.stringify(history));
    }
    if (path === '/raft-codex-live.json') {
      const stream = await liveCodex(url.searchParams.get('agent'));
      if (!stream) return res.writeHead(404).end();
      return res.writeHead(200, { 'content-type': mimes['.json'], 'cache-control': 'no-store' })
        .end(req.method === 'HEAD' ? '' : JSON.stringify(stream));
    }
    if (path === '/raft-roster.events') {
      if (req.method !== 'GET') return res.writeHead(405).end();
      rosterStream.subscribe(res);
      return;
    }
    if (path === '/api/whoami' || path === '/raft-roster.json') {
      const body = path === '/api/whoami' ? { ok: true, me: welcome.me } : snapshot;
      return res.writeHead(200, { 'content-type': mimes['.json'], 'cache-control': 'no-store' })
        .end(req.method === 'HEAD' ? '' : JSON.stringify(body));
    }
    const viewFile = viewFiles.get(path);
    const avatarFile = avatarFiles.get(path);
    const entry = path === '/' ? 'index.html' : path === '/lite' ? 'lite.html' : null;
    const file = avatarFile ?? (viewFile ? resolve(base, viewFile) : resolve(publicDir, entry ?? `.${path}`));
    if (!avatarFile && !viewFile && !file.startsWith(publicDir + sep)) return res.writeHead(404).end();
    if (!(await stat(file)).isFile()) return res.writeHead(404).end();
    let body = await readFile(file);
    if (entry) {
      body = body.toString().replace('</head>', '<link rel="stylesheet" href="/raft-view.css"><script src="/raft-view.js"></script></head>');
    }
    res.writeHead(200, { 'content-type': mimes[extname(avatarFile ? path : file)] ?? 'application/octet-stream',
      'cache-control': path.startsWith('/assets/') ? 'public, max-age=86400' : 'no-store' });
    res.end(req.method === 'HEAD' ? '' : body);
  } catch {
    res.writeHead(404).end();
  }
});

server.on('upgrade', (req, socket, head) => {
  const host = req.headers.host;
  if (!allowedHosts.has(host) || req.headers.origin !== `http://${host}` ||
      req.url?.split('?')[0] !== '/ws' || sockets.clients.size >= 12) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  sockets.handleUpgrade(req, socket, head, (ws) => {
    const workers = projectDesks(snapshot);
    const url = new URL(req.url, 'http://local');
    workViews.set(ws, {
      focus: taskChannel && url.searchParams.get('raftView') === 'project' ? 'project' : 'all',
      across: new Set(),
    });
    send(ws, {
      ...welcome,
      project: { ...welcome.project, raftViewer: true },
      issues: issueState(ws),
      pulls: unconnectedPulls,
      queue: queueState(ws),
      floors: [{ ...welcome.floors[0], workers: workers.length,
        busy: workers.filter(({ status }) => status === 'working').length }],
      workers,
    });
    ws.on('error', () => ws.terminate());
    ws.on('message', (raw) => {
      try {
        const message = JSON.parse(raw);
        if (message?.t === 'ping' && Number.isFinite(message.at)) {
          send(ws, { t: 'pong', at: message.at, now: Date.now() });
        } else if (message?.t === 'raft.view' && taskChannel && ['all', 'project'].includes(message.view)) {
          workViews.set(ws, { focus: message.view, across: new Set() });
          pushWorkView(ws);
        } else if (message?.t === 'raft.board-scope' && taskChannel &&
            ['issues', 'queue'].includes(message.board) && ['all', 'project'].includes(message.scope)) {
          const view = workViews.get(ws);
          if (view.focus !== 'project') return;
          if (message.scope === 'all') view.across.add(message.board);
          else view.across.delete(message.board);
          if (message.board === 'issues') send(ws, { t: 'gh.issues', state: issueState(ws) });
          else send(ws, { t: 'queue', state: queueState(ws) });
        } else if (message?.t === 'gh.refresh') {
          void issues?.refresh();
        } else if (typeof message?.t === 'string' &&
            /^(gh\.|queue\.|worker\.|term\.|station\.|chat$|floor\.)/.test(message.t)) {
          send(ws, { t: 'toast', level: 'info', text: 'Read-only trial. Manage agents in Raft.' });
        }
      } catch { /* Malformed frames have no effect. */ }
    });
  });
});

await refresh();
if (!snapshot.observedAt) process.exit(1);
try {
  const harnessChanges = watch(dirname(harnessStatePath), { persistent: false }, (_kind, filename) => {
    if (filename === basename(harnessStatePath)) notifyChange();
  });
  harnessChanges.on('error', () => console.error('Harness event watch unavailable'));
} catch {
  console.error('Harness event watch unavailable');
}
// A separate authenticated Raft App receiver can invalidate the cache without exposing this viewer.
process.on('SIGUSR2', notifyChange);
server.listen(port, '127.0.0.1', () => console.log(`Raft Agent Office listening on 127.0.0.1:${port}`));
