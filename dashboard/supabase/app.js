// SignageGeeks dashboard. Runs on attiregeeks.com/pages/signage-dashboard (or this folder's index.html).
// Needs window.SIGNAGE_CONFIG = { supabaseUrl, supabaseAnonKey } (config.js) and supabase-js v2.
(() => {
  const cfg = window.SIGNAGE_CONFIG || {};
  const MAX_MB = 50; // Supabase free plan upload limit per file
  const ONLINE_MS = 90 * 1000;
  // Set when the dashboard runs outside Shopify (e.g. hub.attiregeeks.com/signage/). Checkout and
  // account pages then open on the shop, because Shopify's cart only works on its own domain.
  const SHOP = (cfg.shopUrl || '').replace(/\/$/, '');
  // Stripe: cfg.checkoutUrl (makes a checkout page), cfg.stripeSingleLink / cfg.stripePackLink (Payment Links, the backup), cfg.stripePortalUrl (customer portal login link).
  const MANAGE_URL = cfg.stripePortalUrl || SHOP + '/account';
  const MANAGE_NAME = cfg.stripePortalUrl ? 'your billing portal' : 'your AttireGeeks account';

  // ---------- page skeleton ----------
  const ICON = {
    mark: '<svg class="mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="2" y="4" width="20" height="13.500" rx="2"/><path d="M8 21h8"/><path d="M10 7.800v6l5-3z" fill="currentColor"/></svg>',
    sort: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    moon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    sun: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    dots: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/></svg>',
    caret: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>',
    tv: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8"/></svg>',
  };
  // Sort + search box shown on the right of each page title, like Able Sign's toolbar.
  const tools = (key, sorts) => `<div class="tools">
      <label class="sort-btn">${ICON.sort}<span>Sort</span>
        <select class="sort" data-for="${key}">${sorts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <label class="search"><input type="search" class="q" data-for="${key}" placeholder="Search">${ICON.search}</label>
    </div>`;
  document.title = 'SignageGeeks Dashboard';
  document.body.innerHTML = `
  <section id="login" class="login hidden">
    <div class="login-art">
      <a class="wordmark" href="/signagegeeks/">${ICON.mark}SignageGeeks</a>
      <p>Turn any TV into a menu board</p>
      <img src="/signagegeeks/scene.svg" alt="">
    </div>
    <form id="loginForm" class="login-card">
      <a class="wordmark" href="/signagegeeks/">${ICON.mark}SignageGeeks</a>
      <h1 id="loginTitle">Welcome back</h1>
      <p class="muted" id="loginSub">Sign in to manage your screens</p>
      <input id="bizName" type="text" placeholder="Business name" aria-label="Business name" autocomplete="organization" class="hidden">
      <input id="email" type="email" placeholder="Email" aria-label="Email" autocomplete="username" required>
      <input id="password" type="password" placeholder="Password (8+ characters)" aria-label="Password" autocomplete="current-password" minlength="8" required>
      <button class="btn primary" type="submit" id="loginBtn">Sign in</button>
      <p id="loginError" class="error"></p>
      <p class="muted small-links">
        <a href="#" id="toggleSignup">New here? Start a 7-day free trial</a><br>
        <a href="#" id="forgotLink">Forgot password?</a>
      </p>
    </form>
  </section>
  <div id="app" class="hidden">
    <header class="topbar">
      <a class="wordmark" href="#screens" data-go="screens">${ICON.mark}SignageGeeks</a>
      <nav class="tabs">
        <button data-tab="videos" class="tab">Content</button>
        <button data-tab="screens" class="tab active">Screens</button>
        <button data-tab="playlists" class="tab">Playlists</button>
        <button data-tab="billing" class="tab">Billing</button>
        <button data-tab="customers" class="tab hidden" id="custTab">Customers</button>
      </nav>
      <div class="top-right">
        <span id="roleLabel" class="role hidden">Admin</span>
        <button id="themeBtn" class="round-btn" title="Dark mode">${ICON.moon}</button>
        <div class="menu-wrap">
          <button id="avatarBtn" class="avatar" title="Account">?</button>
          <div id="userMenu" class="dropdown hidden">
            <div class="dd-head"><b id="menuBiz"></b><span id="menuEmail"></span></div>
            <button id="pwBtn">Change password</button>
            <button id="logout">Sign out</button>
          </div>
        </div>
      </div>
    </header>
    <main>
      <div id="planBanner" class="plan-banner hidden"></div>
      <section id="tab-screens" class="tabpane">
        <div id="screensHome">
          <div class="page-head">
            <h1>Screens</h1>
            <button class="btn outline" id="addScreenBtn">Add screen</button>
            <button class="link-btn" data-act="help">How to connect a TV</button>
            ${tools('screens', [['default', 'Date added'], ['name', 'Name A–Z'], ['online', 'Online first']])}
          </div>
          <div id="screensList" class="grid"></div>
        </div>
        <div id="screenDetail" class="hidden"></div>
      </section>
      <section id="tab-videos" class="tabpane hidden">
        <div class="page-head">
          <h1>Content library</h1>
          <label class="btn outline">Upload files
            <input id="fileInput" type="file" accept="video/*,image/*,.mp4,.mov,.m4v,.webm,.jpg,.jpeg,.png,.webp" multiple hidden>
          </label>
          <span class="muted head-note" id="storageLine"></span>
          ${tools('videos', [['new', 'Newest first'], ['old', 'Oldest first'], ['name', 'Name A–Z']])}
        </div>
        <div id="dropzone" class="dropzone">Drag videos (MP4, 1080p) or images (JPG, PNG) here, up to ${MAX_MB} MB each. From Canva: Share → Download → MP4 or PNG.</div>
        <div id="uploads"></div>
        <div id="videosList" class="grid"></div>
      </section>
      <section id="tab-playlists" class="tabpane hidden">
        <div class="page-head">
          <h1>Playlists</h1>
          <button class="btn outline" id="addPlaylistBtn">Add playlist</button>
          <span class="muted head-note">One playlist can play on many screens. TVs update within about 30 seconds.</span>
          ${tools('playlists', [['default', 'Date added'], ['name', 'Name A–Z']])}
        </div>
        <div id="playlistsList" class="pl-grid"></div>
      </section>
      <section id="tab-customers" class="tabpane hidden">
        <div class="page-head">
          <h1>Customers</h1>
          <button class="btn outline" id="addCustBtn">Add customer</button>
          <span class="muted head-note">Only admins see this. Add a business by hand, choose how many screens and until when.</span>
        </div>
        <div id="custList"></div>
        <div class="page-head" style="margin-top:32px">
          <h1>Admins</h1>
          <button class="btn outline" id="addAdminBtn">Add admin</button>
          <span class="muted head-note">Create their login first (Add customer), then add their email here.</span>
        </div>
        <div id="adminList"></div>
      </section>
      <section id="tab-billing" class="tabpane hidden">
        <div class="page-head"><h1>Billing</h1>
          <span class="muted head-note">$15 CAD per screen per month, or $50 CAD per month for 5 screens. Cancel anytime.</span></div>
        <div id="billingBox"></div>
      </section>
    </main>
  </div>
  <div id="ctxMenu" class="dropdown ctx hidden"></div>
  <div id="modal" class="modal hidden">
    <div class="card modal-card">
      <h3 id="modalTitle"></h3>
      <div id="modalBody"></div>
      <div class="modal-actions">
        <button class="btn ghost" id="modalCancel">Cancel</button>
        <button class="btn primary" id="modalOk">OK</button>
      </div>
      <p id="modalError" class="error"></p>
    </div>
  </div>
  <div id="toast" class="toast hidden"></div>`;

  const $ = (s) => document.querySelector(s);
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) {
    document.body.innerHTML = '<p style="padding:40px;color:#fff;font-family:system-ui">SignageGeeks is not configured yet (missing Supabase settings).</p>';
    return;
  }
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  let state = { videos: [], playlists: [], screens: [] };
  const drafts = {};

  // ---------- utils ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtSize = (b) => (b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : (b / 1e6).toFixed(1) + ' MB');
  const fmtDur = (s) => { if (!s) return ''; s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const ago = (t) => {
    if (!t) return 'never';
    const s = Math.round((Date.now() - new Date(t).getTime()) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    return Math.floor(s / 86400) + ' days ago';
  };
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2800);
  }
  const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

  function modal(title, html, onOk, okLabel = 'Save') {
    $('#modal').classList.remove('wide');
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = html;
    $('#modalError').textContent = '';
    $('#modalOk').textContent = okLabel;
    $('#modal').classList.remove('hidden');
    const first = $('#modalBody input, #modalBody select');
    if (first) setTimeout(() => first.focus(), 30);
    const close = () => $('#modal').classList.add('hidden');
    $('#modalCancel').onclick = close;
    $('#modalOk').onclick = async () => {
      try { $('#modalOk').disabled = true; await onOk(); close(); }
      catch (e) { $('#modalError').textContent = e.message; }
      finally { $('#modalOk').disabled = false; }
    };
    $('#modalBody').onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') $('#modalOk').click(); };
  }
  // What a screen can play: a playlist, or one video/image directly.
  const playOptions = (playlistId, mediaId) =>
    '<option value="">— Nothing (blank screen) —</option>' +
    (state.playlists.length ? '<optgroup label="Playlists">' + state.playlists.map((p) => `<option value="pl:${p.id}" ${p.id === playlistId && !mediaId ? 'selected' : ''}>▶ ${esc(p.name)}</option>`).join('') + '</optgroup>' : '') +
    (state.videos.length ? '<optgroup label="Single video or image">' + state.videos.map((v) => `<option value="m:${v.id}" ${v.id === mediaId ? 'selected' : ''}>${v.kind === 'image' ? '🖼' : '🎬'} ${esc(v.name)}</option>`).join('') + '</optgroup>' : '');
  // Screen's own list of videos/images (older single pick counts as a list of one).
  const customItems = (s) => (s.items && s.items.length ? s.items : s.media_id ? [s.media_id] : []);
  const customOpen = new Set(); // screens where "custom" was just picked but nothing added yet
  const screenOptions = (s) => {
    const custom = customItems(s).length > 0 || customOpen.has(s.id);
    return '<option value="">— Nothing (blank screen) —</option>' +
      (state.playlists.length ? '<optgroup label="Playlists">' +
        state.playlists.map((p) => `<option value="pl:${p.id}" ${!custom && p.id === s.playlist_id ? 'selected' : ''}>▶ ${esc(p.name)}</option>`).join('') + '</optgroup>' : '') +
      `<option value="custom" ${custom ? 'selected' : ''}>🎞 Pick videos &amp; images for this screen…</option>`;
  };
  const mediaLabel = (v) => v ? (v.kind === 'image' ? '🖼 ' : '🎬 ') + esc(v.name) + (v.kind === 'image' ? ` <span class="muted">(${v.duration || 10} s)</span>` : '') : '(deleted)';
  const parsePlay = (val) => ({
    playlist_id: val && val.startsWith('pl:') ? val.slice(3) : null,
    media_id: val && val.startsWith('m:') ? val.slice(2) : null,
  });

  // ---------- auth ----------
  let signupMode = false;
  const pageUrl = location.origin + location.pathname;
  function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
  function setSignup(on) {
    signupMode = on;
    $('#bizName').classList.toggle('hidden', !on);
    $('#bizName').required = on;
    $('#loginSub').textContent = on ? '7 days free, then $15 CAD per screen per month, or 5 screens for $50' : 'Sign in to manage your screens';
    $('#loginTitle').textContent = on ? 'Start your free trial' : 'Welcome back';
    $('#loginBtn').textContent = on ? 'Start free trial' : 'Sign in';
    $('#toggleSignup').textContent = on ? 'Already have an account? Sign in' : 'New here? Start a 7-day free trial';
    $('#password').autocomplete = on ? 'new-password' : 'current-password';
    $('#loginError').textContent = '';
  }
  $('#toggleSignup').onclick = (e) => { e.preventDefault(); setSignup(!signupMode); };
  $('#forgotLink').onclick = async (e) => {
    e.preventDefault();
    const email = $('#email').value.trim();
    if (!email) { $('#loginError').textContent = 'Type your email above first, then click “Forgot password?” again.'; return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: pageUrl });
    $('#loginError').textContent = error ? error.message : 'Check your email for a link to set a new password.';
  };
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    $('#loginError').textContent = '';
    const email = $('#email').value.trim(), password = $('#password').value;
    if (signupMode) {
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: pageUrl, data: { business_name: $('#bizName').value.trim() } } });
      if (error) { $('#loginError').textContent = error.message; return; }
      if (!data.session) { $('#loginError').textContent = 'Almost done! Check your email and click the confirmation link, then sign in here.'; setSignup(false); return; }
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) {
        $('#loginError').textContent = error.message === 'Invalid login credentials' ? 'Wrong email or password'
          : /confirm/i.test(error.message) ? 'Please confirm your email first (check your inbox).' : error.message;
        return;
      }
    }
    $('#password').value = '';
    boot();
  };
  $('#logout').onclick = async () => { await sb.auth.signOut(); showLogin(); };
  sb.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') {
      modal('Set a new password', '<input id="m_pw" type="password" placeholder="New password (8+ characters)" minlength="8">', async () => {
        const pw = $('#m_pw').value;
        if (pw.length < 8) throw new Error('Use at least 8 characters');
        check(await sb.auth.updateUser({ password: pw }));
        toast('Password updated'); boot();
      }, 'Save password');
    }
  });

  document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tabpane').forEach((p) => p.classList.toggle('hidden', p.id !== 'tab-' + b.dataset.tab));
    history.replaceState(null, '', '#' + b.dataset.tab);
    if (b.dataset.tab === 'screens' && openScreenId) { openScreenId = null; renderScreens(); }
  }));

  // ---------- light / dark theme ----------
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    $('#themeBtn').innerHTML = t === 'dark' ? ICON.sun : ICON.moon;
    $('#themeBtn').title = t === 'dark' ? 'Light mode' : 'Dark mode';
  }
  let theme = 'light';
  try { theme = localStorage.getItem('sg-theme') || 'light'; } catch {}
  applyTheme(theme);
  $('#themeBtn').onclick = () => { theme = theme === 'dark' ? 'light' : 'dark'; applyTheme(theme); try { localStorage.setItem('sg-theme', theme); } catch {} };
  $('#avatarBtn').onclick = () => $('#userMenu').classList.toggle('hidden');

  // ---------- data ----------
  async function loadScreens() {
    state.screens = check(await sb.from('screens').select('id,name,playlist_id,media_id,items,muted,model,app_version,last_seen,paired_at').order('paired_at'));
  }
  let account = null;
  async function loadAccount() {
    account = check(await sb.rpc('my_account'));
    $('#custTab').classList.toggle('hidden', !(account && account.status === 'owner'));
    if (account) {
      const name = account.business_name || account.email || '';
      $('#avatarBtn').textContent = (name.trim()[0] || '?').toUpperCase();
      $('#menuBiz').textContent = account.business_name || '';
      $('#menuEmail').textContent = account.email || '';
      $('#roleLabel').classList.toggle('hidden', account.status !== 'owner');
    }
    renderBilling();
  }
  async function refresh() {
    await loadAccount().catch(() => {});
    const [v, p] = await Promise.all([
      sb.from('videos').select('*').order('created_at', { ascending: false }),
      sb.from('playlists').select('*').order('created_at'),
    ]);
    state.videos = check(v); state.playlists = check(p);
    await loadScreens();
    render();
  }
  const render = () => { renderScreens(); renderVideos(); renderPlaylists(); renderBilling(); };
  const isOnline = (s) => s.last_seen && Date.now() - new Date(s.last_seen).getTime() < ONLINE_MS;

  // Unsaved changes per screen (playlist / own list / mute). Nothing reaches the TV until "Save".
  const screenDrafts = new Map();
  const screenView = (s) => ({ ...s, ...(screenDrafts.get(s.id) || {}) });

  // ---------- shared pieces (cards, rows, menus) ----------
  const vid = (id) => state.videos.find((x) => x.id === id);
  const secsOf = (v) => (v ? (v.kind === 'image' ? v.duration || 10 : Math.round(v.duration || 0)) : 0);
  const fmtTotal = (s) => (s < 60 ? `${s} Secs` : `${Math.floor(s / 60)} Min ${s % 60} Secs`);
  const mediaMeta = (v) => `${v.kind === 'image' ? 'Image' : 'Video'} • ${fmtSize(v.size || 0)} • ${ago(v.created_at)}`;
  const mediaEl = (v) => !v ? '' : v.kind === 'image'
    ? `<img src="${esc(v.url)}" alt="" loading="lazy">`
    : `<video src="${esc(v.url)}#t=0.5" preload="metadata" muted playsinline></video>`;
  const thumb = (v, cls = '') => `<div class="thumb ${cls} ${v ? '' : 'missing'}">${mediaEl(v)}</div>`;
  // Saves the original file under its library name. Both media servers (Supabase storage and
  // /signage/media) answer ?download=<file name> with the file as an attachment.
  const fileName = (v) => {
    const ext = v.ext || (v.kind === 'image' ? 'jpg' : 'mp4');
    const base = String(v.name || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim() || 'media';
    return base.toLowerCase().endsWith('.' + ext.toLowerCase()) ? base : `${base}.${ext}`;
  };
  function downloadMedia(v) {
    const a = document.createElement('a');
    a.href = `${v.url}?download=${encodeURIComponent(fileName(v))}`;
    a.download = fileName(v);
    document.body.append(a); a.click(); a.remove();
    toast('Downloading ' + fileName(v));
  }
  const kebab = '<button class="kebab" title="More">' + ICON.dots + '</button>';
  // First thing a screen plays, shown inside its TV picture.
  const screenFirst = (s) => vid(customItems(s)[0] || ((state.playlists.find((p) => p.id === s.playlist_id) || {}).items || [])[0]);
  const tvPic = (s) => `<div class="tv"><div class="tv-glass">${mediaEl(screenFirst(s))}</div></div>
      <span class="badge ${isOnline(s) ? 'on' : 'off'}">${isOnline(s) ? 'Online' : 'Offline'}</span>`;
  const lastSeen = (s) => (s.last_seen ? 'Last seen ' + ago(s.last_seen) : 'Not connected yet');
  const playingText = (s) => {
    const it = customItems(s);
    if (it.length) return `Own list · ${it.length} item${it.length === 1 ? '' : 's'}`;
    const p = state.playlists.find((x) => x.id === s.playlist_id);
    return p ? 'Playlist · ' + esc(p.name) : 'Nothing playing';
  };
  // A row in a playlist or a screen's own list: picture, name, details, duration, move/remove.
  const itemRow = (mid, i, len, editable = true) => {
    const v = vid(mid);
    return `<li class="item-row" data-mid="${esc(mid)}">${thumb(v, 'sm')}
      <div class="item-main"><div class="item-name">${v ? esc(v.name) : '(deleted)'}</div><div class="item-meta">${v ? mediaMeta(v) : ''}</div></div>
      <div class="item-dur"><small>DURATION</small><span><b>${secsOf(v)}</b> Secs</span></div>
      ${editable ? `<div class="item-btns">
        <button class="icon-btn up" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="Move up">▲</button>
        <button class="icon-btn down" data-i="${i}" ${i === len - 1 ? 'disabled' : ''} title="Move down">▼</button>
        <button class="icon-btn del" data-i="${i}" title="Remove">✕</button></div>` : ''}</li>`;
  };
  const libRow = (v) => `<li class="item-row lib-row" data-id="${v.id}">${thumb(v, 'sm')}
      <div class="item-main"><div class="item-name">${esc(v.name)}</div><div class="item-meta">${mediaMeta(v)}</div></div>
      <button class="btn small outline add">+ Add</button></li>`;
  const ILLO = `<svg class="illo" viewBox="0 0 240 150" fill="none" stroke="currentColor" stroke-width="1.5">
      <rect x="10" y="30" width="110" height="70" rx="4"/><rect x="20" y="40" width="110" height="70" rx="4" fill="var(--panel)"/>
      <rect x="30" y="50" width="110" height="70" rx="4" fill="var(--panel)"/><path d="M75 75l20 10-20 10z" fill="var(--accent)" stroke="none"/>
      <rect x="160" y="40" width="70" height="90" rx="6" fill="var(--panel)"/><path d="M172 58h46M172 74h46M172 90h30"/>
      <circle cx="150" cy="85" r="9" fill="var(--sky)" stroke="none"/><path d="M146 85h8M150 81v8" stroke="#0b2e42"/></svg>`;
  const emptyState = (title, html, act, label) => `<div class="empty-state">${ILLO}
      <div class="es-text"><h2>${title}</h2>${html}${act ? `<button class="btn outline" data-act="${act}">${label}</button>` : ''}</div></div>`;

  // The ⋮ menu: items are [label, onClick, danger?].
  function openMenu(btn, items) {
    const m = $('#ctxMenu');
    m.innerHTML = items.map(([label, , danger], i) => `<button data-i="${i}" class="${danger ? 'danger' : ''}">${label}</button>`).join('');
    m.classList.remove('hidden');
    const r = btn.getBoundingClientRect();
    m.style.top = r.bottom + window.scrollY + 4 + 'px';
    m.style.left = Math.max(8, r.right + window.scrollX - m.offsetWidth) + 'px';
    m.querySelectorAll('button').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); m.classList.add('hidden'); items[+b.dataset.i][1](); }));
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#ctxMenu') && !e.target.closest('.kebab')) $('#ctxMenu').classList.add('hidden');
    if (!e.target.closest('.menu-wrap')) $('#userMenu').classList.add('hidden');
  });

  // Search box + sort for each page.
  const ui = { q: {}, sort: {} };
  function view(key, list, dateKey = 'created_at') {
    const q = (ui.q[key] || '').trim().toLowerCase();
    const out = q ? list.filter((x) => String(x.name || '').toLowerCase().includes(q)) : [...list];
    const s = ui.sort[key] || 'default';
    const t = (x) => new Date(x[dateKey] || 0).getTime();
    if (s === 'name') out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    if (s === 'new') out.sort((a, b) => t(b) - t(a));
    if (s === 'old') out.sort((a, b) => t(a) - t(b));
    if (s === 'online') out.sort((a, b) => (isOnline(b) ? 1 : 0) - (isOnline(a) ? 1 : 0));
    return out;
  }
  const renderers = { screens: () => renderScreens(), videos: () => renderVideos(), playlists: () => renderPlaylists() };
  document.querySelectorAll('.q').forEach((i) => (i.oninput = () => { ui.q[i.dataset.for] = i.value; renderers[i.dataset.for](); }));
  document.querySelectorAll('.sort').forEach((s) => (s.onchange = () => { ui.sort[s.dataset.for] = s.value; renderers[s.dataset.for](); }));
  const noMatch = '<div class="empty">Nothing matches your search.</div>';

  function previewMedia(v) {
    modal(v.name, `<div class="preview">${v.kind === 'image' ? `<img src="${esc(v.url)}" alt="">` : `<video src="${esc(v.url)}" controls autoplay muted playsinline></video>`}</div>
      <p class="muted">${mediaMeta(v)} · ${v.kind === 'image' ? 'shows for ' + secsOf(v) + ' s' : fmtDur(v.duration)}</p>
      <button class="btn outline dl">${ICON.down} Download</button>`, async () => {}, 'Close');
    $('#modalBody .dl').onclick = () => downloadMedia(v);
    $('#modal').classList.add('wide');
  }
  const connectHelp = `<ol class="steps">
      <li>On the TV, open the <i>Downloader</i> app and type <b>hub.attiregeeks.com/apk</b> (or <a href="https://hub.attiregeeks.com/apk">download it here</a>).</li>
      <li>Open SignageGeeks on the TV. It shows a 6-digit code.</li>
      <li>Click <b>Add screen</b> here and type the code.</li></ol>
    <p class="note">📱 <b>Android only:</b> works on Android TVs and boxes (Google TV, Fire TV, X96Q and similar). Not Samsung, LG, Roku or Apple TV; plug an Android box into those.</p>`;

  // ---------- screens ----------
  let openScreenId = null;
  function openScreen(id) {
    openScreenId = id;
    history.replaceState(null, '', id ? '#screens/' + id : '#screens');
    renderScreens();
    window.scrollTo(0, 0);
  }
  function renderScreens() {
    const detail = openScreenId && state.screens.find((x) => x.id === openScreenId);
    $('#screensHome').classList.toggle('hidden', !!detail);
    $('#screenDetail').classList.toggle('hidden', !detail);
    if (detail) return renderScreenDetail(detail);
    if (openScreenId) openScreenId = null;
    const el = $('#screensList');
    if (!state.screens.length) {
      el.innerHTML = emptyState('Screens', '<p>Each TV running the SignageGeeks app is a screen. Connect your first one:</p>' + connectHelp, 'addScreen', 'Add screen');
      return;
    }
    const list = view('screens', state.screens, 'paired_at').map(screenView);
    if (!list.length) { el.innerHTML = noMatch; return; }
    el.innerHTML = list.map((s) => `
      <div class="card tile screen-tile ${screenDrafts.has(s.id) ? 'dirty' : ''}" data-id="${s.id}">
        <div class="tile-top">${tvPic(s)}</div>
        <div class="tile-body">
          <div class="tile-text"><div class="tile-name">${esc(s.name)}</div>
            <div class="tile-meta">${lastSeen(s)}</div>
            <div class="tile-meta">${screenDrafts.has(s.id) ? '<span class="dirty">Unsaved changes</span>' : playingText(s)}</div></div>
          ${kebab}
        </div>
      </div>`).join('');
    el.querySelectorAll('.screen-tile').forEach((card) => {
      const s = state.screens.find((x) => x.id === card.dataset.id);
      card.onclick = (e) => { if (!e.target.closest('.kebab')) openScreen(s.id); };
      card.querySelector('.kebab').onclick = (e) => openMenu(e.currentTarget, [
        ['Open', () => openScreen(s.id)],
        ['Rename', () => renameScreen(s)],
        ['Remove', () => removeScreen(s), true],
      ]);
    });
  }
  const renameScreen = (s) => modal('Rename screen', `<input id="m_name" value="${esc(s.name)}">`,
    async () => { check(await sb.from('screens').update({ name: $('#m_name').value.trim() || s.name }).eq('id', s.id)); refresh(); });
  const removeScreen = (s) => modal('Remove screen?', `<p class="muted">“${esc(s.name)}” will be disconnected. The TV will show a new code you can use to connect it again.</p>`,
    async () => { check(await sb.from('screens').delete().eq('id', s.id)); screenDrafts.delete(s.id); openScreenId = null; refresh(); }, 'Remove');

  // One screen: what it plays on the left, the content library on the right (Able Sign style).
  let libQuery = '';
  function renderScreenDetail(saved) {
    const id = saved.id;
    const s = screenView(saved);
    const dirty = screenDrafts.has(id);
    const custom = customItems(s).length > 0 || customOpen.has(id);
    const pl = !custom && state.playlists.find((p) => p.id === s.playlist_id);
    const items = custom ? customItems(s) : pl ? pl.items || [] : [];
    const total = items.reduce((t, m) => t + secsOf(vid(m)), 0);
    $('#screenDetail').innerHTML = `
      <div class="hero">
        <div class="hero-in">
          <div class="hero-pic">${tvPic(s)}</div>
          <div class="hero-info">
            <a href="#screens" class="back" data-back>← All screens</a>
            <h1>${esc(s.name)}</h1>
            <div class="muted">${esc(s.model || 'Unknown device')}${s.app_version ? ' · app ' + esc(s.app_version) : ''}</div>
            <div class="muted hero-status">${lastSeen(s)}</div>
          </div>
          <div class="hero-actions">
            <label class="check"><input type="checkbox" class="mute" ${s.muted ? 'checked' : ''}> Mute sound</label>
            <button class="link-btn rename">Rename</button>
            <button class="link-btn danger remove">Remove</button>
          </div>
        </div>
      </div>
      <div class="detail-cols">
        <section>
          <div class="panel-head"><h2>Playlist</h2><span class="spacer"></span>
            ${dirty ? '<button class="btn ghost cancel">Discard</button>' : ''}
            <button class="btn ${dirty ? 'primary' : 'outline'} save" ${dirty ? '' : 'disabled'}>Save changes</button></div>
          <label class="field">This screen plays</label>
          <select class="pl-select">${screenOptions(s)}</select>
          <div class="summary">${items.length} Item${items.length === 1 ? '' : 's'} • ${fmtTotal(total)}</div>
          ${pl ? `<p class="note">This is the shared playlist “${esc(pl.name)}”. Edit it in <a href="#playlists" data-go="playlists">Playlists</a>, or add content from the library to give this screen its own list.</p>` : ''}
          <ul class="items">${items.map((m, i) => itemRow(m, i, items.length, custom)).join('') ||
            `<li class="empty">${custom ? 'Nothing yet. Add videos or images from the content library.' : 'Pick a playlist above, or add content from the library →'}</li>`}</ul>
        </section>
        <section>
          <div class="panel-head"><h2>Content library</h2><span class="spacer"></span>
            <label class="search"><input type="search" class="lib-q" placeholder="Search" value="${esc(libQuery)}">${ICON.search}</label></div>
          <ul class="items lib-list"></ul>
        </section>
      </div>`;
    const root = $('#screenDetail');
    const libList = () => {
      const q = libQuery.trim().toLowerCase();
      const vids = state.videos.filter((v) => !q || v.name.toLowerCase().includes(q));
      root.querySelector('.lib-list').innerHTML = vids.map(libRow).join('') ||
        `<li class="empty">${state.videos.length ? 'Nothing matches your search.' : 'No content yet. <a href="#videos" data-go="videos">Upload files</a> first.'}</li>`;
      root.querySelectorAll('.lib-row .add').forEach((b) => (b.onclick = () => {
        const mid = b.closest('.lib-row').dataset.id;
        if (!custom && pl) toast('This screen now has its own list. Save to send it to the TV.');
        setItems([...items, mid]);
      }));
    };
    root.querySelector('.lib-q').oninput = (e) => { libQuery = e.target.value; libList(); };
    // Stage a change; drop the draft if it ends up the same as what's saved.
    const stage = (patch) => {
      const d = { ...(screenDrafts.get(id) || {}), ...patch };
      const same = Object.keys(d).every((k) => JSON.stringify(d[k] ?? null) === JSON.stringify(k === 'items' ? customItems(saved) : saved[k] ?? null));
      if (same && !(customOpen.has(id) && !customItems(saved).length)) screenDrafts.delete(id); else screenDrafts.set(id, d);
      renderScreens();
    };
    const setItems = (list) => { if (list.length) customOpen.delete(id); else customOpen.add(id); stage({ items: list, media_id: null, playlist_id: null }); };
    root.querySelector('.pl-select').onchange = (e) => {
      if (e.target.value === 'custom') { customOpen.add(id); stage({ items: customItems(s), media_id: null, playlist_id: null }); return; }
      customOpen.delete(id);
      stage({ ...parsePlay(e.target.value), items: [] });
    };
    root.querySelectorAll('.items .up').forEach((b) => (b.onclick = () => { const it = [...items], i = +b.dataset.i; [it[i - 1], it[i]] = [it[i], it[i - 1]]; setItems(it); }));
    root.querySelectorAll('.items .down').forEach((b) => (b.onclick = () => { const it = [...items], i = +b.dataset.i; [it[i + 1], it[i]] = [it[i], it[i + 1]]; setItems(it); }));
    root.querySelectorAll('.items .del').forEach((b) => (b.onclick = () => { const it = [...items]; it.splice(+b.dataset.i, 1); setItems(it); }));
    root.querySelectorAll('.item-row .thumb:not(.missing)').forEach((t) => (t.onclick = () => previewMedia(vid(t.closest('.item-row').dataset.mid || t.closest('.item-row').dataset.id))));
    root.querySelector('.mute').onchange = (e) => stage({ muted: e.target.checked });
    root.querySelector('[data-back]').onclick = (e) => { e.preventDefault(); openScreen(null); };
    const saveBtn = root.querySelector('.save');
    saveBtn.onclick = async () => {
      saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
      try {
        check(await sb.from('screens').update(screenDrafts.get(id)).eq('id', id));
        screenDrafts.delete(id);
        toast('Saved. The TV updates within 30 seconds');
        refresh();
      } catch (e) { toast(e.message); saveBtn.disabled = false; saveBtn.textContent = 'Save changes'; }
    };
    const cancelBtn = root.querySelector('.cancel');
    if (cancelBtn) cancelBtn.onclick = () => { screenDrafts.delete(id); customOpen.delete(id); renderScreens(); };
    root.querySelector('.rename').onclick = () => renameScreen(saved);
    root.querySelector('.remove').onclick = () => removeScreen(saved);
    libList();
  }

  // ---------- content library ----------
  function playOn(v) {
    const id = v.id;
    if (!state.screens.length) { toast('Add a screen first (Screens tab)'); return; }
    modal(`Play “${v.name}” on…`, `<label class="check"><input type="radio" name="m_mode" value="add" checked> Add it to what the screen plays (after the others)</label>
      <label class="check"><input type="radio" name="m_mode" value="only"> Play only this ${v.kind === 'image' ? 'image' : 'video'}</label>
      <p class="muted" style="margin-top:14px">Screens:</p>` +
      state.screens.map((sc) => `<label class="check"><input type="checkbox" class="pick" value="${sc.id}" ${customItems(sc).includes(id) ? 'checked' : ''}> ${esc(sc.name)}</label>`).join(''),
      async () => {
        const ids = [...document.querySelectorAll('#modalBody .pick:checked')].map((c) => c.value);
        if (!ids.length) throw new Error('Pick at least one screen');
        const only = document.querySelector('#modalBody input[name="m_mode"]:checked').value === 'only';
        for (const sid of ids) {
          const sc = state.screens.find((x) => x.id === sid);
          const cur = customItems(sc);
          const items = only ? [id] : cur.includes(id) ? cur : [...cur, id];
          check(await sb.from('screens').update({ items, media_id: null, playlist_id: null }).eq('id', sid));
        }
        toast('Done. The TV switches within 30 seconds'); refresh();
      }, 'Play now');
  }
  function renderVideos() {
    const el = $('#videosList');
    if (account) $('#storageLine').textContent = `${fmtSize(account.used_bytes)} of ${fmtSize(account.quota_bytes)} used`;
    $('#dropzone').classList.toggle('hidden', !state.videos.length);
    if (!state.videos.length) {
      el.innerHTML = emptyState('Content library', `<p>Upload the videos and images your screens will play. MP4 at 1080p works best; JPG and PNG images show for 10 seconds (you can change that).</p>
        <p>Up to ${MAX_MB} MB each. From Canva: Share → Download → MP4 or PNG. You can also drag files onto this page.</p>`, 'upload', 'Upload files');
      return;
    }
    const list = view('videos', state.videos);
    if (!list.length) { el.innerHTML = noMatch; return; }
    el.innerHTML = list.map((v) => `
      <div class="card tile media-tile" data-id="${v.id}">
        <div class="media-pic">${mediaEl(v)}<span class="dur">${fmtDur(secsOf(v)) || (v.kind === 'image' ? 'Image' : 'Video')}</span></div>
        <div class="tile-body">
          <div class="tile-text"><div class="tile-name">${esc(v.name)}</div><div class="tile-meta">${mediaMeta(v)}</div></div>
          <button class="kebab dl" title="Download" aria-label="Download">${ICON.down}</button>
          ${kebab}
        </div>
      </div>`).join('');
    el.querySelectorAll('.media-tile').forEach((card) => {
      const id = card.dataset.id;
      const v = state.videos.find((x) => x.id === id);
      card.querySelector('.media-pic').onclick = () => previewMedia(v);
      const rename = () => modal('Rename', `<input id="m_name" value="${esc(v.name)}">`,
        async () => { check(await sb.from('videos').update({ name: $('#m_name').value.trim() || v.name }).eq('id', id)); refresh(); });
      const secs = () => modal('How long should this image show?', `<label class="field">Seconds on screen</label><input id="m_secs" type="number" min="2" max="3600" value="${v.duration || 10}">`,
        async () => {
          const n = Math.round(Number($('#m_secs').value));
          if (!(n >= 2 && n <= 3600)) throw new Error('Choose between 2 and 3600 seconds');
          check(await sb.from('videos').update({ duration: n }).eq('id', id)); refresh();
        });
      const del = () => {
        const used = state.playlists.filter((p) => (p.items || []).includes(id)).map((p) => p.name);
        modal('Delete?', `<p class="muted">“${esc(v.name)}” will be deleted for good${used.length ? ' and removed from: ' + esc(used.join(', ')) : ''}.</p>`,
          async () => {
            check(await sb.from('videos').delete().eq('id', id));
            await sb.storage.from('videos').remove([v.path]);
            refresh();
          }, 'Delete');
      };
      card.querySelector('.dl').onclick = () => downloadMedia(v);
      card.querySelector('.kebab:not(.dl)').onclick = (e) => openMenu(e.currentTarget, [
        ['Preview', () => previewMedia(v)],
        ['Play on screen…', () => playOn(v)],
        ['Download', () => downloadMedia(v)],
        ['Rename', rename],
        ...(v.kind === 'image' ? [['Seconds on screen', secs]] : []),
        ['Delete', del, true],
      ]);
    });
  }

  // ---------- playlists ----------
  function renderPlaylists() {
    const el = $('#playlistsList');
    if (!state.playlists.length) {
      el.innerHTML = emptyState('Playlists', '<p>A playlist is a set of videos and images that plays on loop. Make one, then pick it on any number of screens.</p><p>Only need one screen? Open the screen and add content to it directly.</p>', 'addPlaylist', 'Add playlist');
      return;
    }
    const list = view('playlists', state.playlists);
    if (!list.length) { el.innerHTML = noMatch; return; }
    el.innerHTML = list.map((p) => {
      const d = drafts[p.id] || { name: p.name, items: [...(p.items || [])] };
      const dirty = !!drafts[p.id];
      const used = state.screens.filter((s) => s.playlist_id === p.id && !customItems(s).length).map((s) => s.name);
      const total = d.items.reduce((t, id) => t + secsOf(vid(id)), 0);
      return `
      <div class="card playlist" data-id="${p.id}">
        <div class="panel-head"><input class="pl-name" value="${esc(d.name)}" aria-label="Playlist name">${kebab}</div>
        <div class="summary">${d.items.length} Item${d.items.length === 1 ? '' : 's'} • ${fmtTotal(total)} · ${used.length ? 'Playing on ' + esc(used.join(', ')) : 'Not on any screen yet'}</div>
        <ul class="items">${d.items.map((id, i) => itemRow(id, i, d.items.length)).join('') || '<li class="empty">No content in this playlist yet</li>'}</ul>
        <div class="pl-footer">
          <select class="add-select"><option value="">+ Add content…</option>${state.videos.map((v) => `<option value="${v.id}">${v.kind === 'image' ? '🖼' : '🎬'} ${esc(v.name)}</option>`).join('')}</select>
          ${dirty ? '<span class="dirty">Unsaved</span><button class="btn small ghost discard">Discard</button>' : ''}
          <button class="btn small ${dirty ? 'primary' : 'outline'} save" ${dirty ? '' : 'disabled'}>Save changes</button>
        </div>
      </div>`;
    }).join('');
    el.querySelectorAll('.playlist').forEach((card) => {
      const id = card.dataset.id;
      const p = state.playlists.find((x) => x.id === id);
      const draft = () => (drafts[id] = drafts[id] || { name: p.name, items: [...(p.items || [])] });
      card.querySelector('.pl-name').oninput = (e) => { draft().name = e.target.value; const b = card.querySelector('.save'); b.disabled = false; b.classList.replace('outline', 'primary'); };
      card.querySelector('.pl-name').onchange = () => renderPlaylists();
      card.querySelector('.add-select').onchange = (e) => { if (e.target.value) { draft().items.push(e.target.value); renderPlaylists(); } };
      card.querySelectorAll('.up').forEach((b) => (b.onclick = () => { const it = draft().items, i = +b.dataset.i; [it[i - 1], it[i]] = [it[i], it[i - 1]]; renderPlaylists(); }));
      card.querySelectorAll('.down').forEach((b) => (b.onclick = () => { const it = draft().items, i = +b.dataset.i; [it[i + 1], it[i]] = [it[i], it[i + 1]]; renderPlaylists(); }));
      card.querySelectorAll('.del').forEach((b) => (b.onclick = () => { draft().items.splice(+b.dataset.i, 1); renderPlaylists(); }));
      card.querySelector('.save').onclick = async () => {
        try {
          const d = draft();
          check(await sb.from('playlists').update({ name: d.name.trim() || p.name, items: d.items }).eq('id', id));
          delete drafts[id]; toast('Playlist saved. TVs update within 30 seconds'); refresh();
        } catch (e) { toast(e.message); }
      };
      const discard = card.querySelector('.discard');
      if (discard) discard.onclick = () => { delete drafts[id]; renderPlaylists(); };
      card.querySelector('.kebab').onclick = (e) => openMenu(e.currentTarget, [
        ['Delete playlist', () => modal('Delete playlist?', `<p class="muted">“${esc(p.name)}” will be deleted. Screens playing it will go blank until you choose another playlist. Your videos are kept.</p>`,
          async () => { check(await sb.from('playlists').delete().eq('id', id)); delete drafts[id]; refresh(); }, 'Delete'), true],
      ]);
    });
  }

  // Buttons inside empty states and links that jump to another tab.
  const actions = {
    addScreen: () => $('#addScreenBtn').click(),
    upload: () => $('#fileInput').click(),
    addPlaylist: () => $('#addPlaylistBtn').click(),
    help: () => modal('Connect a TV', connectHelp, async () => {}, 'Got it'),
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (a) { e.preventDefault(); actions[a.dataset.act](); return; }
    const g = e.target.closest('[data-go]');
    if (g) { e.preventDefault(); const t = document.querySelector(`.tab[data-tab="${g.dataset.go}"]`); if (t) t.click(); }
  });

  // ---------- billing ----------
  const fmtDate = (d) => d ? new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
  // Plans sold as monthly subscriptions in the AttireGeeks Shopify store (Shopify Subscriptions app).
  // Each product needs a "every 1 month" subscription plan; the SKU tells the payment webhook how many screens it gives.
  const PLANS = [
    { key: 'single', handle: cfg.singleHandle || 'signagegeeks-1-screen-monthly', name: 'Per screen', price: 15, screensEach: 1,
      blurb: '$15 CAD per screen, every month. Pick how many screens.' },
    { key: 'pack5', handle: cfg.packHandle || 'signagegeeks-5-screen-package-monthly', name: '5-screen package', price: 50, screensEach: 5,
      blurb: '$50 CAD per month for 5 screens. Best value.' },
  ];
  const planQty = { single: 1, pack5: 1 };
  async function buyPlan(plan, qty, btn) {
    const stripeLink = plan.key === 'pack5' ? cfg.stripePackLink : cfg.stripeSingleLink;
    if (stripeLink) {
      // A Stripe page made for this order, with the number and the login email filled in.
      const label = btn.textContent;
      btn.disabled = true; btn.textContent = 'Opening checkout…';
      let url = '';
      if (cfg.checkoutUrl) {
        try {
          const r = await fetch(cfg.checkoutUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ plan: plan.key, quantity: qty, email: account.email }) });
          if (r.ok) url = (await r.json()).url || '';
        } catch {}
      }
      // The plain payment link can't carry the number, so it only stands in for an order of one.
      if (!url && qty === 1) url = stripeLink + (stripeLink.includes('?') ? '&' : '?') + 'prefilled_email=' + encodeURIComponent(account.email);
      btn.disabled = false; btn.textContent = label;
      if (url) location.href = url; else toast('The payment page did not open. Please try again.');
      return;
    }
    if (SHOP) { window.open(SHOP + '/pages/signage-dashboard#billing', '_blank', 'noopener'); return; }
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Opening checkout…';
    try {
      const prod = await fetch(`/products/${plan.handle}.js`).then((r) => (r.ok ? r.json() : null));
      if (!prod) throw new Error('This plan is not in the shop yet. Please try again later.');
      const variant = prod.variants.find((v) => v.available) || prod.variants[0];
      const groups = prod.selling_plan_groups || [];
      const plans = groups.flatMap((g) => g.selling_plans || []);
      const monthly = plans.find((sp) => /month/i.test(sp.name + ' ' + (sp.options || []).map((o) => o.value).join(' '))) || plans[0];
      if (!monthly) throw new Error('Monthly billing is not set up for this plan yet. Please try again later.');
      await fetch('/cart/clear.js', { method: 'POST' });
      const add = await fetch('/cart/add.js', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ id: variant.id, quantity: qty, selling_plan: monthly.id }] }) });
      if (!add.ok) throw new Error((await add.json().catch(() => ({}))).description || 'Could not add the plan to the cart');
      location.href = '/checkout?checkout[email]=' + encodeURIComponent(account.email);
    } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = label; }
  }
  function renderBilling() {
    const box = $('#billingBox'), banner = $('#planBanner');
    if (!account || !box) return;
    const a = account;
    const daysLeft = Math.max(0, Math.ceil((new Date(a.trial_ends_at) - Date.now()) / 86400000));
    const lines = {
      owner: `<h3>Owner account</h3><p class="muted">Unlimited screens, free.</p>`,
      trial: `<h3>Free trial: ${daysLeft} day${daysLeft === 1 ? '' : 's'} left</h3><p class="muted">Trial ends ${fmtDate(a.trial_ends_at)}. Up to 2 screens and 300 MB during the trial.</p>`,
      active: `<h3>Active: ${a.screens_paid} screen${a.screens_paid === 1 ? '' : 's'}</h3><p class="muted">Paid through ${fmtDate(a.paid_until)}. Renews automatically every month until you cancel.</p>`,
      expired: `<h3>Subscription ended</h3><p class="muted">Your screens are paused. Subscribe to turn them back on. Your videos and playlists are kept.</p>`,
    }[a.status] || '';
    const planCard = (p) => {
      const q = planQty[p.key];
      const screens = q * p.screensEach;
      return `<div class="plan" data-plan="${p.key}">
        <h4>${p.name}</h4>
        <div class="plan-price"><b>$${p.price}</b> CAD <span class="muted">/ ${p.screensEach === 1 ? 'screen / ' : ''}month</span></div>
        <p class="muted">${p.blurb}</p>
        <div class="qty"><button class="icon-btn minus" ${q <= 1 ? 'disabled' : ''}>−</button><b>${q}</b><button class="icon-btn plus">+</button>
          <span class="muted">${p.screensEach === 1 ? '' : q === 1 ? 'package' : 'packages'} = ${screens} screen${screens === 1 ? '' : 's'}</span></div>
        <p class="plan-total">$${p.price * q} CAD every month</p>
        <button class="btn primary buy">Buy now</button>
      </div>`;
    };
    box.innerHTML = `
      <div class="card" style="max-width:720px">
        ${lines}
        <p>Screens: <b>${a.screens_used}</b> of ${a.status === 'owner' ? 'unlimited' : a.max_screens} · Storage: <b>${fmtSize(a.used_bytes)}</b> of ${fmtSize(a.quota_bytes)}</p>
        ${a.status === 'owner' ? '' : `
        <div class="pay-steps">
          ${a.status === 'active' ? `<p class="muted">Want a different plan? Cancel your current subscription first in <a href="${MANAGE_URL}" target="_blank" rel="noopener">${MANAGE_NAME}</a>, then buy the new one below.</p>` : ''}
          <div class="plans">${PLANS.map(planCard).join('')}</div>
          <p class="muted">💳 Billed automatically every month until you cancel. Cancel anytime in <a href="${MANAGE_URL}" target="_blank" rel="noopener">${MANAGE_NAME}</a>${cfg.stripePortalUrl ? '' : ' → Subscriptions'}; your screens keep working until the end of the month you paid for.</p>
          <p class="muted">Your payment is linked to your login email: <b>${esc(a.email)}</b>. Your account updates within a minute after payment. Each screen adds 1 GB of storage.</p>
        </div>`}
      </div>`;
    box.querySelectorAll('.plan').forEach((el) => {
      const p = PLANS.find((x) => x.key === el.dataset.plan);
      el.querySelector('.minus').onclick = () => { planQty[p.key] = Math.max(1, planQty[p.key] - 1); renderBilling(); };
      el.querySelector('.plus').onclick = () => { planQty[p.key] = Math.min(50, planQty[p.key] + 1); renderBilling(); };
      el.querySelector('.buy').onclick = (e) => buyPlan(p, planQty[p.key], e.target);
    });
    const msg = a.status === 'trial' ? `Free trial: ${daysLeft} day${daysLeft === 1 ? '' : 's'} left. <a href="#billing" data-go="billing">Subscribe</a>`
      : a.status === 'expired' ? `Your subscription has ended and your screens are paused. <a href="#billing" data-go="billing">Renew now</a>` : '';
    banner.innerHTML = msg;
    banner.classList.toggle('hidden', !msg);
    banner.classList.toggle('bad', a.status === 'expired');
    banner.querySelectorAll('[data-go]').forEach((l) => (l.onclick = (e) => { e.preventDefault(); document.querySelector('.tab[data-tab="billing"]').click(); }));
  }

  // ---------- customers (owner only) ----------
  let customers = [];
  const dayStr = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
  const endOfDay = (v) => new Date(v + 'T23:59:59').toISOString();
  const plusMonths = (d, n) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; };
  const tempPw = () => { const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const r = crypto.getRandomValues(new Uint32Array(10)); return [...r].map((n) => a[n % a.length]).join(''); };
  async function callAdmin(body) {
    const { data, error } = await sb.functions.invoke('admin-users', { body });
    if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} throw new Error(m); }
    return data;
  }
  async function loadCustomers() {
    if (!account || account.status !== 'owner') return;
    customers = check(await sb.rpc('admin_accounts')) || [];
    renderCustomers();
    renderAdmins();
  }
  const statusText = (c) => c.pending ? 'Login not created yet' : ({ owner: 'Owner', active: 'Active', trial: 'Free trial', expired: 'Ended' }[c.status] || c.status);
  function renderCustomers() {
    const el = $('#custList');
    const list = customers.filter((c) => !c.is_owner);
    if (!list.length) { el.innerHTML = '<div class="empty">No customers yet. Click “Add customer”.</div>'; return; }
    el.innerHTML = `<div class="card" style="overflow-x:auto"><table class="cust-table"><thead><tr>
        <th>Business</th><th>Email</th><th>Status</th><th>Screens</th><th>Storage</th><th>Active until</th><th></th></tr></thead><tbody>` +
      list.map((c, i) => `<tr data-i="${i}">
        <td>${esc(c.business_name || '—')}</td><td>${esc(c.email)}</td>
        <td><span class="pill ${c.status === 'active' ? 'ok' : c.status === 'expired' ? 'bad' : ''}">${statusText(c)}</span>${c.last_order === 'manual' ? ' <span class="muted">(manual)</span>' : ''}</td>
        <td>${c.pending ? c.screens_paid : `${c.screens_used} of ${c.max_screens}`}</td>
        <td>${c.pending ? (c.quota_gb ? c.quota_gb + ' GB' : 'default') : `${fmtSize(c.used_bytes)} of ${fmtSize(c.quota_bytes || 0)}`}</td>
        <td>${c.paid_until ? fmtDate(c.paid_until) : c.status === 'trial' ? 'trial to ' + fmtDate(c.trial_ends_at) : '—'}</td>
        <td class="nowrap"><button class="btn small edit">Edit plan</button>
          ${c.pending ? '<button class="btn small ghost danger unpend">Remove</button>' : '<button class="btn small ghost pw">New password</button> <button class="btn small ghost danger del">Delete</button>'}</td></tr>`).join('') +
      '</tbody></table></div>';
    el.querySelectorAll('tr[data-i]').forEach((tr) => {
      const c = list[+tr.dataset.i];
      tr.querySelector('.edit').onclick = () => planModal(c);
      const un = tr.querySelector('.unpend');
      if (un) un.onclick = () => modal('Remove?', `<p class="muted">The saved plan for ${esc(c.email)} will be removed.</p>`, async () => { check(await sb.rpc('admin_remove_pending', { p_email: c.email })); loadCustomers(); }, 'Remove');
      const del = tr.querySelector('.del');
      if (del) del.onclick = () => modal(`Delete ${c.business_name || c.email}?`,
        `<p>This permanently deletes their SignageGeeks account: all screens, playlists, videos and pictures. Their TVs stop playing. This cannot be undone.</p>
         <label class="field">Type DELETE to confirm</label><input id="m_conf" autocomplete="off">`,
        async () => {
          if ($('#m_conf').value.trim().toUpperCase() !== 'DELETE') throw new Error('Type DELETE to confirm');
          const paths = check(await sb.rpc('admin_delete_account', { p_email: c.email })) || [];
          for (let k = 0; k < paths.length; k += 100) await sb.storage.from('videos').remove(paths.slice(k, k + 100));
          toast('Account deleted'); loadCustomers();
        }, 'Delete');
      const pw = tr.querySelector('.pw');
      if (pw) pw.onclick = () => modal(`New password for ${c.email}`,
        `<p class="muted">Give this password to the customer. They can change it after signing in (Password button at the top).</p>
         <label class="field">Temporary password</label><input id="m_pw" value="${tempPw()}">`,
        async () => { await callAdmin({ action: 'reset_password', email: c.email, password: $('#m_pw').value }); toast('Password changed'); }, 'Set password');
    });
  }
  function renderAdmins() {
    const el = $('#adminList');
    const admins = customers.filter((c) => c.is_owner);
    const me = (account && account.email || '').toLowerCase();
    el.innerHTML = `<div class="card" style="overflow-x:auto"><table class="cust-table"><thead><tr><th>Email</th><th></th></tr></thead><tbody>` +
      admins.map((c, i) => `<tr data-a="${i}"><td>${esc(c.email)}${c.email === me ? ' <span class="muted">(you)</span>' : ''}</td>
        <td class="nowrap">${c.email === me ? '' : '<button class="btn small ghost danger rm">Remove admin</button>'}</td></tr>`).join('') + '</tbody></table></div>';
    el.querySelectorAll('tr[data-a]').forEach((tr) => {
      const c = admins[+tr.dataset.a]; const rm = tr.querySelector('.rm');
      if (rm) rm.onclick = () => modal('Remove admin?', `<p class="muted">${esc(c.email)} will lose admin access. Their login stays.</p>`,
        async () => { check(await sb.rpc('admin_set_owner', { p_email: c.email, p_owner: false })); toast('Admin removed'); loadCustomers(); }, 'Remove');
    });
  }
  $('#addAdminBtn').onclick = () => modal('Add admin', `<p class="muted">They get full access, the same as you. Their login must exist already.</p>
      <label class="field">Their email</label><input id="m_email" type="email" placeholder="name@example.com">`,
    async () => { check(await sb.rpc('admin_set_owner', { p_email: $('#m_email').value, p_owner: true })); toast('Admin added'); loadCustomers(); }, 'Add admin');

  function planModal(c) {
    const isNew = !c;
    const until = c && c.paid_until && new Date(c.paid_until) > new Date() ? new Date(c.paid_until) : plusMonths(new Date(), 1);
    modal(isNew ? 'Add customer' : `Plan for ${c.business_name || c.email}`, `
      ${isNew ? `<label class="field">Business name</label><input id="m_biz" placeholder="e.g. Great Choice Meats">
      <label class="field">Their email (they sign in with this)</label><input id="m_email" type="email" placeholder="owner@business.com">
      <label class="field">Temporary password (give it to them)</label><input id="m_pw" value="${tempPw()}">` : ''}
      <label class="field">Number of screens</label><input id="m_scr" type="number" min="0" max="1000" value="${c ? c.screens_paid : 1}">
      <label class="field">Active until</label><input id="m_until" type="date" value="${dayStr(until)}">
      <div class="quick">${[1, 3, 6, 12].map((m) => `<button type="button" class="btn small ghost" data-m="${m}">+${m} month${m > 1 ? 's' : ''}</button>`).join(' ')}
        <button type="button" class="btn small ghost danger" data-stop="1">End today</button></div>
      <label class="field">Storage in GB (leave empty for 1 GB per screen)</label><input id="m_gb" type="number" min="0.5" step="0.5" value="${c && c.quota_gb ? c.quota_gb : ''}">`,
      async () => {
        const email = isNew ? $('#m_email').value.trim() : c.email;
        const pwd = isNew ? $('#m_pw').value : '';
        const biz = isNew ? $('#m_biz').value : (c.business_name || '');
        const screens = parseInt($('#m_scr').value, 10);
        const gb = $('#m_gb').value ? Number($('#m_gb').value) : null;
        if (!$('#m_until').value) throw new Error('Choose an end date');
        if (isNew && pwd.length < 8) throw new Error('Temporary password needs 8+ characters');
        check(await sb.rpc('admin_set_plan', { p_email: email, p_business: biz, p_screens: screens, p_until: endOfDay($('#m_until').value), p_quota_gb: gb }));
        if (isNew) {
          const r = await callAdmin({ action: 'create', email, password: pwd, business_name: biz });
          loadCustomers();
          if (r && r.existed) { toast('Plan saved. They already had a login, so their password was not changed.'); return; }
          setTimeout(() => modal('Customer added', `<p>Send them these details:</p>
            <p class="copybox">Sign in: https://attiregeeks.com/pages/signage-dashboard<br>Email: ${esc(email.toLowerCase())}<br>Password: ${esc(pwd)}</p>
            <p class="muted">They can change the password after signing in.</p>`, async () => {}, 'Done'), 50);
        } else { toast('Plan saved'); loadCustomers(); }
      }, isNew ? 'Add customer' : 'Save');
    document.querySelectorAll('#modalBody .quick [data-m]').forEach((b) => (b.onclick = () => {
      const base = new Date($('#m_until').value + 'T12:00:00'); $('#m_until').value = dayStr(plusMonths(base, +b.dataset.m)); }));
    document.querySelector('#modalBody .quick [data-stop]').onclick = () => { $('#m_until').value = dayStr(new Date(Date.now() - 86400000)); };
  }
  $('#addCustBtn').onclick = () => planModal(null);
  document.querySelector('.tab[data-tab="customers"]').addEventListener('click', () => loadCustomers().catch((e) => toast(e.message)));

  $('#pwBtn').onclick = () => modal('Change your password', '<input id="m_pw" type="password" placeholder="New password (8+ characters)" minlength="8" autocomplete="new-password">', async () => {
    const pw = $('#m_pw').value; if (pw.length < 8) throw new Error('Use at least 8 characters');
    check(await sb.auth.updateUser({ password: pw })); toast('Password updated');
  }, 'Save password');

  // ---------- actions ----------
  $('#addScreenBtn').onclick = () => modal('Add screen', `
      <p class="muted">Open SignageGeeks on the TV and type the 6-digit code it shows.</p>
      <label class="field">Code on the TV</label><input id="m_code" class="code-input" inputmode="numeric" maxlength="7" placeholder="000000">
      <label class="field">Screen name</label><input id="m_name" placeholder="e.g. Meat counter TV">
      <label class="field">Play</label><select id="m_pl">${playOptions(state.playlists[0] && state.playlists[0].id, null)}</select>
      <label class="check"><input type="checkbox" id="m_mute"> Mute sound</label>`,
    async () => {
      const play = parsePlay($('#m_pl').value);
      check(await sb.rpc('pair_screen', { p_code: $('#m_code').value, p_name: $('#m_name').value, p_playlist: play.playlist_id, p_media: play.media_id, p_muted: $('#m_mute').checked }));
      toast('Screen connected'); refresh();
    }, 'Connect');

  $('#addPlaylistBtn').onclick = () => modal('New playlist', '<input id="m_name" placeholder="e.g. Weekend specials">',
    async () => { check(await sb.from('playlists').insert({ name: $('#m_name').value.trim() || 'New playlist' })); refresh(); }, 'Create');

  // uploads (XHR so we can show progress)
  const getDuration = (file) => new Promise((resolve) => {
    const v = document.createElement('video'); v.preload = 'metadata';
    const done = (d) => { URL.revokeObjectURL(v.src); resolve(d); };
    v.onloadedmetadata = () => done(isFinite(v.duration) ? v.duration : 0);
    v.onerror = () => done(0);
    setTimeout(() => done(0), 8000);
    v.src = URL.createObjectURL(file);
  });
  async function uploadFile(file) {
    const row = document.createElement('div');
    row.className = 'upload-row';
    row.innerHTML = `<span class="label">${esc(file.name)}</span><div class="bar"><div></div></div><span class="pct">0%</span>`;
    $('#uploads').appendChild(row);
    const finish = (msg, ok) => { row.querySelector('.pct').textContent = msg; setTimeout(() => row.remove(), ok ? 1500 : 9000); };
    const isImage = /^image\//.test(file.type) || /\.(jpe?g|png|webp|gif)$/i.test(file.name);
    const isVideo = /^video\//.test(file.type) || /\.(mp4|mov|m4v|webm)$/i.test(file.name);
    if (!isImage && !isVideo) return finish('Only videos and images can be uploaded', false);
    if (file.size > MAX_MB * 1024 * 1024) return finish(`Too big (${fmtSize(file.size)}). Max ${MAX_MB} MB. Export smaller from Canva (1080p).`, false);
    if (account && account.used_bytes + file.size > account.quota_bytes) return finish('Not enough storage on your plan. Delete old media or add screens in Billing.', false);
    if (account && !account.active) return finish('Your trial has ended. Subscribe in the Billing tab.', false);
    const ext = (file.name.split('.').pop() || (isImage ? 'jpg' : 'mp4')).toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { showLogin(); return; }
    const path = `${session.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const duration = isImage ? 10 : await getDuration(file);
    const ok = await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${cfg.supabaseUrl}/storage/v1/object/videos/${path}`);
      xhr.setRequestHeader('Authorization', 'Bearer ' + session.access_token);
      xhr.setRequestHeader('apikey', cfg.supabaseAnonKey);
      xhr.setRequestHeader('Content-Type', file.type || (isImage ? 'image/jpeg' : 'video/mp4'));
      xhr.setRequestHeader('x-upsert', 'false');
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        const p = Math.round((e.loaded / e.total) * 100);
        row.querySelector('.bar div').style.width = p + '%';
        row.querySelector('.pct').textContent = p + '%';
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) return resolve(true);
        let msg = 'Upload failed'; try { msg = JSON.parse(xhr.responseText).message || msg; } catch {}
        finish(msg, false); resolve(false);
      };
      xhr.onerror = () => { finish('Upload failed (network)', false); resolve(false); };
      xhr.send(file);
    });
    if (!ok) return;
    const url = sb.storage.from('videos').getPublicUrl(path).data.publicUrl;
    try {
      check(await sb.from('videos').insert({ name: file.name.replace(/\.[^.]+$/, '').slice(0, 120), path, url, ext, size: file.size, duration: duration || null, kind: isImage ? 'image' : 'video' }));
      finish('Done', true);
      await loadAccount().catch(() => {});
    } catch (e) {
      await sb.storage.from('videos').remove([path]);
      finish(/row-level security/.test(e.message) ? 'Not enough storage on your plan, or your trial has ended.' : e.message, false);
    }
  }
  async function uploadFiles(files) { for (const f of files) await uploadFile(f); refresh(); }
  $('#fileInput').onchange = (e) => { uploadFiles([...e.target.files]); e.target.value = ''; };
  const dz = $('#dropzone');
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); uploadFiles([...e.dataTransfer.files]); };

  // ---------- boot ----------
  async function boot() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { if (location.hash === '#signup') setSignup(true); return showLogin(); }
    try {
      await refresh();
      $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
      const [tab, sid] = location.hash.slice(1).split('/');
      const b = tab && document.querySelector(`.tab[data-tab="${tab}"]`);
      if (b) b.click();
      if (tab === 'screens' && sid && state.screens.some((x) => x.id === sid)) openScreen(sid);
    } catch (e) { toast(e.message); showLogin(); }
  }
  window.addEventListener('beforeunload', (e) => { if (screenDrafts.size) { e.preventDefault(); e.returnValue = ''; } });
  setInterval(async () => {
    if ($('#app').classList.contains('hidden') || !$('#modal').classList.contains('hidden')) return;
    try {
      await loadScreens();
      // On a screen's page, only refresh its status so typing and scrolling are not interrupted.
      const open = openScreenId && state.screens.find((x) => x.id === openScreenId);
      if (open) { const h = $('#screenDetail .hero-status'); if (h) h.textContent = lastSeen(open); const b = $('#screenDetail .badge'); if (b) { b.className = 'badge ' + (isOnline(open) ? 'on' : 'off'); b.textContent = isOnline(open) ? 'Online' : 'Offline'; } }
      else renderScreens();
    } catch {}
  }, 15000);
  boot();
})();
