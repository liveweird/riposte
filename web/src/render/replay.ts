import { COURT_HEIGHT, COURT_WIDTH, TICK_RATE } from "../constants";
import type { GameState, MatchStatus } from "../protocol";
import type { CourtPoint, GameEvent } from "./events";

// The point replay (ADR 0027): when a point is decided the renderer replays
// the ~1.5 s of rally before it, instead of playing one of the old cinematic
// choreographies. A ghost ball traces the recorded path and the camera follows
// it, over the extended serve hold (ADR 0027 grew the hold to fit the replay).
//
// The replay is pure data like {@link Effects}: {@link Replay.record} feeds the
// history each rendered frame, {@link Replay.fire} starts the playback on the
// score event, {@link Replay.update} ages it by an explicit dt, and
// {@link Replay.ghost} / {@link Replay.pose} report what to draw — or null when
// no replay is playing. No three.js, no clock, so the whole lifecycle is
// unit-testable.
//
// The history is the rendered frames themselves. In hotseat they are the
// authoritative sim; online they are the predicted state the player actually
// saw, which re-anchors to every snapshot. The replay shows the moment back as
// the player lived it, so it needs no new protocol message and no game-layer
// plumbing — the renderer already sees every frame.

/** The whole replay, in seconds: ~1.5 s of rally, played over the serve hold.
 * Exported so a test can pin the replay against the hold it plays over. */
export const REPLAY_SECONDS = 1.5;

/** How many ticks of rally the replay reaches back over: the window it can
 * replay, at the core's tick rate. */
export const REPLAY_TICKS = Math.round(REPLAY_SECONDS * TICK_RATE);

/** How many rendered frames the history keeps. Sized to span the replay window
 * even at a high frame rate, so the tick filter below always has enough to
 * reach back over. */
const HISTORY_MAX = REPLAY_TICKS * 4;

/** The camera's pose as offsets from its resting base: a position offset, an
 * FOV offset (negative zooms in), and a look-at point from the court's centre
 * (which swivels the view). Pure data — the scene applies it to the camera. */
export interface CameraPose {
  dx: number;
  dy: number;
  dz: number;
  dFov: number;
  lx: number;
  ly: number;
  lz: number;
}

/** The resting pose: every offset zero, the camera at its base looking at the
 * court's centre. The replay eases back to this before it retires, so the
 * camera always returns to rest. */
const BASE_POSE: CameraPose = { dx: 0, dy: 0, dz: 0, dFov: 0, lx: 0, ly: 0, lz: 0 };

/** One recorded frame: the tick, the match status, and every ball's position.
 * The status is kept so a match change — a rematch or the lobby handing over
 * to play — can be seen and the history dropped. */
interface Frame {
  tick: number;
  status: MatchStatus;
  balls: CourtPoint[];
}

/** The last stretch of the replay over which the camera eases back to rest, as
 * a fraction of {@link REPLAY_SECONDS}: the replay follows the ball, then glides
 * home before it retires, so the camera never snaps. */
const EASE_BACK = 0.25;

/** Blend two poses by `amount` in [0, 1]. */
function lerpPose(a: CameraPose, b: CameraPose, amount: number): CameraPose {
  return {
    dx: a.dx + (b.dx - a.dx) * amount,
    dy: a.dy + (b.dy - a.dy) * amount,
    dz: a.dz + (b.dz - a.dz) * amount,
    dFov: a.dFov + (b.dFov - a.dFov) * amount,
    lx: a.lx + (b.lx - a.lx) * amount,
    ly: a.ly + (b.ly - a.ly) * amount,
    lz: a.lz + (b.lz - a.lz) * amount,
  };
}

/** The index of the ball nearest `at` in a frame, or -1 when the frame holds
 * no ball. The ball that decided a point sits nearest where the ball exited. */
function nearestIndex(balls: readonly CourtPoint[], at: CourtPoint): number {
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < balls.length; i += 1) {
    const ball = balls[i];
    const distance = (ball.x - at.x) ** 2 + (ball.y - at.y) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/** Smoothstep ease over [0, 1]: zero slope at both ends. */
function smoothstep(s: number): number {
  const clamped = Math.max(0, Math.min(1, s));
  return clamped * clamped * (3 - 2 * clamped);
}

/**
 * The point replay: one replay of the rally before a scored point, played over
 * the serve hold and retired when it has played out.
 *
 * {@link record} feeds the history each rendered frame; {@link fire} captures
 * the path of the ball that left and starts the playback; {@link update} ages
 * it; {@link ghost} reports where the ghost ball is and {@link pose} the camera
 * offset that follows it — both null when no replay is playing, so the camera
 * always returns to rest and the 1:1 ball tracking the rally needs is never
 * given up.
 */
export class Replay {
  #history: Frame[] = [];
  #path: CourtPoint[] = [];
  #active = false;
  #elapsed = 0;

  /** Record one rendered frame into the history ring buffer. The history is
   * scoped to one match: a rematch restarts the tick, and the online lobby
   * broadcasts frames before play begins, so either signal — the tick running
   * backwards, or the status changing — means a previous match's frames are
   * still in the buffer. They are dropped, so a replay never reaches back
   * over a match that is not the one being played. */
  record(state: GameState): void {
    const last = this.#history[this.#history.length - 1];
    if (last !== undefined && (state.tick < last.tick || state.status !== last.status)) {
      this.#history = [];
    }
    this.#history.push({
      tick: state.tick,
      status: state.status,
      balls: state.balls.map((ball) => ({ x: ball.pos.x, y: ball.pos.y })),
    });
    if (this.#history.length > HISTORY_MAX) {
      this.#history.splice(0, this.#history.length - HISTORY_MAX);
    }
  }

  /** Start a replay of the rally before the just-decided point: capture the
   * path of the ball that left — the one nearest where the ball exited, chosen
   * once at the last frame, where the scorer is essentially always the
   * nearest, and followed by index across the window so the ghost never
   * switches balls mid-playback — over the last {@link REPLAY_TICKS} ticks,
   * and begin playing it back. The renderer fires before it records the
   * scoring frame, so the path is the rally itself, ending at the last frame
   * before the ball left the court. */
  fire(event: Extract<GameEvent, { kind: "score" }>): void {
    const last = this.#history[this.#history.length - 1];
    if (last === undefined) {
      return;
    }
    const scorer = nearestIndex(last.balls, event.at);
    if (scorer < 0) {
      return;
    }
    const floor = last.tick - REPLAY_TICKS;
    this.#path = this.#history
      .filter((frame) => frame.tick > floor)
      .map((frame) => frame.balls[scorer] ?? null)
      .filter((point): point is CourtPoint => point !== null);
    this.#active = this.#path.length > 1;
    this.#elapsed = 0;
  }

  /** Age the replay by `dt` seconds; retire it once it has played out. */
  update(dt: number): void {
    if (!this.#active) {
      return;
    }
    this.#elapsed += dt;
    if (this.#elapsed >= REPLAY_SECONDS) {
      this.#active = false;
      this.#elapsed = 0;
      this.#path = [];
    }
  }

  /** Whether a replay is playing. */
  get active(): boolean {
    return this.#active;
  }

  /** The ghost ball's court-space position at this instant, interpolated along
   * the recorded path at the pace it was played, or `null` when no replay is
   * playing. The pace is linear — the ball is traced back as it really moved. */
  ghost(): CourtPoint | null {
    if (!this.#active || this.#path.length === 0) {
      return null;
    }
    const t = Math.max(0, Math.min(1, this.#elapsed / REPLAY_SECONDS));
    const cursor = t * (this.#path.length - 1);
    const i = Math.floor(cursor);
    const a = this.#path[i];
    const b = this.#path[Math.min(i + 1, this.#path.length - 1)];
    const blend = cursor - i;
    return {
      x: a.x + (b.x - a.x) * blend,
      y: a.y + (b.y - a.y) * blend,
    };
  }

  /** The camera pose for this instant — leaning toward the ghost ball, closed
   * in, and looking at it — or `null` when no replay is playing. Over the last
   * stretch of the replay the pose eases back to rest, so the camera glides
   * home before it retires and never snaps. */
  pose(): CameraPose | null {
    const ghost = this.ghost();
    if (ghost === null) {
      return null;
    }
    const gx = ghost.x - COURT_WIDTH / 2;
    const gy = ghost.y - COURT_HEIGHT / 2;
    const follow: CameraPose = {
      dx: gx * 0.25,
      dy: gy * 0.15,
      dz: -4,
      dFov: -7,
      lx: gx,
      ly: gy,
      lz: 0,
    };
    const t = Math.max(0, Math.min(1, this.#elapsed / REPLAY_SECONDS));
    const glide = smoothstep((t - (1 - EASE_BACK)) / EASE_BACK);
    return lerpPose(follow, BASE_POSE, glide);
  }
}
