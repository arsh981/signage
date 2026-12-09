// Digital signage server: admin dashboard + API for screen players.
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const DB = require('./db');

const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const MAX_UPLOAD_MB = parseInt(process.env.MAX_UPLOAD_MB || '2048', 10);
const ONLINE_WINDOW_MS = 90 * 1000; // players check in every 30 s
const ALLOWED_EXT = ['mp4', 'm4v', 'mov', 'webm', 'mkv'];

if (!ADMIN_PASSWORD) {
  console.error('ADMIN_PASSWORD is not set. Set it as an environment variable and restart.');
  process.exit(1);
}

fs.mkdirSync(MEDIA_DIR, { recursive: true });
const db = new DB(DATA_DIR);
const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

const newId = () => crypto.randomBytes(8).toString('hex');
const now = () => Date.now();

// ---------- Admin session (signed cookie, survives restarts) ----------
const SESSION_DAYS = 30;
function sign(value) {
  return crypto.createHmac('sha256', db.secret).update(value).digest('hex');
}
function makeSession() {
  const exp = String(now() + SESSION_DAYS * 86400000);
  return exp + '.' + sign(exp);
}
function validSession(cookie) {
  if (!cookie) return false;
  const [exp, sig] = cookie.split('.');
  if (!exp || !sig) return false;
  const good = sign(exp);
  if (sig.length !== good.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return false;
  return parseInt(exp, 10) > now();
}
function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}
function requireAdmin(req, res, next) {
  if (validSession(readCookie(req, 'sid'))) return next();
  res.status(401).json({ error: 'login_required' });
}

const loginAttempts = new Map(); // ip -> {count, until}
app.post('/api/login', (req, res) => {
  const ip = req.ip;
  const a = loginAttempts.get(ip) || { count: 0, until: 0 };
  if (a.until > now()) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  const pw = String((req.body && req.body.password) || '');
  const ok = pw.length === ADMIN_PASSWORD.length &&
    crypto.timingSafeEqual(Buffer.from(pw), Buffer.from(ADMIN_PASSWORD));
  if (!ok) {
    a.count += 1;
    if (a.count >= 5) { a.until = now() + 5 * 60000; a.count = 0; }
    loginAttempts.set(ip, a);
    return res.status(401).json({ error: 'Wrong password' });
  }
  loginAttempts.delete(ip);
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${encodeURIComponent(makeSession())}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure}`);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.json({ ok: true });
});

// ---------- Helpers ----------
const findVideo = (id) => db.videos.find((v) => v.id === id);
const findPlaylist = (id) => db.playlists.find((p) => p.id === id);
const findScreen = (id) => db.screens.find((s) => s.id === id && s.paired);
const videoPath = (v) => path.join(MEDIA_DIR, v.file);

function publicScreen(s) {
  return {
    id: s.id, name: s.name, playlistId: s.playlistId || null, muted: !!s.muted,
    model: s.model || '', appVersion: s.appVersion || '', ip: s.ip || '',
    lastSeen: s.lastSeen || null, online: !!s.lastSeen && now() - s.lastSeen < ONLINE_WINDOW_MS,
    pairedAt: s.pairedAt || null,
  };
}

// ---------- Admin API ----------
app.get('/api/state', requireAdmin, (req, res) => {
  res.json({
    videos: db.videos,
    playlists: db.playlists,
    screens: db.screens.filter((s) => s.paired).map(publicScreen),
  });
});

const upload = multer({
  storage: multer.diskStorage({
    destination: MEDIA_DIR,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).slice(1).toLowerCase();
      cb(null, newId() + '.' + ext);
    },
  }),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).slice(1).toLowerCase();
    if (ALLOWED_EXT.includes(ext)) cb(null, true);
    else cb(new Error('Only video files are allowed: ' + ALLOWED_EXT.join(', ')));
  },
});

app.post('/api/videos', requireAdmin, (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'No file received' });
    const ext = path.extname(req.file.filename).slice(1);
    const v = {
      id: path.basename(req.file.filename, '.' + ext),
      name: (req.body.name || req.file.originalname).replace(/\.[^.]+$/, '').slice(0, 120),
      file: req.file.filename,
      ext,
      size: req.file.size,
      duration: Number(req.body.duration) > 0 ? Number(req.body.duration) : null,
      uploadedAt: now(),
    };
    db.videos.push(v);
    db.save();
    res.json(v);
  });
});

app.patch('/api/videos/:id', requireAdmin, (req, res) => {
  const v = findVideo(req.params.id);
  if (!v) return res.status(404).json({ error: 'Video not found' });
  if (typeof req.body.name === 'string' && req.body.name.trim()) v.name = req.body.name.trim().slice(0, 120);
  db.save();
  res.json(v);
});

app.delete('/api/videos/:id', requireAdmin, (req, res) => {
  const v = findVideo(req.params.id);
  if (!v) return res.status(404).json({ error: 'Video not found' });
  db.data.videos = db.videos.filter((x) => x.id !== v.id);
  for (const p of db.playlists) p.items = p.items.filter((id) => id !== v.id);
  db.save();
  fs.rm(videoPath(v), { force: true }, () => {});
  res.json({ ok: true });
});

app.get('/api/videos/:id/file', requireAdmin, (req, res) => {
  const v = findVideo(req.params.id);
  if (!v) return res.status(404).end();
  res.sendFile(videoPath(v));
});

app.post('/api/playlists', requireAdmin, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80) || 'New playlist';
  const p = { id: newId(), name, items: [], createdAt: now() };
  db.playlists.push(p);
  db.save();
  res.json(p);
});

app.put('/api/playlists/:id', requireAdmin, (req, res) => {
  const p = findPlaylist(req.params.id);
  if (!p) return res.status(404).json({ error: 'Playlist not found' });
  if (typeof req.body.name === 'string' && req.body.name.trim()) p.name = req.body.name.trim().slice(0, 80);
  if (Array.isArray(req.body.items)) p.items = req.body.items.filter((id) => findVideo(id)).slice(0, 500);
  db.save();
  res.json(p);
});

app.delete('/api/playlists/:id', requireAdmin, (req, res) => {
  const p = findPlaylist(req.params.id);
  if (!p) return res.status(404).json({ error: 'Playlist not found' });
  db.data.playlists = db.playlists.filter((x) => x.id !== p.id);
  for (const s of db.screens) if (s.playlistId === p.id) s.playlistId = null;
  db.save();
  res.json({ ok: true });
});

app.post('/api/screens/pair', requireAdmin, (req, res) => {
  const code = String(req.body.code || '').replace(/\D/g, '');
  const s = db.screens.find((x) => !x.paired && x.code === code);
  if (!s) return res.status(404).json({ error: 'No screen is showing that code. Check the number on the TV.' });
  s.paired = true;
  s.code = null;
  s.name = String(req.body.name || '').trim().slice(0, 80) || 'Screen ' + (db.screens.filter((x) => x.paired).length);
  s.playlistId = findPlaylist(req.body.playlistId) ? req.body.playlistId : null;
  s.muted = !!req.body.muted;
  s.pairedAt = now();
  db.save();
  res.json(publicScreen(s));
});

app.patch('/api/screens/:id', requireAdmin, (req, res) => {
  const s = findScreen(req.params.id);
  if (!s) return res.status(404).json({ error: 'Screen not found' });
  if (typeof req.body.name === 'string' && req.body.name.trim()) s.name = req.body.name.trim().slice(0, 80);
  if ('playlistId' in req.body) s.playlistId = findPlaylist(req.body.playlistId) ? req.body.playlistId : null;
  if ('muted' in req.body) s.muted = !!req.body.muted;
  db.save();
  res.json(publicScreen(s));
});

app.delete('/api/screens/:id', requireAdmin, (req, res) => {
  const s = findScreen(req.params.id);
  if (!s) return res.status(404).json({ error: 'Screen not found' });
  db.data.screens = db.screens.filter((x) => x.id !== s.id);
  db.save();
  res.json({ ok: true });
});

// ---------- Device (player) API ----------
function newCode() {
  for (;;) {
    const c = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    if (!db.screens.some((s) => !s.paired && s.code === c)) return c;
  }
}

app.post('/api/device/register', (req, res) => {
  // Drop pairing requests nobody claimed within 7 days.
  db.data.screens = db.screens.filter((s) => s.paired || now() - s.createdAt < 7 * 86400000);
  const s = {
    id: newId(),
    token: crypto.randomBytes(24).toString('hex'),
    code: newCode(),
    paired: false,
    model: String((req.body && req.body.model) || '').slice(0, 100),
    createdAt: now(),
  };
  db.screens.push(s);
  db.save();
  res.json({ token: s.token, code: s.code });
});

function deviceFromReq(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : String(req.query.token || '');
  if (!token) return null;
  return db.screens.find((s) => s.token === token) || null;
}

app.get('/api/device/config', (req, res) => {
  const s = deviceFromReq(req);
  if (!s) return res.status(404).json({ error: 'unknown_device' });
  s.lastSeen = now();
  s.ip = req.ip;
  if (req.headers['x-app-version']) s.appVersion = String(req.headers['x-app-version']).slice(0, 40);
  // Save heartbeat without hammering the disk: at most once a minute per screen.
  if (!s._savedAt || now() - s._savedAt > 60000) { s._savedAt = now(); db.save(); }
  if (!s.paired) return res.json({ paired: false, code: s.code });

  const p = s.playlistId ? findPlaylist(s.playlistId) : null;
  const items = p ? p.items.map(findVideo).filter(Boolean).map((v) => ({
    id: v.id, name: v.name, ext: v.ext, size: v.size, url: '/api/device/media/' + v.id,
  })) : [];
  const version = crypto.createHash('sha1')
    .update(JSON.stringify([items.map((i) => i.id + ':' + i.size), !!s.muted])).digest('hex').slice(0, 16);
  res.json({
    paired: true,
    screen: { id: s.id, name: s.name, muted: !!s.muted },
    playlist: p ? { id: p.id, name: p.name, version, items } : { id: null, name: null, version, items: [] },
  });
});

app.get('/api/device/media/:id', (req, res) => {
  const s = deviceFromReq(req);
  if (!s || !s.paired) return res.status(403).end();
  const v = findVideo(req.params.id);
  if (!v) return res.status(404).end();
  res.sendFile(videoPath(v));
});

// ---------- Pages ----------
app.get('/health', (req, res) => res.json({ ok: true }));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

app.listen(PORT, () => {
  console.log(`Signage server running on port ${PORT}. Data folder: ${DATA_DIR}`);
});
