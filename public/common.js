// Ortak gerçek zamanlı bağlantı: otomatik yeniden bağlanma + kalp atışı
window.UN = (function () {
  function connect(role, onMsg, onStatus) {
    let ws, timer, alive, closedByUs = false, backoff = 500;
    const api = { send(o) { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(o)); return true; } return false; }, onopen: null };
    function open() {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/ws?role=${role}`);
      ws.onopen = () => { backoff = 500; onStatus && onStatus(true); api.onopen && api.onopen(); clearInterval(alive); alive = setInterval(() => api.send({ t: 'ping' }), 20000); };
      ws.onmessage = e => { try { onMsg(JSON.parse(e.data)); } catch (err) { console.error(err); } };
      ws.onclose = () => { onStatus && onStatus(false); clearInterval(alive); if (!closedByUs) { clearTimeout(timer); timer = setTimeout(open, backoff); backoff = Math.min(backoff * 1.7, 5000); } };
      ws.onerror = () => { try { ws.close(); } catch (e) {} };
    }
    open();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && (!ws || ws.readyState > 1)) { clearTimeout(timer); open(); } });
    return api;
  }
  const pad = n => String(n).padStart(2, '0');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const GAME_NAMES = { attach: 'ATTACH™', home: 'INVISIBLE HOME™', toaster: 'TOASTER™', done: 'TAMAMLADI', lobby: 'BEKLİYOR' };
  // slaytları önceden yükle ki geçişler anında olsun
  function preload(n) { for (let i = 1; i <= n; i++) { const im = new Image(); im.src = `/slides/s-${pad(i)}.jpg`; } }
  return { connect, pad, esc, GAME_NAMES, preload, slideSrc: i => `/slides/s-${pad(i + 1)}.jpg` };
})();
