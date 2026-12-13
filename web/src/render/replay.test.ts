import { describe, expect, it } from "vitest";
import { PADDLE_HEIGHT, SERVE_DELAY_TICKS, TICK_RATE } from "../constants";
import type { GameEvent } from "./events";
import { matchState } from "./fixture";
import { REPLAY_SECONDS, REPLAY_TICKS, Replay } from "./replay";

/** The score event a point replay fires on: the ball left the left edge. */
const score: Extract<GameEvent, { kind: "score" }> = {
  kind: "score",
  scorer: "right",
  at: { x: 0, y: 9 },
};

/** Record a rally of `frames` frames, one ball crossing from `x0` toward the
 * edge it leaves. */
function recordRally(replay: Replay, frames: number, x0 = 28): void {
  for (let i = 0; i < frames; i += 1) {
    replay.record(
      matchState({
        tick: i,
        balls: [{ pos: { x: x0 - i * 0.3, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 }],
      }),
    );
  }
}

describe("Replay", () => {
  it("starts inactive with no ghost or pose", () => {
    const replay = new Replay();
    expect(replay.active).toBe(false);
    expect(replay.ghost()).toBeNull();
    expect(replay.pose()).toBeNull();
  });

  it("does not fire on an empty history", () => {
    const replay = new Replay();
    replay.fire(score);
    expect(replay.active).toBe(false);
    expect(replay.ghost()).toBeNull();
  });

  it("fires a replay of the recorded rally", () => {
    const replay = new Replay();
    recordRally(replay, REPLAY_TICKS);
    replay.fire(score);
    expect(replay.active).toBe(true);
    // At the very start the ghost sits at the first recorded frame.
    const ghost = replay.ghost();
    expect(ghost).not.toBeNull();
    expect(ghost?.x).toBeCloseTo(28, 1);
  });

  it("traces the ball nearest the exit when several are on court", () => {
    const replay = new Replay();
    // Two balls: one crossing toward the exit, one parked near it. The replay
    // traces the ball nearest where the ball exited — chosen once at the last
    // frame, where the exit at x=0 makes the parked ball the nearest.
    for (let i = 0; i < 30; i += 1) {
      replay.record(
        matchState({
          tick: i,
          balls: [
            { pos: { x: 26 - i * 0.3, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 },
            { pos: { x: 4, y: 3 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 },
          ],
        }),
      );
    }
    replay.fire(score);
    const ghost = replay.ghost();
    expect(ghost).not.toBeNull();
    // The parked ball (y=3) is nearest the exit, so the ghost follows it —
    // and keeps following it by index, never switching to the crossing ball.
    expect(ghost?.y).toBeCloseTo(3, 1);
  });

  it("keeps tracing the ball that left when another wanders near the exit", () => {
    const replay = new Replay();
    // Two balls: one crosses the court to the exit; the other wanders near the
    // exit mid-window, then away. At the last frame the crossing ball is the
    // nearest the exit, so it is the one that left — and the ghost traces it
    // from the start of the window, not the wanderer.
    for (let i = 0; i < REPLAY_TICKS; i += 1) {
      replay.record(
        matchState({
          tick: i,
          balls: [
            { pos: { x: 28 - i * 0.31, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 },
            {
              pos: i < REPLAY_TICKS / 2 ? { x: 2, y: 9 } : { x: 20, y: 3 },
              vel: { x: 0, y: 0 },
              toxic_ticks: 0,
              spin: 0,
            },
          ],
        }),
      );
    }
    replay.fire(score);
    const ghost = replay.ghost();
    expect(ghost).not.toBeNull();
    // The ghost starts at the crossing ball's first frame (x=28): a per-frame
    // re-pick would have started at the wanderer (x=2) instead.
    expect(ghost?.x).toBeCloseTo(28, 1);
  });

  it("scopes the history to one match: a rematch drops the old frames", () => {
    const replay = new Replay();
    // The tail of a finished match: the ball still crossing, high ticks.
    for (let i = 0; i < 20; i += 1) {
      replay.record(
        matchState({
          tick: 580 + i,
          balls: [{ pos: { x: 5, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 }],
        }),
      );
    }
    // A rematch: the tick restarts at 0 and a new rally is recorded.
    recordRally(replay, REPLAY_TICKS);
    replay.fire(score);
    const ghost = replay.ghost();
    expect(ghost).not.toBeNull();
    // The ghost starts at the new match's first recorded frame (x=28), not at
    // the previous match's frames — the history is scoped to one match.
    expect(ghost?.x).toBeCloseTo(28, 1);
  });

  it("drops the lobby's frames when play begins", () => {
    const replay = new Replay();
    // The online lobby: frames broadcast before the match starts, the ball at
    // rest at centre.
    for (let i = 0; i < 20; i += 1) {
      replay.record(
        matchState({
          tick: 0,
          status: "Waiting",
          balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 }],
        }),
      );
    }
    // Play begins: the match's own frames, the tick starting again at 0.
    recordRally(replay, REPLAY_TICKS);
    replay.fire(score);
    const ghost = replay.ghost();
    expect(ghost).not.toBeNull();
    // The lobby's frames are gone: the ghost starts at the match's first
    // recorded frame, not parked at the lobby's ball.
    expect(ghost?.x).toBeCloseTo(28, 1);
  });

  it("plays out and retires after REPLAY_SECONDS", () => {
    const replay = new Replay();
    recordRally(replay, REPLAY_TICKS);
    replay.fire(score);
    replay.update(REPLAY_SECONDS - 0.1);
    expect(replay.active).toBe(true);
    replay.update(0.2); // past the end
    expect(replay.active).toBe(false);
    expect(replay.ghost()).toBeNull();
    expect(replay.pose()).toBeNull();
  });

  it("follows the ghost, then eases the camera back to rest", () => {
    const replay = new Replay();
    recordRally(replay, REPLAY_TICKS);
    replay.fire(score);
    // Mid-replay: the camera is closed in, following the ghost.
    replay.update(0.5);
    const mid = replay.pose();
    expect(mid).not.toBeNull();
    expect(mid?.dz).toBeLessThan(0);
    // Near the end: the pose has eased most of the way back toward rest.
    replay.update(0.9);
    const late = replay.pose();
    expect(late).not.toBeNull();
    expect(late?.dz).toBeGreaterThan(mid?.dz ?? 0);
    // Played out: the pose retires to null.
    replay.update(0.2);
    expect(replay.pose()).toBeNull();
  });

  it("fits the replay inside the serve hold", () => {
    // The whole replay plays over the post-point hold without spilling into the
    // next rally (ADR 0027 grew the hold to fit it).
    expect(REPLAY_SECONDS * TICK_RATE).toBeLessThan(SERVE_DELAY_TICKS);
  });

  // --- The whole court plays back (ADR 0031) ---

  /** A rally carrying the whole court: the ball crossing, both paddles
   * sliding, a brick standing for the first half then broken, a power-up
   * drifting, an icicle and a fireball in flight, a magnet afloat, and a buff
   * pickup waiting. */
  function recordFullRally(replay: Replay, frames: number): void {
    for (let i = 0; i < frames; i += 1) {
      replay.record(
        matchState({
          tick: i,
          balls: [
            {
              pos: { x: 28 - i * 0.3, y: 9 },
              vel: { x: -16, y: 0 },
              toxic_ticks: 0,
              spin: 0,
            },
          ],
          left_paddle: { y: 4 + i * 0.1, height: PADDLE_HEIGHT, effects: [] },
          right_paddle: {
            y: 14 - i * 0.1,
            height: PADDLE_HEIGHT,
            effects: [{ kind: "wall", ticks: 100 }],
          },
          bricks:
            i < frames / 2
              ? [{ pos: { x: 16, y: 6.25 }, width: 1.4, height: 1.5, ghost_ticks: 0 }]
              : [],
          power_ups: [{ kind: "toxic_ball", pos: { x: 12, y: 6 }, ticks: 700 }],
          icicles: [{ pos: { x: 2 + i * 0.5, y: 12 }, vel: { x: 30, y: 0 } }],
          fireballs: [{ pos: { x: 20, y: 3 }, vel: { x: -20, y: 0 } }],
          magnets: [{ pos: { x: 16, y: 9 }, attracting: true, ticks: 100 }],
          buff_pickups: [{ kind: "freeze", pos: { x: 24, y: 15 }, ticks: 700 }],
        }),
      );
    }
  }

  it("plays the whole court back", () => {
    const replay = new Replay();
    recordFullRally(replay, REPLAY_TICKS);
    replay.fire(score);
    const playback = replay.playback();
    expect(playback).not.toBeNull();
    // The paddles stand where the rally had them, the wall raised.
    expect(playback?.paddles).toHaveLength(2);
    expect(playback?.paddles[0].y).toBeCloseTo(4, 1);
    expect(playback?.paddles[1].wall).toBe(true);
    // The brick stands (the first half of the rally), the power-up waits, the
    // projectiles fly, the magnet floats, the buff pickups.
    expect(playback?.bricks).toHaveLength(1);
    expect(playback?.bricks[0].x).toBeCloseTo(16, 1);
    expect(playback?.powerUps).toHaveLength(1);
    expect(playback?.powerUps[0].kind).toBe("toxic_ball");
    expect(playback?.icicles).toHaveLength(1);
    expect(playback?.fireballs).toHaveLength(1);
    expect(playback?.magnets).toHaveLength(1);
    expect(playback?.magnets[0].attracting).toBe(true);
    expect(playback?.buffPickups).toHaveLength(1);
    expect(playback?.buffPickups[0].kind).toBe("freeze");
  });

  it("interpolates the paddles between the recorded frames", () => {
    const replay = new Replay();
    recordFullRally(replay, REPLAY_TICKS);
    replay.fire(score);
    // Halfway through the playback, the left paddle has slid part of its span.
    replay.update(REPLAY_SECONDS / 2);
    const playback = replay.playback();
    expect(playback?.paddles[0].y).toBeGreaterThan(4);
    expect(playback?.paddles[0].y).toBeLessThan(4 + REPLAY_TICKS * 0.1);
  });

  it("reports the ghost index beside the balls it traces", () => {
    const replay = new Replay();
    recordFullRally(replay, REPLAY_TICKS);
    replay.fire(score);
    const playback = replay.playback();
    // One ball on court: the ghost traces it, and the index says so.
    expect(playback?.balls).toHaveLength(1);
    expect(playback?.ghostIndex).toBe(0);
  });

  it("carries the tick of the frame the cursor sits on", () => {
    const replay = new Replay();
    recordRally(replay, REPLAY_TICKS);
    replay.fire(score);
    // At the start the cursor sits on the first recorded frame, and the frame
    // says which tick it is.
    expect(replay.playback()?.tick).toBe(0);
    // Halfway through, the tick has moved on within the window — the echoes'
    // tumble turns by it.
    replay.update(REPLAY_SECONDS / 2);
    const moved = replay.playback()?.tick;
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(REPLAY_TICKS);
  });

  it("notes the bricks the playback breaks, once each", () => {
    const replay = new Replay();
    recordFullRally(replay, REPLAY_TICKS);
    replay.fire(score);
    // Play past the frame the brick broke (the rally's first half): the break
    // is noted where it stood...
    replay.update(REPLAY_SECONDS * 0.6);
    expect(replay.drainBreaks()).toEqual([{ x: 16, y: 6.25 }]);
    // ...and drained once: the next drain is empty.
    expect(replay.drainBreaks()).toEqual([]);
  });

  it("fades the ghosts over the final stretch", () => {
    const replay = new Replay();
    recordFullRally(replay, REPLAY_TICKS);
    replay.fire(score);
    // Mid-playback the ghosts stand full-strength...
    replay.update(0.5);
    expect(replay.ghostFade()).toBeCloseTo(1, 2);
    // ...near the end they fade...
    replay.update(0.9);
    const late = replay.ghostFade();
    expect(late).toBeGreaterThan(0);
    expect(late).toBeLessThan(1);
    // ...and with the playback, they are gone.
    replay.update(0.2);
    expect(replay.ghostFade()).toBe(0);
  });

  it("traces the ghost's path for its ribbon", () => {
    const replay = new Replay();
    recordFullRally(replay, REPLAY_TICKS);
    replay.fire(score);
    replay.update(REPLAY_SECONDS / 2);
    const path = replay.ghostPath();
    // The ribbon starts where the rally started and grows with the playback.
    expect(path.length).toBeGreaterThan(1);
    expect(path[0].x).toBeCloseTo(28, 1);
    replay.update(0.3);
    expect(replay.ghostPath().length).toBeGreaterThan(path.length);
  });
});
