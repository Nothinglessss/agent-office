const fields = 'number,title,state,isDraft,author,labels,reviewDecision,headRefName,headRefOid,baseRefName,createdAt,updatedAt,additions,deletions,body,statusCheckRollup';

function checksFor(entries = []) {
  const states = entries.map(check => check.conclusion || check.state || check.status);
  if (states.some(state => ['FAILURE', 'ERROR', 'TIMED_OUT', 'ACTION_REQUIRED', 'CANCELLED'].includes(state))) return 'fail';
  if (states.some(state => !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(state))) return 'pending';
  return states.length ? 'pass' : 'none';
}

export function createPullFeed(repository, read, publish) {
  if (!repository || !read) return null;
  let state = { items: [], fetchedAt: 0, loading: true, readOnly: true };
  let refreshing = false;
  let nextReadAt = 0;
  async function refresh() {
    if (refreshing || Date.now() < nextReadAt) return;
    refreshing = true;
    nextReadAt = Date.now() + 60_000;
    const isPublic = async () => JSON.parse(await read(['repo', 'view', repository, '--json', 'visibility'])).visibility === 'PUBLIC';
    try {
      if (!await isPublic()) throw new Error('Repository is not public');
      const rows = JSON.parse(await read(['pr', 'list', '--repo', repository, '--state', 'all', '--limit', '50', '--json', fields]));
      if (!await isPublic()) throw new Error('Repository is not public');
      const items = rows.filter(row => Number.isSafeInteger(row.number) && row.number > 0).map(({ author, labels, body, statusCheckRollup, ...row }) => ({
        ...row, author: author?.login ?? 'ghost', body: (body ?? '').slice(0, 4000),
        labels: labels.map(({ name, color }) => ({ name, color: /^[a-f0-9]{6}$/i.test(color) ? `#${color}` : '#dddddd' })),
        url: `https://github.com/${repository}/pull/${row.number}`, checks: checksFor(statusCheckRollup), closes: [],
      }));
      state = { ...state, items, fetchedAt: Date.now(), loading: false, error: undefined };
    } catch {
      state = { ...state, items: [], loading: false, error: 'Unable to verify pull requests for this public repository.' };
    } finally {
      refreshing = false;
      publish();
    }
  }
  void refresh();
  setInterval(refresh, 300_000).unref();
  return { refresh, snapshot: () => state };
}
