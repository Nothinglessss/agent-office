import { h } from './dom';

let nextId = 0;

export function raftCodexTabs(ide: HTMLElement, raft: HTMLElement) {
  const id = `raft-codex-views-${++nextId}`;
  const views = [
    { panel: ide, label: 'Codex IDE' },
    { panel: raft, label: 'Raft messages' },
  ];
  const tabs = views.map(({ panel, label }, index) => {
    const tabId = `${id}-tab-${index}`;
    panel.id = `${id}-panel-${index}`;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tabId);
    panel.tabIndex = 0;
    return h('button', { id: tabId, type: 'button', role: 'tab', 'aria-controls': panel.id }, label);
  });

  function select(index: number, focus = false) {
    for (const [position, tab] of tabs.entries()) {
      const selected = index === position;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      views[position].panel.hidden = !selected;
    }
    if (focus) tabs[index].focus();
  }

  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => select(index));
    tab.addEventListener('keydown', event => {
      const destination = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? 1 - index : undefined;
      if (destination === undefined) return;
      event.preventDefault();
      select(destination, true);
    });
  }

  select(0);
  return h('div.raft-codex-tabs', { role: 'tablist', 'aria-label': 'Session view' }, ...tabs);
}
