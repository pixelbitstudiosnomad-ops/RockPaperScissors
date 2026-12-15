/**
 * Shoot! — group Rock Paper Scissors engine.
 * Pure game state + rules, no networking. Runs in Node (server.js) and in the
 * browser (the bot preview). Hidden information (who threw what, who called what,
 * who armed which power-up) is filtered in stateFor(), so a client only ever sees
 * what it is allowed to.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RPS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- shape sets ----------
   * beats[a][b] = verb: shape a beats shape b ("Fire burns Plant").
   * 'classic' is the normal game; Wild shapes deals one of the others each round. */
  const SETS = {
    classic: {
      name: 'Rock Paper Scissors',
      shapes: [{ k: 'rock', n: 'Rock', e: '✊' }, { k: 'paper', n: 'Paper', e: '✋' }, { k: 'scissors', n: 'Scissors', e: '✌️' }],
      beats: { rock: { scissors: 'crushes' }, paper: { rock: 'covers' }, scissors: { paper: 'cuts' } },
    },
    elements: {
      name: 'Elements',
      shapes: [{ k: 'fire', n: 'Fire', e: '🔥' }, { k: 'water', n: 'Water', e: '💧' }, { k: 'plant', n: 'Plant', e: '🌱' }],
      beats: { fire: { plant: 'burns' }, water: { fire: 'puts out' }, plant: { water: 'drinks up' } },
    },
    jungle: {
      name: 'Jungle',
      shapes: [{ k: 'elephant', n: 'Elephant', e: '🐘' }, { k: 'human', n: 'Human', e: '🧍' }, { k: 'ant', n: 'Ant', e: '🐜' }],
      beats: { elephant: { human: 'tramples' }, human: { ant: 'squashes' }, ant: { elephant: 'crawls up the trunk of' } },
    },
    fox: {
      name: 'Fox hunt',
      shapes: [{ k: 'fox', n: 'Fox', e: '🦊' }, { k: 'hunter', n: 'Hunter', e: '🏹' }, { k: 'chief', n: 'Chief', e: '👑' }],
      beats: { fox: { chief: 'tricks' }, chief: { hunter: 'bosses around' }, hunter: { fox: 'catches' } },
    },
    ocean: {
      name: 'Ocean',
      shapes: [{ k: 'shark', n: 'Shark', e: '🦈' }, { k: 'fish', n: 'Fish', e: '🐟' }, { k: 'net', n: 'Net', e: '🕸️' }],
      beats: { shark: { fish: 'eats' }, fish: { net: 'slips through' }, net: { shark: 'traps' } },
    },
    lizard: {
      name: 'Rock Paper Scissors Lizard Spock',
      shapes: [{ k: 'rock', n: 'Rock', e: '✊' }, { k: 'paper', n: 'Paper', e: '✋' }, { k: 'scissors', n: 'Scissors', e: '✌️' }, { k: 'lizard', n: 'Lizard', e: '🦎' }, { k: 'spock', n: 'Spock', e: '🖖' }],
      beats: {
        rock: { scissors: 'crushes', lizard: 'crushes' }, paper: { rock: 'covers', spock: 'disproves' },
        scissors: { paper: 'cuts', lizard: 'snips' }, lizard: { spock: 'poisons', paper: 'eats' }, spock: { scissors: 'smashes', rock: 'vaporizes' },
      },
    },
    space: {
      name: 'Space race',
      shapes: [{ k: 'alien', n: 'Alien', e: '👽' }, { k: 'robot', n: 'Robot', e: '🤖' }, { k: 'astronaut', n: 'Astronaut', e: '🧑‍🚀' }, { k: 'comet', n: 'Comet', e: '☄️' }, { k: 'hole', n: 'Black hole', e: '🕳️' }],
      beats: {
        alien: { robot: 'hacks', astronaut: 'abducts' }, robot: { astronaut: 'outworks', comet: 'blasts' },
        astronaut: { comet: 'dodges', hole: 'escapes' }, comet: { hole: 'zooms past', alien: 'smashes' }, hole: { alien: 'swallows', robot: 'crushes' },
      },
    },
  };
  const WILD_SETS = Object.keys(SETS).filter((k) => k !== 'classic');
  const SHAPES = SETS.classic.shapes.map((s) => s.k);   // kept for old callers
  const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  const EMO = { rock: '✊', paper: '✋', scissors: '✌️' };

  /* ---------- power-ups ---------- */
  const POWERS = {
    shield: { n: 'Shield', e: '🛡️', d: 'Arm it. If you lose this round, nothing happens to you (points: you still score 1).', arm: true },
    double: { n: 'Double', e: '⚡', d: 'Arm it. If you win, the players you beat lose 2 lives (points: you score double).', arm: true },
    swap: { n: 'Swap', e: '🔀', d: 'Arm it. At the reveal your hand swaps with a random player\'s hand.', arm: true },
    flip: { n: 'Flip', e: '🙃', d: 'Arm it in secret. This round\'s rules flip: losing shapes win.', arm: true },
    peek: { n: 'Peek', e: '👁️', d: 'Use while throwing. See what one random player has locked in.', arm: false },
    heart: { n: 'Heart', e: '💖', d: 'Use any time in a round. Get 1 life back (points: +2).', arm: false },
  };
  const POWER_KEYS = Object.keys(POWERS);
  const POWER_HAND = 3;

  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 12;
  const CALL_MS = 9000;          // "Call your shot" window
  const SHOOT_MS = 2600;         // the "Rock… Paper… Scissors… Shoot!" beat after everyone locks in
  const REVEAL_MS = 7000;        // how long a result stays up before the next round
  const HOST_GRACE_MS = 20000;   // host offline this long -> host passes on
  const LOBBY_DROP_MS = 600000;  // offline this long in the lobby -> removed (they can still rejoin with name + secret word until then)
  const CHAT_KEEP = 120;
  const AVATARS = 12;

  const DEFAULTS = Object.freeze({
    mode: 'elim',      // 'elim' = last hand standing, 'points' = most points after N rounds
    rounds: 7,         // points mode only
    lives: 3,          // elim mode: lose a round, lose a life; out at zero
    throwSec: 10,
    shapes: 'classic', // 'classic' or 'wild' (a new random shape set every round)
    underdog: true,    // all shapes out and nobody beats everyone -> the rarest shape wins
    callShot: false,   // announce a shape before throwing; win with it for a bonus
    mirror: false,     // every 3rd round the losing shape wins
    powers: false,     // twisted power-ups
  });

  class GameError extends Error {}
  const fail = (m) => { throw new GameError(m); };
  const pick1 = (a) => a[Math.floor(Math.random() * a.length)];
  const rid = (n = 8) => {
    const c = 'abcdefghijkmnpqrstuvwxyz23456789';
    let s = '';
    for (let i = 0; i < n; i++) s += c[Math.floor(Math.random() * c.length)];
    return s;
  };

  /**
   * Decide a round for any shape set.
   * A shape wins if it beats every other shape that came out (with mirror: if every other shape beats it).
   * If no shape does that: with the underdog rule the rarest shape wins (mirror: the most common), else draw.
   * picks: [{ id, shape }]. Returns { kind: 'draw'|'win', reason, win?, winners?, losers?, count }.
   */
  function judge(picks, opts = {}) {
    const set = opts.set || SETS.classic;
    const count = {};
    for (const s of set.shapes) count[s.k] = 0;
    for (const x of picks) count[x.shape]++;
    const present = set.shapes.map((s) => s.k).filter((k) => count[k] > 0);
    if (present.length < 2) return { kind: 'draw', reason: 'same', count };
    const beats = (a, b) => !!(set.beats[a] && set.beats[a][b]);
    const top = opts.mirror
      ? present.filter((a) => present.every((b) => b === a || beats(b, a)))
      : present.filter((a) => present.every((b) => b === a || beats(a, b)));
    let win, reason;
    if (top.length === 1) { win = top[0]; reason = opts.mirror ? 'mirror' : 'beats'; }
    else {
      if (!opts.underdog) return { kind: 'draw', reason: 'circle', count };
      const vals = present.map((s) => count[s]);
      const target = opts.mirror ? Math.max(...vals) : Math.min(...vals);
      const cand = present.filter((s) => count[s] === target);
      if (cand.length !== 1) return { kind: 'draw', reason: 'even', count };
      win = cand[0];
      reason = opts.mirror ? 'crowd' : 'underdog';
    }
    return {
      kind: 'win', reason, win, count,
      winners: picks.filter((x) => x.shape === win).map((x) => x.id),
      losers: picks.filter((x) => x.shape !== win).map((x) => x.id),
    };
  }

  class Game {
    constructor(id, now = Date.now()) {
      this.id = id;
      this.createdAt = now;
      this.players = [];
      this.phase = 'lobby';
      this.round = 0;
      this.mirror = false;
      this.setKey = 'classic';
      this.deadline = 0;
      this.hostId = null;
      this.hostAwaySince = 0;
      this.settings = { ...DEFAULTS };
      this.last = null;
      this.history = [];
      this.winners = [];
      this.chat = [];
      this.outbox = [];    // new chat lines for the server to broadcast
      this.events = [];    // one-off moments for everyone (round start, reveal, end)
      this.private = [];   // one-off messages for one player: { to, ev, data }
      this.seq = 0;
    }

    get set() { return SETS[this.setKey]; }
    shapeName(k, set = this.set) { const s = set.shapes.find((x) => x.k === k); return s ? s.n : k; }
    shapeEmo(k, set = this.set) { const s = set.shapes.find((x) => x.k === k); return s ? s.e : ''; }

    /* ---------- players ---------- */
    byId(id) { return this.players.find((p) => p.id === id); }
    byToken(t) { return this.players.find((p) => p.token === t); }
    byName(n) { n = String(n || '').replace(/\s+/g, ' ').trim().slice(0, 16).toLowerCase(); return this.players.find((p) => p.name.toLowerCase() === n); }
    alive() { return this.players.filter((p) => p.alive); }
    host() { return this.byId(this.hostId); }

    addPlayer(name, now = Date.now()) {
      name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 16);
      if (!name) fail('Pick a name first.');
      if (this.byName(name)) fail('That name is taken in this room.');
      if (this.players.length >= MAX_PLAYERS) fail(`This room is full (${MAX_PLAYERS} players).`);
      const used = new Set(this.players.map((p) => p.avatar));
      let avatar = 0;
      while (used.has(avatar) && avatar < AVATARS - 1) avatar++;
      const p = {
        id: rid(6), token: rid(24), name, avatar,
        connected: true, offlineSince: 0, voiceOn: false,
        alive: this.phase === 'lobby', spectator: this.phase !== 'lobby',
        score: 0, shield: 0, lives: 0, pick: null, auto: false, call: null,
        powers: [], armed: null, powerRound: 0, lastChatAt: 0, joinedAt: now,
      };
      this.players.push(p);
      if (!this.hostId) this.hostId = p.id;
      this.sys(`👋 ${name} joined${p.spectator ? ' (watching until the next game)' : ''}.`, now);
      this.seq++;
      return p;
    }

    removePlayer(id, now = Date.now(), why = 'left') {
      const p = this.byId(id);
      if (!p) return;
      this.players = this.players.filter((q) => q !== p);
      this.sys(`🚪 ${p.name} ${why}.`, now);
      if (this.hostId === id) this.passHost(now);
      if (this.phase !== 'lobby' && this.phase !== 'ended') {
        if (this.settings.mode === 'elim' && this.alive().length <= 1 && this.phase !== 'reveal') this.finish(now);
        else this.maybeAdvance(now);
      }
      this.seq++;
    }

    setConnected(p, on, now = Date.now()) {
      if (p.connected === on) return;
      p.connected = on;
      p.offlineSince = on ? 0 : now;
      if (!on) p.voiceOn = false;
      if (on && this.hostId === p.id) this.hostAwaySince = 0;
      if (on && p.offlineSince === 0 && p.wasAwayAt && now - p.wasAwayAt > 5000) this.sys(`🔌 ${p.name} is back.`, now);
      if (!on) p.wasAwayAt = now;
      if (!on) this.maybeAdvance(now);
      this.seq++;
    }

    setAvatar(p, i) {
      i = Number(i);
      if (!Number.isInteger(i) || i < 0 || i >= AVATARS) fail('Unknown look.');
      p.avatar = i;
      this.seq++;
    }

    setVoice(p, on) { p.voiceOn = !!on; this.seq++; }

    passHost(now) {
      const next = this.players.find((q) => q.connected && q.id !== this.hostId) || this.players[0];
      this.hostId = next ? next.id : null;
      this.hostAwaySince = 0;
      if (next) this.sys(`⭐ ${next.name} is now the host.`, now);
    }

    requireHost(p) { if (p.id !== this.hostId) fail('Only the host can do that.'); }

    /* ---------- lobby ---------- */
    updateSettings(p, s) {
      this.requireHost(p);
      if (this.phase !== 'lobby' && this.phase !== 'ended') fail('Settings can change between games only.');
      const t = this.settings;
      if (s.mode === 'elim' || s.mode === 'points') t.mode = s.mode;
      if (s.shapes === 'classic' || s.shapes === 'wild') t.shapes = s.shapes;
      if ([5, 7, 10, 15].includes(Number(s.rounds))) t.rounds = Number(s.rounds);
      if ([1, 2, 3, 5].includes(Number(s.lives))) t.lives = Number(s.lives);
      if ([5, 8, 10, 15].includes(Number(s.throwSec))) t.throwSec = Number(s.throwSec);
      for (const k of ['underdog', 'callShot', 'mirror', 'powers']) if (typeof s[k] === 'boolean') t[k] = s[k];
      this.seq++;
    }

    kick(p, id, now) {
      this.requireHost(p);
      if (id === p.id) fail("You can't kick yourself.");
      const q = this.byId(id);
      if (!q) fail('No such player.');
      this.removePlayer(id, now, 'was removed by the host');
    }

    start(p, now = Date.now()) {
      this.requireHost(p);
      if (this.phase !== 'lobby' && this.phase !== 'ended') fail('A game is already running.');
      const ready = this.players.filter((q) => q.connected);
      if (ready.length < MIN_PLAYERS) fail(`Need at least ${MIN_PLAYERS} players online.`);
      this.players = this.players.filter((q) => q.connected);   // offline seats don't block a new game
      const s = this.settings;
      for (const q of this.players) {
        Object.assign(q, { alive: true, spectator: false, score: 0, shield: 0, lives: s.lives, pick: null, call: null, auto: false, armed: null, powerRound: 0, powers: [] });
        if (s.powers) q.powers = [pick1(POWER_KEYS), pick1(POWER_KEYS)];
      }
      this.round = 0;
      this.last = null;
      this.history = [];
      this.winners = [];
      const tw = [s.shapes === 'wild' && 'Wild shapes', s.powers && 'Power-ups', s.underdog && 'Underdog rule', s.callShot && 'Call your shot', s.mirror && 'Mirror rounds'].filter(Boolean);
      this.sys(`🎬 New game · ${s.mode === 'elim' ? `Last hand standing, ${s.lives} ${s.lives > 1 ? 'lives' : 'life'} each` : `${s.rounds} rounds for points`}${tw.length ? ' · ' + tw.join(', ') : ''}`, now);
      this.nextRound(now);
    }

    /* ---------- rounds ---------- */
    nextRound(now) {
      this.round++;
      this.mirror = this.settings.mirror && this.round % 3 === 0;
      if (this.settings.shapes === 'wild') {
        const choices = WILD_SETS.filter((k) => k !== this.setKey);
        this.setKey = pick1(choices);
      } else this.setKey = 'classic';
      for (const q of this.players) { q.pick = null; q.call = null; q.auto = false; q.armed = null; }
      if (this.settings.powers && this.round > 1 && this.round % 3 === 1) {
        let n = 0;
        for (const q of this.alive()) if (q.powers.length < POWER_HAND) { q.powers.push(pick1(POWER_KEYS)); n++; }
        if (n) this.sys('🎁 Fresh power-ups for everyone still in!', now);
      }
      if (this.settings.callShot) { this.phase = 'call'; this.deadline = now + CALL_MS; }
      else { this.phase = 'throw'; this.deadline = now + this.settings.throwSec * 1000; }
      this.events.push({ type: 'round', round: this.round, mirror: this.mirror, set: this.setKey });
      if (this.settings.shapes === 'wild') this.sys(`🎲 Round ${this.round} shapes: ${this.set.name} (${this.set.shapes.map((x) => x.e + ' ' + x.n).join(', ')})`, now);
      if (this.mirror) this.sys(`🪞 Round ${this.round} is a MIRROR round: the losing shape wins!`, now);
      this.seq++;
    }

    validShape(shape) { if (!this.set.shapes.some((s) => s.k === shape)) fail('That shape is not in play this round.'); }

    callShape(p, shape, now = Date.now()) {
      if (this.phase !== 'call') fail('Calls are closed.');
      if (!p.alive) fail("You're out this game. Cheer from the side!");
      this.validShape(shape);
      p.call = shape;
      this.seq++;
      this.maybeAdvance(now);
    }

    throwShape(p, shape, now = Date.now()) {
      if (this.phase !== 'throw') fail(this.phase === 'call' ? 'Call your shot first. Throwing opens next.' : 'Throws are closed.');
      if (!p.alive) fail("You're out this game. Cheer from the side!");
      this.validShape(shape);
      p.pick = shape;
      p.auto = false;
      this.seq++;
      this.maybeAdvance(now);
    }

    usePower(p, kind, now = Date.now()) {
      if (!this.settings.powers) fail('Power-ups are off in this game.');
      if (this.phase !== 'call' && this.phase !== 'throw') fail('Power-ups can be used while calling or throwing.');
      if (!p.alive) fail("You're out this game.");
      const i = p.powers.indexOf(kind);
      if (i < 0) fail("You don't have that power-up.");
      if (p.powerRound === this.round) fail('One power-up per round.');
      const P = POWERS[kind];
      if (kind === 'peek') {
        if (this.phase !== 'throw') fail('Peek works once throwing opens.');
        const seen = this.alive().filter((q) => q !== p && q.pick);
        if (!seen.length) fail('Nobody has locked in yet. Try again in a moment.');
        const t = pick1(seen);
        this.private.push({ to: p.id, ev: 'peek', data: { id: t.id, name: t.name, shape: t.pick, e: this.shapeEmo(t.pick), n: this.shapeName(t.pick) } });
      } else if (kind === 'heart') {
        if (this.settings.mode === 'elim') p.lives++;
        else p.score += 2;
        this.sys(`💖 ${p.name} used a Heart${this.settings.mode === 'elim' ? ' (+1 life)' : ' (+2 points)'}.`, now);
      } else {
        p.armed = kind;
      }
      p.powers.splice(i, 1);
      p.powerRound = this.round;
      if (P.arm) this.private.push({ to: p.id, ev: 'armed', data: { kind } });
      this.seq++;
    }

    /** End a phase early once every live, online player has acted. */
    maybeAdvance(now) {
      const live = this.alive().filter((q) => q.connected);
      if (this.phase === 'call' && live.every((q) => q.call)) this.toThrow(now);
      else if (this.phase === 'throw' && live.every((q) => q.pick)) this.toShoot(now);
    }

    toThrow(now) {
      this.phase = 'throw';
      this.deadline = now + this.settings.throwSec * 1000;
      const calls = this.alive().filter((q) => q.call).map((q) => `${q.name} ${this.shapeEmo(q.call)}`);
      if (calls.length) this.sys(`📣 Calls: ${calls.join(' · ')}`, now);
      this.seq++;
    }

    toShoot(now) {
      const keys = this.set.shapes.map((s) => s.k);
      for (const q of this.alive()) if (!q.pick) { q.pick = pick1(keys); q.auto = true; }
      this.phase = 'shoot';
      this.deadline = now + SHOOT_MS;
      this.events.push({ type: 'shoot' });
      this.seq++;
    }

    resolve(now) {
      const live = this.alive();
      const s = this.settings;
      const powers = [];
      // Swaps happen first: your hand trades places with a random other player's hand.
      for (const q of live.filter((x) => x.armed === 'swap').sort(() => Math.random() - 0.5)) {
        const others = live.filter((x) => x !== q);
        if (!others.length) continue;
        const t = pick1(others);
        [q.pick, t.pick] = [t.pick, q.pick];
        powers.push({ id: q.id, kind: 'swap', target: t.id });
      }
      // Flips: an odd number of them turns the round's rules upside down.
      const flips = live.filter((x) => x.armed === 'flip');
      for (const q of flips) powers.push({ id: q.id, kind: 'flip' });
      const mirror = this.mirror !== (flips.length % 2 === 1);

      const picks = live.map((q) => ({ id: q.id, shape: q.pick }));
      const r = judge(picks, { set: this.set, underdog: s.underdog, mirror });
      const res = {
        round: this.round, set: this.setKey, mirror, flipped: flips.length % 2 === 1, kind: r.kind, reason: r.reason, win: r.win || null, count: r.count,
        picks: live.map((q) => ({ id: q.id, shape: q.pick, auto: q.auto, call: q.call })),
        winners: r.winners || [], losers: r.losers || [], saved: [], hit: [], out: [], called: [], gained: {}, powers,
        doubled: false,
      };
      if (r.kind === 'win') {
        const elim = s.mode === 'elim';
        const doublers = r.winners.filter((id) => this.byId(id).armed === 'double');
        for (const id of doublers) powers.push({ id, kind: 'double' });
        res.doubled = doublers.length > 0;
        for (const id of r.winners) {
          const q = this.byId(id);
          const called = s.callShot && q.call === q.pick;
          if (called) res.called.push(id);
          if (elim) { if (called && q.shield < 1) q.shield = 1; }
          else {
            let g = r.losers.length * (called ? 2 : 1);
            if (q.armed === 'double') g *= 2;
            q.score += g; res.gained[id] = g;
          }
        }
        for (const id of r.losers) {
          const q = this.byId(id);
          if (q.armed === 'shield') { res.saved.push(id); powers.push({ id, kind: 'shield' }); if (!elim) { q.score += 1; res.gained[id] = 1; } continue; }
          if (!elim) continue;
          if (q.shield > 0) { q.shield--; res.saved.push(id); continue; }
          q.lives = Math.max(0, q.lives - (res.doubled ? 2 : 1));
          if (q.lives > 0) res.hit.push(id);
          else { q.alive = false; res.out.push(id); }
        }
      }
      // Armed shields and doubles that weren't needed are spent anyway; say so.
      for (const q of live) if (q.armed && !powers.some((x) => x.id === q.id)) powers.push({ id: q.id, kind: q.armed, wasted: true });
      for (const q of live) q.armed = null;
      this.last = res;
      this.history.push({ round: res.round, set: res.set, kind: res.kind, win: res.win, mirror: res.mirror, n: res.winners.length, of: picks.length });
      if (this.history.length > 40) this.history.shift();
      this.sys(this.describe(res), now);
      this.phase = 'reveal';
      this.deadline = now + REVEAL_MS;
      this.events.push({ type: 'reveal', round: res.round });
      this.seq++;
    }

    describe(res) {
      const set = SETS[res.set];
      const nm = (ids) => ids.map((id) => (this.byId(id) || { name: '?' }).name).join(', ');
      const pw = res.powers.filter((x) => !x.wasted && x.kind !== 'shield').map((x) => `${POWERS[x.kind].e} ${nm([x.id])}${x.kind === 'swap' ? ' swapped with ' + nm([x.target]) : x.kind === 'flip' ? ' flipped the round' : x.kind === 'double' ? ' doubled up' : ' shielded'}`);
      const tail = pw.length ? ' · ' + pw.join(' · ') : '';
      if (res.kind === 'draw') {
        return `🤝 Round ${res.round}: draw (${res.reason === 'same' ? 'everyone threw the same' : res.reason === 'even' ? 'evenly split' : 'nobody beats everyone'})${tail}.`;
      }
      let s = `${this.shapeEmo(res.win, set)} Round ${res.round}: ${this.shapeName(res.win, set)} wins${res.reason === 'underdog' ? ' as the underdog' : res.reason === 'crowd' ? ' with the crowd' : res.reason === 'mirror' ? ' in the mirror' : ''}! ${nm(res.winners)}`;
      if (res.hit.length) s += ` · lost ${res.doubled ? '2 lives' : 'a life'}: ${nm(res.hit)}`;
      if (res.out.length) s += ` · out: ${nm(res.out)}`;
      if (res.saved.length) s += ` · 🛡️ saved: ${nm(res.saved)}`;
      if (res.called.length) s += ` · 📣 called it: ${nm(res.called)}`;
      return s + tail;
    }

    afterReveal(now) {
      const s = this.settings;
      if (s.mode === 'elim' && this.alive().length <= 1) return this.finish(now);
      if (s.mode === 'points' && this.round >= s.rounds) return this.finish(now);
      this.nextRound(now);
    }

    finish(now) {
      if (this.settings.mode === 'elim') this.winners = this.alive().map((q) => q.id);
      else {
        const top = Math.max(0, ...this.players.filter((q) => !q.spectator).map((q) => q.score));
        this.winners = this.players.filter((q) => !q.spectator && q.score === top).map((q) => q.id);
      }
      this.phase = 'ended';
      this.deadline = 0;
      const names = this.winners.map((id) => this.byId(id).name);
      this.sys(names.length ? `🏆 ${names.join(' & ')} ${names.length > 1 ? 'share the win' : 'wins the game'}!` : '🏁 Game over.', now);
      this.events.push({ type: 'end', winners: this.winners.slice() });
      this.seq++;
    }

    hostAction(p, action, now = Date.now()) {
      this.requireHost(p);
      if (action === 'lobby') {
        this.phase = 'lobby'; this.deadline = 0; this.last = null; this.winners = []; this.setKey = 'classic';
        for (const q of this.players) Object.assign(q, { alive: true, spectator: false, pick: null, call: null, armed: null, powers: [] });
        this.sys('↩️ Back to the lobby.', now);
      } else if (action === 'skip') {
        if (!['call', 'throw', 'reveal'].includes(this.phase)) fail('Nothing to skip.');
        this.deadline = now;
        this.tick(now);
      } else fail('Unknown action.');
      this.seq++;
    }

    /** Advance timers. Returns true if anything changed. */
    tick(now = Date.now()) {
      const before = this.seq;
      const host = this.host();
      if (host && !host.connected) {
        if (!this.hostAwaySince) this.hostAwaySince = now;
        else if (now - this.hostAwaySince > HOST_GRACE_MS && this.players.some((q) => q.connected && q !== host)) { this.passHost(now); this.seq++; }
      }
      if (this.phase === 'lobby') {
        for (const q of this.players.slice()) if (!q.connected && q.offlineSince && now - q.offlineSince > LOBBY_DROP_MS) this.removePlayer(q.id, now, 'left');
      }
      if (this.deadline && now >= this.deadline) {
        if (this.phase === 'call') this.toThrow(now);
        else if (this.phase === 'throw') this.toShoot(now);
        else if (this.phase === 'shoot') this.resolve(now);
        else if (this.phase === 'reveal') this.afterReveal(now);
      }
      return this.seq !== before;
    }

    /* ---------- chat ---------- */
    sys(text, now = Date.now()) { this.pushChat({ sys: true, text, at: now }); }
    say(p, text, now = Date.now()) {
      text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
      if (!text) return;
      if (now - p.lastChatAt < 400) fail('Slow down a little.');
      p.lastChatAt = now;
      this.pushChat({ from: p.id, name: p.name, avatar: p.avatar, text, at: now });
    }
    pushChat(m) {
      m.n = (this.chat.length ? this.chat[this.chat.length - 1].n : 0) + 1;
      this.chat.push(m);
      if (this.chat.length > CHAT_KEEP) this.chat.shift();
      this.outbox.push(m);
    }

    /* ---------- what one player may see ---------- */
    stateFor(p, now = Date.now()) {
      const ph = this.phase;
      const callsOpen = ph === 'throw' || ph === 'shoot' || ph === 'reveal' || ph === 'ended';
      return {
        id: this.id, phase: ph, round: this.round, mirror: this.mirror,
        deadline: this.deadline, serverNow: now, hostId: this.hostId,
        settings: { ...this.settings },
        set: { key: this.setKey, ...this.set },
        limits: { min: MIN_PLAYERS, max: MAX_PLAYERS, avatars: AVATARS, callMs: CALL_MS },
        me: p ? { id: p.id, name: p.name, pick: p.pick, call: p.call, alive: p.alive, isHost: p.id === this.hostId, powers: p.powers.slice(), armed: p.armed, usedPower: p.powerRound === this.round } : null,
        players: this.players.map((q) => ({
          id: q.id, name: q.name, avatar: q.avatar, connected: q.connected, voice: q.voiceOn,
          alive: q.alive, spectator: q.spectator, score: q.score, shield: q.shield, lives: q.lives,
          powerCount: q.powers.length,
          locked: (ph === 'throw' || ph === 'shoot') && !!q.pick,
          called: ph === 'call' && !!q.call,
          call: callsOpen || q === p ? q.call : null,
        })),
        last: this.last, lastSet: this.last ? { key: this.last.set, ...SETS[this.last.set] } : null,
        history: this.history, winners: this.winners,
      };
    }
  }

  return { Game, GameError, judge, SETS, WILD_SETS, POWERS, SHAPES, BEATS, EMO, DEFAULTS, MIN_PLAYERS, MAX_PLAYERS, CALL_MS, SHOOT_MS, REVEAL_MS };
});
