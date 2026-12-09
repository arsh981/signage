// SignageGeeks: owner-only "Admins" tab for the live dashboard (attiregeeks.com/pages/signage-dashboard).
// Loaded after the main dashboard script. Adds a tab to the top bar, visible only to admin (owner) accounts.
// Uses the Supabase functions from supabase/v5 + v6: am_owner, admin_accounts, admin_set_owner,
// and the admin-users edge function to create a login when the person has none yet.
(() => {
  if (window.__sgAdmins) return;
  window.__sgAdmins = true;

  const cfg = window.SIGNAGE_CONFIG || {};
  if (!window.supabase || !cfg.supabaseUrl) return;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (msg) => {
    const t = $('#toast');
    if (!t) return alert(msg);
    t.textContent = msg; t.classList.add('show'); t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 3000);
  };

  const css = document.createElement('style');
  css.textContent = `
  #adminView{max-width:900px;margin:24px auto;padding:0 20px;color:var(--ink,#eef1f6)}
  #adminView h2{margin:0 0 4px}
  #adminView .sub{color:var(--mute,#9aa3b2)}
  #adminView .card{background:var(--panel,#171a21);border:1px solid var(--line,#2a2f3a);border-radius:12px;padding:18px;margin-top:16px}
  #adminView .row{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:12px 0;border-top:1px solid var(--line,#2a2f3a)}
  #adminView .row:first-child{border-top:0}
  #adminView .em{font-weight:600;word-break:break-all}
  #adminView .tag{font-size:12px;color:var(--mute,#9aa3b2)}
  #adminView form{display:grid;gap:10px;max-width:440px}
  #adminView label{font-size:13px;color:var(--mute,#9aa3b2)}
  #adminView input{width:100%;padding:10px 12px;border-radius:8px;border:1px solid var(--line,#2a2f3a);background:var(--bg,#0f1115);color:var(--ink,#eef1f6);font:inherit;box-sizing:border-box}
  #adminView .btn{padding:10px 16px;border-radius:8px;border:0;background:var(--acc,#3d8bff);color:#fff;font-weight:600;cursor:pointer}
  #adminView .btn[disabled]{opacity:.6;cursor:default}
  #adminView .ghost{background:transparent;border:1px solid var(--line,#2a2f3a);color:var(--bad,#ef4444);padding:7px 12px;border-radius:8px;cursor:pointer}
  #adminView .note{font-size:13px;color:var(--mute,#9aa3b2);margin:0}`;
  document.head.appendChild(css);

  const view = document.createElement('section');
  view.id = 'adminView';
  view.hidden = true;
  view.innerHTML = `
    <h2>Admins</h2>
    <p class="sub">Admins get full access to SignageGeeks, the same as you, including this tab.</p>
    <div class="card"><div id="adminList"><p class="sub">Loading…</p></div></div>
    <div class="card">
      <h3 style="margin-top:0">Add an admin</h3>
      <form id="adminForm" autocomplete="off">
        <div><label for="adm_email">Their email (they sign in with this)</label>
          <input id="adm_email" type="email" required placeholder="name@business.com"></div>
        <div><label for="adm_pw">Temporary password (only needed if they don't have a login yet)</label>
          <input id="adm_pw" type="text" minlength="8" placeholder="8+ characters"></div>
        <p class="note">If they already have a SignageGeeks login, leave the password empty.</p>
        <div><button class="btn" id="adm_add" type="submit">+ Add admin</button></div>
      </form>
      <p class="note" id="adm_share" hidden style="margin-top:12px"></p>
    </div>`;
  const anchor = $('#billView') || $('#appView');
  if (!anchor) return;
  anchor.after(view);

  let me = '';
  let tab = null;

  function showAdmins(on) {
    view.hidden = !on;
    const app = $('#appView'), bill = $('#billView');
    if (on) {
      if (app) app.hidden = true;
      if (bill) bill.hidden = true;
      document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('on', a === tab));
      loadAdmins();
    } else if (tab) {
      tab.classList.remove('on');
    }
  }

  async function loadAdmins() {
    const el = $('#adminList');
    const { data, error } = await sb.rpc('admin_accounts');
    if (error) { el.innerHTML = `<p class="sub">${esc(error.message)}</p>`; return; }
    const admins = (data || []).filter((c) => c.is_owner);
    if (!admins.length) { el.innerHTML = '<p class="sub">No admins found.</p>'; return; }
    el.innerHTML = admins.map((c) => `
      <div class="row"><div><div class="em">${esc(c.email)}${c.email === me ? ' <span class="tag">(you)</span>' : ''}</div>
        ${c.business_name ? `<div class="tag">${esc(c.business_name)}</div>` : ''}</div>
        ${c.email === me ? '' : `<button class="ghost" data-rm="${esc(c.email)}">Remove admin</button>`}</div>`).join('');
  }

  view.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-rm]');
    if (!b) return;
    const email = b.getAttribute('data-rm');
    if (!confirm(`Remove admin access from ${email}? Their login stays.`)) return;
    b.disabled = true;
    const { error } = await sb.rpc('admin_set_owner', { p_email: email, p_owner: false });
    if (error) { b.disabled = false; return toast(error.message); }
    toast('Admin removed');
    loadAdmins();
  });

  $('#adminForm', view).addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#adm_email').value.trim().toLowerCase();
    const pw = $('#adm_pw').value;
    const btn = $('#adm_add');
    const share = $('#adm_share');
    share.hidden = true;
    btn.disabled = true;
    try {
      let { error } = await sb.rpc('admin_set_owner', { p_email: email, p_owner: true });
      let created = false;
      if (error && /No SignageGeeks account/i.test(error.message)) {
        if (!pw) throw new Error('They don\'t have a login yet. Enter a temporary password (8+ characters) and click Add admin again.');
        const r = await sb.functions.invoke('admin-users', { body: { action: 'create', email, password: pw } });
        if (r.error) {
          let msg = r.error.message;
          try { msg = (await r.error.context.json()).error || msg; } catch (_) {}
          throw new Error(msg);
        }
        created = !(r.data && r.data.existed);
        ({ error } = await sb.rpc('admin_set_owner', { p_email: email, p_owner: true }));
        if (error && /No SignageGeeks account/i.test(error.message) && r.data && r.data.existed)
          throw new Error('That email already has a login from another AttireGeeks app. Ask them to sign in to this dashboard once, then add them again.');
      }
      if (error) throw error;
      toast('Admin added');
      $('#adm_email').value = ''; $('#adm_pw').value = '';
      if (created) {
        share.hidden = false;
        share.innerHTML = `Send them these details:<br>Sign in: https://attiregeeks.com/pages/signage-dashboard<br>Email: ${esc(email)}<br>Password: ${esc(pw)}`;
      }
      loadAdmins();
    } catch (err) {
      toast(err.message || String(err));
    } finally {
      btn.disabled = false;
    }
  });

  let starting = false;
  async function init() {
    if (starting || tab) return;
    starting = true;
    try { await start(); } finally { starting = false; }
  }
  async function start() {
    const { data: s } = await sb.auth.getSession();
    if (!s || !s.session) return;
    me = (s.session.user.email || '').toLowerCase();
    const { data: owner } = await sb.rpc('am_owner');
    if (owner !== true) return;
    const tabs = $('#tabs');
    if (!tabs || $('#tabs a[data-v="admins"]')) return;
    tab = document.createElement('a');
    tab.href = '#admins';
    tab.dataset.v = 'admins';
    tab.textContent = 'Admins';
    tabs.appendChild(tab);
    tab.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); showAdmins(true); });
    tabs.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (a && a !== tab) setTimeout(() => tab && tab.classList.remove('on'), 50);
      if (a && a !== tab && !view.hidden) {
        showAdmins(false);
        // let the dashboard's own handler show its view; make sure it is visible
        setTimeout(() => {
          if (a.dataset.v === 'bill') { const b = $('#billView'); if (b) b.hidden = false; }
          else { const v = $('#appView'); if (v) v.hidden = false; }
        }, 0);
      }
    }, true);
  }

  sb.auth.onAuthStateChange((ev) => {
    if (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') init();
    if (ev === 'SIGNED_OUT') { if (tab) tab.remove(); tab = null; view.hidden = true; }
  });
})();
