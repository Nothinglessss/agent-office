import { h } from './dom';
import { renderNativeActivity, type NativeActivity } from './raft-native-activity';

type LiveSnapshot = {
  available: boolean;
  active: boolean;
  target?: string;
  serverUrl?: string;
  activity?: NativeActivity[];
  messages: Array<{ id: string; at: string; author: string; text: string; kind: 'request' | 'reply' }>;
};

function requestDraft(agent: string, serverUrl: string, target: string) {
  const draft = h('textarea', {
    rows: '3', maxlength: '2000', 'aria-label': 'Request to paste in Raft', placeholder: `Message @${agent}`,
  });
  const feedback = h('p', { role: 'status' });
  const copy = h('button.btn', { type: 'button', disabled: true }, 'Copy request');
  draft.addEventListener('input', () => { copy.disabled = !draft.value.trim(); });
  copy.addEventListener('click', async () => {
    const text = draft.value.trim();
    try {
      await navigator.clipboard.writeText(`@${agent} ${text}`);
      feedback.textContent = `Copied. In Raft, open ${target} and paste the request to send it.`;
    } catch {
      feedback.textContent = 'Clipboard unavailable. Select and copy your request.';
      draft.select();
    }
  });
  return h('details', { class: 'raft-live-request' }, h('summary', {}, 'New request'),
    draft,
    h('div', { class: 'raft-live-request-actions' }, copy,
      h('a', { href: serverUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Open Raft')),
    feedback);
}

export function subscribeRaftLiveCodex(agent: string, panel: HTMLElement, native: HTMLElement): () => void {
  const status = h('p', { role: 'status' }, 'Loading Raft messages…');
  const details = h('div');
  native.append(h('p', { role: 'status' }, 'Connecting to Codex…'));
  panel.append(status, details);
  let composer: HTMLDetailsElement | undefined;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  let previous = '';
  let closed = false;

  const render = (snapshot: LiveSnapshot) => {
    const signature = JSON.stringify(snapshot);
    if (previous === signature) return;
    previous = signature;
    const oldLog = details.querySelector('ol');
    const scrollPosition = oldLog?.scrollTop ?? 0;
    const wasAtEnd = !oldLog || oldLog.scrollHeight - scrollPosition - oldLog.clientHeight < 40;
    status.textContent = snapshot.available ? '' : 'No live Raft conversation is connected for this desk.';
    status.hidden = snapshot.available;
    renderNativeActivity(native, snapshot.available, snapshot.active, snapshot.target, snapshot.activity ?? []);
    const content: HTMLElement[] = [];
    if (snapshot.available && snapshot.target) {
      content.push(h('p', { class: 'raft-live-scope' }, snapshot.target));
      if (snapshot.serverUrl && !composer) {
        composer = requestDraft(agent, snapshot.serverUrl, snapshot.target);
        panel.append(composer);
      }
      if (snapshot.messages.length === 0) {
        content.push(h('p', {}, 'Requests and replies from this thread appear here as Codex receives them.'));
      } else {
        const messages = snapshot.messages.map(message => {
          const clock = new Date(message.at);
          const time = Number.isNaN(clock.getTime()) ? '' : clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          return h('li', { class: 'raft-live-message', 'data-kind': message.kind },
            h('div', { class: 'raft-live-meta' }, h('strong', {}, `@${message.author}`), h('time', { datetime: message.at }, time)),
            h('p', {}, message.text));
        });
        content.push(h('ol', { class: 'raft-live-messages', 'aria-label': 'Recent Raft messages' }, ...messages));
      }
    }
    details.replaceChildren(...content);
    if (composer) composer.hidden = !snapshot.available;
    const log = details.querySelector('ol');
    if (log) log.scrollTop = wasAtEnd ? log.scrollHeight : scrollPosition;
  };

  async function update() {
    try {
      const response = await fetch(`/raft-codex-live.json?agent=${encodeURIComponent(agent)}`, {
        signal: controller.signal, cache: 'no-store',
      });
      if (response.status === 404) {
        render({ available: false, active: false, messages: [] });
        return;
      }
      if (!response.ok) throw new Error('Live activity is unavailable');
      render(await response.json() as LiveSnapshot);
    } catch {
      if (closed) return;
      render({ available: false, active: false, messages: [] });
    }
    if (!closed) timer = setTimeout(update, 1700);
  }
  void update();
  return () => {
    closed = true;
    clearTimeout(timer);
    controller.abort();
  };
}
