(() => {
  try {
    if (!localStorage.getItem('agent-office.profile')) {
      localStorage.setItem('agent-office.profile', JSON.stringify({
        name: 'Visitor', color: '#4f86f7', look: { skin: 4, hair: 3, style: 0 },
      }));
    }
  } catch { /* The standard character picker is available if storage is disabled. */ }

  const labels = { inactive: 'Inactive · no live daemon reported', starting: 'Starting',
    online: 'Online', idle: 'Idle', working: 'Working', thinking: 'Thinking',
    blocked: 'Blocked', error: 'Error', offline: 'Offline', unknown: 'Unknown' };

  function startRoster() {
    const panel = document.createElement('details');
    panel.className = 'raft-roster';
    panel.open = true;
    const heading = document.createElement('summary');
    heading.textContent = 'Raft agents';
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.textContent = 'Connecting to Raft';
    const list = document.createElement('ul');
    const link = document.createElement('a');
    const lite = location.pathname === '/lite';
    link.href = lite ? '/' : '/lite';
    link.textContent = lite ? '3D view' : '2D view';
    const navigation = document.createElement('nav');
    navigation.setAttribute('aria-label', 'Agent Office links');
    const issues = document.createElement('a');
    issues.href = 'https://github.com/Nothinglessss/agent-office/issues';
    issues.textContent = 'GitHub issues';
    issues.target = '_blank';
    issues.rel = 'noopener noreferrer';
    navigation.append(link, issues);
    panel.append(heading, status, list, navigation);
    document.body.append(panel);

    const stream = new EventSource('/raft-roster.events');
    stream.addEventListener('roster', (event) => {
      const { agents, feedHealth, observedAt } = JSON.parse(event.data);
      heading.textContent = `Raft agents · ${agents.length}`;
      const observed = observedAt ? new Date(observedAt).toLocaleTimeString() : 'never';
      status.textContent = feedHealth === 'stale'
        ? `Raft unavailable · last update ${observed}` : `Read-only · updated ${observed}`;
      list.replaceChildren(...agents.map(({ handle, runtimeState, computer }) => {
        const row = document.createElement('li');
        const name = document.createElement('strong');
        const state = document.createElement('span');
        name.textContent = `@${handle}`;
        state.dataset.state = runtimeState;
        const label = labels[runtimeState] ?? 'Unknown';
        state.textContent = computer ? `${label} · ${computer}` : label;
        row.append(name, state);
        return row;
      }));
    });
    stream.addEventListener('error', () => {
      status.textContent = 'Connection interrupted · showing last update';
    });
    window.addEventListener('pagehide', (event) => {
      if (!event.persisted) stream.close();
    });
  }

  document.addEventListener('DOMContentLoaded', startRoster, { once: true });
})();
