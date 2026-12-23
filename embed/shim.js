/* Gives the page the same db / mcp / sample it has in Claude, backed by the Command Center. */
(function () {
  var docs = {}, meta = {}, rev = '', subs = [], metaSubs = {}, got = false, busy = false, pending = 0;
  function fail(r, b) { var e = new Error((b && b.error) || 'error ' + r.status); e.code = r.status === 401 ? 'signed_out' : (b && b.error) || 'error'; if (r.status === 401 && window.top) window.top.location.reload(); return e; }
  async function call(url, body) {
    var r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    var b = await r.json().catch(function () { return {}; });
    if (!r.ok) throw fail(r, b);
    return b;
  }
  function snap() { return { docs: Object.keys(docs).map(function (id) { return { id: id, data: function () { return docs[id]; } }; }), metadata: { fromCache: false } }; }
  function emit() { subs.forEach(function (f) { f(snap()); }); }
  function emitMeta(k) { (metaSubs[k] || []).forEach(function (f) { f({ exists: !!meta[k], data: function () { return meta[k]; } }); }); }
  async function pull(force) {
    if (busy || (pending && !force)) return;
    busy = true;
    try {
      var b = await call('/api/tasks/docs' + (rev ? '?rev=' + encodeURIComponent(rev) : ''));
      if (pending && !force) return;
      if (!b.same) { rev = b.rev; docs = b.docs; got = true; emit(); }
      ['sync', 'dates'].forEach(function (k) { if (JSON.stringify(meta[k]) !== JSON.stringify(b.meta[k])) { meta[k] = b.meta[k]; emitMeta(k); } });
    } finally { busy = false; }
  }
  async function save(id, fields) {
    var before = docs[id];
    pending++; docs[id] = Object.assign({}, before, fields); emit();
    try { await call('/api/tasks/docs', { id: id, fields: fields }); rev = ''; }
    catch (e) { docs[id] = before; emit(); throw e; }
    finally { pending--; }
  }
  var db = {
    collection: function () {
      return {
        onSnapshot: function (ok, bad) { subs.push(ok); if (got) ok(snap()); else pull(true).catch(function (e) { if (bad) bad(e); }); },
        add: async function (d) { await call('/api/tasks/docs', { add: { title: d.title, area: d.area } }); rev = ''; await pull(true); },
      };
    },
    doc: function (path) {
      var p = path.split('/');
      if (p[0] === 'tasks') return { update: function (f) { return save(p[1], f); } };
      return {
        onSnapshot: function (ok) { (metaSubs[p[1]] = metaSubs[p[1]] || []).push(ok); if (got) ok({ exists: !!meta[p[1]], data: function () { return meta[p[1]]; } }); },
        set: async function (v) { if (p[1] !== 'dates') return; await call('/api/tasks/docs', { dates: v.items }); meta.dates = v; emitMeta('dates'); },
      };
    },
  };
  var mcp = { callTool: function (server, tool, args) {
    if (tool !== 'teams_send_chat_message') return Promise.reject({ code: 'not here' });
    return call('/api/tasks/docs', { teams: args.chatId, done: /completed/.test(args.body) });
  } };
  window.__cc = { intake: async function () { var b = await call('/api/tasks/intake', {}); await pull(true); return b; } };
  window.claude = { use: function (n) { return Promise.resolve(n === 'db' ? db : n === 'mcp' ? mcp : n === 'sample' ? {} : null); } };
  setInterval(function () { if (!document.hidden) pull().catch(function () {}); }, 4000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) pull().catch(function () {}); });
})();
