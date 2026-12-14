// GitHub REST with a read-only fine-grained token (Metadata, Contents, Pull requests: read).

async function gh(path) {
  const res = await fetch('https://api.github.com' + path, {
    headers: {
      authorization: 'Bearer ' + process.env.GITHUB_TOKEN,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
    },
    next: { revalidate: 60 },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || `GitHub error ${res.status}`);
  return body;
}

export async function repos() {
  if (!process.env.GITHUB_TOKEN) return { configured: false, items: [] };
  const list = await gh('/user/repos?sort=pushed&per_page=15&affiliation=owner');
  return {
    configured: true,
    items: list.map((r) => ({
      name: r.name,
      full: r.full_name,
      pushed: r.pushed_at,
      visibility: r.private ? 'private' : 'public',
      link: r.html_url,
      issues: r.open_issues_count,
    })),
  };
}

export async function openPulls() {
  if (!process.env.GITHUB_TOKEN) return { configured: false, items: [] };
  const owner = process.env.GITHUB_OWNER || 'theliamladia';
  const q = encodeURIComponent(`is:pr is:open user:${owner} archived:false`);
  const body = await gh(`/search/issues?q=${q}&sort=updated&per_page=20`);
  return {
    configured: true,
    items: (body.items || []).map((p) => ({
      key: 'pr:' + p.html_url,
      title: p.title,
      from: p.repository_url.split('/').pop() + ' #' + p.number,
      quote: (p.body || '').replace(/\s+/g, ' ').trim().slice(0, 200),
      at: p.updated_at,
      link: p.html_url,
    })),
  };
}
