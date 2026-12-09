// Signage dashboard (no framework, no build step).
(() => {
  const $ = (s) => document.querySelector(s);
  let state = { videos: [], playlists: [], screens: [] };
  const drafts = {}; // playlistId -> unsaved {name, items}

  // ---------- utils ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtSize = (b) => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : (b / 1e6).toFixed(1) + ' MB';
  const fmtDur = (s) => { if (!s) return ''; s = Math.round(s); const m = Math.floor(s / 60); return m + ':' + String(s % 60).padStart(2, '0'); };
  const ago = (t) => {
    if (!t) return 'never';
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    return Math.floor(s / 86400) + ' days ago';
  };
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
  }
  async function api(method, url, body) {
    const res = await fetch(url, {
      method, headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
    });
    if (res.status === 401 && url !== '/api/login') { showLogin(); throw new Error('Please sign in'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong');
    return data;
  }

  // ---------- modal ----------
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
  function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); $('#password').focus(); }
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('POST', '/api/login', { password: $('#password').value }); $('#password').value = ''; await boot(); }
    catch (err) { $('#loginError').textContent = err.message; }
  };
  $('#logout').onclick = async () => { await api('POST', '/api/logout'); showLogin(); };

  // ---------- tabs ----------
  document.querySelectorAll('.tab').forEach((b) => b.onclick = () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tabpane').forEach((p) => p.classList.toggle('hidden', p.id !== 'tab-' + b.dataset.tab));
    location.hash = b.dataset.tab;
  });

  // ---------- render ----------
  async function refresh() { state = await api('GET', '/api/state'); render(); }
  function render() { renderScreens(); renderVideos(); renderPlaylists(); }

  function renderScreens() {
    const el = $('#screensList');
    if (!state.screens.length) { el.innerHTML = '<div class="empty">No screens yet. Install the Signage app on your Android TV, open it, then click “Add screen”.</div>'; return; }
    el.innerHTML = state.screens.map((s) => `
      <div class="card screen-card" data-id="${s.id}">
        <div class="row"><h3>${esc(s.name)}</h3>
          <span class="status"><span class="dot ${s.online ? 'on' : ''}"></span>${s.online ? 'Online' : 'Offline · ' + ago(s.lastSeen)}</span></div>
        <div class="meta">${esc(s.model || 'Unknown device')}${s.appVersion ? ' · app ' + esc(s.appVersion) : ''}</div>
        <label class="field">Playing</label>
        <select class="pl-select">${playlistOptions(s.playlistId)}</select>
        <label class="check"><input type="checkbox" class="mute" ${s.muted ? 'checked' : ''}> Mute sound</label>
        <div class="actions">
          <button class="btn small rename">Rename</button>
          <button class="btn small ghost danger remove">Remove</button>
        </div>
      </div>`).join('');
    el.querySelectorAll('.screen-card').forEach((card) => {
      const id = card.dataset.id;
      const s = state.screens.find((x) => x.id === id);
      card.querySelector('.pl-select').onchange = async (e) => { await api('PATCH', '/api/screens/' + id, { playlistId: e.target.value || null }); toast('Screen updated, it will switch within 30 seconds'); refresh(); };
      card.querySelector('.mute').onchange = async (e) => { await api('PATCH', '/api/screens/' + id, { muted: e.target.checked }); toast('Saved'); };
      card.querySelector('.rename').onclick = () => modal('Rename screen', `<input id="m_name" value="${esc(s.name)}">`,
        async () => { await api('PATCH', '/api/screens/' + id, { name: $('#m_name').value }); refresh(); });
      card.querySelector('.remove').onclick = () => modal('Remove screen?', `<p class="muted">“${esc(s.name)}” will be disconnected. The TV will show a new code you can use to connect it again.</p>`,
        async () => { await api('DELETE', '/api/screens/' + id); refresh(); }, 'Remove');
    });
  }

  function renderVideos() {
    const el = $('#videosList');
    if (!state.videos.length) { el.innerHTML = '<div class="empty">No videos yet. Upload your first one.</div>'; return; }
    el.innerHTML = [...state.videos].reverse().map((v) => `
      <div class="card video-card" data-id="${v.id}">
        <video src="/api/videos/${v.id}/file#t=0.5" preload="metadata" muted controls></video>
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
        async () => { await api('PATCH', '/api/videos/' + id, { name: $('#m_name').value }); refresh(); });
      card.querySelector('.remove').onclick = () => {
        const used = state.playlists.filter((p) => p.items.includes(id)).map((p) => p.name);
        modal('Delete video?', `<p class="muted">“${esc(v.name)}” will be deleted for good${used.length ? ' and removed from: ' + esc(used.join(', ')) : ''}.</p>`,
          async () => { await api('DELETE', '/api/videos/' + id); refresh(); }, 'Delete');
      };
    });
  }

  function renderPlaylists() {
    const el = $('#playlistsList');
    if (!state.playlists.length) { el.innerHTML = '<div class="empty">No playlists yet. Create one, add videos, then choose it on a screen.</div>'; return; }
    el.innerHTML = state.playlists.map((p) => {
      const d = drafts[p.id] || { name: p.name, items: [...p.items] };
      const dirty = !!drafts[p.id];
      const used = state.screens.filter((s) => s.playlistId === p.id).map((s) => s.name);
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
        <div class="pl-add">
          <select class="add-select"><option value="">Add a video…</option>${state.videos.map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select>
        </div>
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
      const draft = () => (drafts[id] = drafts[id] || { name: p.name, items: [...p.items] });
      card.querySelector('.pl-name').oninput = (e) => { draft().name = e.target.value; card.querySelector('.save').disabled = false; };
      card.querySelector('.pl-name').onchange = () => renderPlaylists();
      card.querySelector('.add-select').onchange = (e) => { if (e.target.value) { draft().items.push(e.target.value); renderPlaylists(); } };
      card.querySelectorAll('.up').forEach((b) => b.onclick = () => { const it = draft().items, i = +b.dataset.i; [it[i - 1], it[i]] = [it[i], it[i - 1]]; renderPlaylists(); });
      card.querySelectorAll('.down').forEach((b) => b.onclick = () => { const it = draft().items, i = +b.dataset.i; [it[i + 1], it[i]] = [it[i], it[i + 1]]; renderPlaylists(); });
      card.querySelectorAll('.del').forEach((b) => b.onclick = () => { draft().items.splice(+b.dataset.i, 1); renderPlaylists(); });
      card.querySelector('.save').onclick = async () => {
        await api('PUT', '/api/playlists/' + id, draft()); delete drafts[id]; toast('Playlist saved, screens update within 30 seconds'); refresh();
      };
      const discard = card.querySelector('.discard');
      if (discard) discard.onclick = () => { delete drafts[id]; renderPlaylists(); };
      card.querySelector('.remove').onclick = () => modal('Delete playlist?', `<p class="muted">“${esc(p.name)}” will be deleted. Screens playing it will go blank until you choose another playlist. Your videos are kept.</p>`,
        async () => { await api('DELETE', '/api/playlists/' + id); delete drafts[id]; refresh(); }, 'Delete');
    });
  }

  // ---------- actions ----------
  $('#addScreenBtn').onclick = () => modal('Add screen', `
      <p class="muted">Open the Signage app on the TV and type the 6-digit code it shows.</p>
      <label class="field">Code on the TV</label><input id="m_code" class="code-input" inputmode="numeric" maxlength="7" placeholder="000000">
      <label class="field">Screen name</label><input id="m_name" placeholder="e.g. Meat counter TV">
      <label class="field">Play this playlist</label><select id="m_pl">${playlistOptions(state.playlists[0] && state.playlists[0].id)}</select>
      <label class="check"><input type="checkbox" id="m_mute"> Mute sound</label>`,
    async () => {
      await api('POST', '/api/screens/pair', { code: $('#m_code').value, name: $('#m_name').value, playlistId: $('#m_pl').value || null, muted: $('#m_mute').checked });
      toast('Screen connected'); refresh();
    }, 'Connect');

  $('#addPlaylistBtn').onclick = () => modal('New playlist', '<input id="m_name" placeholder="e.g. Weekend specials">',
    async () => { await api('POST', '/api/playlists', { name: $('#m_name').value }); refresh(); }, 'Create');

  // uploads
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
    const duration = await getDuration(file);
    return new Promise((resolve) => {
      const fd = new FormData();
      fd.append('duration', String(duration || ''));
      fd.append('file', file);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/videos');
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        const p = Math.round((e.loaded / e.total) * 100);
        row.querySelector('.bar div').style.width = p + '%';
        row.querySelector('.pct').textContent = p + '%';
      };
      xhr.onload = () => {
        let msg = 'Done';
        if (xhr.status !== 200) { try { msg = JSON.parse(xhr.responseText).error; } catch { msg = 'Upload failed'; } }
        row.querySelector('.pct').textContent = msg;
        setTimeout(() => row.remove(), xhr.status === 200 ? 1500 : 8000);
        resolve();
      };
      xhr.onerror = () => { row.querySelector('.pct').textContent = 'Upload failed'; resolve(); };
      xhr.send(fd);
    });
  }
  async function uploadFiles(files) {
    for (const f of files) await uploadFile(f);
    refresh();
  }
  $('#fileInput').onchange = (e) => { uploadFiles([...e.target.files]); e.target.value = ''; };
  const dz = $('#dropzone');
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); uploadFiles([...e.dataTransfer.files]); };

  // ---------- boot ----------
  async function boot() {
    try {
      await refresh();
      $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
      const tab = location.hash.slice(1);
      if (tab) { const b = document.querySelector(`.tab[data-tab="${tab}"]`); if (b) b.click(); }
    } catch { /* login shown */ }
  }
  setInterval(() => { if (!$('#app').classList.contains('hidden') && $('#modal').classList.contains('hidden')) refreshScreensOnly(); }, 15000);
  async function refreshScreensOnly() {
    try { const s = await api('GET', '/api/state'); state.screens = s.screens; renderScreens(); } catch {}
  }
  boot();
})();
