import {
  COURT_HEIGHT,
  COURT_WIDTH,
  MAX_BALL_SPEED,
  PADDLE_INSET,
  PADDLE_POWERUP_DRIFT_SPEED,
  TICK_RATE,
} from "../constants";
import type { Ball, GameState, Vec2 } from "../protocol";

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
 * point resets the ball to rest.
 *
 * With several balls (ADR 0013), each current ball is matched to the previous
 * ball it came from — the nearest one within the reach a ball can travel
 * between the two snapshots — and the diff runs per match. A current ball
 * with no predecessor in reach was spawned this tick (an extra or toxic
 * ball) and has no history to diff, so it stays silent. A power-up that
 * vanishes with time left on its timer was collected; the timer tells the
 * two kinds of vanishing apart exactly.
 *
 * An icicle (ADR 0020) is matched like a ball: one in flight with no
 * predecessor in reach was fired this tick, and a paddle whose `frozen_ticks`
 * leaves rest was just iced where it stands.
 *
 * Bricks (ADR 0018) never move, so the diff is exact: one that stood in the
 * previous snapshot and is gone from this one was broken by the ball — but
 * only when the tick advanced (a rematch restarts it backwards) and no point
 * was decided (the score burst covers a break on the scoring tick, as the
 * power-up diff's court-clear stays silent).
 *
 * Two documented limitations: a wall bounce on the same tick as a point goes
 * unreported — the point's velocity reset overwrites the bounce's signature —
 * and the score burst covers the moment anyway; and a rebound off a
 * power-up wall reads as a paddle hit, bursting at the barrier, which is
 * where the bounce really happened.
 */
export type GameEvent =
  | { kind: "serve" }
  | { kind: "paddle-hit"; side: Side; at: CourtPoint }
  | { kind: "wall-bounce"; at: CourtPoint }
  | { kind: "score"; scorer: Side; at: CourtPoint }
  | { kind: "collected"; at: CourtPoint }
  | { kind: "icicle-fired"; at: CourtPoint }
  | { kind: "freeze-landed"; side: Side; at: CourtPoint }
  | { kind: "brick-broken"; at: CourtPoint }
  | { kind: "fireball-landed"; at: CourtPoint }
  | { kind: "projectile-missed"; at: CourtPoint };

/** Derive the juice triggers separating two consecutive snapshots. */
export function deriveEvents(previous: GameState, current: GameState): GameEvent[] {
  const events: GameEvent[] = [];
  // A ball travels at most one tick at the fastest speed between two
  // snapshots; the match reach scales with the tick gap so a slow frame
  // (catch-up of several ticks) still matches honestly.
  const ticks = Math.max(0, current.tick - previous.tick);
  const reach = (ticks * MAX_BALL_SPEED) / TICK_RATE;
  // Whether the score moved at all this tick: the power-up diff, the brick
  // diff, and the projectile landing all read it, and a point's court-clear
  // rides the same tick.
  const scored =
    current.score.left !== previous.score.left || current.score.right !== previous.score.right;
  const claimed = new Set<number>();
  for (const ball of current.balls) {
    const predecessor = nearest(previous.balls, ball, claimed, reach);
    if (predecessor === null) {
      // Spawned this tick: no history to diff, so no event.
      continue;
    }
    claimed.add(predecessor);
    const before = previous.balls[predecessor].vel;
    const after = ball.vel;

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
        at: { x: ball.pos.x, y: ball.pos.y },
      });
    } else if (before.y * after.y < 0) {
      events.push({
        kind: "wall-bounce",
        at: { x: ball.pos.x, y: ball.pos.y },
      });
    }
  }

  // An icicle fired this tick has no predecessor in flight; icicles fly slower
  // than the fastest ball, so the ball's reach bounds their travel too.
  const claimedIcicles = new Set<number>();
  for (const icicle of current.icicles) {
    const predecessor = nearest(previous.icicles, icicle, claimedIcicles, reach);
    if (predecessor === null) {
      events.push({ kind: "icicle-fired", at: { x: icicle.pos.x, y: icicle.pos.y } });
    } else {
      claimedIcicles.add(predecessor);
    }
  }

  // An icicle lands by freezing the far paddle where it stands: frozen_ticks
  // leaving rest is the arrival, exactly once per landing. A point ages a
  // frozen paddle but never ices one, so this cannot misfire on a score.
  let froze = false;
  if (previous.left_paddle.frozen_ticks === 0 && current.left_paddle.frozen_ticks > 0) {
    events.push({
      kind: "freeze-landed",
      side: "left",
      at: { x: PADDLE_INSET, y: current.left_paddle.y },
    });
    froze = true;
  }
  if (previous.right_paddle.frozen_ticks === 0 && current.right_paddle.frozen_ticks > 0) {
    events.push({
      kind: "freeze-landed",
      side: "right",
      at: { x: COURT_WIDTH - PADDLE_INSET, y: current.right_paddle.y },
    });
    froze = true;
  }

  // A projectile that left the court this tick struck or spent itself on a
  // dodge (ADR 0033). The shot's own velocity tells a landing from a point's
  // court-clear: one that would have crossed the target plane over the tick
  // gap arrived; one that would not was cleared beneath a point, which the
  // score burst already covers. A fireball that arrived won the point — the
  // court rings in fire — or found the paddle gone and fizzled. An icicle's
  // landing is the freeze above; an icicle that arrived and froze nobody
  // spent itself on the empty plane.
  if (current.tick > previous.tick) {
    for (const icicle of previous.icicles) {
      if (wouldArrive(icicle.pos, icicle.vel, ticks) && !froze) {
        events.push({ kind: "projectile-missed", at: landingPoint(icicle.pos, icicle.vel) });
      }
    }
    for (const fireball of previous.fireballs) {
      if (!wouldArrive(fireball.pos, fireball.vel, ticks)) {
        continue;
      }
      events.push(
        scored
          ? { kind: "fireball-landed", at: landingPoint(fireball.pos, fireball.vel) }
          : { kind: "projectile-missed", at: landingPoint(fireball.pos, fireball.vel) },
      );
    }
  }

  // A point is credited by comparing the score; the burst goes where the ball
  // left the court — the edge opposite the scorer, at the height of the
  // previous ball nearest that edge (the one that exited).
  if (current.score.left > previous.score.left) {
    events.push({
      kind: "score",
      scorer: "left",
      at: { x: COURT_WIDTH, y: edgeBallY(previous.balls, COURT_WIDTH) },
    });
  }
  if (current.score.right > previous.score.right) {
    events.push({
      kind: "score",
      scorer: "right",
      at: { x: 0, y: edgeBallY(previous.balls, 0) },
    });
  }

  // A power-up that springs is gone by the next snapshot. The sim retires an
  // expired power-up before the collection check runs, so the timer tells the
  // two apart exactly: gone with the score unchanged and time left on its
  // timer was collected (burst where it stood); gone with its timer spent was
  // an expiry, which stays silent; gone with the score changed was the
  // point's court-clear, which the score burst covers.
  if (!scored) {
    const reach = (ticks * PADDLE_POWERUP_DRIFT_SPEED) / TICK_RATE + 1e-6;
    const claimed = new Set<number>();
    previous.power_ups.forEach((powerUp) => {
      const match = current.power_ups.findIndex(
        (other, otherIndex) =>
          !claimed.has(otherIndex) &&
          other.kind === powerUp.kind &&
          Math.hypot(other.pos.x - powerUp.pos.x, other.pos.y - powerUp.pos.y) <= reach,
      );
      if (match >= 0) {
        claimed.add(match);
        return; // still on court
      }
      if (powerUp.ticks > 1) {
        events.push({ kind: "collected", at: { x: powerUp.pos.x, y: powerUp.pos.y } });
      }
    });
  }

  // A brick that stood and is now gone was broken by the ball (ADR 0018):
  // bricks never move, so the diff is exact. The tick must have advanced — a
  // rematch restarts it backwards, and a lobby frame is no step at all — and
  // the point's burst covers a break on the scoring tick, as the power-up
  // diff's court-clear stays silent.
  if (current.tick > previous.tick && !scored) {
    for (const brick of previous.bricks) {
      const standing = current.bricks.some(
        (other) =>
          Math.abs(other.pos.x - brick.pos.x) < 1e-6 && Math.abs(other.pos.y - brick.pos.y) < 1e-6,
      );
      if (!standing) {
        events.push({ kind: "brick-broken", at: { x: brick.pos.x, y: brick.pos.y } });
      }
    }
  }

  return events;
}

/** Anything with a position, so balls and icicles share one matcher. */
interface Positioned {
  pos: CourtPoint;
}

/** The index of the unclaimed previous entity nearest `item`, within `reach`,
 * or `null` when none is in reach (it arrived this tick). Shared by balls and
 * icicles: both are matched by position alone, and both move slower than the
 * fastest ball, so the ball's reach bounds their travel too. */
function nearest(
  previous: readonly Positioned[],
  item: Positioned,
  claimed: ReadonlySet<number>,
  reach: number,
): number | null {
  let best: number | null = null;
  let bestDistance = Infinity;
  previous.forEach((other, index) => {
    if (claimed.has(index)) {
      return;
    }
    const distance = Math.hypot(other.pos.x - item.pos.x, other.pos.y - item.pos.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best !== null && bestDistance <= reach ? best : null;
}

/** The `y` of the previous ball nearest `edgeX` — the one that exited past
 * it; the court's centre when no ball is on record. */
function edgeBallY(balls: readonly Ball[], edgeX: number): number {
  if (balls.length === 0) {
    return COURT_HEIGHT / 2;
  }
  let best = balls[0];
  let bestDistance = Math.abs(best.pos.x - edgeX);
  for (const ball of balls.slice(1)) {
    const distance = Math.abs(ball.pos.x - edgeX);
    if (distance < bestDistance) {
      best = ball;
      bestDistance = distance;
    }
  }
  return best.pos.y;
}

/**
 * Whether a projectile would have crossed its target plane over `ticks` ticks.
 *
 * A projectile flies straight at a constant velocity, so its own velocity is
 * the exact oracle: projecting its position forward by the tick gap says
 * whether it arrived (crossed the plane and was struck or spent) or is still
 * in flight (which bounds its travel from the thrower's paddle to the far
 * plane). This is what tells a landing from a point's court-clear: a projectile
 * cleared beneath a point had not yet reached the plane, so it never arrives.
 */
function wouldArrive(pos: Vec2, vel: Vec2, ticks: number): boolean {
  const projected = pos.x + (vel.x * ticks) / TICK_RATE;
  return vel.x > 0 ? projected >= COURT_WIDTH - PADDLE_INSET : projected <= PADDLE_INSET;
}

/** Where a projectile lands: the target plane it flies toward, at the height
 * it threw from. A projectile flying right lands on the right plane, one flying
 * left on the left one; its `y` never changes in flight. */
function landingPoint(pos: Vec2, vel: Vec2): CourtPoint {
  return { x: vel.x > 0 ? COURT_WIDTH - PADDLE_INSET : PADDLE_INSET, y: pos.y };
}
