import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVpsServices, parsePublishedPorts } from '../integrations/raft/vps-services.mjs';

test('VPS rows require an active listener or a running container with the exact published port', async () => {
  assert.deepEqual([...parsePublishedPorts('preview\t127.0.0.1:8085->80/tcp, [::]:8443->443/tcp, 5432/tcp').get('preview')], [8085, 8443]);
  const service = createVpsServices(JSON.stringify([
    { title: 'Web', port: 443, url: 'https://example.com/' },
    { title: 'Preview', port: 8085, container: 'preview' },
    { title: 'Unpublished', port: 5432, container: 'preview' },
    { title: 'Stopped', port: 8085, container: 'stopped' },
  ]), async (file: string) => file.endsWith('/ss')
    ? 'LISTEN 0 511 0.0.0.0:443 0.0.0.0:*' : 'preview\t127.0.0.1:8085->80/tcp, 5432/tcp', () => {});
  await service.refresh();
  assert.deepEqual(service.snapshot().items.map(({ title }) => title), ['Web', 'Preview']);
});
