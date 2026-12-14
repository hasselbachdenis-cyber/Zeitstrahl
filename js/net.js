// Verbindung per WebRTC (PeerJS). Der öffentliche Vermittler hilft nur beim Verbinden; Spieldaten laufen direkt.
const PREFIX = 'zstr-';

function opts() {
  try {
    const h = localStorage.getItem('zs-peerhost'); // z. B. "localhost:9000" für Tests
    if (h) { const [host, port] = h.split(':'); return { host, port: Number(port), path: '/', secure: false, debug: 0 }; }
  } catch {}
  return { debug: 0 };
}

export function hostRoom(code, h) {
  const peer = new window.Peer(PREFIX + code, opts());
  const conns = new Map(); // pid -> conn
  peer.on('open', () => h.onOpen && h.onOpen());
  peer.on('error', (e) => h.onError && h.onError(e));
  peer.on('connection', (conn) => {
    conn.on('data', (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'join' && typeof m.pid === 'string') {
        const old = conns.get(m.pid);
        if (old && old !== conn) try { old.close(); } catch {}
        conn._pid = m.pid;
        conns.set(m.pid, conn);
        h.onJoin(m.pid, String(m.name || '').slice(0, 20), conn);
      } else if (conn._pid) h.onMessage(conn._pid, m);
    });
    conn.on('close', () => {
      if (conn._pid && conns.get(conn._pid) === conn) { conns.delete(conn._pid); h.onLeave(conn._pid); }
    });
  });
  const safe = (c, m) => { try { c.send(m); } catch {} };
  return {
    send: (pid, m) => conns.has(pid) && safe(conns.get(pid), m),
    each: (fn) => conns.forEach((c, pid) => safe(c, fn(pid))),
    online: (pid) => conns.has(pid),
    close: () => peer.destroy(),
  };
}

export function joinRoom(code, h) {
  let peer = null, conn = null, closed = false;
  const connect = () => {
    peer = new window.Peer(opts());
    peer.on('error', (e) => h.onError && h.onError(e));
    peer.on('open', () => {
      conn = peer.connect(PREFIX + code, { reliable: true });
      conn.on('open', () => { conn.send({ t: 'join', pid: h.pid, name: h.name }); h.onOpen && h.onOpen(); });
      conn.on('data', h.onData);
      conn.on('close', () => { if (!closed) h.onClose && h.onClose(); });
    });
  };
  connect();
  return {
    send: (m) => { try { conn && conn.open && conn.send(m); } catch {} },
    reconnect: () => { try { peer && peer.destroy(); } catch {} connect(); },
    close: () => { closed = true; try { peer && peer.destroy(); } catch {} },
  };
}
