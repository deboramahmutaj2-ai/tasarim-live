// UNNCSRY. — sunucu kontrollü interaktif sunum + ürün testi sistemi
// Tek Node süreci: statik dosyalar + WebSocket gerçek zamanlı senkronizasyon + JSON dosyasında kalıcı merkezi kayıt.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const qrcode = require('qrcode-generator');

const PORT = process.env.PORT || 3000;
const HOST_PASSWORD = process.env.HOST_PASSWORD || 'uncsrry2026';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'state.json');
const PUB = path.join(__dirname, 'public');
const SLIDE_COUNT = fs.readdirSync(path.join(PUB, 'slides')).filter(f => /^s-\d+\.jpg$/.test(f)).length;
const GAMES = ['attach', 'home', 'toaster'];
const MAX_NAME = 24;

// ---------- merkezi durum ----------
function freshState() {
  return { sessionId: crypto.randomBytes(4).toString('hex'), phase: 'lobby', slide: 0, slideCount: SLIDE_COUNT,
    screenView: 'auto', players: {}, finalTop: null, updatedAt: Date.now() };
}
let state = freshState();
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DATA_FILE)) {
    const s = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (s && s.players) { state = Object.assign(freshState(), s, { slideCount: SLIDE_COUNT }); }
  }
} catch (e) { console.error('state load failed', e.message); }
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFile(tmp, JSON.stringify(state), err => { if (!err) fs.rename(tmp, DATA_FILE, () => {}); });
  }, 300);
}
const hostTokens = new Set();

// ---------- yardımcılar ----------
function total(p) { return GAMES.reduce((a, g) => a + (p.scores[g] || 0), 0); }
function ranking() {
  return Object.values(state.players)
    .map(p => ({ id: p.id, name: p.name, scores: p.scores, total: total(p), done: GAMES.every(g => p.scores[g] != null), stage: p.stage, joinedAt: p.joinedAt, doneAt: p.doneAt }))
    .sort((a, b) => b.total - a.total || (a.doneAt || 0) - (b.doneAt || 0) || a.joinedAt - b.joinedAt)
    .map((r, i) => Object.assign(r, { rank: i + 1 }));
}
function onlineIds() { const s = new Set(); for (const c of clients) if (c.role === 'player' && c.pid) s.add(c.pid); return s; }
function gameCounts() {
  const c = { lobby: 0, attach: 0, home: 0, toaster: 0, done: 0 };
  for (const p of Object.values(state.players)) {
    if (GAMES.every(g => p.scores[g] != null)) c.done++;
    else if (state.phase === 'games' || state.phase === 'final') c[p.stage && c[p.stage] != null ? p.stage : 'lobby']++;
    else c.lobby++;
  }
  return c;
}
function publicState() {
  const on = onlineIds();
  return { t: 'state', sessionId: state.sessionId, phase: state.phase, slide: state.slide, slideCount: state.slideCount,
    screenView: state.screenView, playerCount: Object.keys(state.players).length, onlineCount: on.size,
    counts: gameCounts(), ranking: ranking().map(r => ({ rank: r.rank, name: r.name, scores: r.scores, total: r.total, done: r.done, stage: r.stage, id: r.id })),
    finalTop: state.finalTop, joinUrl: null };
}
function hostState() {
  const ps = publicState(); const on = onlineIds();
  ps.t = 'host';
  ps.players = Object.values(state.players).sort((a, b) => a.joinedAt - b.joinedAt)
    .map(p => ({ id: p.id, name: p.name, online: on.has(p.id), stage: p.stage, scores: p.scores, total: total(p), joinedAt: p.joinedAt, lastSeen: p.lastSeen }));
  return ps;
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.mp3': 'audio/mpeg' };
function joinUrlFor(req) {
  const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
  if (PUBLIC_URL) return PUBLIC_URL + '/';
  const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  return `${proto}://${host}/`;
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let p = decodeURIComponent(u.pathname);
  if (p === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  if (p === '/qr.svg') {
    const url = joinUrlFor(req);
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    const n = qr.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store', 'x-join-url': url });
    return res.end(svg);
  }
  if (p === '/join-url') { res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); return res.end(joinUrlFor(req)); }
  if (p === '/' || p === '/join' || p === '/play') p = '/participant.html';
  else if (p === '/screen' || p === '/projector') p = '/screen.html';
  else if (p === '/host' || p === '/admin') p = '/host.html';
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
    const ext = path.extname(file);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': ext === '.jpg' ? 'public, max-age=86400' : 'no-cache' });
    res.end(buf);
  });
});

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
const clients = new Set();
function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
let bcastTimer = null;
function broadcast() { // birleştirilmiş yayın: çok sayıda olay aynı anda gelirse tek pakette gider
  if (bcastTimer) return;
  bcastTimer = setTimeout(() => {
    bcastTimer = null;
    const pub = JSON.stringify(publicState());
    let host = null;
    for (const c of clients) {
      if (c.role === 'host' && c.authed) { host = host || JSON.stringify(hostState()); c.ws.readyState === 1 && c.ws.send(host); }
      else if (c.role === 'screen' || c.role === 'player') c.ws.readyState === 1 && c.ws.send(pub);
    }
  }, 30);
}
function playerView(c) {
  const p = state.players[c.pid];
  if (!p) return send(c.ws, { t: 'me', player: null });
  send(c.ws, { t: 'me', player: { id: p.id, name: p.name, scores: p.scores, stage: p.stage } });
}
function cleanName(s) { return String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME); }

wss.on('connection', (ws, req) => {
  const u = new URL(req.url, 'http://x');
  const role = ['host', 'screen', 'player'].includes(u.searchParams.get('role')) ? u.searchParams.get('role') : 'player';
  const c = { ws, role, authed: false, pid: null, alive: true };
  clients.add(c);
  ws.on('pong', () => { c.alive = true; });
  if (role === 'screen') { send(ws, Object.assign(publicState(), { joinUrl: null })); }
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'ping') return send(ws, { t: 'pong' });
    if (role === 'player') return onPlayer(c, m);
    if (role === 'host') return onHost(c, m);
  });
  ws.on('close', () => {
    clients.delete(c);
    if (c.pid && state.players[c.pid]) { state.players[c.pid].lastSeen = Date.now(); save(); }
    broadcast();
  });
});
setInterval(() => { for (const c of clients) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; try { c.ws.ping(); } catch {} } }, 15000);

function onPlayer(c, m) {
  // kimlik: tarayıcıda saklanan id + gizli anahtar. Yenileme aynı kaydı geri getirir.
  const id = typeof m.id === 'string' && /^[a-z0-9]{8,40}$/i.test(m.id) ? m.id : null;
  const key = typeof m.key === 'string' && m.key.length >= 8 && m.key.length <= 80 ? m.key : null;
  if (m.t === 'hello') {
    if (id && key && state.players[id] && state.players[id].key === key && m.sessionId === state.sessionId) {
      c.pid = id; state.players[id].lastSeen = Date.now();
    } else c.pid = null;
    send(c.ws, publicState()); playerView(c); broadcast(); return;
  }
  if (m.t === 'join') {
    const name = cleanName(m.name);
    if (!name) return send(c.ws, { t: 'error', msg: 'İsim gerekli.' });
    if (!id || !key) return send(c.ws, { t: 'error', msg: 'Geçersiz kimlik.' });
    const ex = state.players[id];
    if (ex && ex.key !== key) return send(c.ws, { t: 'error', msg: 'Geçersiz kimlik.' });
    if (!ex && Object.keys(state.players).length >= 200) return send(c.ws, { t: 'error', msg: 'Oturum dolu.' });
    if (ex) ex.name = name;
    else state.players[id] = { id, key, name, joinedAt: Date.now(), lastSeen: Date.now(), stage: null, scores: { attach: null, home: null, toaster: null } };
    c.pid = id; save(); send(c.ws, publicState()); playerView(c); broadcast(); return;
  }
  const p = c.pid && state.players[c.pid];
  if (!p) return;
  if (m.t === 'stage' && (GAMES.includes(m.game) || m.game === 'done')) {
    if (state.phase !== 'games') return;
    p.stage = m.game; save(); broadcast(); return;
  }
  if (m.t === 'score' && GAMES.includes(m.game)) {
    if (state.phase !== 'games') return send(c.ws, { t: 'error', msg: 'Testler kapalı.' });
    if (p.scores[m.game] != null) { playerView(c); return; } // her test bir kez puanlanır
    const s = Math.max(0, Math.min(100, Math.round(Number(m.score) || 0)));
    p.scores[m.game] = s;
    const next = GAMES.find(g => p.scores[g] == null);
    p.stage = next || 'done';
    if (!next) p.doneAt = Date.now();
    save(); playerView(c); broadcast(); return;
  }
}

function onHost(c, m) {
  if (m.t === 'auth') {
    if (typeof m.token === 'string' && hostTokens.has(m.token)) c.authed = true;
    else if (typeof m.password === 'string' && crypto.timingSafeEqual(
      crypto.createHash('sha256').update(m.password).digest(), crypto.createHash('sha256').update(HOST_PASSWORD).digest())) {
      c.authed = true; const tok = crypto.randomBytes(18).toString('hex'); hostTokens.add(tok);
      send(c.ws, { t: 'token', token: tok });
    }
    send(c.ws, { t: 'auth', ok: c.authed });
    if (c.authed) send(c.ws, hostState());
    return;
  }
  if (!c.authed) return send(c.ws, { t: 'auth', ok: false });
  const n = state.slideCount;
  switch (m.t) {
    case 'start': state.phase = 'slides'; state.slide = 0; break;
    case 'next': if (state.phase === 'slides') state.slide = Math.min(n - 1, state.slide + 1); break;
    case 'prev': if (state.phase === 'slides') state.slide = Math.max(0, state.slide - 1); else if (state.phase === 'ended') { state.phase = 'slides'; state.slide = n - 1; } break;
    case 'goto': if (Number.isInteger(m.slide) && m.slide >= 0 && m.slide < n) { state.phase = 'slides'; state.slide = m.slide; } break;
    case 'end': state.phase = 'ended'; break;
    case 'lobby': state.phase = 'lobby'; break;
    case 'startGames':
      state.phase = 'games'; state.finalTop = null; state.screenView = 'auto';
      for (const p of Object.values(state.players)) if (!p.stage) p.stage = GAMES.find(g => p.scores[g] == null) || 'done';
      break;
    case 'screenView': if (['auto', 'status', 'ranking'].includes(m.view)) state.screenView = m.view; break;
    case 'finalize': {
      const r = ranking().filter(x => x.total > 0 || x.done);
      state.finalTop = r.slice(0, 3).map(x => ({ id: x.id, name: x.name, total: x.total, rank: x.rank }));
      state.phase = 'final'; break;
    }
    case 'reopen': state.phase = 'games'; state.finalTop = null; break;
    case 'kick': if (typeof m.id === 'string' && state.players[m.id]) {
      delete state.players[m.id];
      for (const cl of clients) if (cl.pid === m.id) { cl.pid = null; send(cl.ws, { t: 'me', player: null }); }
    } break;
    case 'resetScores': for (const p of Object.values(state.players)) { p.scores = { attach: null, home: null, toaster: null }; p.stage = state.phase === 'games' ? 'attach' : null; delete p.doneAt; } state.finalTop = null; break;
    case 'resetAll': {
      const keep = HOST_PASSWORD; state = freshState(); void keep;
      for (const cl of clients) if (cl.role === 'player') { cl.pid = null; send(cl.ws, { t: 'me', player: null }); }
      break;
    }
    default: return;
  }
  state.updatedAt = Date.now(); save(); broadcast();
  if (m.t === 'resetAll') for (const cl of clients) if (cl.role !== 'host') send(cl.ws, publicState());
}

server.listen(PORT, () => {
  console.log(`Sistem hazır → http://localhost:${PORT}  |  projeksiyon: /screen  |  sunucu paneli: /host  |  ${SLIDE_COUNT} slayt`);
  if (!process.env.HOST_PASSWORD) console.log('UYARI: HOST_PASSWORD ayarlı değil, varsayılan şifre kullanılıyor: uncsrry2026');
});
