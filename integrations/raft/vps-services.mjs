export function parsePublishedPorts(output) {
  return new Map(output.trim().split('\n').filter(Boolean).map(line => {
    const [name, ports = ''] = line.split('\t');
    return [name, new Set([...ports.matchAll(/:(\d+)->\d+\/tcp\b/g)].map(match => Number(match[1])))];
  }));
}

export function parseListeners(output) {
  return new Set(output.trim().split('\n').map(line => {
    const address = line.trim().split(/\s+/)[3] ?? '';
    return Number(address.match(/:(\d+)$/)?.[1]);
  }).filter(Number.isSafeInteger));
}

export function createVpsServices(raw, read, publish) {
  if (!raw) return null;
  const configured = JSON.parse(raw);
  if (!Array.isArray(configured) || configured.length > 30) throw new Error('Invalid VPS service list');
  const entries = configured.map(({ title, port, container, url }) => {
    if (typeof title !== 'string' || !title.trim() || !Number.isInteger(port) || port < 1 || port > 65535 ||
        (container && !/^[a-z0-9_.-]+$/i.test(container))) throw new Error('Invalid VPS service');
    if (url) {
      const link = new URL(url);
      if (link.protocol !== 'https:' || link.username || link.password || link.search || link.hash) throw new Error('Invalid service link');
    }
    return { title, port, container, url };
  });
  let state = { items: [], unavailable: false };
  async function refresh() {
    const [docker, host] = await Promise.allSettled([
      read('/usr/bin/docker', ['ps', '--format', '{{.Names}}\t{{.Ports}}']),
      read('/usr/bin/ss', ['-H', '-ltn']),
    ]);
    const containers = docker.status === 'fulfilled' ? parsePublishedPorts(docker.value) : new Map();
    const listeners = host.status === 'fulfilled' ? parseListeners(host.value) : new Set();
    state = {
      items: entries.filter(({ port, container }) => container ? containers.get(container)?.has(port) : listeners.has(port))
        .map(({ title, port, url, container }) => ({ title, port, url, source: container ? 'Docker' : 'Host service' })),
      unavailable: docker.status === 'rejected' || host.status === 'rejected',
    };
    publish();
  }
  return { refresh, snapshot: () => state };
}
