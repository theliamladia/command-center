// Facebook page (Sheppard Law Firm) through the Meta Graph API.
// Reads are free for Katya's chat. A comment is posted only after Liam clicks Send.
const V = 'https://graph.facebook.com/v23.0';

async function call(path, { method = 'GET', token, form } = {}) {
  const url = V + path + (path.includes('?') ? '&' : '?') + 'access_token=' + encodeURIComponent(token);
  const res = await fetch(url, { method, body: form ? new URLSearchParams(form) : undefined, cache: 'no-store' });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.error) throw new Error(out.error?.message || `Facebook error ${res.status}`);
  return out;
}

async function pageToken() {
  const sys = process.env.META_SYSTEM_TOKEN;
  const page = process.env.META_PAGE_ID;
  if (!sys || !page) throw new Error('Facebook is not connected');
  const out = await call('/me/accounts?fields=id,access_token', { token: sys });
  const hit = (out.data || []).find((p) => p.id === page);
  if (!hit) throw new Error('The Facebook token has no access to the page');
  return { token: hit.access_token, page };
}

export async function recentPosts(limit = 5) {
  const { token, page } = await pageToken();
  const out = await call(`/${page}/posts?fields=id,message,created_time,permalink_url,comments.limit(10){from,message}&limit=${Math.min(limit, 10)}`, { token });
  return (out.data || []).map((p) => ({
    post_id: p.id,
    headline: String(p.message || '').split('\n')[0].slice(0, 140),
    published: p.created_time,
    link: p.permalink_url,
    page_comments: (p.comments?.data || []).filter((c) => c.from?.id === page).map((c) => c.message),
    other_comments: (p.comments?.data || []).filter((c) => c.from?.id !== page).length,
  }));
}

export async function commentOnPost(postId, message) {
  const { token, page } = await pageToken();
  if (!String(postId).startsWith(page + '_')) throw new Error('That post is not on the Sheppard Law Firm page');
  const out = await call(`/${postId}/comments`, { method: 'POST', token, form: { message } });
  return { id: out.id };
}
