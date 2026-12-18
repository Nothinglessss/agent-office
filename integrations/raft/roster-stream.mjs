export function createRosterStream(initial) {
  const clients = new Set();
  let latest = initial;

  function send(res, message) {
    if (res.writableLength > 64 * 1024) res.destroy();
    else res.write(message);
  }

  function rosterFrame() {
    return `event: roster\ndata: ${JSON.stringify(latest)}\n\n`;
  }

  return {
    subscribe(res) {
      if (clients.size >= 32) {
        res.writeHead(503).end();
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.on('close', () => clients.delete(res));
      clients.add(res);
      send(res, rosterFrame());
    },
    update(next) {
      latest = next;
      const frame = rosterFrame();
      for (const res of clients) send(res, frame);
    },
    keepAlive() {
      for (const res of clients) send(res, ': keepalive\n\n');
    },
  };
}
