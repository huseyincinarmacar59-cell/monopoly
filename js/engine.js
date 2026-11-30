// Malkara Emlak — oyun motoru (klasik kurallar)
// Durum tek bir JSON objesi; act() durumu yerinde değiştirir.
(function (root) {
  const { BOARD, GROUPS, CHANCE, CC, CONFIG, TOKENS, COLORS } = root.MD;

  const fmt = (n) => '₺' + Math.round(n).toLocaleString('tr-TR');
  const shuffle = (a) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const die = () => 1 + Math.floor(Math.random() * 6);
  const isOwnable = (sq) => ['street', 'rail', 'util'].includes(BOARD[sq].type);

  function newGame(opts) {
    const players = opts.players.slice(0, CONFIG.maxPlayers).map((p, i) => ({
      id: p.id,
      name: p.name || 'Oyuncu ' + (i + 1),
      token: TOKENS[i],
      color: COLORS[i],
      money: CONFIG.startMoney,
      pos: 0,
      jail: false,
      jailTurns: 0,
      goojf: [], // 'chance' | 'cc'
      bankrupt: false,
    }));
    const props = {};
    BOARD.forEach((b, i) => {
      if (isOwnable(i)) props[i] = { owner: null, houses: 0, mortgaged: false };
    });
    const s = {
      v: 1,
      seq: 0,
      players,
      props,
      turn: 0,
      phase: 'roll', // roll | buy | auction | debt | done | over
      dice: [0, 0],
      doubles: 0,
      again: false,
      debt: null,
      auction: null,
      trade: null,
      card: null,
      decks: { chance: shuffle([...CHANCE.keys()]), cc: shuffle([...CC.keys()]) },
      log: [],
      travel: opts.travel && opts.travel.on ? { on: true, minutes: opts.travel.minutes || 45, endAt: Date.now() + (opts.travel.minutes || 45) * 60000 } : { on: false },
      winner: null,
      startedAt: Date.now(),
    };
    if (s.travel.on) {
      // Yolculuk modu: herkese 2 rastgele mülk dağıt
      const pool = shuffle(Object.keys(props).map(Number).filter((i) => BOARD[i].type === 'street'));
      players.forEach((p) => {
        for (let k = 0; k < 2; k++) {
          const sq = pool.pop();
          props[sq].owner = p.id;
        }
      });
      log(s, `🚗 Yolculuk modu! Herkese 2 mülk dağıtıldı. Süre: ${s.travel.minutes} dk.`);
    }
    log(s, `🎲 Oyun başladı! İlk sıra: ${players[0].name}`);
    return s;
  }

  function log(s, msg) {
    s.log.push(msg);
    if (s.log.length > 80) s.log.splice(0, s.log.length - 80);
  }

  const P = (s, id) => s.players.find((p) => p.id === id);
  const cur = (s) => s.players[s.turn];
  const active = (s) => s.players.filter((p) => !p.bankrupt);

  function groupSquares(g) {
    return BOARD.map((b, i) => (b.group === g ? i : -1)).filter((i) => i >= 0);
  }
  function ownsGroup(s, pid, g) {
    return groupSquares(g).every((i) => s.props[i].owner === pid);
  }
  function countType(s, pid, type) {
    return Object.keys(s.props).filter((i) => s.props[i].owner === pid && BOARD[i].type === type).length;
  }
  function housesUsed(s) {
    let h = 0, ho = 0;
    for (const i in s.props) {
      const n = s.props[i].houses;
      if (n === 5) ho++;
      else h += n;
    }
    return { houses: h, hotels: ho, housesLeft: CONFIG.houses - h, hotelsLeft: CONFIG.hotels - ho };
  }

  function rentOf(s, sq, diceTotal, mult) {
    const b = BOARD[sq], pr = s.props[sq];
    if (!pr || pr.owner == null || pr.mortgaged) return 0;
    if (b.type === 'street') {
      if (pr.houses > 0) return b.rent[pr.houses];
      return ownsGroup(s, pr.owner, b.group) ? b.rent[0] * 2 : b.rent[0];
    }
    if (b.type === 'rail') {
      const n = countType(s, pr.owner, 'rail');
      return 25 * CONFIG.K * Math.pow(2, n - 1) * (mult || 1);
    }
    if (b.type === 'util') {
      const n = countType(s, pr.owner, 'util');
      const m = mult === 10 ? 10 : n === 2 ? 10 : 4;
      return (diceTotal || 7) * m * CONFIG.K;
    }
    return 0;
  }

  function netWorth(s, pid) {
    const p = P(s, pid);
    let w = p.money;
    for (const i in s.props) {
      const pr = s.props[i];
      if (pr.owner !== pid) continue;
      const b = BOARD[i];
      w += pr.mortgaged ? b.price / 2 : b.price;
      if (b.type === 'street') w += pr.houses * GROUPS[b.group].house;
    }
    return w;
  }

  // ---------- para işlemleri ----------
  function charge(s, p, amount, to, then) {
    // to: null (banka) | playerId | 'all'
    if (amount <= 0) return true;
    if (p.money >= amount) {
      pay(s, p, amount, to);
      return true;
    }
    s.debt = { pid: p.id, amount, to, then: then || null };
    s.phase = 'debt';
    log(s, `⚠️ ${p.name} ${fmt(amount)} borçlu, parası yetmiyor! Ev sat / ipotek et ya da iflas et.`);
    return false;
  }
  function pay(s, p, amount, to) {
    p.money -= amount;
    if (to === 'all') {
      const others = active(s).filter((o) => o.id !== p.id);
      const each = others.length ? amount / others.length : 0;
      others.forEach((o) => (o.money += each));
    } else if (to != null) {
      P(s, to).money += amount;
    }
  }

  // ---------- hareket ----------
  function moveTo(s, p, target, passGo) {
    if (passGo && target < p.pos) {
      p.money += CONFIG.salary;
      log(s, `💰 ${p.name} Başlangıç'tan geçti, ${fmt(CONFIG.salary)} maaş aldı.`);
    }
    p.pos = target;
  }
  function moveBy(s, p, n) {
    moveTo(s, p, (p.pos + n) % 40, true);
  }
  function sendJail(s, p) {
    p.pos = 10;
    p.jail = true;
    p.jailTurns = 0;
    s.again = false;
    s.doubles = 0;
    log(s, `🚓 ${p.name} karakola gitti!`);
  }

  function finishMove(s) {
    if (s.phase === 'over') return;
    const p = cur(s);
    s.phase = s.again && !p.jail && !p.bankrupt ? 'roll' : 'done';
  }

  // Kareye geldikten sonra ne olacak
  function land(s, p, opts) {
    opts = opts || {};
    const sq = p.pos, b = BOARD[sq];
    if (isOwnable(sq)) {
      const pr = s.props[sq];
      if (pr.owner == null) {
        s.phase = 'buy';
        return;
      }
      if (pr.owner === p.id) {
        log(s, `${p.name} kendi mülkünde: ${b.name}`);
      } else if (pr.mortgaged) {
        log(s, `${b.name} ipotekli, kira yok.`);
      } else if (P(s, pr.owner).jail && false) {
        // klasik kurallarda karakoldaki oyuncu da kira alır
      } else {
        const rent = rentOf(s, sq, s.dice[0] + s.dice[1], opts.mult);
        const owner = P(s, pr.owner);
        log(s, `🏠 ${p.name} → ${owner.name}: ${b.name} kirası ${fmt(rent)}`);
        if (!charge(s, p, rent, owner.id)) return;
      }
    } else if (b.type === 'tax') {
      log(s, `🧾 ${p.name} ${b.name} ödüyor: ${fmt(b.amount)}`);
      if (!charge(s, p, b.amount, null)) return;
    } else if (b.type === 'gotojail') {
      sendJail(s, p);
    } else if (b.type === 'chance' || b.type === 'cc') {
      drawCard(s, p, b.type);
      return;
    }
    finishMove(s);
  }

  function drawCard(s, p, deck) {
    const list = deck === 'chance' ? CHANCE : CC;
    const d = s.decks[deck];
    const idx = d.shift();
    const c = list[idx];
    if (c.fx !== 'goojf') d.push(idx);
    s.card = { deck, text: c.text, pid: p.id, n: s.seq };
    log(s, `${deck === 'chance' ? '❓ Şans' : '📦 Kamu Fonu'}: ${p.name} — ${c.text}`);
    switch (c.fx) {
      case 'move': {
        moveTo(s, p, c.to, true);
        return land(s, p);
      }
      case 'back': {
        p.pos = (p.pos - c.n + 40) % 40;
        return land(s, p);
      }
      case 'nearest': {
        const targets = c.kind === 'rail' ? [5, 15, 25, 35] : [12, 28];
        let t = targets.find((x) => x > p.pos);
        if (t === undefined) t = targets[0];
        moveTo(s, p, t, true);
        const pr = s.props[t];
        if (pr.owner != null && pr.owner !== p.id && !pr.mortgaged) {
          if (c.kind === 'util') {
            const d1 = die(), d2 = die();
            s.dice = [d1, d2];
            log(s, `🎲 İdare için zar: ${d1}+${d2}`);
            return land(s, p, { mult: 10 });
          }
          return land(s, p, { mult: 2 });
        }
        return land(s, p);
      }
      case 'money': {
        if (c.amount > 0) p.money += c.amount;
        else if (!charge(s, p, -c.amount, null)) return;
        break;
      }
      case 'goojf':
        p.goojf.push(deck);
        break;
      case 'jail':
        sendJail(s, p);
        break;
      case 'repairs': {
        let total = 0;
        for (const i in s.props) {
          const pr = s.props[i];
          if (pr.owner !== p.id) continue;
          if (pr.houses === 5) total += c.hotel;
          else total += pr.houses * c.house;
        }
        if (total > 0) {
          log(s, `🔨 Tadilat toplamı ${fmt(total)}`);
          if (!charge(s, p, total, null)) return;
        }
        break;
      }
      case 'each': {
        const others = active(s).filter((o) => o.id !== p.id);
        if (c.amount < 0) {
          if (!charge(s, p, -c.amount * others.length, 'all')) return;
        } else {
          others.forEach((o) => {
            const amt = Math.min(o.money, c.amount);
            o.money -= amt;
            p.money += amt;
          });
        }
        break;
      }
    }
    finishMove(s);
  }

  // ---------- sıra ----------
  function nextTurn(s) {
    if (checkOver(s)) return;
    s.doubles = 0;
    s.again = false;
    s.card = null;
    let n = s.turn;
    for (let k = 0; k < s.players.length; k++) {
      n = (n + 1) % s.players.length;
      if (!s.players[n].bankrupt) break;
    }
    s.turn = n;
    s.phase = 'roll';
    log(s, `▶️ Sıra: ${cur(s).name}`);
  }

  function checkOver(s) {
    const a = active(s);
    if (a.length <= 1) {
      s.phase = 'over';
      s.winner = a[0] ? a[0].id : null;
      log(s, `🏆 Oyun bitti! Kazanan: ${a[0] ? a[0].name : '-'}`);
      return true;
    }
    if (s.travel.on && Date.now() >= s.travel.endAt) {
      let best = null, bw = -1;
      a.forEach((p) => {
        const w = netWorth(s, p.id);
        if (w > bw) { bw = w; best = p; }
      });
      s.phase = 'over';
      s.winner = best.id;
      log(s, `⏰ Süre doldu! En zengin: ${best.name} (${fmt(bw)})`);
      return true;
    }
    return false;
  }

  function goBankrupt(s, p) {
    const d = s.debt && s.debt.pid === p.id ? s.debt : null;
    const creditor = d && d.to && d.to !== 'all' ? P(s, d.to) : null;
    for (const i in s.props) {
      const pr = s.props[i];
      if (pr.owner !== p.id) continue;
      if (creditor) {
        // evler bankaya satılır (yarı fiyat alacaklıya), mülk alacaklıya geçer
        if (pr.houses > 0) {
          creditor.money += (pr.houses * GROUPS[BOARD[i].group].house) / 2;
          pr.houses = 0;
        }
        pr.owner = creditor.id;
      } else {
        pr.owner = null;
        pr.houses = 0;
        pr.mortgaged = false;
      }
    }
    if (creditor) {
      creditor.money += Math.max(0, p.money);
      creditor.goojf.push(...p.goojf);
    } else {
      p.goojf.forEach((dk) => s.decks[dk].push(dk === 'chance' ? CHANCE.findIndex((c) => c.fx === 'goojf') : CC.findIndex((c) => c.fx === 'goojf')));
    }
    p.goojf = [];
    p.money = 0;
    p.bankrupt = true;
    p.jail = false;
    if (s.trade && (s.trade.from === p.id || s.trade.to === p.id)) s.trade = null;
    log(s, `💀 ${p.name} iflas etti!${creditor ? ' Varlıkları → ' + creditor.name : ''}`);
    const wasDebt = !!d;
    s.debt = null;
    if (checkOver(s)) return;
    if (cur(s).id === p.id) {
      if (s.auction) s.auction = null;
      nextTurn(s);
    } else if (s.auction) {
      const a = s.auction;
      if (!a.out.includes(p.id)) a.out.push(p.id);
      if (a.bidder === p.id) { a.bidder = null; a.high = 0; }
      if (a.order[a.idx] === p.id) auctionStep(s);
      else {
        const rem = a.order.filter((id) => !a.out.includes(id));
        if (rem.length === 0 || (rem.length === 1 && a.bidder === rem[0])) { a.idx = (a.idx + a.order.length - 1) % a.order.length; auctionStep(s); }
      }
    } else if (wasDebt && s.phase === 'debt') finishMove(s);
  }

  // ---------- açık artırma ----------
  function startAuction(s, sq) {
    const order = [];
    for (let k = 0; k < s.players.length; k++) {
      const pl = s.players[(s.turn + k) % s.players.length];
      if (!pl.bankrupt) order.push(pl.id);
    }
    s.auction = { sq, high: 0, bidder: null, order, idx: 0, out: [] };
    s.phase = 'auction';
    log(s, `🔨 Açık artırma: ${BOARD[sq].name}`);
  }
  function auctionStep(s) {
    const a = s.auction;
    const rem = a.order.filter((id) => !a.out.includes(id));
    const done = rem.length === 0 || (rem.length === 1 && a.bidder === rem[0]);
    if (done) {
      if (a.bidder) {
        const w = P(s, a.bidder);
        w.money -= a.high;
        s.props[a.sq].owner = w.id;
        log(s, `✅ Açık artırmayı ${w.name} kazandı: ${BOARD[a.sq].name} (${fmt(a.high)})`);
      } else {
        log(s, `Kimse almadı, ${BOARD[a.sq].name} bankada kaldı.`);
      }
      s.auction = null;
      finishMove(s);
      return;
    }
    do {
      a.idx = (a.idx + 1) % a.order.length;
    } while (a.out.includes(a.order[a.idx]));
  }

  // Şu anda kimden hamle bekleniyor
  function actor(s) {
    if (s.phase === 'over') return null;
    if (s.phase === 'auction') return s.auction.order[s.auction.idx];
    if (s.phase === 'debt') return s.debt.pid;
    return cur(s).id;
  }

  function canManage(s, pid) {
    if (s.phase === 'debt') return s.debt.pid === pid;
    return cur(s).id === pid && (s.phase === 'roll' || s.phase === 'done');
  }

  function buildCheck(s, pid, sq) {
    const b = BOARD[sq], pr = s.props[sq];
    if (!b || b.type !== 'street' || pr.owner !== pid) return 'Bu mülk senin değil.';
    if (!ownsGroup(s, pid, b.group)) return 'Ev için bütün renk grubuna sahip olmalısın.';
    const g = groupSquares(b.group);
    if (g.some((i) => s.props[i].mortgaged)) return 'Grupta ipotekli mülk var.';
    if (pr.houses >= 5) return 'Zaten otel var.';
    const min = Math.min(...g.map((i) => s.props[i].houses));
    if (pr.houses > min) return 'Evleri eşit dağıtmalısın, önce diğerlerine yap.';
    const u = housesUsed(s);
    if (pr.houses === 4 && u.hotelsLeft <= 0) return 'Bankada otel kalmadı.';
    if (pr.houses < 4 && u.housesLeft <= 0) return 'Bankada ev kalmadı.';
    if (P(s, pid).money < GROUPS[b.group].house) return 'Paran yetmiyor.';
    return null;
  }
  function sellCheck(s, pid, sq) {
    const b = BOARD[sq], pr = s.props[sq];
    if (!b || b.type !== 'street' || pr.owner !== pid) return 'Bu mülk senin değil.';
    if (pr.houses <= 0) return 'Ev yok.';
    const g = groupSquares(b.group);
    const max = Math.max(...g.map((i) => s.props[i].houses));
    if (pr.houses < max) return 'Evleri eşit satmalısın, önce diğerlerinden sat.';
    return null;
  }
  function mortgageCheck(s, pid, sq) {
    const b = BOARD[sq], pr = s.props[sq];
    if (!pr || pr.owner !== pid) return 'Bu mülk senin değil.';
    if (pr.mortgaged) return 'Zaten ipotekli.';
    if (b.type === 'street' && groupSquares(b.group).some((i) => s.props[i].houses > 0)) return 'Önce gruptaki evleri satmalısın.';
    return null;
  }
  const unmortgageCost = (sq) => Math.ceil((BOARD[sq].price / 2) * 1.1 / 100) * 100;

  function tradeCheck(s, t) {
    const a = P(s, t.from), b = P(s, t.to);
    if (!a || !b || a.bankrupt || b.bankrupt || a.id === b.id) return 'Geçersiz oyuncu.';
    const chk = (pid, list) => {
      for (const sq of list) {
        const pr = s.props[sq];
        if (!pr || pr.owner !== pid) return 'Mülk sahipliği değişmiş.';
        const bd = BOARD[sq];
        if (bd.type === 'street' && groupSquares(bd.group).some((i) => s.props[i].houses > 0)) return `${bd.name} grubunda ev var, önce evleri sat.`;
      }
      return null;
    };
    const e = chk(a.id, t.giveProps) || chk(b.id, t.getProps);
    if (e) return e;
    if (t.giveMoney < 0 || t.getMoney < 0) return 'Geçersiz para.';
    if (a.money < t.giveMoney) return `${a.name}'ın parası yetmiyor.`;
    if (b.money < t.getMoney) return `${b.name}'ın parası yetmiyor.`;
    if (!t.giveProps.length && !t.getProps.length && !t.giveMoney && !t.getMoney) return 'Boş teklif.';
    return null;
  }

  // ---------- ana aksiyon fonksiyonu ----------
  function act(s, pid, a) {
    const r = _act(s, pid, a);
    if (r && r.error) return r;
    s.seq++;
    return { ok: true };
  }

  function _act(s, pid, a) {
    const p = P(s, pid);
    if (!p) return { error: 'Oyuncu yok.' };
    if (s.phase === 'over') return { error: 'Oyun bitti.' };
    const isTurn = cur(s).id === pid;

    // Takas her zaman yapılabilir
    if (a.type === 'tradePropose') {
      if (p.bankrupt) return { error: 'İflas ettin.' };
      if (s.trade) return { error: 'Zaten bekleyen bir takas var.' };
      const t = {
        from: pid,
        to: a.to,
        giveProps: (a.giveProps || []).map(Number),
        getProps: (a.getProps || []).map(Number),
        giveMoney: Math.max(0, Math.floor(+a.giveMoney || 0)),
        getMoney: Math.max(0, Math.floor(+a.getMoney || 0)),
      };
      const e = tradeCheck(s, t);
      if (e) return { error: e };
      s.trade = t;
      log(s, `🤝 ${p.name} → ${P(s, t.to).name}: takas teklifi`);
      return;
    }
    if (a.type === 'tradeAccept' || a.type === 'tradeReject' || a.type === 'tradeCancel') {
      const t = s.trade;
      if (!t) return { error: 'Takas yok.' };
      if (a.type === 'tradeCancel') {
        if (t.from !== pid) return { error: 'Senin teklifin değil.' };
        s.trade = null;
        log(s, `${p.name} takas teklifini geri çekti.`);
        return;
      }
      if (t.to !== pid) return { error: 'Teklif sana değil.' };
      if (a.type === 'tradeReject') {
        s.trade = null;
        log(s, `❌ ${p.name} takası reddetti.`);
        return;
      }
      const e = tradeCheck(s, t);
      if (e) { s.trade = null; return { error: e }; }
      const A = P(s, t.from), B = P(s, t.to);
      t.giveProps.forEach((sq) => (s.props[sq].owner = B.id));
      t.getProps.forEach((sq) => (s.props[sq].owner = A.id));
      A.money += t.getMoney - t.giveMoney;
      B.money += t.giveMoney - t.getMoney;
      s.trade = null;
      log(s, `✅ ${A.name} ile ${B.name} takas yaptı.`);
      return;
    }

    // Mülk yönetimi
    if (['build', 'sell', 'mortgage', 'unmortgage'].includes(a.type)) {
      if (!canManage(s, pid)) return { error: 'Şu an bunu yapamazsın.' };
      const sq = +a.sq, b = BOARD[sq], pr = s.props[sq];
      if (a.type === 'build') {
        if (s.phase === 'debt') return { error: 'Borçluyken ev dikemezsin.' };
        const e = buildCheck(s, pid, sq);
        if (e) return { error: e };
        p.money -= GROUPS[b.group].house;
        pr.houses++;
        log(s, `🏗️ ${p.name}: ${b.name} +${pr.houses === 5 ? 'otel' : 'ev'}`);
      } else if (a.type === 'sell') {
        const e = sellCheck(s, pid, sq);
        if (e) return { error: e };
        pr.houses--;
        p.money += GROUPS[b.group].house / 2;
        log(s, `${p.name}: ${b.name} ${pr.houses === 4 ? 'otel' : 'ev'} sattı`);
      } else if (a.type === 'mortgage') {
        const e = mortgageCheck(s, pid, sq);
        if (e) return { error: e };
        pr.mortgaged = true;
        p.money += b.price / 2;
        log(s, `🏦 ${p.name}: ${b.name} ipotek edildi (+${fmt(b.price / 2)})`);
      } else {
        if (s.phase === 'debt') return { error: 'Borçluyken ipotek kaldıramazsın.' };
        if (!pr || pr.owner !== pid || !pr.mortgaged) return { error: 'İpotekli değil.' };
        const c = unmortgageCost(sq);
        if (p.money < c) return { error: 'Paran yetmiyor.' };
        p.money -= c;
        pr.mortgaged = false;
        log(s, `${p.name}: ${b.name} ipoteği kalktı (-${fmt(c)})`);
      }
      return;
    }

    switch (a.type) {
      case 'roll': {
        if (!isTurn || s.phase !== 'roll') return { error: 'Sıra sende değil.' };
        s.card = null;
        const d1 = die(), d2 = die();
        s.dice = [d1, d2];
        const dbl = d1 === d2;
        log(s, `🎲 ${p.name}: ${d1} + ${d2} = ${d1 + d2}${dbl ? ' (çift!)' : ''}`);
        if (p.jail) {
          if (dbl) {
            p.jail = false;
            p.jailTurns = 0;
            s.again = false;
            log(s, `🔓 ${p.name} çift atıp karakoldan çıktı!`);
            moveBy(s, p, d1 + d2);
            land(s, p);
          } else {
            p.jailTurns++;
            if (p.jailTurns >= 3) {
              log(s, `${p.name} 3. denemede çıkamadı, ${fmt(CONFIG.jailFine)} ceza ödeyip çıkıyor.`);
              p.jail = false;
              p.jailTurns = 0;
              s.again = false;
              if (!charge(s, p, CONFIG.jailFine, null, { kind: 'move', n: d1 + d2 })) return;
              moveBy(s, p, d1 + d2);
              land(s, p);
            } else {
              s.again = false;
              s.phase = 'done';
            }
          }
          return;
        }
        if (dbl) {
          s.doubles++;
          if (s.doubles >= 3) {
            log(s, `${p.name} üst üste 3 çift attı!`);
            sendJail(s, p);
            s.phase = 'done';
            return;
          }
          s.again = true;
        } else {
          s.again = false;
        }
        moveBy(s, p, d1 + d2);
        land(s, p);
        return;
      }
      case 'payJail': {
        if (!isTurn || s.phase !== 'roll' || !p.jail) return { error: 'Karakolda değilsin.' };
        if (p.money < CONFIG.jailFine) return { error: 'Paran yetmiyor.' };
        p.money -= CONFIG.jailFine;
        p.jail = false;
        p.jailTurns = 0;
        log(s, `${p.name} ${fmt(CONFIG.jailFine)} ceza ödeyip karakoldan çıktı.`);
        return;
      }
      case 'useCard': {
        if (!isTurn || s.phase !== 'roll' || !p.jail || !p.goojf.length) return { error: 'Kart yok.' };
        const dk = p.goojf.shift();
        const list = dk === 'chance' ? CHANCE : CC;
        s.decks[dk].push(list.findIndex((c) => c.fx === 'goojf'));
        p.jail = false;
        p.jailTurns = 0;
        log(s, `🎟️ ${p.name} Ücretsiz Çıkış kartını kullandı.`);
        return;
      }
      case 'buy': {
        if (!isTurn || s.phase !== 'buy') return { error: 'Şu an alamazsın.' };
        const sq = p.pos, b = BOARD[sq];
        if (p.money < b.price) return { error: 'Paran yetmiyor. Açık artırmaya çıkar.' };
        p.money -= b.price;
        s.props[sq].owner = p.id;
        log(s, `🏡 ${p.name} satın aldı: ${b.name} (${fmt(b.price)})`);
        finishMove(s);
        return;
      }
      case 'decline': {
        if (!isTurn || s.phase !== 'buy') return { error: 'Şu an olmaz.' };
        startAuction(s, p.pos);
        return;
      }
      case 'bid': {
        if (s.phase !== 'auction' || actor(s) !== pid) return { error: 'Sıra sende değil.' };
        const amt = Math.floor(+a.amount || 0);
        if (amt <= s.auction.high) return { error: 'Teklif mevcut tekliften yüksek olmalı.' };
        if (amt > p.money) return { error: 'Paran yetmiyor.' };
        s.auction.high = amt;
        s.auction.bidder = pid;
        log(s, `${p.name}: ${fmt(amt)}`);
        auctionStep(s);
        return;
      }
      case 'pass': {
        if (s.phase !== 'auction' || actor(s) !== pid) return { error: 'Sıra sende değil.' };
        s.auction.out.push(pid);
        log(s, `${p.name} pas geçti.`);
        auctionStep(s);
        return;
      }
      case 'payDebt': {
        if (s.phase !== 'debt' || s.debt.pid !== pid) return { error: 'Borcun yok.' };
        const d = s.debt;
        if (p.money < d.amount) return { error: `Hâlâ ${fmt(d.amount - p.money)} eksik.` };
        pay(s, p, d.amount, d.to);
        log(s, `✅ ${p.name} borcunu ödedi.`);
        s.debt = null;
        if (d.then && d.then.kind === 'move') {
          moveBy(s, p, d.then.n);
          land(s, p);
        } else finishMove(s);
        return;
      }
      case 'bankrupt': {
        if (s.phase !== 'debt' || s.debt.pid !== pid) return { error: 'Şu an iflas edemezsin.' };
        goBankrupt(s, p);
        return;
      }
      case 'endTurn': {
        if (!isTurn || s.phase !== 'done') return { error: 'Sırayı şu an bitiremezsin.' };
        nextTurn(s);
        return;
      }
      case 'quit': {
        // oyundan çık (iflas gibi, mülkler bankaya)
        if (p.bankrupt) return { error: 'Zaten oyundan çıktın.' };
        // başka biri borçluyken çekilirse o borç silinmesin (alacaklı çekildiyse borç bankaya)
        const bekleyen = s.debt && s.debt.pid !== pid ? s.debt : null;
        s.debt = { pid, amount: 0, to: null };
        goBankrupt(s, p);
        if (bekleyen && s.phase !== 'over') {
          if (bekleyen.to === pid) bekleyen.to = null;
          s.debt = bekleyen;
          s.phase = 'debt';
        }
        return;
      }
      case 'checkTime': {
        checkOver(s);
        return;
      }
    }
    return { error: 'Bilinmeyen hamle.' };
  }

  root.Engine = {
    newGame, act, actor, canManage, rentOf, netWorth, ownsGroup, groupSquares, housesUsed,
    buildCheck, sellCheck, mortgageCheck, unmortgageCost, tradeCheck, isOwnable, fmt,
  };
})(typeof window !== 'undefined' ? window : globalThis);
