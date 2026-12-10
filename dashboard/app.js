// SignageGeeks dashboard. Runs on attiregeeks.com/pages/signage-dashboard (or this folder's index.html).
// Needs window.SIGNAGE_CONFIG = { supabaseUrl, supabaseAnonKey } (config.js) and supabase-js v2.
(() => {
  const cfg = window.SIGNAGE_CONFIG || {};
  const MAX_MB = 50; // Supabase free plan upload limit per file
  const LOGO = (cfg.assetBase || 'https://arsh981.github.io/signage/dashboard/') + 'logo-white.png';
  const ONLINE_MS = 90 * 1000;
  // Set when the dashboard runs outside Shopify (e.g. hub.attiregeeks.com/signage/). Checkout and
  // account pages then open on the shop, because Shopify's cart only works on its own domain.
  const SHOP = (cfg.shopUrl || '').replace(/\/$/, '');
  // Stripe: cfg.stripeSingleLink / cfg.stripePackLink (Payment Links), cfg.stripePortalUrl (customer portal login link).
  const MANAGE_URL = cfg.stripePortalUrl || SHOP + '/account';
  const MANAGE_NAME = cfg.stripePortalUrl ? 'your billing portal' : 'your AttireGeeks account';

  // ---------- page skeleton ----------
  document.title = 'SignageGeeks Dashboard';
  document.body.innerHTML = `
  <section id="login" class="login hidden">
    <form id="loginForm" class="card login-card">
      <img class="login-logo" src="${LOGO}" alt="SignageGeeks">
      <p class="muted" id="loginSub">Sign in to manage your screens</p>
      <input id="bizName" type="text" placeholder="Business name" autocomplete="organization" class="hidden">
      <input id="email" type="email" placeholder="Email" autocomplete="username" required>
      <input id="password" type="password" placeholder="Password (8+ characters)" autocomplete="current-password" minlength="8" required>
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
      <img class="brand-logo" src="${LOGO}" alt="SignageGeeks">
      <nav class="tabs">
        <button data-tab="screens" class="tab active">Screens</button>
        <button data-tab="videos" class="tab">Media</button>
        <button data-tab="playlists" class="tab">Playlists</button>
        <button data-tab="billing" class="tab">Billing</button>
        <button data-tab="customers" class="tab hidden" id="custTab">Customers</button>
      </nav>
      <span><button id="pwBtn" class="btn ghost small">Password</button> <button id="logout" class="btn ghost small">Sign out</button></span>
    </header>
    <main>
      <div id="planBanner" class="plan-banner hidden"></div>
      <section id="tab-screens" class="tabpane">
        <div class="pane-head">
          <div><h2>Screens</h2>
          <p class="muted">Open the SignageGeeks app on a TV. It shows a 6-digit code. Click “Add screen” and type it in.</p>
            <p class="muted">No app yet? On the TV, open the <i>Downloader</i> app and type <b>hub.attiregeeks.com/apk</b>, or <a href="https://hub.attiregeeks.com/apk">download it here</a>.</p>
            <p class="note">📱 <b>Android only:</b> the app works on Android TVs and Android boxes (Google TV, Fire TV, X96Q and similar). It does not run on Samsung, LG, Roku or Apple TV, so plug an Android box into those.</p></div>
          <button class="btn primary" id="addScreenBtn">+ Add screen</button>
        </div>
        <div id="screensList" class="grid"></div>
      </section>
      <section id="tab-videos" class="tabpane hidden">
        <div class="pane-head">
          <div><h2>Media</h2>
          <p class="muted">Videos (MP4, 1080p) and images (JPG, PNG). Up to ${MAX_MB} MB each. Canva: Share → Download → MP4 or PNG.</p>
          <p class="muted" id="storageLine"></p></div>
          <label class="btn primary">+ Upload
            <input id="fileInput" type="file" accept="video/*,image/*,.mp4,.mov,.m4v,.webm,.jpg,.jpeg,.png,.webp" multiple hidden>
          </label>
        </div>
        <div id="dropzone" class="dropzone">Drag videos or images here to upload</div>
        <div id="uploads"></div>
        <div id="videosList" class="grid"></div>
      </section>
      <section id="tab-playlists" class="tabpane hidden">
        <div class="pane-head">
          <div><h2>Playlists</h2>
          <p class="muted">A playlist is the set of videos a screen plays on loop. Changes reach the TVs within about 30 seconds.</p></div>
          <button class="btn primary" id="addPlaylistBtn">+ New playlist</button>
        </div>
        <div id="playlistsList"></div>
      </section>
      <section id="tab-customers" class="tabpane hidden">
        <div class="pane-head">
          <div><h2>Customers</h2>
          <p class="muted">Only you see this. Add a business by hand, choose how many screens and until when. No payment needed.</p></div>
          <button class="btn primary" id="addCustBtn">+ Add customer</button>
        </div>
        <div id="custList"></div>
        <div class="pane-head" style="margin-top:28px">
          <div><h2>Admins</h2>
          <p class="muted">Admins have full access to this Customers tab. Create their login first (Add customer), then add their email here.</p></div>
          <button class="btn" id="addAdminBtn">+ Add admin</button>
        </div>
        <div id="adminList"></div>
      </section>
      <section id="tab-billing" class="tabpane hidden">
        <div class="pane-head"><div><h2>Billing</h2>
          <p class="muted">$15 CAD per screen per month, or $30 CAD per month for 5 screens. Renews monthly, cancel anytime.</p></div></div>
        <div id="billingBox"></div>
      </section>
    </main>
  </div>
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
    $('#modalBody').onkeydown = (e) => { if (e.key === 'Enter') $('#modalOk').click(); };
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
    $('#loginSub').textContent = on ? '7 days free, then $15 CAD per screen per month, or 5 screens for $30' : 'Sign in to manage your screens';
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
  }));

  // ---------- data ----------
  async function loadScreens() {
    state.screens = check(await sb.from('screens').select('id,name,playlist_id,media_id,items,muted,model,app_version,last_seen,paired_at').order('paired_at'));
  }
  let account = null;
  async function loadAccount() {
    account = check(await sb.rpc('my_account'));
    $('#custTab').classList.toggle('hidden', !(account && account.status === 'owner'));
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

  function renderScreens() {
    const el = $('#screensList');
    if (!state.screens.length) { el.innerHTML = '<div class="empty">No screens yet. Install SignageGeeks on your Android TV, open it, then click “Add screen” and type the code it shows.</div>'; return; }
    el.innerHTML = state.screens.map(screenView).map((s) => `
      <div class="card screen-card ${screenDrafts.has(s.id) ? 'dirty' : ''}" data-id="${s.id}">
        <div class="row"><h3>${esc(s.name)}</h3>
          <span class="status"><span class="dot ${isOnline(s) ? 'on' : ''}"></span>${isOnline(s) ? 'Online' : 'Offline · ' + ago(s.last_seen)}</span></div>
        <div class="meta">${esc(s.model || 'Unknown device')}${s.app_version ? ' · app ' + esc(s.app_version) : ''}</div>
        <label class="field">Playing</label>
        <select class="pl-select">${screenOptions(s)}</select>
        ${customItems(s).length || customOpen.has(s.id) ? (() => { const it = customItems(s); return `
        <ul class="pl-items">${it.map((mid, i) => `<li><span class="num">${i + 1}</span><span class="title">${mediaLabel(state.videos.find((x) => x.id === mid))}</span>
          <button class="icon-btn up" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="Move up">▲</button>
          <button class="icon-btn down" data-i="${i}" ${i === it.length - 1 ? 'disabled' : ''} title="Move down">▼</button>
          <button class="icon-btn del" data-i="${i}" title="Remove">✕</button></li>`).join('') || '<li class="muted">Nothing yet. Add videos or images below.</li>'}</ul>
        <div class="pl-add"><select class="add-select"><option value="">+ Add a video or image…</option>${state.videos.map((v) => `<option value="${v.id}">${v.kind === 'image' ? '🖼' : '🎬'} ${esc(v.name)}</option>`).join('')}</select></div>`; })() : ''}
        <label class="check"><input type="checkbox" class="mute" ${s.muted ? 'checked' : ''}> Mute sound</label>
        ${screenDrafts.has(s.id) ? `<div class="save-bar"><span>Unsaved changes</span>
          <button class="btn small ghost cancel">Cancel</button>
          <button class="btn small primary save">Save changes</button></div>` : ''}
        <div class="actions">
          <button class="btn small rename">Rename</button>
          <button class="btn small ghost danger remove">Remove</button>
        </div>
      </div>`).join('');
    el.querySelectorAll('.screen-card').forEach((card) => {
      const id = card.dataset.id;
      const saved = state.screens.find((x) => x.id === id);
      const s = screenView(saved);
      // Stage a change; drop the draft if it ends up the same as what's saved.
      const stage = (patch) => {
        const d = { ...(screenDrafts.get(id) || {}), ...patch };
        const same = Object.keys(d).every((k) => JSON.stringify(d[k] ?? null) === JSON.stringify(k === 'items' ? customItems(saved) : saved[k] ?? null));
        if (same && !(customOpen.has(id) && !customItems(saved).length)) screenDrafts.delete(id); else screenDrafts.set(id, d);
        renderScreens();
      };
      card.querySelector('.pl-select').onchange = (e) => {
        if (e.target.value === 'custom') { customOpen.add(id); stage({ items: customItems(s), media_id: null, playlist_id: null }); return; }
        customOpen.delete(id);
        stage({ ...parsePlay(e.target.value), items: [] });
      };
      const setItems = (items) => { if (items.length) customOpen.delete(id); else customOpen.add(id); stage({ items, media_id: null, playlist_id: null }); };
      const addSel = card.querySelector('.add-select');
      if (addSel) addSel.onchange = (e) => { if (e.target.value) setItems([...customItems(s), e.target.value]); };
      card.querySelectorAll('.up').forEach((b) => (b.onclick = () => { const it = [...customItems(s)], i = +b.dataset.i; [it[i - 1], it[i]] = [it[i], it[i - 1]]; setItems(it); }));
      card.querySelectorAll('.down').forEach((b) => (b.onclick = () => { const it = [...customItems(s)], i = +b.dataset.i; [it[i + 1], it[i]] = [it[i], it[i + 1]]; setItems(it); }));
      card.querySelectorAll('.del').forEach((b) => (b.onclick = () => { const it = [...customItems(s)]; it.splice(+b.dataset.i, 1); setItems(it); }));
      card.querySelector('.mute').onchange = (e) => stage({ muted: e.target.checked });
      const saveBtn = card.querySelector('.save');
      if (saveBtn) saveBtn.onclick = async () => {
        saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
        try {
          check(await sb.from('screens').update(screenDrafts.get(id)).eq('id', id));
          screenDrafts.delete(id);
          toast('Saved. The TV updates within 30 seconds');
          refresh();
        } catch (e) { toast(e.message); saveBtn.disabled = false; saveBtn.textContent = 'Save changes'; }
      };
      const cancelBtn = card.querySelector('.cancel');
      if (cancelBtn) cancelBtn.onclick = () => { screenDrafts.delete(id); customOpen.delete(id); renderScreens(); };
      card.querySelector('.rename').onclick = () => modal('Rename screen', `<input id="m_name" value="${esc(s.name)}">`,
        async () => { check(await sb.from('screens').update({ name: $('#m_name').value.trim() || s.name }).eq('id', id)); refresh(); });
      card.querySelector('.remove').onclick = () => modal('Remove screen?', `<p class="muted">“${esc(s.name)}” will be disconnected. The TV will show a new code you can use to connect it again.</p>`,
        async () => { check(await sb.from('screens').delete().eq('id', id)); refresh(); }, 'Remove');
    });
  }

  function renderVideos() {
    const el = $('#videosList');
    if (account) $('#storageLine').textContent = `Storage used: ${fmtSize(account.used_bytes)} of ${fmtSize(account.quota_bytes)}`;
    if (!state.videos.length) { el.innerHTML = '<div class="empty">No media yet. Upload your first video or image.</div>'; return; }
    el.innerHTML = state.videos.map((v) => `
      <div class="card video-card" data-id="${v.id}">
        ${v.kind === 'image' ? `<img src="${esc(v.url)}" alt="" loading="lazy">` : `<video src="${esc(v.url)}#t=0.5" preload="metadata" muted controls></video>`}
        <div class="body">
          <div class="name">${v.kind === 'image' ? '🖼 ' : '🎬 '}${esc(v.name)}</div>
          <div class="muted" style="font-size:12px">${fmtSize(v.size)}${v.kind === 'image' ? ' · shows for ' + (v.duration || 10) + ' s' : (v.duration ? ' · ' + fmtDur(v.duration) : '')}</div>
          <div class="actions">
            <button class="btn small rename">Rename</button>
            <button class="btn small primary playon">Play on screen</button>
            ${v.kind === 'image' ? '<button class="btn small secs">Seconds</button>' : ''}
            <button class="btn small ghost danger remove">Delete</button>
          </div>
        </div>
      </div>`).join('');
    el.querySelectorAll('.video-card').forEach((card) => {
      const id = card.dataset.id;
      const v = state.videos.find((x) => x.id === id);
      card.querySelector('.rename').onclick = () => modal('Rename', `<input id="m_name" value="${esc(v.name)}">`,
        async () => { check(await sb.from('videos').update({ name: $('#m_name').value.trim() || v.name }).eq('id', id)); refresh(); });
      card.querySelector('.playon').onclick = () => {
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
      };
      const secs = card.querySelector('.secs');
      if (secs) secs.onclick = () => modal('How long should this image show?', `<label class="field">Seconds on screen</label><input id="m_secs" type="number" min="2" max="3600" value="${v.duration || 10}">`,
        async () => {
          const n = Math.round(Number($('#m_secs').value));
          if (!(n >= 2 && n <= 3600)) throw new Error('Choose between 2 and 3600 seconds');
          check(await sb.from('videos').update({ duration: n }).eq('id', id)); refresh();
        });
      card.querySelector('.remove').onclick = () => {
        const used = state.playlists.filter((p) => (p.items || []).includes(id)).map((p) => p.name);
        modal('Delete?', `<p class="muted">“${esc(v.name)}” will be deleted for good${used.length ? ' and removed from: ' + esc(used.join(', ')) : ''}.</p>`,
          async () => {
            check(await sb.from('videos').delete().eq('id', id));
            await sb.storage.from('videos').remove([v.path]);
            refresh();
          }, 'Delete');
      };
    });
  }

  function renderPlaylists() {
    const el = $('#playlistsList');
    if (!state.playlists.length) { el.innerHTML = '<div class="empty">No playlists yet. Create one, add videos, then choose it on a screen.</div>'; return; }
    el.innerHTML = state.playlists.map((p) => {
      const d = drafts[p.id] || { name: p.name, items: [...(p.items || [])] };
      const dirty = !!drafts[p.id];
      const used = state.screens.filter((s) => s.playlist_id === p.id && !customItems(s).length).map((s) => s.name);
      const total = d.items.reduce((t, id) => t + ((state.videos.find((v) => v.id === id) || {}).duration || 0), 0);
      return `
      <div class="card playlist" data-id="${p.id}">
        <div class="head"><input class="pl-name" value="${esc(d.name)}"></div>
        <div class="used">${used.length ? 'Playing on: ' + esc(used.join(', ')) : 'Not on any screen yet'}${total ? ' · loop length ' + fmtDur(total) : ''}</div>
        <ul class="pl-items">${d.items.map((id, i) => {
          const v = state.videos.find((x) => x.id === id);
          return `<li><span class="num">${i + 1}</span><span class="title">${v ? (v.kind === 'image' ? '🖼 ' : '🎬 ') + esc(v.name) + (v.kind === 'image' ? ` <span class="muted">(${v.duration || 10} s)</span>` : '') : '(deleted)'}</span>
            <button class="icon-btn up" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="Move up">▲</button>
            <button class="icon-btn down" data-i="${i}" ${i === d.items.length - 1 ? 'disabled' : ''} title="Move down">▼</button>
            <button class="icon-btn del" data-i="${i}" title="Remove">✕</button></li>`;
        }).join('') || '<li class="muted">No videos in this playlist yet</li>'}</ul>
        <div class="pl-add"><select class="add-select"><option value="">Add a video or image…</option>${state.videos.map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select></div>
        <div class="pl-footer">
          <button class="btn small ghost danger remove">Delete playlist</button>
          <span>${dirty ? '<span class="dirty">Unsaved changes</span> <button class="btn small ghost discard">Discard</button> ' : ''}
          <button class="btn primary small save" ${dirty ? '' : 'disabled'}>Save</button></span>
        </div>
      </div>`;
    }).join('');
    el.querySelectorAll('.playlist').forEach((card) => {
      const id = card.dataset.id;
      const p = state.playlists.find((x) => x.id === id);
      const draft = () => (drafts[id] = drafts[id] || { name: p.name, items: [...(p.items || [])] });
      card.querySelector('.pl-name').oninput = (e) => { draft().name = e.target.value; card.querySelector('.save').disabled = false; };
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
      card.querySelector('.remove').onclick = () => modal('Delete playlist?', `<p class="muted">“${esc(p.name)}” will be deleted. Screens playing it will go blank until you choose another playlist. Your videos are kept.</p>`,
        async () => { check(await sb.from('playlists').delete().eq('id', id)); delete drafts[id]; refresh(); }, 'Delete');
    });
  }

  // ---------- billing ----------
  const fmtDate = (d) => d ? new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
  // Plans sold as monthly subscriptions in the AttireGeeks Shopify store (Shopify Subscriptions app).
  // Each product needs a "every 1 month" subscription plan; the SKU tells the payment webhook how many screens it gives.
  const PLANS = [
    { key: 'single', handle: cfg.singleHandle || 'signagegeeks-1-screen-monthly', name: 'Per screen', price: 15, screensEach: 1,
      blurb: '$15 CAD per screen, every month. Pick how many screens.' },
    { key: 'pack5', handle: cfg.packHandle || 'signagegeeks-5-screen-package-monthly', name: '5-screen package', price: 30, screensEach: 5,
      blurb: '$30 CAD per month for 5 screens. Best value.' },
  ];
  const planQty = { single: 1, pack5: 1 };
  async function buyPlan(plan, qty, btn) {
    const stripeLink = plan.key === 'pack5' ? cfg.stripePackLink : cfg.stripeSingleLink;
    if (stripeLink) {
      location.href = stripeLink + (stripeLink.includes('?') ? '&' : '?') + 'prefilled_email=' + encodeURIComponent(account.email);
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
          <p class="muted">At checkout, use this same email: <b>${esc(a.email)}</b>. Your account updates within a minute after payment. Each screen adds 1 GB of storage.</p>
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
      const tab = location.hash.slice(1);
      const b = tab && document.querySelector(`.tab[data-tab="${tab}"]`);
      if (b) b.click();
    } catch (e) { toast(e.message); showLogin(); }
  }
  window.addEventListener('beforeunload', (e) => { if (screenDrafts.size) { e.preventDefault(); e.returnValue = ''; } });
  setInterval(async () => {
    if ($('#app').classList.contains('hidden') || !$('#modal').classList.contains('hidden')) return;
    try { await loadScreens(); renderScreens(); } catch {}
  }, 15000);
  boot();
})();
