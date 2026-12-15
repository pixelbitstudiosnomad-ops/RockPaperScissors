/* ===== Preview mode: the real engine (game.js) running in the page, with bot players ===== */
(function () {
  'use strict';
  const { Game, GameError } = window.RPS;
  const BOTS = [['Priya', 5], ['Rahul', 1], ['Sneha', 2], ['Vikram', 7], ['Meera', 4]];
  const rand = (a) => a[Math.floor(Math.random() * a.length)];
  const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
  const LINES = {
    lobby: ['Hi all 👋', 'Ready when you are!', 'Rock never fails. Trust me.', 'Let\'s gooo'],
    call: ['Calling it now 📣', 'You all know what I\'m throwing 😏', 'Honest call this time. Probably.', 'Same as last round, obviously'],
    win: ['EASY 😎', 'Read you like a book', 'Too predictable!', 'Called it 🔮'],
    lose: ['Noooo', 'Rigged 😤', 'Okay okay, next one', 'Why did I do that'],
    out: ['I\'ll be cheering from here 🍿', 'Avenge me!', 'GG'],
  };
  const REACTS = ['😂', '🔥', '😱', '👏', '😭', '🤡', '💀'];

  let game = null, me = null, client = null, lastKey = '';
  const listeners = {};
  const fire = (ev, d) => setTimeout(() => (listeners[ev] || []).forEach((cb) => cb(clone(d))), 0);

  function flush() {
    if (!game) return;
    const now = Date.now();
    for (const m of game.outbox.splice(0)) fire('chat', m);
    for (const e of game.events.splice(0)) { fire('moment', e); botsOn(e); }
    for (const m of game.private.splice(0)) if (m.to === me.id) fire(m.ev, m.data);
    const st = game.stateFor(me, now);
    const key = JSON.stringify({ ...st, serverNow: 0 });
    if (key !== lastKey) { lastKey = key; fire('state', st); }
  }
  setInterval(() => { if (game) { game.tick(Date.now()); flush(); } }, 200);

  const keys = () => game.set.shapes.map((x) => x.k);
  const bots = () => game.players.filter((p) => p.bot);
  const later = (ms, fn) => setTimeout(() => { if (!game) return; try { fn(); } catch (e) { if (!(e instanceof GameError)) console.warn(e); } flush(); }, ms);
  function botSay(b, pool) { try { b.lastChatAt = 0; game.say(b, rand(LINES[pool]), Date.now()); } catch {} }

  /* Each bot has a habit: some love rock, some copy the last winner, some keep their calls honest. */
  function botsOn(e) {
    if (e.type === 'round') {
      const ph = game.phase;
      for (const b of bots()) {
        if (!b.alive) continue;
        if (ph === 'call') later(800 + Math.random() * 4500, () => { if (game.phase === 'call' && b.alive) { game.callShape(b, rand(keys()), Date.now()); if (Math.random() < .2) botSay(b, 'call'); } });
        else scheduleThrow(b);
      }
    }
    if (e.type === 'reveal') {
      const L = game.last;
      for (const b of bots()) {
        if (Math.random() < .35) later(600 + Math.random() * 2500, () => fire('react', { from: b.id, emoji: rand(REACTS) }));
        if (L.kind === 'win' && Math.random() < .25) later(1200 + Math.random() * 2500, () => botSay(b, L.out.includes(b.id) ? 'out' : L.winners.includes(b.id) ? 'win' : L.losers.includes(b.id) ? 'lose' : 'win'));
      }
    }
  }
  // When "call your shot" is on, throwing opens after the calls; bots watch for it.
  setInterval(() => {
    if (!game || game.phase !== 'throw') return;
    for (const b of bots()) if (b.alive && !b.pick && !b.planned) { b.planned = true; scheduleThrow(b); }
  }, 300);
  function scheduleThrow(b) {
    b.planned = true;
    const ms = 900 + Math.random() * Math.min(7000, game.settings.throwSec * 700);
    later(ms, () => {
      if (game.phase !== 'throw' || !b.alive) return;
      const ks = keys();
      let s = rand(ks);
      if (b.habit === 'rock' && ks.includes('rock') && Math.random() < .5) s = 'rock';
      if (b.habit === 'honest' && b.call && Math.random() < .7) s = b.call;
      if (b.habit === 'copy' && game.last && ks.includes(game.last.win)) s = game.last.win;
      if (b.powers.length && Math.random() < .45 && game.phase === 'throw') { try { game.usePower(b, rand(b.powers), Date.now()); } catch {} }
      game.throwShape(b, s, Date.now());
      b.planned = false;
    });
  }
  setInterval(() => { if (game && game.phase !== 'throw') for (const b of bots()) b.planned = false; }, 500);

  function addBots(n) {
    BOTS.slice(0, n).forEach(([name, av], i) => later(400 + i * 500, () => {
      if (game.phase !== 'lobby' || game.byName(name)) return;
      const b = game.addPlayer(name, Date.now());
      b.bot = true; b.avatar = av; b.habit = ['rock', 'honest', 'copy', 'wild', 'honest'][i];
      if (Math.random() < .5) later(900 + Math.random() * 2000, () => botSay(b, 'lobby'));
    }));
  }

  const handlers = {
    create(d) {
      game = new Game('DEMO7', Date.now());
      me = game.addPlayer(d.name || 'You', Date.now());
      if (Number.isInteger(d.avatar)) game.setAvatar(me, d.avatar);
      game.tick = ((t) => function (now) { const r = t.call(this, now); if (this.hostId !== me.id) this.hostId = me.id; return r; })(game.tick);
      game.updateSettings(me, { powers: true });
      fire('chat:sync', game.chat);
      addBots(5);
      return { gameId: game.id, token: me.token, playerId: me.id };
    },
    join() { throw new GameError('This preview runs on your device only. Tap "New room" and bots will join you.'); },
    resume() { throw new GameError(''); },
    leave() { game = null; me = null; lastKey = ''; },
    kick(d) { game.kick(me, d.playerId, Date.now()); },
    settings(d) { game.updateSettings(me, d); },
    start() { game.start(me, Date.now()); },
    call(d) { game.callShape(me, d.shape, Date.now()); },
    throw(d) { game.throwShape(me, d.shape, Date.now()); },
    host(d) { game.hostAction(me, d.action, Date.now()); },
    chat(d) { game.say(me, d.text, Date.now()); },
    avatar(d) { game.setAvatar(me, d.avatar); },
    react(d) { fire('react', { from: me.id, emoji: d.emoji }); },
    power(d) { game.usePower(me, String(d.kind || ''), Date.now()); },
    away() {},
    voice() {},
  };

  window.makeSocket = function () {
    client = {
      on(ev, cb) { (listeners[ev] = listeners[ev] || []).push(cb); },
      emit(ev, d, ack) {
        if (ev === 'rtc') return;
        let out;
        try { out = handlers[ev] ? handlers[ev](d || {}) || { ok: true } : { ok: true }; }
        catch (e) { out = { error: e instanceof GameError ? e.message : 'Something went wrong.' }; if (!(e instanceof GameError)) console.error(e); }
        setTimeout(() => { if (ack) ack(out); flush(); }, 30);
      },
    };
    try { localStorage.removeItem('shoot.session'); } catch {}
    setTimeout(() => fire('connect'), 0);
    return client;
  };
})();
