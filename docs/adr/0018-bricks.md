# ADR 0018 — Bricks — the centre becomes a wall to break

- **Status:** Accepted (amended by [ADR 0026](0026-the-bricks-wave-in.md): the
  wall is no longer laid once at match start — bricks wave in ghosting at
  random central positions and rebuild as the match is played)
- **Date:** 2026-12-07
- **Deciders:** sebastian + assistant

## Context

The court has always been pure Pong: two paddles, one ball, straight lines off
walls and paddles. The player asked for a brick in the central section,
Arkanoid-style, destroyed on hit — a piece of the court that is neither paddle
nor ball nor power-up, but an obstacle the rally breaks down. A brick is the
first thing on the court that exists to be destroyed.

## Decision

### A court feature, not a power-up

The brick arrives as a standing court feature rather than a power-up kind. A
power-up is something a paddle catches and wears; a brick is something the ball
breaks, and it stands whether or not anyone asked for it. Making it a power-up
would have meant a drop that spawns a wall — a wall of bricks made of bricks —
and it would have left the centre empty for the whole of every match until the
drop happened to fall. The wall is part of the court now.

### Two columns, one corridor

The wall stands on the centre line: two columns of bricks, four above and four
below, with the serve corridor open between them. The serve is fired from the
centre, so the corridor is what lets the match begin — a wall with no gap would
swallow the serve. The corridor is two units above and below the centre, wide
enough for the ball to pass clean, narrow enough that the wall still frames the
middle of the court.

### The ball breaks one brick per strike

A ball that overlaps a brick destroys the first brick in list order and
reflects off the face it struck, seated one radius clear. One brick per
collision, visited in a fixed order, keeps the resolution deterministic: a ball
ploughing the wall at speed breaks it brick by brick rather than taking the
whole wall with it in a single tick. The brick leaves the list the moment it
falls, so the snapshot always carries exactly the wall the court still shows.

### The wall erodes for the match

A destroyed brick stays destroyed: the wall is laid once when the match is
built and never rebuilt. The rally therefore wears the wall down as the match
goes on — early points are played around a standing wall, late points around
the gaps it left. This is the Arkanoid reading of "destroyed on hit", and it
gives the match an arc the pure-Pong court never had. The alternative —
rebuilding the wall at every point — would have made the bricks immortal within
a rally and turned the feature into a static obstacle.

### The reach of the drops respects the wall

A power-up never spawns inside a brick: the spawn picker rejects candidates
that sit in a brick's footprint, so no drop is ever hidden behind masonry. The
wall and the drops coexist on the same court without cheating each other.

### The renderer draws what the sim ticks

Each brick travels with its own width and height, and the renderer scales a
unit block to those dimensions, so the wall the player sees is exactly the wall
the simulation ticks — the same contract the paddle's live height and the
magnet's reach already keep.

## Consequences

### Positive

- The court gains a third kind of object: something to break, not something to
  catch or dodge forever. The centre of the court becomes a contest in itself.
- The match gains an arc: the wall standing at the first point and gone by the
  last changes how the middle of the court reads over time.
- The brick is pure state — a list of blocks on the snapshot — so prediction
  stays in lockstep with the authority and the CPU needs no change: it plays the
  ball it is given, and a ball that has broken the wall is still the ball it
  tracks.

### Negative

- The wall changes the physics of every serve and rally: a ball crossing the
  centre at the wrong height now meets masonry. The corridor keeps the serve
  clean, but an off-centre return can find a brick where it once found air.
- Once the wall is gone it is gone for the match; a rally that breaks it early
  plays the rest of the match against an empty centre. That is the intended
  arc, but it does mean the feature is spent rather than persistent.
- A ball hugging a wall can slip past the bricks entirely: the wall leaves a
  unit of court clear of each side wall, so the very edge of the court is a
  lane the masonry does not cover.

## Alternatives considered

- **A power-up that raises the wall** — rejected: a wall made of bricks dropped
  as a power-up is a brick wall of bricks, and it would leave the centre empty
  until the drop fell. The ask was a brick in the central section, standing.
- **Rebuilding the wall at every point** — rejected: it would make the bricks
  immortal within a rally and erase the arc; "destroyed on hit" reads as
  destroyed, full stop.
- **A full-height wall with no corridor** — rejected: the serve is fired from
  the centre, so a wall without a gap would swallow every serve. The corridor
  is what lets the match begin.
- **A config knob for the wall** — rejected for now: the wall is court geometry
  like the centre line, not a rule the player sets; a toggle can follow if
  players ask for a brick-free court.