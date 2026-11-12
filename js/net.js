// Malkara Emlak — internetli mod (PeerJS ile telefonlar arası bağlantı)
(function (root) {
  const PREFIX = 'malkaraemlak-v1-';
  const ICE = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  };

  function available() {
    return typeof root.Peer === 'function';
  }

  // Lobi kurucu (host)
  function host(code, h) {
    let peer, dead = false, retry;
    const conns = new Set();
    function start() {
      peer = new root.Peer(PREFIX + code, Object.assign({ config: ICE, debug: 0 }, root.PEER_OPTS || {}));
      peer.on('open', () => h.onStatus && h.onStatus('open'));
      peer.on('connection', (c) => {
        c.on('open', () => conns.add(c));
        c.on('data', (m) => h.onMsg(c, m));
        c.on('close', () => { conns.delete(c); h.onClose && h.onClose(c); });
        c.on('error', () => { conns.delete(c); });
      });
      peer.on('disconnected', () => {
        if (!dead) setTimeout(() => { try { peer.reconnect(); } catch (e) {} }, 1500);
      });
      peer.on('error', (e) => {
        if (e.type === 'unavailable-id') {
          h.onStatus && h.onStatus('taken');
          // eski oturum sunucuda takılı kalmış olabilir, tekrar dene
          peer.destroy();
          if (!dead) retry = setTimeout(start, 4000);
        } else if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') {
          h.onStatus && h.onStatus('offline');
          if (!dead) retry = setTimeout(() => { try { peer.destroy(); } catch (x) {} start(); }, 4000);
        }
      });
    }
    start();
    return {
      send(c, m) { try { if (c.open) c.send(m); } catch (e) {} },
      broadcast(fn) { conns.forEach((c) => { try { if (c.open) c.send(fn(c)); } catch (e) {} }); },
      close() { dead = true; clearTimeout(retry); try { peer.destroy(); } catch (e) {} },
    };
  }

  // Lobiye katılan (client)
  function join(code, h) {
    let peer, conn, dead = false, timer;
    function connect() {
      if (dead) return;
      if (!peer || peer.destroyed) {
        peer = new root.Peer(Object.assign({ config: ICE, debug: 0 }, root.PEER_OPTS || {}));
        peer.on('open', () => openConn());
        peer.on('error', (e) => {
          if (e.type === 'peer-unavailable') h.onStatus && h.onStatus('nohost');
          else h.onStatus && h.onStatus('offline');
          schedule();
        });
        peer.on('disconnected', () => { if (!dead) setTimeout(() => { try { peer.reconnect(); } catch (e) {} }, 1500); });
      } else if (peer.open) openConn();
    }
    function openConn() {
      if (dead) return;
      try { conn && conn.close(); } catch (e) {}
      conn = peer.connect(PREFIX + code, { reliable: true });
      conn.on('open', () => { h.onStatus && h.onStatus('open'); h.onOpen && h.onOpen(); });
      conn.on('data', (m) => h.onMsg(m));
      conn.on('close', () => { h.onStatus && h.onStatus('lost'); schedule(); });
      conn.on('error', () => schedule());
    }
    function schedule() {
      clearTimeout(timer);
      if (!dead) timer = setTimeout(connect, 2500);
    }
    connect();
    return {
      send(m) { try { if (conn && conn.open) { conn.send(m); return true; } } catch (e) {} return false; },
      close() { dead = true; clearTimeout(timer); try { peer.destroy(); } catch (e) {} },
    };
  }

  root.Net = { available, host, join };
})(window);
