import { COURT_WIDTH } from "../constants";
import type { GameState } from "../protocol";

/** Which paddle (or scorer) an event belongs to. */
export type Side = "left" | "right";

/** A point in logical court space. */
export interface CourtPoint {
  x: number;
  y: number;
}

/**
 * What just happened between two consecutive snapshots.
 *
 * The simulation stays pure — it reports no events — so the renderer infers
 * them from the state diff. The inference is exact for the sim's velocity
 * rules: horizontal travel reverses only on a paddle rebound, vertical travel
 * reverses only on a wall bounce, the ball leaves rest only on a serve, and a
 * point resets the ball to rest. One documented limitation: a wall bounce on
 * the same tick as a point goes unreported — the point's velocity reset
 * overwrites the bounce's signature — and the score burst covers the moment
 * anyway.
 */
export type GameEvent =
  | { kind: "serve" }
  | { kind: "paddle-hit"; side: Side; at: CourtPoint }
  | { kind: "wall-bounce"; at: CourtPoint }
  | { kind: "score"; scorer: Side; at: CourtPoint };

/** Derive the juice triggers separating two consecutive snapshots. */
export function deriveEvents(previous: GameState, current: GameState): GameEvent[] {
  const events: GameEvent[] = [];
  const before = previous.ball.vel;
  const after = current.ball.vel;

  // The ball leaves rest only on a serve (both the match opening and the
  // hold after a point leave it at zero), so rest -> motion is exact.
  if (before.x === 0 && after.x !== 0) {
    events.push({ kind: "serve" });
  } else if (before.x * after.x < 0) {
    // A paddle rebound is the only thing that reverses horizontal travel; a
    // wall bounce reverses vertical travel only when the horizontal travel
    // did not reverse (a rebound rewrites the whole velocity).
    events.push({
      kind: "paddle-hit",
      side: before.x < 0 ? "left" : "right",
      at: { x: current.ball.pos.x, y: current.ball.pos.y },
    });
  } else if (before.y * after.y < 0) {
    events.push({
      kind: "wall-bounce",
      at: { x: current.ball.pos.x, y: current.ball.pos.y },
    });
  }

  // A point is credited by comparing the score; the burst goes where the ball
  // left the court — the edge opposite the scorer.
  if (current.score.left > previous.score.left) {
    events.push({
      kind: "score",
      scorer: "left",
      at: { x: COURT_WIDTH, y: previous.ball.pos.y },
    });
  }
  if (current.score.right > previous.score.right) {
    events.push({
      kind: "score",
      scorer: "right",
      at: { x: 0, y: previous.ball.pos.y },
    });
  }

  return events;
}
