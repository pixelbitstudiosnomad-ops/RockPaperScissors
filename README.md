# Shoot! — group rock paper scissors

Rock paper scissors for 2–12 players online, in rounds, with voice chat. Built the same way as our Mafia game: a small Node server holds the game, browsers talk to it over Socket.IO, and voice runs peer to peer over WebRTC (the server only relays the connection set-up).

## Run it

```
npm install
npm start          # http://localhost:3000
npm test           # rules + full-game checks
```

Share the room code, or the invite link (`/?room=CODE`). For friends outside your network, put it on any Node host (Render, Railway, Fly, a VPS) behind HTTPS — browsers only allow the microphone on HTTPS or localhost.

Optional TURN server for players on strict networks: set `TURN_URL`, `TURN_USER`, `TURN_PASS`.

## Getting back in

Everyone picks a name and a **secret word** when they join. If someone hits back, closes the tab, loses signal or switches phones, they join the same room code with the same name and secret word and get their seat back: lives, score, shield and power-ups intact. The same browser also reconnects by itself on reload, the room code stays in the address bar, and the back button asks before leaving ("Step out, keep my seat"). While a player is away, their throws are picked at random. Secret words are stored only as salted hashes and live only as long as the room.

## How a round works

1. **Call** (only with *Call your shot*): everyone secretly calls a shape; all calls are shown when throwing opens.
2. **Throw**: pick rock, paper or scissors before the timer. You can switch until the buzzer; no pick = random.
3. **Shoot**: once everyone is locked in, the table chants "Rock… Paper… Scissors… SHOOT!"
4. **Reveal**: every hand flips, winners light up, then the next round starts by itself.

Exactly two shapes out → the stronger one wins. One shape or all three → draw (unless a twist says otherwise).

## Modes

- **Last hand standing**: everyone has 1, 2, 3 or 5 lives. Lose a round, lose a life. Last player left wins.
- **Most points** (5/7/10/15 rounds): each winner scores 1 point per player they beat, so a lone rock that crushes five scissors scores 5.

## Shapes

- **Classic**: rock, paper, scissors.
- **Wild shapes**: every round deals a random set: Elements, Jungle, Fox hunt, Ocean, or the 5-shape sets Rock Paper Scissors Lizard Spock and Space race. The winning shape is the one that beats every other shape on the table; who-beats-who is shown while you pick.

## Twisted power-ups

Everyone starts with 2 secret cards, gets 1 more every 3 rounds (max 3), and can play one per round:
Shield (losing does nothing to you), Double (winners make losers drop 2 lives / score double), Swap (trade hands with a random player at the reveal), Flip (secretly flip the round's rules), Peek (see one locked-in hand), Heart (+1 life / +2 points).

## The twists (host toggles them in the lobby)

- **Underdog rule** (on by default): when all three shapes appear, the *rarest* one wins instead of a draw. Even split = draw.
- **Call your shot**: announce a shape before throwing. Win with the shape you called → you earn a shield that blocks your next lost life (or double points in points mode). Bluffing is the whole point — use the voice chat.
- **Mirror rounds**: every 3rd round the losing shape wins (and with the underdog rule, the biggest crowd wins).

## Files

- `game.js` — the rules engine, no networking. Also runs in the browser for the bot preview.
- `server.js` — Express + Socket.IO rooms, timers, reconnects, WebRTC signalling relay.
- `public/index.html` — the whole client: lobby, table, chat, reactions, sounds, voice mesh.
- `preview/` — builds `dist/preview.html`, a one-file version with 5 bots (`python3 preview/build.py`).

Voice is a full mesh, which is fine up to about 8 talkers; beyond that a media server (LiveKit, mediasoup) is the next step.
