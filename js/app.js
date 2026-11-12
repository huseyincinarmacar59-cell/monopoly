// Malkara Emlak — arayüz ve oyun akışı
(function () {
  const { BOARD, GROUPS, CONFIG } = window.MD;
  const E = window.Engine;
  const fmt = E.fmt;
  const $app = document.getElementById('app');
  const $modal = document.getElementById('modal');
  const $toast = document.getElementById('toast');

  // ---------- yardımcılar ----------
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('me_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('me_' + k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem('me_' + k); } catch (e) {} },
  };
  const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const genCode = () => { const a = 'ABCDEFGHJKLMNPRSTUVYZ23456789'; let c = ''; for (let i = 0; i < 4; i++) c += a[Math.floor(Math.random() * a.length)]; return c; };
  let toastT;
  function toast(msg, ms) {
    $toast.textContent = msg;
    $toast.classList.remove('hidden');
    clearTimeout(toastT);
    toastT = setTimeout(() => $toast.classList.add('hidden'), ms || 2600);
  }
  const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };

  // ---------- uygulama durumu ----------
  const me = store.get('me', null) || { cid: rid(), name: '' };
  store.set('me', me);

  const S = {
    screen: 'home', // home | local | create | join | lobby | game
    mode: null, // local | host | client
    game: null,
    lobby: null, // { code, players:[{id,name}], travel:{on,minutes} }
    code: null,
    net: null,
    conn: '',
    online: [],
    tab: 'players',
    lastCardN: null,
    lastSeq: -1,
    lastActor: null,
    bid: '',
    localNames: store.get('localNames', ['', '']),
    localTravel: store.get('localTravel', { on: false, minutes: 45 }),
  };

  // ---------- kaydetme ----------
  function save() {
    if (S.mode === 'local') store.set('local', S.game);
    if (S.mode === 'host') store.set('host', { code: S.code, lobby: S.lobby, game: S.game });
  }

  // ---------- hamle gönder ----------
  function localPid(a) {
    const s = S.game;
    if (a.type === 'tradeAccept' || a.type === 'tradeReject') return s.trade && s.trade.to;
    if (a.type === 'tradeCancel') return s.trade && s.trade.from;
    return E.actor(s);
  }
  function send(a) {
    if (!S.game) return;
    if (S.mode === 'client') {
      if (!S.net.send({ t: 'act', a })) toast('Bağlantı yok, tekrar bağlanılıyor...');
      return;
    }
    const pid = S.mode === 'local' ? localPid(a) : me.cid;
    const r = E.act(S.game, pid, a);
    if (r.error) { toast(r.error); return; }
    afterChange();
  }
  function afterChange() {
    save();
    if (S.mode === 'host') broadcast();
    render();
  }

  // ---------- online: kurucu ----------
  function broadcast() {
    if (!S.net) return;
    S.net.broadcast(() => (S.game ? { t: 'state', s: S.game, online: S.online } : { t: 'lobby', lobby: S.lobby, online: S.online }));
  }
  function startHost(code, lobby, game) {
    S.mode = 'host';
    S.code = code;
    S.lobby = lobby || { code, players: [{ id: me.cid, name: me.name }], travel: { on: false, minutes: 45 } };
    S.game = game || null;
    S.online = [me.cid];
    S.screen = S.game ? 'game' : 'lobby';
    S.conn = 'Bağlanıyor...';
    const conns = new Map();
    S.net = window.Net.host(code, {
      onStatus(st) {
        S.conn = st === 'open' ? 'Lobi açık' : st === 'taken' ? 'Kod meşgul, tekrar deneniyor...' : 'İnternet yok, tekrar deneniyor...';
        render();
      },
      onMsg(c, m) {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'hello') {
          c.cid = String(m.cid || '').slice(0, 40);
          const name = String(m.name || 'Oyuncu').slice(0, 16);
          conns.set(c.cid, c);
          if (!S.online.includes(c.cid)) S.online.push(c.cid);
          if (!S.game) {
            const ex = S.lobby.players.find((p) => p.id === c.cid);
            if (ex) ex.name = name;
            else if (S.lobby.players.length >= CONFIG.maxPlayers) { S.net.send(c, { t: 'err', msg: 'Lobi dolu (en fazla 6 kişi).' }); return; }
            else S.lobby.players.push({ id: c.cid, name });
            toast(`${name} lobiye katıldı`);
          } else if (!S.game.players.find((p) => p.id === c.cid)) {
            S.net.send(c, { t: 'err', msg: 'Oyun başlamış, izleyici olarak bağlandın.' });
          }
          save();
          broadcast();
          render();
        } else if (m.t === 'act' && S.game && c.cid) {
          const r = E.act(S.game, c.cid, m.a || {});
          if (r.error) S.net.send(c, { t: 'err', msg: r.error });
          else afterChange();
        }
      },
      onClose(c) {
        if (c.cid && conns.get(c.cid) === c) {
          conns.delete(c.cid);
          S.online = S.online.filter((x) => x !== c.cid);
          broadcast();
          render();
        }
      },
    });
    S.kick = (id) => {
      S.lobby.players = S.lobby.players.filter((p) => p.id !== id);
      const c = conns.get(id);
      if (c) S.net.send(c, { t: 'kicked' });
      save(); broadcast(); render();
    };
    save();
    render();
  }

  // ---------- online: katılan ----------
  function startClient(code) {
    S.mode = 'client';
    S.code = code;
    S.screen = 'lobby';
    S.lobby = null;
    S.game = null;
    S.conn = 'Bağlanıyor...';
    store.set('join', { code });
    S.net = window.Net.join(code, {
      onOpen() { S.net.send({ t: 'hello', cid: me.cid, name: me.name }); },
      onStatus(st) {
        S.conn = { open: 'Bağlı', nohost: 'Lobi bulunamadı, bekleniyor...', offline: 'İnternet yok, tekrar deneniyor...', lost: 'Bağlantı koptu, tekrar bağlanılıyor...' }[st] || st;
        render();
      },
      onMsg(m) {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'lobby') { S.lobby = m.lobby; S.online = m.online || []; S.screen = 'lobby'; render(); }
        else if (m.t === 'state') { S.game = m.s; S.online = m.online || []; S.screen = 'game'; render(); }
        else if (m.t === 'err') toast(m.msg);
        else if (m.t === 'kicked') { toast('Lobiden çıkarıldın.'); leave(); }
      },
    });
    render();
  }

  function leave() {
    if (S.net) S.net.close();
    S.net = null;
    S.mode = null;
    S.game = null;
    S.lobby = null;
    S.screen = 'home';
    closeModal();
    render();
  }

  // ---------- zamanlayıcı ----------
  setInterval(() => {
    const g = S.game;
    if (!g || !g.travel || !g.travel.on) return;
    const el = document.getElementById('timer');
    const left = Math.max(0, g.travel.endAt - Date.now());
    if (el) el.textContent = '⏱️ ' + Math.floor(left / 60000) + ':' + String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
    if (left <= 0 && g.phase !== 'over' && (S.mode === 'host' || S.mode === 'local')) {
      E.act(g, g.players[g.turn].id, { type: 'checkTime' });
      afterChange();
    }
  }, 1000);

  // ================= EKRANLAR =================
  function render() {
    if (S.screen === 'home') return renderHome();
    if (S.screen === 'local') return renderLocalSetup();
    if (S.screen === 'create' || S.screen === 'join') return renderName();
    if (S.screen === 'lobby') return renderLobby();
    if (S.screen === 'game') return renderGame();
  }

  function renderHome() {
    const lg = store.get('local', null);
    const hs = store.get('host', null);
    const js = store.get('join', null);
    const off = !navigator.onLine;
    $app.innerHTML = `
      <div class="wrap col">
        <div class="center">
          <div class="logo">MALKARA <span>EMLAK</span></div>
          <div class="muted">Yolculukta herkesle emlak kapmaca 🎲</div>
        </div>
        ${lg && lg.phase !== 'over' ? `<button class="menu-btn primary" data-a="resumeLocal"><span class="ic">▶️</span><div>Tek telefon oyununa devam<small>${lg.players.map((p) => esc(p.name)).join(', ')}</small></div></button>` : ''}
        ${hs && hs.code ? `<button class="menu-btn primary" data-a="resumeHost"><span class="ic">👑</span><div>Kurduğun lobiye dön<small>Kod: ${esc(hs.code)}</small></div></button>` : ''}
        ${js && js.code ? `<button class="menu-btn primary" data-a="resumeJoin"><span class="ic">🔄</span><div>Katıldığın oyuna dön<small>Kod: ${esc(js.code)}</small></div></button>` : ''}
        <button class="menu-btn" data-a="goCreate"><span class="ic">🌐</span><div>Lobi Kur<small>Herkes kendi telefonundan katılır (internetli)</small></div></button>
        <button class="menu-btn" data-a="goJoin"><span class="ic">🔑</span><div>Lobiye Katıl<small>Arkadaşının verdiği 4 haneli kodu gir</small></div></button>
        <button class="menu-btn" data-a="goLocal"><span class="ic">📱</span><div>Tek Telefon (internetsiz)<small>Telefon elden ele, 2-6 kişi</small></div></button>
        ${off ? '<div class="muted center">📴 Şu an internet yok — tek telefon modu çalışır.</div>' : ''}
        <button class="ghost" data-a="rules">📖 Kurallar</button>
      </div>`;
  }

  function renderLocalSetup() {
    const names = S.localNames;
    $app.innerHTML = `
      <div class="wrap col">
        <div class="row" style="flex:0"><button class="ghost small" style="flex:0" data-a="home">← Geri</button><h2 style="margin:0">📱 Tek Telefon</h2></div>
        <div class="panel col">
          <h3>Oyuncular (2-6)</h3>
          ${names.map((n, i) => `<div class="row"><span style="flex:0;font-size:24px">${window.MD.TOKENS[i]}</span><input data-name="${i}" placeholder="Oyuncu ${i + 1}" maxlength="16" value="${esc(n)}">${names.length > 2 ? `<button class="small red" style="flex:0" data-a="rmName" data-i="${i}">✕</button>` : ''}</div>`).join('')}
          ${names.length < 6 ? '<button class="ghost" style="background:#eee;color:#333" data-a="addName">+ Oyuncu ekle</button>' : ''}
        </div>
        ${travelBox(S.localTravel, true)}
        <button class="primary" data-a="startLocal">Oyunu Başlat 🎲</button>
      </div>`;
    $app.querySelectorAll('[data-name]').forEach((inp) => inp.addEventListener('input', () => { S.localNames[+inp.dataset.name] = inp.value; store.set('localNames', S.localNames); }));
    bindTravel(S.localTravel, (t) => { S.localTravel = t; store.set('localTravel', t); });
  }

  function travelBox(t, editable) {
    return `<div class="panel col">
      <div class="switch"><div><b>🚗 Yolculuk Modu</b><div class="muted" style="color:#666">Herkese başta 2 mülk verilir, süre bitince en zengin kazanır.</div></div>
      <input type="checkbox" id="trv" ${t.on ? 'checked' : ''} ${editable ? '' : 'disabled'}></div>
      ${t.on ? `<select id="trvm" ${editable ? '' : 'disabled'}>${[20, 30, 45, 60, 90].map((m) => `<option value="${m}" ${t.minutes === m ? 'selected' : ''}>${m} dakika</option>`).join('')}</select>` : ''}
    </div>`;
  }
  function bindTravel(t, cb) {
    const a = document.getElementById('trv'), b = document.getElementById('trvm');
    if (a) a.onchange = () => { cb({ ...t, on: a.checked }); render(); };
    if (b) b.onchange = () => { cb({ ...t, minutes: +b.value }); render(); };
  }

  function renderName() {
    const isJoin = S.screen === 'join';
    const pre = (new URLSearchParams(location.search).get('join') || S.prefill || '').toUpperCase();
    $app.innerHTML = `
      <div class="wrap col">
        <div class="row" style="flex:0"><button class="ghost small" style="flex:0" data-a="home">← Geri</button><h2 style="margin:0">${isJoin ? '🔑 Lobiye Katıl' : '🌐 Lobi Kur'}</h2></div>
        <div class="panel col">
          <label><b>Adın</b></label>
          <input id="nm" maxlength="16" placeholder="Örn: Hüseyin" value="${esc(me.name)}">
          ${isJoin ? `<label><b>Lobi kodu</b></label><input id="cd" maxlength="4" placeholder="ABCD" style="text-transform:uppercase;letter-spacing:8px;font-size:26px;text-align:center;font-weight:900" value="${esc(pre)}">` : ''}
          <button class="primary" data-a="${isJoin ? 'doJoin' : 'doCreate'}">${isJoin ? 'Katıl' : 'Lobiyi Kur'}</button>
        </div>
        ${!navigator.onLine ? '<div class="muted center">📴 İnternet görünmüyor. Biri hotspot açarsa herkes ona bağlanıp oynayabilir.</div>' : ''}
      </div>`;
  }

  function renderLobby() {
    const L = S.lobby;
    const isHost = S.mode === 'host';
    if (!L) {
      $app.innerHTML = `<div class="wrap col center"><div class="logo">MALKARA <span>EMLAK</span></div><div class="panel"><h3>Kod: ${esc(S.code)}</h3><p>${esc(S.conn)}</p></div><button class="ghost" data-a="leave">Vazgeç</button></div>`;
      return;
    }
    const link = location.origin + location.pathname + '?join=' + L.code;
    $app.innerHTML = `
      <div class="wrap col">
        <div class="row" style="flex:0"><button class="ghost small" style="flex:0" data-a="leave">← Çık</button><span class="conn">${esc(S.conn)}</span></div>
        <div class="panel center">
          <div class="muted" style="color:#666">Lobi kodu</div>
          <div class="code-big">${esc(L.code)}</div>
          <button class="small" style="background:#eee" data-a="share">📤 Linki paylaş</button>
          <div class="muted" style="color:#888;margin-top:6px">Arkadaşların uygulamayı açıp "Lobiye Katıl"a bu kodu yazsın.</div>
        </div>
        <div class="panel">
          <h3>Oyuncular (${L.players.length}/6)</h3>
          <ul class="plist">${L.players.map((p, i) => `<li><span style="font-size:22px">${window.MD.TOKENS[i]}</span><b style="flex:1">${esc(p.name)}${p.id === me.cid ? ' (sen)' : ''}${i === 0 ? ' 👑' : ''}</b><span class="dot" style="background:${S.online.includes(p.id) ? '#43a047' : '#bbb'}"></span>${isHost && p.id !== me.cid ? `<button class="small red" data-a="kick" data-id="${esc(p.id)}">✕</button>` : ''}</li>`).join('')}</ul>
        </div>
        ${travelBox(L.travel, isHost)}
        ${isHost ? `<button class="primary" data-a="startOnline" ${L.players.length < 2 ? 'disabled' : ''}>${L.players.length < 2 ? 'En az 2 kişi lazım' : 'Oyunu Başlat 🎲'}</button>` : '<div class="center muted">Lobi kurucusunun oyunu başlatması bekleniyor... ⏳</div>'}
      </div>`;
    if (isHost) bindTravel(L.travel, (t) => { L.travel = t; save(); broadcast(); });
    S._shareLink = link;
  }

  // ================= OYUN EKRANI =================
  function viewer() {
    const s = S.game;
    if (S.mode !== 'local') return me.cid;
    if (s.trade) return s.trade.to;
    return E.actor(s) || s.players[s.turn].id;
  }
  const PL = (id) => S.game.players.find((p) => p.id === id);

  function cellPos(i) {
    if (i <= 10) return [11, 11 - i];
    if (i <= 20) return [11 - (i - 10), 1];
    if (i <= 30) return [1, 1 + (i - 20)];
    return [1 + (i - 30), 11];
  }
  const ICON = { go: '➡️', jail: '🚓', parking: '☕', gotojail: '👮', chance: '❓', cc: '📦', tax: '🧾', rail: '🚌' };
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const dieHtml = (n, roll) => `<div class="die ${roll ? 'roll' : ''}">${[...Array(9).keys()].map((k) => `<i class="${(PIPS[n] || []).includes(k) ? 'on' : ''}"></i>`).join('')}</div>`;

  function boardHtml(s, rolled) {
    const cur = s.players[s.turn];
    let h = '';
    BOARD.forEach((b, i) => {
      const [r, c] = cellPos(i);
      const pr = s.props[i];
      const corner = i % 10 === 0;
      const toks = s.players.filter((p) => !p.bankrupt && p.pos === i).map((p) => `<span>${p.token}</span>`).join('');
      let inner = '';
      if (b.type === 'street') {
        const hs = pr.houses === 5 ? '🏨' : '🏠'.repeat(pr.houses);
        inner = `<div class="cb" style="background:${GROUPS[b.group].color}">${hs}</div><div class="nm">${esc(b.short)}</div>`;
      } else {
        const ic = b.type === 'util' ? (i === 12 ? '💡' : '🚰') : ICON[b.type];
        inner = `<div class="ic">${ic}</div><div class="nm">${esc(b.short)}</div>`;
      }
      const own = pr && pr.owner ? `<div class="own" style="background:${PL(pr.owner).color}"></div>` : '';
      const mort = pr && pr.mortgaged ? '<div class="mort"></div>' : '';
      h += `<div class="cell ${corner ? 'corner' : ''} ${cur && cur.pos === i ? 'hl' : ''}" style="grid-row:${r};grid-column:${c}" data-a="prop" data-sq="${i}">${inner}${mort}${own}<div class="tok">${toks}</div></div>`;
    });
    const last = s.log.slice(-3).reverse().map((l) => `<div>${esc(l)}</div>`).join('');
    h += `<div class="mid">
      <div class="title">MALKARA EMLAK</div>
      <div class="turnbadge">${cur ? cur.token + ' ' + esc(cur.name) : ''}</div>
      <div class="dice">${dieHtml(s.dice[0] || 1, rolled)}${dieHtml(s.dice[1] || 1, rolled)}</div>
      <div class="lastlog">${last}</div>
    </div>`;
    return `<div class="board">${h}</div>`;
  }

  function actionHtml(s, v) {
    const vp = PL(v);
    const actor = E.actor(s);
    const ap = actor ? PL(actor) : null;
    const name = (p) => `${p.token} ${esc(p.name)}`;
    const local = S.mode === 'local';
    let out = '';

    if (s.phase === 'over') {
      const w = PL(s.winner);
      const ranks = s.players.slice().sort((a, b) => E.netWorth(s, b.id) - E.netWorth(s, a.id));
      return `<div class="panel center"><div class="winner">🏆</div><h2>${w ? name(w) : ''} kazandı!</h2>
        <div style="text-align:left">${ranks.map((p, i) => `<div>${i + 1}. ${name(p)} — ${fmt(E.netWorth(s, p.id))}${p.bankrupt ? ' (iflas)' : ''}</div>`).join('')}</div>
        <div class="btns" style="margin-top:12px">${S.mode !== 'client' ? '<button class="primary" data-a="rematch">🔁 Tekrar Oyna</button>' : ''}<button data-a="leave">Ana Menü</button></div></div>`;
    }

    // Takas teklifi
    if (s.trade) {
      const t = s.trade, A = PL(t.from), B = PL(t.to);
      if (t.to === v) {
        return `<div class="panel"><div class="status">🤝 ${local ? name(B) + ', ' : ''}${name(A)} sana takas teklif ediyor:</div>${tradeSummary(t)}
          <div class="btns" style="margin-top:10px"><button class="green" data-a="tradeAccept">✅ Kabul</button><button class="red" data-a="tradeReject">❌ Reddet</button></div></div>`;
      }
      if (t.from === v) out += `<div class="panel" style="margin-bottom:8px"><div class="status">⏳ ${name(B)} takas teklifini düşünüyor...</div><button class="small" data-a="tradeCancel">Teklifi geri çek</button></div>`;
    }

    if (!ap) return out;
    if (actor !== v) {
      let msg = `${name(ap)} oynuyor...`;
      if (s.phase === 'auction') msg = `🔨 ${esc(BOARD[s.auction.sq].name)} açık artırmada. En yüksek: ${s.auction.bidder ? fmt(s.auction.high) + ' (' + esc(PL(s.auction.bidder).name) + ')' : 'yok'}. Sıra: ${name(ap)}`;
      if (s.phase === 'debt') msg = `⚠️ ${name(ap)} borcunu ödemeye çalışıyor...`;
      if (s.phase === 'buy') msg = `${name(ap)} düşünüyor: ${esc(BOARD[ap.pos].name)} alınsın mı?`;
      return out + `<div class="panel"><div class="waiting">${msg}</div>${vp && !vp.bankrupt ? '<div class="btns" style="margin-top:10px"><button class="small" data-a="openTrade">🤝 Takas teklif et</button></div>' : ''}</div>`;
    }

    const who = local ? `<div class="status" style="font-size:18px">${name(ap)}, sıra sende!</div>` : '';
    const p = ap;
    const extras = `<button class="small ghost" style="background:#eee;color:#333" data-a="openTrade">🤝 Takas</button><button class="small ghost" style="background:#eee;color:#333" data-a="tab" data-t="mine">🏠 Mülklerim / Ev</button>`;
    switch (s.phase) {
      case 'roll':
        if (p.jail) {
          out += `<div class="panel">${who}<div class="status">🚓 Karakoldasın (${p.jailTurns + 1}. deneme). Çift atarsan çıkarsın.</div><div class="btns">
            <button class="primary" data-a="roll">🎲 Çift Dene</button>
            <button data-a="payJail" ${p.money < CONFIG.jailFine ? 'disabled' : ''}>💸 ${fmt(CONFIG.jailFine)} öde</button>
            ${p.goojf.length ? '<button class="green" data-a="useCard">🎟️ Kartı Kullan</button>' : ''}
            </div><div class="btns" style="margin-top:8px">${extras}</div></div>`;
        } else {
          out += `<div class="panel">${who}<div class="status">${s.again ? 'Çift attın, bir daha at! 🎉' : 'Zar atma sırası sende.'}</div><div class="btns"><button class="primary" style="font-size:20px;padding:16px" data-a="roll">🎲 Zar At</button></div><div class="btns" style="margin-top:8px">${extras}</div></div>`;
        }
        break;
      case 'buy': {
        const b = BOARD[p.pos];
        out += `<div class="panel">${who}<div class="status">${esc(b.name)} satılık: <b>${fmt(b.price)}</b><br><span class="muted" style="color:#666">Nakit: ${fmt(p.money)}</span></div><div class="btns">
          <button class="green" data-a="buy" ${p.money < b.price ? 'disabled' : ''}>🏡 Satın Al</button>
          <button data-a="decline">🔨 Açık Artırma</button>
          <button class="small" style="flex-basis:100%;background:#eee" data-a="prop" data-sq="${p.pos}">Tapuyu gör</button></div></div>`;
        break;
      }
      case 'auction': {
        const a = s.auction, b = BOARD[a.sq];
        const min = a.high + CONFIG.K * 10;
        const q = [10, 50, 100].map((x) => a.high + x * CONFIG.K).filter((x) => x <= p.money);
        out += `<div class="panel">${who}<div class="status">🔨 ${esc(b.name)} (değeri ${fmt(b.price)})<br>En yüksek teklif: ${a.bidder ? fmt(a.high) + ' — ' + esc(PL(a.bidder).name) : 'henüz yok'}<br><span class="muted" style="color:#666">Nakit: ${fmt(p.money)}</span></div>
          <div class="btns">${q.map((x) => `<button class="green" data-a="bid" data-v="${x}">${fmt(x)}</button>`).join('')}</div>
          <div class="row" style="margin-top:8px"><input id="bidv" type="number" inputmode="numeric" placeholder="Başka tutar (min ${fmt(min)})" value="${esc(S.bid)}"><button style="flex:0" data-a="bidCustom">Ver</button></div>
          <div class="btns" style="margin-top:8px"><button class="red" data-a="pass">Pas</button></div></div>`;
        break;
      }
      case 'debt': {
        const d = s.debt;
        const to = d.to === 'all' ? 'Herkese' : d.to ? esc(PL(d.to).name) + ' →' : 'Bankaya';
        out += `<div class="panel">${who}<div class="status">⚠️ ${to} ${fmt(d.amount)} borcun var. Nakit: ${fmt(p.money)}</div>
          <div class="muted" style="color:#666;margin-bottom:8px">Ev sat veya ipotek et (Mülklerim), takas yap ya da iflas et.</div>
          <div class="btns"><button class="green" data-a="payDebt" ${p.money < d.amount ? 'disabled' : ''}>Borcu Öde</button><button class="red" data-a="bankruptAsk">💀 İflas Et</button></div>
          <div class="btns" style="margin-top:8px">${extras}</div></div>`;
        break;
      }
      case 'done':
        out += `<div class="panel">${who}<div class="btns"><button class="primary" style="font-size:18px;padding:15px" data-a="endTurn">✅ Sırayı Bitir</button></div><div class="btns" style="margin-top:8px">${extras}</div></div>`;
        break;
    }
    return out;
  }

  function tradeSummary(t) {
    const A = PL(t.from), B = PL(t.to);
    const list = (props, money) => {
      const items = props.map((sq) => `<div>• <span class="dot" style="background:${BOARD[sq].group ? GROUPS[BOARD[sq].group].color : '#999'}"></span> ${esc(BOARD[sq].name)}${S.game.props[sq].mortgaged ? ' (ipotekli)' : ''}</div>`);
      if (money) items.push(`<div>• 💵 ${fmt(money)}</div>`);
      return items.join('') || '<div class="muted" style="color:#999">hiçbir şey</div>';
    };
    return `<div class="trade-cols"><div><h4>${A.token} ${esc(A.name)} verir:</h4>${list(t.giveProps, t.giveMoney)}</div><div><h4>${B.token} ${esc(B.name)} verir:</h4>${list(t.getProps, t.getMoney)}</div></div>`;
  }

  function propChips(s, pid) {
    return Object.keys(s.props).filter((i) => s.props[i].owner === pid).map((i) => {
      const b = BOARD[i], pr = s.props[i];
      const col = b.type === 'street' ? GROUPS[b.group].color : '#555';
      return `<span class="chip" style="background:${col};${b.group === 'yellow' || b.group === 'lightblue' ? 'color:#222' : ''};${pr.mortgaged ? 'opacity:.45' : ''}">${esc(b.short)}${pr.houses ? (pr.houses === 5 ? '🏨' : '·' + pr.houses) : ''}</span>`;
    }).join('');
  }

  function tabHtml(s, v) {
    const vp = PL(v);
    if (S.tab === 'players') {
      return s.players.map((p) => `<div class="pcard ${s.players[s.turn].id === p.id && s.phase !== 'over' ? 'turn' : ''} ${p.bankrupt ? 'dead' : ''}">
        <div class="tk">${p.token}</div>
        <div class="info"><div><b>${esc(p.name)}</b>${p.id === me.cid && S.mode !== 'local' ? ' (sen)' : ''}${p.jail ? ' 🚓' : ''}${p.goojf.length ? ' 🎟️' : ''}${S.mode !== 'local' && !S.online.includes(p.id) && S.mode ? ' <span style="color:#c00;font-size:11px">çevrimdışı</span>' : ''}${p.bankrupt ? ' 💀' : ''}</div>
          <div class="money">${fmt(p.money)}</div><div class="muted" style="color:#777">Toplam servet: ${fmt(E.netWorth(s, p.id))}</div>
          <div class="chips">${propChips(s, p.id)}</div></div>
        ${vp && !vp.bankrupt && !p.bankrupt && p.id !== v && s.phase !== 'over' ? `<button class="small" style="background:#eee" data-a="openTrade" data-id="${esc(p.id)}">🤝</button>` : ''}
      </div>`).join('');
    }
    if (S.tab === 'mine') {
      if (!vp) return '<div class="muted">İzleyicisin.</div>';
      const mine = Object.keys(s.props).map(Number).filter((i) => s.props[i].owner === v);
      if (!mine.length) return `<div class="muted">${S.mode === 'local' ? esc(vp.name) + ': henüz' : 'Henüz'} mülk yok.</div>`;
      return `<div class="muted" style="margin-bottom:6px">${S.mode === 'local' ? vp.token + ' ' + esc(vp.name) + ' — ' : ''}Mülke dokun: ev dik, sat, ipotek et.</div>` + mine.map((i) => {
        const b = BOARD[i], pr = s.props[i];
        const col = b.type === 'street' ? GROUPS[b.group].color : '#555';
        const tags = [];
        if (pr.houses) tags.push(pr.houses === 5 ? '🏨 Otel' : `🏠×${pr.houses}`);
        if (pr.mortgaged) tags.push('🏦 İpotekli');
        if (b.type === 'street' && E.ownsGroup(s, v, b.group)) tags.push('⭐ Tam grup');
        return `<div class="prop-row" data-a="prop" data-sq="${i}"><div class="sw" style="background:${col}"></div><div class="nm">${esc(b.name)}<div class="muted" style="color:#777;font-weight:500">${tags.join(' · ')}</div></div><div>${fmt(E.rentOf(s, i, 7))}</div></div>`;
      }).join('');
    }
    return `<div class="logbox">${s.log.slice().reverse().map((l) => `<div>${esc(l)}</div>`).join('')}</div>`;
  }

  function renderGame() {
    const s = S.game;
    if (!s) return;
    const v = viewer();
    const rolled = s.seq !== S.lastSeq && S.lastSeq >= 0 && s.dice[0] && s.log.length && s.log[s.log.length - 1].startsWith('🎲');
    const actor = E.actor(s);
    if (S.mode !== 'local' && actor === me.cid && S.lastActor !== me.cid) vibrate(120);
    S.lastActor = actor;
    S.lastSeq = s.seq;
    const top = `<div class="topbar">
      <button class="ghost small" data-a="menu">☰</button>
      <span>${S.mode === 'local' ? '📱 Tek telefon' : `🌐 Kod: <b>${esc(S.code)}</b>`}</span>
      ${s.travel && s.travel.on ? `<span id="timer">⏱️ ${(() => { const l = Math.max(0, s.travel.endAt - Date.now()); return Math.floor(l / 60000) + ':' + String(Math.floor((l % 60000) / 1000)).padStart(2, '0'); })()}</span>` : ''}
      ${S.mode !== 'local' ? `<span class="conn ${/Bağlı|Lobi açık/.test(S.conn) ? '' : 'bad'}">${esc(S.conn)}</span>` : ''}
    </div>`;
    $app.innerHTML = `${top}<div class="board-wrap">${boardHtml(s, rolled)}</div>
      <div class="actions">${actionHtml(s, v)}</div>
      <div class="tabs"><button class="${S.tab === 'players' ? 'on' : ''}" data-a="tab" data-t="players">👥 Oyuncular</button><button class="${S.tab === 'mine' ? 'on' : ''}" data-a="tab" data-t="mine">🏠 Mülklerim</button><button class="${S.tab === 'log' ? 'on' : ''}" data-a="tab" data-t="log">📜 Kayıt</button></div>
      <div class="tabbody">${tabHtml(s, v)}</div>`;
    const bi = document.getElementById('bidv');
    if (bi) bi.addEventListener('input', () => (S.bid = bi.value));
    // kart çekildiyse göster
    if (s.card && s.card.n !== S.lastCardN) {
      S.lastCardN = s.card.n;
      const p = PL(s.card.pid);
      openModal(`<div class="card-pop"><div class="kind">${s.card.deck === 'chance' ? '❓' : '📦'}</div><h2>${s.card.deck === 'chance' ? 'Şans' : 'Kamu Fonu'}</h2><div class="muted" style="color:#777">${p.token} ${esc(p.name)} çekti</div><p>${esc(s.card.text)}</p><button class="primary" style="width:100%" data-a="close">Tamam</button></div>`);
    }
  }

  // ---------- modallar ----------
  function openModal(html) {
    $modal.innerHTML = `<div class="sheet">${html}</div>`;
    $modal.classList.remove('hidden');
  }
  function closeModal() {
    $modal.classList.add('hidden');
    $modal.innerHTML = '';
  }
  $modal.addEventListener('click', (e) => { if (e.target === $modal) closeModal(); });

  function openProp(sq) {
    const s = S.game, b = BOARD[sq], pr = s.props[sq];
    const v = viewer();
    let body = '';
    if (b.type === 'street') {
      const g = GROUPS[b.group];
      const rows = [['Kira', b.rent[0]], ['Tam grupla kira', b.rent[0] * 2], ['1 Ev', b.rent[1]], ['2 Ev', b.rent[2]], ['3 Ev', b.rent[3]], ['4 Ev', b.rent[4]], ['Otel', b.rent[5]]];
      const curIdx = pr.owner ? (pr.houses ? pr.houses + 1 : E.ownsGroup(s, pr.owner, b.group) ? 1 : 0) : -1;
      body = `<div class="deed-head" style="background:${g.color};${['yellow', 'lightblue'].includes(b.group) ? '' : 'color:#fff'}">TAPU SENEDİ<br><span style="font-size:20px">${esc(b.name)}</span></div>
        <div class="deed"><table>${rows.map((r, i) => `<tr class="${i === curIdx ? 'cur' : ''}"><td>${r[0]}</td><td>${fmt(r[1])}</td></tr>`).join('')}
        <tr><td>Ev maliyeti</td><td>${fmt(g.house)}</td></tr><tr><td>Otel (4 ev +)</td><td>${fmt(g.house)}</td></tr><tr><td>İpotek değeri</td><td>${fmt(b.price / 2)}</td></tr><tr><td>Fiyat</td><td>${fmt(b.price)}</td></tr></table></div>`;
    } else if (b.type === 'rail') {
      body = `<div class="deed-head" style="background:#333;color:#fff">🚌 ${esc(b.name)}</div><div class="deed"><table>
        ${[1, 2, 3, 4].map((n) => `<tr><td>${n} yol/otogar sahibiyse</td><td>${fmt(25 * CONFIG.K * Math.pow(2, n - 1))}</td></tr>`).join('')}
        <tr><td>İpotek değeri</td><td>${fmt(b.price / 2)}</td></tr><tr><td>Fiyat</td><td>${fmt(b.price)}</td></tr></table></div>`;
    } else if (b.type === 'util') {
      body = `<div class="deed-head" style="background:#ddd">${sq === 12 ? '💡' : '🚰'} ${esc(b.name)}</div><div class="deed"><table>
        <tr><td>1 idare sahibiyse</td><td>Zar × ${fmt(4 * CONFIG.K)}</td></tr><tr><td>2 idare sahibiyse</td><td>Zar × ${fmt(10 * CONFIG.K)}</td></tr>
        <tr><td>İpotek değeri</td><td>${fmt(b.price / 2)}</td></tr><tr><td>Fiyat</td><td>${fmt(b.price)}</td></tr></table></div>`;
    } else {
      const desc = {
        go: `Buradan her geçişte ${fmt(CONFIG.salary)} maaş alırsın.`,
        jail: `Sadece ziyaret ediyorsan bir şey olmaz. İçerideysen: çift at, ${fmt(CONFIG.jailFine)} öde ya da kart kullan.`,
        parking: 'Çay bahçesinde dinlen, bir şey olmaz ☕',
        gotojail: 'Doğruca karakola! Başlangıçtan geçmezsin.',
        chance: 'Bir Şans kartı çek.',
        cc: 'Bir Kamu Fonu kartı çek.',
        tax: `${fmt(b.amount || 0)} öde.`,
      }[b.type];
      body = `<h2>${ICON[b.type] || ''} ${esc(b.name)}</h2><p>${desc}</p>`;
    }
    if (pr) {
      const owner = pr.owner ? PL(pr.owner) : null;
      body += `<p><b>Sahibi:</b> ${owner ? owner.token + ' ' + esc(owner.name) : 'Banka (satılık)'}${pr.mortgaged ? ' — 🏦 İpotekli' : ''}${pr.houses ? ' — ' + (pr.houses === 5 ? '🏨 Otel' : '🏠×' + pr.houses) : ''}</p>`;
      if (owner && owner.id === v && E.canManage(s, v)) {
        const btns = [];
        if (b.type === 'street' && pr.houses < 5) btns.push(`<button class="green" data-a="build" data-sq="${sq}" ${E.buildCheck(s, v, sq) ? 'disabled' : ''}>🏗️ ${pr.houses === 4 ? 'Otel' : 'Ev'} dik (${fmt(GROUPS[b.group].house)})</button>`);
        if (b.type === 'street' && pr.houses > 0) btns.push(`<button data-a="sell" data-sq="${sq}" ${E.sellCheck(s, v, sq) ? 'disabled' : ''}>Ev sat (+${fmt(GROUPS[b.group].house / 2)})</button>`);
        if (!pr.mortgaged) btns.push(`<button data-a="mortgage" data-sq="${sq}" ${E.mortgageCheck(s, v, sq) ? 'disabled' : ''}>🏦 İpotek et (+${fmt(b.price / 2)})</button>`);
        else btns.push(`<button data-a="unmortgage" data-sq="${sq}">İpoteği kaldır (-${fmt(E.unmortgageCost(sq))})</button>`);
        const hint = b.type === 'street' ? E.buildCheck(s, v, sq) : null;
        body += `<div class="btns">${btns.join('')}</div>${hint && pr.houses < 5 ? `<div class="muted" style="color:#888;margin-top:6px">Ev: ${esc(hint)}</div>` : ''}`;
      } else if (owner && owner.id === v) {
        body += '<div class="muted" style="color:#888">Ev dikmek / ipotek için sıranın gelmesini bekle.</div>';
      }
    }
    body += '<button style="width:100%;margin-top:12px;background:#eee" data-a="close">Kapat</button>';
    openModal(body);
  }

  function openTrade(target) {
    const s = S.game;
    const v = S.mode === 'local' ? (s.phase === 'debt' ? s.debt.pid : s.players[s.turn].id) : me.cid;
    const vp = PL(v);
    if (!vp || vp.bankrupt) return;
    if (s.trade) { toast('Zaten bekleyen bir takas var.'); return; }
    const others = s.players.filter((p) => !p.bankrupt && p.id !== v);
    if (!others.length) return;
    const to = target && target !== v ? target : others[0].id;
    const tp = PL(to);
    const plist = (pid, name) => Object.keys(s.props).filter((i) => s.props[i].owner === pid).map((i) => {
      const b = BOARD[i];
      return `<label class="chk"><input type="checkbox" name="${name}" value="${i}"><span class="dot" style="background:${b.group ? GROUPS[b.group].color : '#555'}"></span>${esc(b.short)}${s.props[i].houses ? ' 🏠' : ''}${s.props[i].mortgaged ? ' 🏦' : ''}</label>`;
    }).join('') || '<div class="muted" style="color:#999">mülk yok</div>';
    openModal(`<h2>🤝 Takas Teklifi</h2>
      ${S.mode === 'local' ? `<div class="muted" style="color:#777">Teklif eden: ${vp.token} ${esc(vp.name)}</div>` : ''}
      <label><b>Kime:</b></label>
      <select id="tto">${others.map((p) => `<option value="${esc(p.id)}" ${p.id === to ? 'selected' : ''}>${p.token} ${esc(p.name)}</option>`).join('')}</select>
      <div class="trade-cols" style="margin-top:10px">
        <div><h4>Senin verdiğin</h4>${plist(v, 'give')}<input id="tgm" type="number" inputmode="numeric" placeholder="₺ para" min="0" style="margin-top:6px"><div class="muted" style="color:#999">Nakit: ${fmt(vp.money)}</div></div>
        <div><h4>${tp.token} ${esc(tp.name)} verir</h4>${plist(to, 'get')}<input id="tgt" type="number" inputmode="numeric" placeholder="₺ para" min="0" style="margin-top:6px"><div class="muted" style="color:#999">Nakit: ${fmt(tp.money)}</div></div>
      </div>
      <div class="muted" style="color:#888;margin:6px 0">Evli gruplar takas edilemez, önce evleri sat.</div>
      <div class="btns"><button class="primary" data-a="tradeSend" data-to="${esc(to)}">Teklif Gönder</button><button data-a="close">Vazgeç</button></div>`);
    document.getElementById('tto').onchange = (e) => openTrade(e.target.value);
  }

  function rulesHtml() {
    return `<h2>📖 Kurallar</h2>
      <p><b>Amaç:</b> Mülk al, kira topla, rakiplerini iflas ettir. Son kalan kazanır.</p>
      <ul style="padding-left:18px;line-height:1.5">
        <li>Herkes ${fmt(CONFIG.startMoney)} ile başlar. Başlangıç'tan her geçişte ${fmt(CONFIG.salary)} maaş.</li>
        <li>Boş mülke gelince satın alırsın, almazsan açık artırmaya çıkar.</li>
        <li>Bir renk grubunun tamamı sendeyse kira 2 katı olur ve ev dikebilirsin. Evler eşit dağıtılır, 4 evden sonra otel.</li>
        <li>Yol/otogarlar: sahip olduğun sayıya göre ₺2.500 → ₺20.000. İdareler: zarın 4 ya da 10 katı ×₺100.</li>
        <li>Çift atarsan bir daha atarsın. Üst üste 3 çift = karakol.</li>
        <li>Karakoldan çıkmak için çift at, ${fmt(CONFIG.jailFine)} öde ya da kart kullan. 3. denemede ödeyip çıkarsın.</li>
        <li>Parana sıkışırsan ev sat (yarı fiyata) ya da ipotek et. İpoteği kaldırmak %10 faizli.</li>
        <li>Takas: istediğin zaman 🤝 ile mülk ve para takas teklif edebilirsin.</li>
        <li><b>🚗 Yolculuk modu:</b> Herkese başta 2 rastgele mülk verilir, süre bitince en yüksek servete sahip olan kazanır.</li>
      </ul>
      <button class="primary" style="width:100%" data-a="close">Tamam</button>`;
  }

  // ---------- tıklama yönetimi ----------
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-a]');
    if (!el) return;
    const a = el.dataset.a;
    const s = S.game;
    switch (a) {
      case 'home': S.screen = 'home'; render(); break;
      case 'rules': openModal(rulesHtml()); break;
      case 'close': closeModal(); break;
      case 'goLocal': S.screen = 'local'; render(); break;
      case 'goCreate': S.screen = 'create'; render(); break;
      case 'goJoin': S.screen = 'join'; render(); break;
      case 'addName': S.localNames.push(''); render(); break;
      case 'rmName': S.localNames.splice(+el.dataset.i, 1); store.set('localNames', S.localNames); render(); break;
      case 'startLocal': {
        const names = S.localNames.map((n, i) => n.trim() || 'Oyuncu ' + (i + 1));
        S.mode = 'local';
        S.game = E.newGame({ players: names.map((n, i) => ({ id: 'L' + i, name: n })), travel: S.localTravel });
        S.screen = 'game'; S.tab = 'players'; S.lastCardN = null; S.lastSeq = -1;
        save(); render();
        break;
      }
      case 'resumeLocal': S.mode = 'local'; S.game = store.get('local'); S.screen = 'game'; S.lastCardN = S.game.card ? S.game.card.n : null; render(); break;
      case 'resumeHost': { const h = store.get('host'); if (h) startHost(h.code, h.lobby, h.game); break; }
      case 'resumeJoin': { const j = store.get('join'); if (j) startClient(j.code); break; }
      case 'doCreate': {
        const n = document.getElementById('nm').value.trim();
        if (!n) return toast('Adını yaz abi 🙂');
        me.name = n; store.set('me', me);
        store.del('join');
        startHost(genCode());
        break;
      }
      case 'doJoin': {
        const n = document.getElementById('nm').value.trim();
        const c = document.getElementById('cd').value.trim().toUpperCase();
        if (!n) return toast('Adını yaz 🙂');
        if (c.length !== 4) return toast('Kod 4 haneli olmalı.');
        me.name = n; store.set('me', me);
        startClient(c);
        break;
      }
      case 'share': {
        const link = S._shareLink;
        if (navigator.share) navigator.share({ title: 'Malkara Emlak', text: `Malkara Emlak oynuyoruz! Lobi kodu: ${S.lobby.code}`, url: link }).catch(() => {});
        else if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => toast('Link kopyalandı!'));
        break;
      }
      case 'kick': S.kick && S.kick(el.dataset.id); break;
      case 'startOnline': {
        const L = S.lobby;
        S.game = E.newGame({ players: L.players, travel: L.travel });
        S.screen = 'game'; S.lastCardN = null; S.lastSeq = -1;
        afterChange();
        break;
      }
      case 'rematch': {
        if (!s) return;
        const players = s.players.map((p) => ({ id: p.id, name: p.name }));
        const travel = s.travel.on ? { on: true, minutes: s.travel.minutes } : { on: false };
        S.game = E.newGame({ players, travel });
        S.lastCardN = null;
        afterChange();
        break;
      }
      case 'leave': {
        if (S.mode === 'host' && !confirm('Lobiyi kapatmak istiyor musun? Diğerlerinin bağlantısı kopar.')) return;
        if (S.mode === 'host') store.del('host');
        if (S.mode === 'client') store.del('join');
        if (S.mode === 'local' && s && s.phase === 'over') store.del('local');
        leave();
        break;
      }
      case 'menu': {
        openModal(`<h2>☰ Menü</h2><div class="col">
          <button data-a="rules">📖 Kurallar</button>
          ${S.mode === 'local' ? '<button data-a="toHome">🏠 Ana menü (oyun kaydedilir)</button>' : ''}
          ${S.mode !== 'local' && s && PL(me.cid) && !PL(me.cid).bankrupt && s.phase !== 'over' ? '<button class="red" data-a="quitAsk">🏳️ Oyundan çekil</button>' : ''}
          <button data-a="leave">${S.mode === 'host' ? '❌ Lobiyi kapat' : S.mode === 'client' ? '🚪 Oyundan ayrıl' : '🗑️ Oyunu bitir'}</button>
          <button style="background:#eee" data-a="close">Kapat</button></div>`);
        break;
      }
      case 'toHome': closeModal(); S.screen = 'home'; S.mode = null; S.game = null; render(); break;
      case 'quitAsk': if (confirm('Oyundan çekilirsen iflas etmiş sayılırsın. Emin misin?')) { closeModal(); send({ type: 'quit' }); } break;
      case 'tab': S.tab = el.dataset.t; closeModal(); render(); if (S.tab === 'mine') setTimeout(() => document.querySelector('.tabs').scrollIntoView({ behavior: 'smooth' }), 30); break;
      case 'prop': if (s) openProp(+el.dataset.sq); break;
      case 'openTrade': if (s) openTrade(el.dataset.id); break;
      case 'tradeSend': {
        const give = [...document.querySelectorAll('input[name=give]:checked')].map((x) => +x.value);
        const get = [...document.querySelectorAll('input[name=get]:checked')].map((x) => +x.value);
        const gm = +document.getElementById('tgm').value || 0, tm = +document.getElementById('tgt').value || 0;
        closeModal();
        send({ type: 'tradePropose', to: el.dataset.to, giveProps: give, getProps: get, giveMoney: gm, getMoney: tm });
        break;
      }
      case 'bid': S.bid = ''; send({ type: 'bid', amount: +el.dataset.v }); break;
      case 'bidCustom': { const v = +(document.getElementById('bidv') || {}).value || 0; S.bid = ''; send({ type: 'bid', amount: v }); break; }
      case 'bankruptAsk': if (confirm('İflas edersen oyundan çıkarsın. Emin misin?')) send({ type: 'bankrupt' }); break;
      case 'build': case 'sell': case 'mortgage': case 'unmortgage': {
        const sq = +el.dataset.sq;
        send({ type: a, sq });
        if (S.mode !== 'client') openProp(sq); else closeModal();
        break;
      }
      case 'roll': case 'payJail': case 'useCard': case 'buy': case 'decline': case 'pass': case 'payDebt': case 'endTurn': case 'tradeAccept': case 'tradeReject': case 'tradeCancel':
        send({ type: a });
        break;
    }
  });

  // ---------- açılış ----------
  const qj = new URLSearchParams(location.search).get('join');
  if (qj) { S.screen = 'join'; S.prefill = qj; }
  window.addEventListener('online', render);
  window.addEventListener('offline', render);
  render();
})();
