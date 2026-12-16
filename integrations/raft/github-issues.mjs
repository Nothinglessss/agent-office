const pollMs = 5 * 60 * 1000;
const minRefreshMs = 60 * 1000;
const previewLimit = 4000;
const nextPage = /<[^>]+>;\s*rel="next"/;

function toBoardIssue(repository, issue) {
  const body = issue.body ?? '';
  return {
    number: issue.number,
    title: issue.title,
    state: issue.state.toUpperCase(),
    url: `https://github.com/${repository}/issues/${issue.number}`,
    author: issue.user?.login ?? 'ghost',
    labels: issue.labels.map(({ name, color }) => ({
      name,
      color: /^[a-f0-9]{6}$/i.test(color) ? `#${color}` : '#dddddd',
    })),
    assignees: issue.assignees.map(({ login }) => login),
    createdAt: issue.created_at,
    updatedAt: issue.updated_at,
    body: body.length > previewLimit ? `${body.slice(0, previewLimit)}…` : body,
    comments: issue.comments,
  };
}

export function createGitHubIssueFeed(repository, publish) {
  if (!repository) return null;
  if (!/^[a-z\d-]+\/(?!\.{1,2}$)[a-z\d_.-]+$/i.test(repository)) {
    throw new Error('RAFT_OFFICE_GITHUB_REPO must be a public GitHub owner/repository');
  }

  let state = { items: [], fetchedAt: 0, loading: true, readOnly: true };
  let nextReadAt = 0;
  let refreshing = false;

  async function readIssues(issueState, limit, signal) {
    const items = [];
    const url = new URL(`https://api.github.com/repos/${repository}/issues`);
    url.search = new URLSearchParams({ state: issueState, sort: 'updated', direction: 'desc', per_page: '100' });
    for (let page = 1; items.length < limit; page++) {
      url.searchParams.set('page', String(page));
      const response = await fetch(url, {
        signal,
        redirect: 'error',
        headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      });
      if (!response.ok) {
        const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
        if (response.headers.get('x-ratelimit-remaining') === '0') {
          nextReadAt = Math.max(nextReadAt, reset);
        }
        throw new Error(`GitHub returned HTTP ${response.status}`);
      }
      const issues = await response.json();
      items.push(...issues.filter((item) => !('pull_request' in item)).map((item) => toBoardIssue(repository, item)));
      if (!nextPage.test(response.headers.get('link') ?? '')) break;
    }
    return items.slice(0, limit);
  }

  async function refresh() {
    const now = Date.now();
    if (refreshing || now < nextReadAt) return;
    refreshing = true;
    nextReadAt = now + minRefreshMs;
    try {
      const signal = AbortSignal.timeout(8000);
      const [open, closed] = await Promise.allSettled([
        readIssues('open', 300, signal),
        readIssues('closed', 40, signal),
      ]);
      if (open.status === 'rejected' || closed.status === 'rejected') throw new Error('GitHub issues unavailable');
      state = { ...state, items: [...open.value, ...closed.value], fetchedAt: Date.now(), loading: false, error: undefined };
    } catch {
      state = { ...state, loading: false, error: 'GitHub issues are temporarily unavailable.' };
    } finally {
      refreshing = false;
    }
    publish(state);
  }

  void refresh();
  setInterval(refresh, pollMs).unref();
  return { refresh, snapshot: () => state };
}
