const { Game, judge } = require('./game');
const assert = require('assert');
const ids = (a) => a.map((s, i) => ({ id: 'p' + i, shape: s }));
// basic
assert.deepStrictEqual(judge(ids(['rock', 'scissors', 'scissors'])).winners, ['p0']);
assert.strictEqual(judge(ids(['rock', 'rock'])).kind, 'draw');
assert.strictEqual(judge(ids(['rock', 'paper', 'scissors']), { underdog: false }).kind, 'draw');
assert.strictEqual(judge(ids(['rock', 'paper', 'scissors']), { underdog: true }).reason, 'even');
let r = judge(ids(['rock', 'rock', 'paper', 'paper', 'scissors']), { underdog: true });
assert.strictEqual(r.win, 'scissors'); assert.strictEqual(r.reason, 'underdog');
r = judge(ids(['rock', 'scissors']), { mirror: true }); assert.strictEqual(r.win, 'scissors');
r = judge(ids(['rock', 'rock', 'paper', 'scissors']), { underdog: true, mirror: true }); assert.strictEqual(r.win, 'rock');
// full elimination game
let t = 0;
const g = new Game('T', t);
const ps = ['A', 'B', 'C', 'D', 'E'].map((n) => g.addPlayer(n, t));
g.updateSettings(ps[0], { callShot: true, mirror: true });
g.start(ps[0], t);
let guard = 0;
while (g.phase !== 'ended' && guard++ < 500) {
  if (g.phase === 'call') g.alive().forEach((p) => g.callShape(p, ['rock', 'paper', 'scissors'][Math.floor(Math.random() * 3)], t));
  else if (g.phase === 'throw') g.alive().forEach((p) => Math.random() < .8 && g.phase==='throw' && g.throwShape(p, p.call && Math.random() < .5 ? p.call : ['rock', 'paper', 'scissors'][Math.floor(Math.random() * 3)], t));
  t += 1000; g.tick(t);
}
console.log('elim ended after round', g.round, 'winner', g.winners.map((id) => g.byId(id).name));
assert.strictEqual(g.winners.length, 1);
// points game
g.updateSettings(ps[0], { mode: 'points', rounds: 5, callShot: false });
g.start(ps[0], t);
while (g.phase !== 'ended') { if (g.phase === 'throw') g.players.forEach((p) => g.phase==='throw' && g.throwShape(p, ['rock', 'paper', 'scissors'][Math.floor(Math.random() * 3)], t)); t += 1000; g.tick(t); }
console.log('points', g.players.map((p) => p.name + ':' + p.score).join(' '), 'win', g.winners);
const st = g.stateFor(ps[1], t); assert.ok(st.players.length === 5);
console.log(g.chat.slice(-8).map((m) => m.text).join('\n'));
console.log('OK');
// ---- wild shapes + power-ups ----
{
  const { SETS, judge: J } = require('./game');
  const L = SETS.lizard;
  let r = J(ids(['rock', 'lizard', 'lizard']), { set: L }); assert.strictEqual(r.win, 'rock');
  r = J(ids(['rock', 'paper', 'spock']), { set: L, underdog: false }); assert.strictEqual(r.win, 'paper');   // paper beats rock and spock
  r = J(ids(['rock', 'scissors', 'spock']), { set: L, underdog: false }); assert.strictEqual(r.win, 'spock');
  r = J(ids(['rock', 'scissors', 'spock']), { set: L, mirror: true }); assert.strictEqual(r.win, 'scissors'); // beaten by both others
  for (const k of Object.keys(SETS)) {   // every set: each pair of shapes has exactly one winner
    const ks = SETS[k].shapes.map((x) => x.k);
    for (const a of ks) for (const b of ks) if (a !== b) assert.ok(!!SETS[k].beats[a]?.[b] !== !!SETS[k].beats[b]?.[a], `${k} ${a}/${b}`);
  }
  let t = 0;
  const g = new Game('W', t);
  const ps = ['A', 'B', 'C', 'D'].map((n) => g.addPlayer(n, t));
  g.updateSettings(ps[0], { shapes: 'wild', powers: true, lives: 2 });
  g.start(ps[0], t);
  const sets = new Set(); let used = 0, guard = 0;
  while (g.phase !== 'ended' && guard++ < 800) {
    sets.add(g.setKey);
    if (g.phase === 'throw') for (const p of g.alive()) {
      if (g.phase !== 'throw') break;
      if (p.powers.length && Math.random() < .5) try { g.usePower(p, p.powers[0], t); used++; } catch (e) { if (!/locked in|One power/.test(e.message)) throw e; }
      if (g.phase === 'throw') g.throwShape(p, g.set.shapes[Math.floor(Math.random() * g.set.shapes.length)].k, t);
    }
    t += 1000; g.tick(t);
  }
  assert.strictEqual(g.phase, 'ended');
  assert.ok(!sets.has('classic') || sets.size > 1);
  console.log('wild game: rounds', g.round, 'sets', [...sets].join(','), 'powers used', used, 'private', g.private.length);
  console.log(g.chat.filter((m) => /swapped|flipped|doubled|shielded|Heart/.test(m.text)).slice(0, 4).map((m) => m.text).join('\n'));
}
console.log('ALL OK');
