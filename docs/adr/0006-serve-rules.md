# ADR 0006 — Serve rules: a short delay after each point

- **Status:** Accepted (amended by [ADR 0027](0027-the-point-highlight-becomes-a-replay.md):
  the hold grew from 45 ticks ≈ 0.75 s to 96 ticks ≈ 1.6 s so the point replay
  plays over it; the rule — a hold that only follows a point — is unchanged)
- **Date:** 2026-12-06
- **Deciders:** sebastian + assistant

## Context

After a point, the ball used to re-serve instantly at full speed: the
conceding player got no time to reposition, and the rhythm of the match was
set entirely by the ball. Milestone 3 asked for serve rules and rally tuning.

## Decision

- **A point is followed by a short hold.** The ball resets to centre and waits
  `SERVE_DELAY_TICKS` (45 ticks ≈ 0.75 s) before serving toward the player who
  conceded the point — they get first touch of the ball, as before. Paddles keep
  moving during the hold, so both players can reposition.
- **Match start is unchanged:** play begins the moment the second player joins
  (the join is itself the ready signal); the hold only follows a point.
- **The rule lives in the state, not in a timer.** The countdown
  (`serve_ticks`) and its direction (`serve_right`) are fields of `GameState`:
  the rule stays deterministic, testable in the core, and visible in snapshots
  — no wall clock anywhere (the core's standing constraint). Both fields are
  `serde(default)`, so snapshots from before the change remain parseable.
- **Rally pacing: constants unchanged, curve documented.** The rally
  accelerates by `SPEED_INCREMENT` (1.0) per paddle hit up to `MAX_BALL_SPEED`
  (40), with a 60° maximum rebound angle. Measured consequences: the ball
  crosses the court in 2.0 s at serve speed, 0.8 s at cap; a paddle crosses the
  court in ~1.3 s, so once the ball passes ~25 u/s the rally outruns the
  paddles — escalation is intentional. The pacing knobs — serve delay,
  per-hit acceleration, and the speed cap — graduated to match-config knobs
  (ADR 0014), so tuning a match is a setting rather than a code change; the
  standing values are the documented defaults.

## Consequences

**Positive**
- Points breathe: the conceding player can reposition before facing the serve.
- The rule is part of the deterministic core — covered by unit tests, identical
  in hotseat and online play, and observable in the snapshot contract.

**Negative / accepted costs**
- The state contract grows by two fields (the generated mirror carries them
  automatically — ADR 0007).
- A point takes ~0.75 s longer to resolve; the match rhythm is slightly slower.

## Alternatives considered

- **Serve on key press:** the classic arcade rule, but it stalls the rhythm and
  needs a new protocol message and a ready check per point. Rejected for now.
- **Alternating serve:** no strong convention to justify it in a two-player
  Pong; the concede-side rule already gives the ball's victim first touch.
  Rejected.
- **Tuning the rally constants blind:** changing speeds/angles without playtest
  data is guessing. Documented the measured curve instead; tuning awaits data.