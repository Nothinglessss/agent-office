import { spawn } from 'node:child_process';
import { lstat, readFile, realpath, stat, unlink } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { createInterface } from 'node:readline';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const credentialText = /\b(?:authorization|bearer|cookie|credential|password|secret|token|api[ _-]?key)s?\b|-----BEGIN |\b[A-Za-z0-9_+/=-]{32,}\b/iu;
const maxEntries = 60;

export function collectDshProgress(lines) {
  const entries = [];
  for (const line of lines) {
    if (line.length > 2 * 1024 * 1024) continue;
    try {
      const event = JSON.parse(line);
      const message = event.data?.message;
      if (event.type !== 'assistant/message' || message?.role !== 'assistant' ||
          !Number.isSafeInteger(event.time) || event.time <= 0 || event.time > 8.64e15 ||
          !Array.isArray(message.content) || !message.content.some(block => block?.type === 'tool-call')) continue;
      for (const block of message.content) {
        if (block?.type === 'tool-call') break;
        if (block?.type !== 'text' || typeof block.text !== 'string') continue;
        const text = block.text.replace(/[\x00-\x08\x0b-\x1f\x7f]/gu, '').trim();
        if (!text || credentialText.test(text)) continue;
        entries.push({ at: new Date(event.time).toISOString(), text: text.slice(0, 1000) });
        if (entries.length > maxEntries) entries.shift();
      }
    } catch {
      // DSH can append a frame while the current snapshot is being read.
    }
  }
  return entries;
}

async function readProgress(file) {
  const child = spawn('/usr/bin/zstd', ['-dc', '--', file], { stdio: ['ignore', 'pipe', 'ignore'] });
  const closed = new Promise(resolve => {
    child.once('error', () => resolve(false));
    child.once('close', code => resolve(code === 0));
  });
  const timeout = setTimeout(() => child.kill('SIGKILL'), 4000);
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const tail = [];
  let total = 0;
  try {
    for await (const line of lines) {
      total += Buffer.byteLength(line) + 1;
      if (total > 128 * 1024 * 1024) {
        child.kill('SIGKILL');
        return null;
      }
      if (!line.includes('"assistant/message"')) continue;
      tail.push(...collectDshProgress([line]));
      if (tail.length > maxEntries) tail.splice(0, tail.length - maxEntries);
    }
    return await closed ? tail.reverse() : null;
  } finally {
    lines.close();
    clearTimeout(timeout);
  }
}

export function createDshProgress({ handle, agentId, dshHome, summaries = join(homedir(), '.raft/agent-session-summaries') }) {
  let cached;
  let pending;
  return async requested => {
    if (!handle || requested !== handle || !uuid.test(agentId ?? '') || !dshHome) return null;
    if (pending) return pending;
    pending = (async () => {
      const bindingPath = join(summaries, `${agentId}.json`);
      const binding = JSON.parse(await readFile(bindingPath, 'utf8'));
      if (binding.runtime !== 'dsh' || !uuid.test(binding.sessionId)) return null;
      const root = await realpath(join(dshHome, 'sessions'));
      const project = `--${join(homedir(), '.raft/agents', agentId).replace(/^\//u, '').replaceAll('/', '-')}--`;
      const file = await realpath(join(root, project, binding.sessionId, 'session.v4.jsonl.zstd'));
      const info = await stat(file);
      if (!file.startsWith(root + sep) || !info.isFile() || info.size > 64 * 1024 * 1024) return null;
      const key = `${file}:${info.ino}:${info.size}:${info.mtimeMs}`;
      const entries = cached?.key === key ? cached.entries : await readProgress(file);
      const current = JSON.parse(await readFile(bindingPath, 'utf8'));
      if (!entries || current.runtime !== 'dsh' || current.sessionId !== binding.sessionId) return null;
      cached = { key, entries };
      return { entries };
    })().catch(() => null).finally(() => { pending = undefined; });
    return pending;
  };
}

export async function checkPrivateSocket(path) {
  const parent = await lstat(dirname(path));
  if (!parent.isDirectory() || parent.uid !== process.getuid() || (parent.mode & 0o077)) {
    throw new Error('The Office socket directory must belong to this user and have mode 0700');
  }
  const existing = await lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!existing) return;
  if (!existing.isSocket() || existing.uid !== process.getuid()) throw new Error('Invalid Office socket path');
  await new Promise((resolve, reject) => {
    const probe = createConnection(path);
    probe.setTimeout(500, () => probe.destroy(new Error('Office socket probe timed out')));
    probe.once('connect', () => probe.destroy(new Error('Office socket is already active')));
    probe.once('error', error => error.code === 'ECONNREFUSED' ? resolve() : reject(error));
  });
  const stale = await lstat(path);
  if (stale.ino !== existing.ino || stale.dev !== existing.dev) throw new Error('Office socket changed during probe');
  await unlink(path);
}
