// Server mabar Battle Ground: hanya meneruskan pesan antar pemain dalam satu room.
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const MAX_PLAYERS = 8, MAX_ROOMS = 100;
const rooms = new Map(); // kode -> { code, name, locked, peers: Map(id -> socket), next }

const web = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end(`Server Battle Ground aktif. Room: ${rooms.size}\n`);
});
const wss = new WebSocketServer({ server: web, maxPayload: 64 * 1024 });

const out = (ws, obj) => { if (ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(JSON.stringify(obj)); };
const newCode = () => { let c; do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(c)); return c; };

function leave(ws) {
  const room = ws.room;
  if (!room) return;
  ws.room = null;
  if (ws.id === 0) { // host keluar: room ditutup
    rooms.delete(room.code);
    for (const p of room.peers.values()) if (p !== ws) { p.room = null; out(p, { t: 'leave', p: 0 }); }
  } else {
    room.peers.delete(ws.id);
    const host = room.peers.get(0);
    if (host) out(host, { t: 'leave', p: ws.id });
  }
}

wss.on('connection', (ws) => {
  ws.alive = true; ws.count = 0;
  ws.on('pong', () => (ws.alive = true));
  ws.on('error', () => {});
  ws.on('close', () => leave(ws));
  ws.on('message', (raw) => {
    if (++ws.count > 600) return ws.terminate(); // batas pesan per 5 detik
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'host' && !ws.room) {
      if (rooms.size >= MAX_ROOMS) return out(ws, { t: 'error', why: 'Server penuh, coba lagi nanti.' });
      const code = newCode();
      const room = { code, name: String(m.name || 'Pemain').slice(0, 14), locked: false, peers: new Map([[0, ws]]), next: 1 };
      rooms.set(code, room); ws.room = room; ws.id = 0;
      out(ws, { t: 'hosting', code });
    } else if (m.t === 'join' && !ws.room) {
      const room = rooms.get(String(m.code));
      if (!room) return out(ws, { t: 'error', why: 'Kode room tidak ditemukan.' });
      if (room.locked || room.peers.size >= MAX_PLAYERS) return out(ws, { t: 'error', why: 'Room penuh atau sedang bermain.' });
      ws.room = room; ws.id = room.next++; room.peers.set(ws.id, ws);
      out(ws, { t: 'joined' });
    } else if (m.t === 'list') {
      const list = [...rooms.values()].filter((r) => !r.locked && r.peers.size < MAX_PLAYERS).slice(0, 20).map((r) => ({ code: r.code, name: r.name, n: r.peers.size }));
      out(ws, { t: 'rooms', list });
    } else if (ws.room && m.t === 'send' && typeof m.d === 'string') {
      if (ws.id !== 0) { const host = ws.room.peers.get(0); if (host) out(host, { t: 'msg', p: ws.id, d: m.d }); return; }
      for (const [id, p] of ws.room.peers) if (id !== 0 && (m.to < 0 || id === m.to) && id !== m.skip) out(p, { t: 'msg', p: 0, d: m.d });
    } else if (ws.room && ws.id === 0 && m.t === 'lock') ws.room.locked = !!m.on;
  });
});

setInterval(() => { for (const ws of wss.clients) ws.count = 0; }, 5000);
setInterval(() => {
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
}, 25000);

web.listen(PORT, () => console.log('Server Battle Ground di port ' + PORT));
