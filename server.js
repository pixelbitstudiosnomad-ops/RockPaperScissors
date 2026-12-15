/**
 * Shoot! — group Rock Paper Scissors server.
 * Express serves the page, Socket.IO runs the rooms, and the same socket relays
 * WebRTC signals so players can talk in a peer-to-peer voice mesh.
 *
 *   npm install
 *   npm start            -> http://localhost:3000
 *
 * Env: PORT (default 3000), TURN_URL / TURN_USER / TURN_PASS (optional TURN server for
 * players behind strict NATs; STUN alone works for most home and mobile networks).
 */
'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { Game, GameError } = require('./game');

const PORT = Number(process.env.PORT) || 3000;
const ROOM_IDLE_MS = 30 * 60 * 1000;   // empty rooms are deleted after this

const app = express();
app.get('/game.js', (req, res) => res.sendFile(path.join(__dirname, 'game.js')));
app.get('/ice', (req, res) => {
  const ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (process.env.TURN_URL) ice.push({ urls: process.env.TURN_URL, username: process.env.TURN_USER, credential: process.env.TURN_PASS });
  res.json(ice);
});
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 64 * 1024 });

/** gameId -> { game, sockets: Map<playerId, socket>, lastSent: Map<playerId, string>, emptySince } */
const rooms = new Map();

/** Secret words are stored only as a salted scrypt hash, one per player per room. */
const hashWord = (gameId, word) => crypto.scryptSync(String(word).trim().toLowerCase(), 'shoot:' + gameId, 32).toString('hex');
const sameHash = (a, b) => a && b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
function checkWord(word) {
  word = String(word || '').trim();
  if (word.length < 3) throw new GameError('Pick a secret word of at least 3 letters. You need it to get back in.');
  if (word.length > 30) throw new GameError('Keep the secret word under 30 letters.');
  return word;
}

function newCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s;
  do { s = Array.from({ length: 5 }, () => c[Math.floor(Math.random() * c.length)]).join(''); } while (rooms.has(s));
  return s;
}

/** Send each player their own view, the new chat lines, and one-off events. */
function flush(room, force = false) {
  const g = room.game;
  const now = Date.now();
  const msgs = g.outbox.splice(0);
  const events = g.events.splice(0);
  for (const m of g.private.splice(0)) { const sock = room.sockets.get(m.to); if (sock) sock.emit(m.ev, m.data); }
  for (const [pid, sock] of room.sockets) {
    const p = g.byId(pid);
    if (!p) continue;
    for (const m of msgs) sock.emit('chat', m);
    for (const e of events) sock.emit('moment', e);
    const st = g.stateFor(p, now);
    const key = JSON.stringify({ ...st, serverNow: 0 });
    if (force || key !== room.lastSent.get(pid)) { room.lastSent.set(pid, key); sock.emit('state', st); }
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    room.game.tick(now);
    flush(room);
    if (room.sockets.size === 0) {
      if (!room.emptySince) room.emptySince = now;
      else if (now - room.emptySince > ROOM_IDLE_MS) rooms.delete(code);
    } else room.emptySince = 0;
  }
}, 200);

io.on('connection', (socket) => {
  let room = null;
  let me = null;

  const attach = (r, p) => {
    if (room && me) detach();
    room = r; me = p;
    const old = r.sockets.get(p.id);
    if (old && old !== socket) { old.emit('kicked', { reason: 'You opened this game in another tab.' }); old.disconnect(true); }
    r.sockets.set(p.id, socket);
    r.lastSent.delete(p.id);
    socket.join(r.game.id);
    r.game.setConnected(p, true);
    socket.emit('chat:sync', r.game.chat);
    flush(r, true);
  };
  const detach = () => {
    if (!room || !me) return;
    if (room.sockets.get(me.id) === socket) {
      room.sockets.delete(me.id);
      if (room.game.byId(me.id)) room.game.setConnected(me, false);
      io.to(room.game.id).emit('rtc:bye', { from: me.id });
      flush(room);
    }
    socket.leave(room.game.id);
    room = null; me = null;
  };

  /** Wrap a handler: errors go back to the caller as { error }. */
  const on = (ev, fn) => socket.on(ev, (data, ack) => {
    if (typeof ack !== 'function') ack = () => {};
    try {
      const out = fn(data || {});
      ack(out || { ok: true });
      if (room) flush(room);
    } catch (e) {
      if (!(e instanceof GameError)) console.error(ev, e);
      ack({ error: e instanceof GameError ? e.message : 'Something went wrong.' });
    }
  });
  const need = () => { if (!room || !me || !room.game.byId(me.id)) throw new GameError('You are not in a game.'); return room.game; };

  let badTries = 0;
  on('create', (d) => {
    const word = checkWord(d.word);
    const code = newCode();
    const r = { game: new Game(code), sockets: new Map(), lastSent: new Map(), emptySince: 0 };
    rooms.set(code, r);
    const p = r.game.addPlayer(d.name);
    p.wordHash = hashWord(code, word);
    if (Number.isInteger(d.avatar)) try { r.game.setAvatar(p, d.avatar); } catch {}
    attach(r, p);
    return { gameId: code, token: p.token, playerId: p.id };
  });

  on('join', (d) => {
    const r = rooms.get(String(d.gameId || '').toUpperCase().trim());
    if (!r) throw new GameError('No room with that code. Check it and try again.');
    const word = checkWord(d.word);
    const old = r.game.byName(d.name);
    if (old) {
      // Same name already in the room: the right secret word gives that seat back (lives, score, power-ups and all).
      if (badTries >= 8) throw new GameError('Too many wrong tries. Wait a minute and try again.');
      if (!sameHash(old.wordHash, hashWord(r.game.id, word))) {
        badTries++;
        setTimeout(() => { badTries = Math.max(0, badTries - 1); }, 60000);
        throw new GameError(`"${old.name}" is already in this room. If that's you, type the same secret word you used before.`);
      }
      attach(r, old);
      return { gameId: r.game.id, token: old.token, playerId: old.id, rejoined: true };
    }
    const p = r.game.addPlayer(d.name);
    p.wordHash = hashWord(r.game.id, word);
    if (Number.isInteger(d.avatar)) try { r.game.setAvatar(p, d.avatar); } catch {}
    attach(r, p);
    return { gameId: r.game.id, token: p.token, playerId: p.id };
  });

  on('resume', (d) => {
    const r = rooms.get(String(d.gameId || '').toUpperCase());
    const p = r && r.game.byToken(d.token);
    if (!p) throw new GameError('That game has ended or you were removed.');
    attach(r, p);
    return { gameId: r.game.id, token: p.token, playerId: p.id };
  });

  on('leave', () => { const g = need(); const id = me.id; const r = room; detach(); g.removePlayer(id, Date.now(), 'left'); flush(r); });
  on('away', () => { need(); const r = room; detach(); flush(r); });   // step out but keep the seat
  on('settings', (d) => need().updateSettings(me, d));
  on('kick', (d) => {
    const g = need();
    const sock = room.sockets.get(d.playerId);
    g.kick(me, d.playerId, Date.now());
    if (sock) { room.sockets.delete(d.playerId); sock.emit('kicked', { reason: 'The host removed you from the room.' }); sock.leave(g.id); }
  });
  on('start', () => need().start(me, Date.now()));
  on('call', (d) => need().callShape(me, d.shape, Date.now()));
  on('throw', (d) => need().throwShape(me, d.shape, Date.now()));
  on('power', (d) => need().usePower(me, String(d.kind || ''), Date.now()));
  on('host', (d) => need().hostAction(me, d.action, Date.now()));
  on('chat', (d) => need().say(me, d.text, Date.now()));
  on('avatar', (d) => need().setAvatar(me, d.avatar));
  on('react', (d) => {
    const g = need();
    const e = String(d.emoji || '');
    if (!['😂', '🔥', '😱', '👏', '😭', '🤡', '💀', '❤️'].includes(e)) throw new GameError('Unknown reaction.');
    const now = Date.now();
    if (now - (me.lastReactAt || 0) < 250) return;
    me.lastReactAt = now;
    io.to(g.id).emit('react', { from: me.id, emoji: e });
  });

  /* ---- voice: presence + WebRTC signalling relay (audio itself is peer-to-peer) ---- */
  on('voice', (d) => need().setVoice(me, !!d.on));
  socket.on('rtc', (d) => {
    if (!room || !me || !d || typeof d.to !== 'string') return;
    const target = room.sockets.get(d.to);
    if (target) target.emit('rtc', { from: me.id, sdp: d.sdp, ice: d.ice });
  });

  socket.on('disconnect', () => detach());
});

server.listen(PORT, () => console.log(`Shoot! running on http://localhost:${PORT}`));
