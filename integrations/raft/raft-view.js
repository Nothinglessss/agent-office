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
    const viewLabel = document.createElement('label');
    viewLabel.className = 'raft-work-view';
    viewLabel.hidden = true;
    const picker = document.createElement('select');
    picker.append(new Option('All projects', 'all'), new Option('Agent Office', 'project'));
    const updateViewLink = () => {
      link.href = (lite ? '/' : '/lite') + (picker.value === 'project' ? '?raftView=project' : '');
    };
    picker.value = new URLSearchParams(location.search).get('raftView') === 'project' ? 'project' : 'all';
    updateViewLink();
    picker.addEventListener('change', () => {
      const url = new URL(location.href);
      if (picker.value === 'project') url.searchParams.set('raftView', 'project');
      else url.searchParams.delete('raftView');
      history.replaceState(null, '', url);
      updateViewLink();
      document.dispatchEvent(new CustomEvent('raft-office:work-view', { detail: picker.value }));
    });
    viewLabel.append('Work view', picker);
    panel.append(heading, status, viewLabel, list, link);
    document.body.append(panel);

    const stream = new EventSource('/raft-roster.events');
    stream.addEventListener('roster', (event) => {
      const { agents, feedHealth, observedAt, workViewChannel } = JSON.parse(event.data);
      viewLabel.hidden = !workViewChannel;

      heading.textContent = `Raft agents · ${agents.length}`;
      const observed = observedAt ? new Date(observedAt).toLocaleTimeString() : 'never';
      status.textContent = feedHealth === 'stale'
        ? `Raft unavailable · last update ${observed}` : `Read-only · updated ${observed}`;
      const displayed = [...agents].sort((a, b) => Number(Boolean(b.sessionLabel)) - Number(Boolean(a.sessionLabel)));
      list.replaceChildren(...displayed.map(({ handle, runtimeState, computer, sessionLabel }) => {
        const row = document.createElement('li');
        const name = document.createElement('strong');
        const state = document.createElement('span');
        name.textContent = `@${handle}`;
        state.dataset.state = runtimeState;
        const label = labels[runtimeState] ?? 'Unknown';
        state.textContent = computer ? `${label} · ${computer}` : label;
        row.append(name);
        if (sessionLabel && feedHealth === 'fresh') {
          const session = document.createElement('button');
          session.type = 'button';
          session.className = 'raft-session-button';
          session.textContent = sessionLabel;
          session.setAttribute('aria-label', `Open ${handle}’s ${sessionLabel} session`);
          session.addEventListener('click', () => document.dispatchEvent(
            new CustomEvent('raft-office:open-session', { detail: handle }),
          ));
          row.append(session);
        }
        row.append(state);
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
