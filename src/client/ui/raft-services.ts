import { store } from '../state';
import { h, openModal } from './dom';

export function openRaftServices() {
  const body = h('div.body.team.services');
  const close = h('button.btn.close', { 'aria-label': 'Close' }, '✕');
  const dialog = h('div.modal', { role: 'dialog', 'aria-label': 'Services', style: 'width:min(760px,100%)' },
    h('header', {}, h('h2', {}, 'VPS services'), close), body);
  function render() {
    const state = store.services.raftVps;
    body.replaceChildren();
    if (state?.unavailable) body.append(h('p.note', {}, 'Some services could not be checked.'));
    if (!state?.items.length) {
      body.append(h('p', {}, 'No configured services are currently reachable on the VPS.'));
      return;
    }
    const list = h('ul.svc-list');
    for (const { title, source, port, url } of state.items) {
      list.append(h('li', {},
        h('div.svc-main', {}, h('div.svc-title', {}, title),
          h('div.svc-meta', {}, `${source} · ${url ? 'HTTPS link' : 'VPS access'}`)),
        h('span.svc-port', {}, `:${port}`),
        url ? h('a.btn', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Open ↗') : null));
    }
    body.append(list);
  }
  const unsubscribe = store.on('services', render);
  const modal = openModal(dialog, { onClose: unsubscribe });
  close.addEventListener('click', () => modal.close());
  render();
}
