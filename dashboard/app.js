// SignageGeeks dashboard. Runs on attiregeeks.com/pages/signage-dashboard (or this folder's index.html).
// Needs window.SIGNAGE_CONFIG = { supabaseUrl, supabaseAnonKey } (config.js) and supabase-js v2.
(() => {
  const cfg = window.SIGNAGE_CONFIG || {};
  const MAX_MB = 50; // Supabase free plan upload limit per file
  const ONLINE_MS = 90 * 1000;

  // ---------- page skeleton ----------
  document.title = 'SignageGeeks Dashboard';
  document.body.innerHTML = `
  <section id="login" class="login hidden">
    <form id="loginForm" class="card login-card">
      <h1>Signage<span>Geeks</span></h1>
      <p class="muted">Sign in to manage your screens</p>
      <input id="email" type="email" placeholder="Email" autocomplete="username" required>
      <input id="password" type="password" placeholder="Password" autocomplete="current-password" required>
      <button class="btn primary" type="submit">Sign in</button>
      <p id="loginError" class="error"></p>
    </form>
  </section>
  <div id="app" class="hidden">
    <header class="topbar">
      <div class="brand">Signage<span>Geeks</span></div>
      <nav class="tabs">
        <button data-tab="screens" class="tab active">Screens</button>
        <button data-tab="videos" class="tab">Videos</button>
        <button data-tab="playlists" class="tab">Playlists</button>
      </nav>
      <button id="logout" class="btn ghost small">Sign out</button>
    </header>
    <main>
      <section id="tab-screens" class="tabpane">
        <div class="pane-head">
          <div><h2>Screens</h2>
          <p class="muted">Open the SignageGeeks app on a TV. It shows a 6-digit code. Click “Add screen” and type it in.</p></div>
          <button class="btn primary" id="addScreenBtn">+ Add screen</button>
        </div>
        <div id="screensList" class="grid"></div>
      </section>
      <section id="tab-videos" class="tabpane hidden">
        <div class="pane-head">
          <div><h2>Videos</h2>
          <p class="muted">MP4 works best (1080p). Up to ${MAX_MB} MB per video. Canva: Share → Download → MP4.</p></div>
          <label class="btn primary">+ Upload videos
            <input id="fileInput" type="file" accept="video/*,.mp4,.mov,.m4v,.webm" multiple hidden>
          </label>
        </div>
        <div id="dropzone" class="dropzone">Drag video files here to upload</div>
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
  const playlistOptions = (selected) =>
    '<option value="">— No playlist (blank screen) —</option>' +
    state.playlists.map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${esc(p.name)}</option>`).join('');

  // ---------- auth ----------
  function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    $('#loginError').textContent = '';
    const { error } = await sb.auth.signInWithPassword({ email: $('#email').value.trim(), password: $('#password').value });
    if (error) { $('#loginError').textContent = error.message === 'Invalid login credentials' ? 'Wrong email or password' : error.message; return; }
    $('#password').value = '';
    boot();
  };
  $('#logout').onclick = async () => { await sb.auth.signOut(); showLogin(); };

  document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tabpane').forEach((p) => p.classList.toggle('hidden', p.id !== 'tab-' + b.dataset.tab));
    history.replaceState(null, '', '#' + b.dataset.tab);
  }));

  // ---------- data ----------
  async function loadScreens() {
    state.screens = check(await sb.from('screens').select('id,name,playlist_id,muted,model,app_version,last_seen,paired_at').order('paired_at'));
  }
  async function refresh() {
    const [v, p] = await Promise.all([
      sb.from('videos').select('*').order('created_at', { ascending: false }),
      sb.from('playlists').select('*').order('created_at'),
    ]);
    state.videos = check(v); state.playlists = check(p);
    await loadScreens();
    render();
  }
  const render = () => { renderScreens(); renderVideos(); renderPlaylists(); };
  const isOnline = (s) => s.last_seen && Date.now() - new Date(s.last_seen).getTime() < ONLINE_MS;

  function renderScreens() {
    const el = $('#screensList');
    if (!state.screens.length) { el.innerHTML = '<div class="empty">No screens yet. Install SignageGeeks on your Android TV, open it, then click “Add screen” and type the code it shows.</div>'; return; }
    el.innerHTML = state.screens.map((s) => `
      <div class="card screen-card" data-id="${s.id}">
        <div class="row"><h3>${esc(s.name)}</h3>
          <span class="status"><span class="dot ${isOnline(s) ? 'on' : ''}"></span>${isOnline(s) ? 'Online' : 'Offline · ' + ago(s.last_seen)}</span></div>
        <div class="meta">${esc(s.model || 'Unknown device')}${s.app_version ? ' · app ' + esc(s.app_version) : ''}</div>
        <label class="field">Playing</label>
        <select class="pl-select">${playlistOptions(s.playlist_id)}</select>
        <label class="check"><input type="checkbox" class="mute" ${s.muted ? 'checked' : ''}> Mute sound</label>
        <div class="actions">
          <button class="btn small rename">Rename</button>
          <button class="btn small ghost danger remove">Remove</button>
        </div>
      </div>`).join('');
    el.querySelectorAll('.screen-card').forEach((card) => {
      const id = card.dataset.id;
      const s = state.screens.find((x) => x.id === id);
      const upd = async (patch, msg) => { try { check(await sb.from('screens').update(patch).eq('id', id)); toast(msg); refresh(); } catch (e) { toast(e.message); } };
      card.querySelector('.pl-select').onchange = (e) => upd({ playlist_id: e.target.value || null }, 'Saved. The TV switches within 30 seconds');
      card.querySelector('.mute').onchange = (e) => upd({ muted: e.target.checked }, 'Saved');
      card.querySelector('.rename').onclick = () => modal('Rename screen', `<input id="m_name" value="${esc(s.name)}">`,
        async () => { check(await sb.from('screens').update({ name: $('#m_name').value.trim() || s.name }).eq('id', id)); refresh(); });
      card.querySelector('.remove').onclick = () => modal('Remove screen?', `<p class="muted">“${esc(s.name)}” will be disconnected. The TV will show a new code you can use to connect it again.</p>`,
        async () => { check(await sb.from('screens').delete().eq('id', id)); refresh(); }, 'Remove');
    });
  }

  function renderVideos() {
    const el = $('#videosList');
    if (!state.videos.length) { el.innerHTML = '<div class="empty">No videos yet. Upload your first one.</div>'; return; }
    el.innerHTML = state.videos.map((v) => `
      <div class="card video-card" data-id="${v.id}">
        <video src="${esc(v.url)}#t=0.5" preload="metadata" muted controls></video>
        <div class="body">
          <div class="name">${esc(v.name)}</div>
          <div class="muted" style="font-size:12px">${fmtSize(v.size)}${v.duration ? ' · ' + fmtDur(v.duration) : ''}</div>
          <div class="actions">
            <button class="btn small rename">Rename</button>
            <button class="btn small ghost danger remove">Delete</button>
          </div>
        </div>
      </div>`).join('');
    el.querySelectorAll('.video-card').forEach((card) => {
      const id = card.dataset.id;
      const v = state.videos.find((x) => x.id === id);
      card.querySelector('.rename').onclick = () => modal('Rename video', `<input id="m_name" value="${esc(v.name)}">`,
        async () => { check(await sb.from('videos').update({ name: $('#m_name').value.trim() || v.name }).eq('id', id)); refresh(); });
      card.querySelector('.remove').onclick = () => {
        const used = state.playlists.filter((p) => (p.items || []).includes(id)).map((p) => p.name);
        modal('Delete video?', `<p class="muted">“${esc(v.name)}” will be deleted for good${used.length ? ' and removed from: ' + esc(used.join(', ')) : ''}.</p>`,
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
      const used = state.screens.filter((s) => s.playlist_id === p.id).map((s) => s.name);
      const total = d.items.reduce((t, id) => t + ((state.videos.find((v) => v.id === id) || {}).duration || 0), 0);
      return `
      <div class="card playlist" data-id="${p.id}">
        <div class="head"><input class="pl-name" value="${esc(d.name)}"></div>
        <div class="used">${used.length ? 'Playing on: ' + esc(used.join(', ')) : 'Not on any screen yet'}${total ? ' · loop length ' + fmtDur(total) : ''}</div>
        <ul class="pl-items">${d.items.map((id, i) => {
          const v = state.videos.find((x) => x.id === id);
          return `<li><span class="num">${i + 1}</span><span class="title">${esc(v ? v.name : '(deleted)')}</span>
            <button class="icon-btn up" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="Move up">▲</button>
            <button class="icon-btn down" data-i="${i}" ${i === d.items.length - 1 ? 'disabled' : ''} title="Move down">▼</button>
            <button class="icon-btn del" data-i="${i}" title="Remove">✕</button></li>`;
        }).join('') || '<li class="muted">No videos in this playlist yet</li>'}</ul>
        <div class="pl-add"><select class="add-select"><option value="">Add a video…</option>${state.videos.map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select></div>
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

  // ---------- actions ----------
  $('#addScreenBtn').onclick = () => modal('Add screen', `
      <p class="muted">Open SignageGeeks on the TV and type the 6-digit code it shows.</p>
      <label class="field">Code on the TV</label><input id="m_code" class="code-input" inputmode="numeric" maxlength="7" placeholder="000000">
      <label class="field">Screen name</label><input id="m_name" placeholder="e.g. Meat counter TV">
      <label class="field">Play this playlist</label><select id="m_pl">${playlistOptions(state.playlists[0] && state.playlists[0].id)}</select>
      <label class="check"><input type="checkbox" id="m_mute"> Mute sound</label>`,
    async () => {
      check(await sb.rpc('pair_screen', { p_code: $('#m_code').value, p_name: $('#m_name').value, p_playlist: $('#m_pl').value || null, p_muted: $('#m_mute').checked }));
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
    if (file.size > MAX_MB * 1024 * 1024) return finish(`Too big (${fmtSize(file.size)}). Max ${MAX_MB} MB. Export smaller from Canva (1080p).`, false);
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
    const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const duration = await getDuration(file);
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { showLogin(); return; }
    const ok = await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${cfg.supabaseUrl}/storage/v1/object/videos/${path}`);
      xhr.setRequestHeader('Authorization', 'Bearer ' + session.access_token);
      xhr.setRequestHeader('apikey', cfg.supabaseAnonKey);
      xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');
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
      check(await sb.from('videos').insert({ name: file.name.replace(/\.[^.]+$/, '').slice(0, 120), path, url, ext, size: file.size, duration: duration || null }));
      finish('Done', true);
    } catch (e) { finish(e.message, false); }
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
    if (!session) return showLogin();
    try {
      await refresh();
      $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
      const tab = location.hash.slice(1);
      const b = tab && document.querySelector(`.tab[data-tab="${tab}"]`);
      if (b) b.click();
    } catch (e) { toast(e.message); showLogin(); }
  }
  setInterval(async () => {
    if ($('#app').classList.contains('hidden') || !$('#modal').classList.contains('hidden')) return;
    try { await loadScreens(); renderScreens(); } catch {}
  }, 15000);
  boot();
})();
