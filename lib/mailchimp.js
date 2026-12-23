// Mailchimp. Reads are free for the chat; schedule and unschedule run only after Liam clicks Send.
const FIELDS = [
  'campaigns.id', 'campaigns.status', 'campaigns.send_time', 'campaigns.create_time', 'campaigns.emails_sent',
  'campaigns.settings.title', 'campaigns.settings.subject_line', 'campaigns.long_archive_url',
  'campaigns.recipients.list_name', 'campaigns.recipients.segment_text',
  'campaigns.report_summary.open_rate', 'campaigns.report_summary.click_rate', 'campaigns.report_summary.unique_opens',
].join(',');

async function get(path) {
  const key = process.env.MAILCHIMP_API_KEY;
  if (!key) throw new Error('Mailchimp is not connected');
  const dc = key.split('-').pop();
  const res = await fetch(`https://${dc}.api.mailchimp.com/3.0${path}`, {
    headers: { authorization: 'Basic ' + Buffer.from('cc:' + key).toString('base64') },
    cache: 'no-store',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.detail || `Mailchimp error ${res.status}`);
  return body;
}

// status: save (draft), paused, schedule, sending, sent, or empty for all.
export async function campaigns({ status = '', search = '', count = 25 } = {}) {
  const q = new URLSearchParams({ count: String(Math.min(count, 50)), sort_field: 'create_time', sort_dir: 'DESC', fields: FIELDS });
  if (status) q.set('status', status);
  const body = await get('/campaigns?' + q);
  let list = body.campaigns || [];
  if (search) {
    const s = search.toLowerCase();
    list = list.filter((c) => (c.settings?.title + ' ' + c.settings?.subject_line).toLowerCase().includes(s));
  }
  return list.map((c) => ({
    campaign_id: c.id,
    title: c.settings?.title,
    subject: c.settings?.subject_line,
    status: c.status === 'save' ? 'draft' : c.status,
    send_time: c.send_time || null,
    audience: c.recipients?.list_name,
    segment: c.recipients?.segment_text ? c.recipients.segment_text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : undefined,
    emails_sent: c.emails_sent || 0,
    open_rate: c.report_summary ? Math.round(c.report_summary.open_rate * 1000) / 10 : undefined,
    click_rate: c.report_summary ? Math.round(c.report_summary.click_rate * 1000) / 10 : undefined,
    proof_link: c.long_archive_url,
  }));
}

async function post(path, body) {
  const key = process.env.MAILCHIMP_API_KEY;
  if (!key) throw new Error('Mailchimp is not connected');
  const dc = key.split('-').pop();
  const res = await fetch(`https://${dc}.api.mailchimp.com/3.0${path}`, {
    method: 'POST',
    headers: { authorization: 'Basic ' + Buffer.from('cc:' + key).toString('base64'), 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  if (!res.ok) {
    const out = await res.json().catch(() => ({}));
    throw new Error(out.detail || `Mailchimp error ${res.status}`);
  }
}
export async function schedule(id, isoTime) {
  const t = new Date(isoTime);
  if (isNaN(t) || t < new Date()) throw new Error('Send time must be a future date and time');
  if (t.getUTCMinutes() % 15 !== 0) throw new Error('Mailchimp only schedules on the quarter hour');
  await post(`/campaigns/${encodeURIComponent(id)}/actions/schedule`, { schedule_time: t.toISOString() });
}
export async function unschedule(id) {
  await post(`/campaigns/${encodeURIComponent(id)}/actions/unschedule`);
}
// Everything the email calendar needs: every one-off campaign with its proof, status and result.
export async function calendarData() {
  const q = new URLSearchParams({ count: '300', sort_field: 'create_time', sort_dir: 'DESC', fields: ['id', 'web_id', 'type', 'status', 'send_time', 'emails_sent', 'settings.title', 'settings.subject_line', 'recipients.list_name', 'recipients.recipient_count', 'delivery_status'].map((f) => 'campaigns.' + f).join(',') });
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
  const r = new URLSearchParams({ count: '200', since_send_time: since, fields: ['id', 'emails_sent', 'bounces', 'unsubscribed', 'abuse_reports', 'opens', 'clicks'].map((f) => 'reports.' + f).join(',') });
  const [c, rep] = await Promise.all([get('/campaigns?' + q), get('/reports?' + r)]);
  return { campaigns: (c.campaigns || []).filter((x) => !/^(automation|variate-child)/.test(x.type)), reports: Object.fromEntries((rep.reports || []).map((x) => [x.id, x])) };
}
