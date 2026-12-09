# ADR 0027 — The point highlight becomes a replay: the camera plays the moment back

- **Status:** Accepted
- **Date:** 2026-12-09
- **Deciders:** sebastian + assistant

## Context

ADR 0021 gave a decided point a camera move: one of four choreographies — a
swoop to where the ball left, a lean toward the scorer, a settle that visits
both, a wide orbit — picked at random, played over the serve hold. The move
marked the moment, but it never showed it. The player asked for the highlight
to become a replay of the ~1.5 s before the score: not an abstract flourish,
but the moment itself played back, so the player sees how the point actually
happened.

## Decision

### The highlight becomes a replay

When a point is decided the renderer replays the ~1.5 s of rally before it. A
ghost ball traces the recorded path of the ball that left and the camera
follows it, over the serve hold that follows the point. The four
choreographies are retired — the replay replaces them, so one moment has one
behaviour, not two.

### The history is the rendered frames

The renderer records every frame it renders into a ring buffer, scoped to one
match — a rematch restarts the tick and the lobby broadcasts its own frames, so
the history drops what a previous match left behind and a replay never reaches
back over a match that is not the one being played. On a score it replays the
recorded path: in hotseat those frames are the authoritative sim, online they
are the predicted state the player actually saw, which re-anchors to every
snapshot. The replay shows the moment back as the player lived it, so it needs
no new protocol message and no game-layer plumbing — the renderer already sees
every frame. The path traces the ball that left: the one nearest where the ball
exited, chosen once at the last frame — where the scorer is essentially always
the nearest — and followed by index across the window, so with several on court
the replay never switches balls mid-playback.

### The ghost is an echo; the live ball waits

The ghost ball is translucent and casts no shadow — an echo of the rally, not
a second live ball. The real ball sits at centre awaiting the serve, so the
court reads honestly: the moment plays back beside the ball that is about to
serve again.

### The hold grows to fit the replay

The post-point serve hold grows from 45 ticks (0.75 s) to 96 (1.6 s), so the
~1.5 s replay plays over it with a breath before the serve. The opening serve
is untouched — play still begins immediately at match start; the delay only
ever followed a point. The camera's pose eases back to rest over the final
stretch of the replay, so the camera glides home and never snaps; the 1:1 ball
tracking the rally needs is never given up.

### It lives in a tested layer

`replay` is pure data like `effects`: `record` feeds the history, `fire` starts
the playback, `update` ages it by an explicit dt, and `ghost` / `pose` report
what to draw — no three.js, no clock — so the whole lifecycle is unit-tested.
The replay is pinned against the hold it plays over: it must fit inside it.

## Consequences

### Positive

- The player sees how the point happened: the moment is legible, not just
  marked.
- The replay needs no new protocol message and no game-layer plumbing; the
  renderer already sees every frame, and the history is the frames themselves.
- The camera still always returns to rest, so the rally's 1:1 tracking is
  never given up.

### Negative / accepted costs

- The post-point pause is longer — 1.6 s against the old 0.75 s — so the match
  rhythm slows. That is the room the ~1.5 s replay asks for.
- Online the replay traces the predicted state the player saw, which is very
  close to the server's frames but not exactly them; a stale prediction can
  put the ghost a tick or so off the server's truth. The replay is juice, and
  it replays the experience, not the authoritative record.

## Alternatives considered

- **Replaying the server's exact snapshot history** — rejected: it would need
  a new protocol message or game-layer plumbing to carry the authoritative
  frames, and the rendered frames are what the player saw; replaying the
  experience needs no new machinery.
- **Keeping the choreographies alongside the replay** — rejected: the player
  asked for the highlight to become a replay; two camera behaviours for one
  moment would double the vocabulary for no new play.
- **Playing the replay inside the existing 0.75 s hold, compressed** —
  rejected: the player asked for a ~1.5 s replay; compressing it would rush
  the very moment the replay is meant to show.