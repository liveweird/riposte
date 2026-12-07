# ADR 0015 — Room codes — online play you can invite to

- **Status:** Accepted
- **Date:** 2026-12-07
- **Deciders:** sebastian + assistant

## Context

Online play has always been first-come-first-served: two browsers connect to
the one server and the match starts. There is no way to play *with someone*:
a room is whoever happens to connect, and a stranger can take the seat meant
for a friend. The player asked for the missing half — generate a code, share
it outside the game, the other side enters it, both mark ready, and the match
starts.

The server was built as a single global match (ADR 0002): one state, two
slots, one broadcast channel. Rooms mean the server hosts many matches at
once, each with its own state, rules, and audience — the widest change to the
server's shape since the first commit.

## Decision

### Play is organised in rooms

Each `Room` owns one match: its state, its two paddle seats, its ready flags,
its optional CPU, and its own snapshot channel. The server is a registry of
rooms keyed by code; the tick loop advances every room and broadcasts to its
members. A solo player may still ask for the CPU (ADR 0011) — that seats the
policy in a room of its own, which is why two CPU asks can now coexist: the
"empty server only" rule dissolves with the global match.

### The code — short, unambiguous, shareable

A room code is four characters drawn from an alphabet with no I, L, O, 0, or
1, so it survives being read aloud or retyped. The generator is a
clock-seeded xorshift with collision checks; a code need not be secret, only
unguessable enough that two players do not collide by accident.

### The handshake — name a room, then ready up

The connection lifecycle grows a phase: a client connects and must name its
room (`create_room` with its rules, `join_room` with a code, or `join_cpu`)
before the server seats it. Seating answers `seated` — the code, the paddle,
and the rules — and the lobby pushes `lobby` on every change: who is in and
who is ready. The match starts when both paddles are taken, both are ready,
and the court is waiting; the serve goes toward the player who completed the
pair, the rule the first joiner of a pair followed (ADR 0006).

### The room outlives a departing paddle

A disconnect frees the seat and resets a waiting-or-playing match to its own
rules, so a refreshed player can rejoin with the same code; the room goes when
the last paddle empties. A CPU seat cannot outlive its human (ADR 0011): its
room goes at once. A rematch (`rematch`) keeps the room: an online room
returns to its lobby and both mark ready again; a CPU room restarts at once,
because the policy needs no consent.

### The rules are the room's, not the joiner's

The host's config rides `create_room` and is the room's rulebook; the guest's
own settings do not override it. Prediction arms from the seated config, so
the guest's client and the authority start from the same rules (ADR 0014).

## Consequences

### Positive

- Online play is now invitational: a code is a handshake a human can carry
  across any channel, and the lobby makes the wait legible.
- Rooms are the seam future online features need — settings per room,
  spectators, rematches — without touching the simulation core at all.
- The protocol stays small: two new client asks and two new server messages
  replace `join` and `welcome`; everything else a client needs still rides
  the snapshots (ADR 0012).

### Negative

- The server is no longer stateless between connections: a room that never
  loses its last paddle lives forever. A real deployment would sweep idle
  rooms; for a two-player court the registry is small enough that the sweep
  is not yet worth its machinery.
- The client grew a lobby panel and a seating phase; the online flow is no
  longer "click Online and play" but "click Online, name a room, ready up".
  That is the price of invitation, paid once per match.

## Alternatives considered

- **A waitlist before the global match** — connect, wait in a queue, pair
  with the next joiner. Rejected: it pairs strangers, which is exactly what
  the player did not want; a code is an invitation, a queue is a matchmaker.
- **Persistent accounts or friends lists** — identity instead of codes.
  Rejected as scope: a code is a handshake that works across any channel with
  no account, no server-side identity, and no privacy surface.
- **Room codes as secrets** — long random tokens. Rejected: four unambiguous
  characters are enough to keep two friends from colliding, and a code read
  aloud over voice chat must survive the reading.