import { describe, expect, it } from "vitest";
import { COURT_WIDTH, PADDLE_INSET } from "../constants";
import { deriveEvents } from "./events";
import { matchState } from "./fixture";

describe("deriveEvents", () => {
  it("reports a left paddle hit when horizontal travel reverses", () => {
    const events = deriveEvents(
      matchState({
        balls: [{ pos: { x: 1.4, y: 9 }, vel: { x: -16, y: 4 }, toxic_ticks: 0, spin: 0 }],
      }),
      matchState({
        balls: [{ pos: { x: 1.4, y: 9 }, vel: { x: 15, y: -6 }, toxic_ticks: 0, spin: 0 }],
      }),
    );
    expect(events).toEqual([{ kind: "paddle-hit", side: "left", at: { x: 1.4, y: 9 } }]);
  });

  it("reports a right paddle hit", () => {
    const events = deriveEvents(
      matchState({
        balls: [{ pos: { x: 30.6, y: 9 }, vel: { x: 16, y: -4 }, toxic_ticks: 0, spin: 0 }],
      }),
      matchState({
        balls: [{ pos: { x: 30.6, y: 9 }, vel: { x: -15, y: 6 }, toxic_ticks: 0, spin: 0 }],
      }),
    );
    expect(events).toEqual([{ kind: "paddle-hit", side: "right", at: { x: 30.6, y: 9 } }]);
  });

  it("reports a wall bounce when only vertical travel reverses", () => {
    const events = deriveEvents(
      matchState({
        balls: [{ pos: { x: 16, y: 0.4 }, vel: { x: 16, y: 8 }, toxic_ticks: 0, spin: 0 }],
      }),
      matchState({
        balls: [{ pos: { x: 16, y: 0.4 }, vel: { x: 16, y: -8 }, toxic_ticks: 0, spin: 0 }],
      }),
    );
    expect(events).toEqual([{ kind: "wall-bounce", at: { x: 16, y: 0.4 } }]);
  });

  it("lets the paddle hit speak for a rebound that also flips vertical travel", () => {
    // A rebound rewrites the whole velocity, so the y flip is part of the hit,
    // not a separate wall bounce.
    const events = deriveEvents(
      matchState({
        balls: [{ pos: { x: 1.4, y: 9 }, vel: { x: -16, y: -8 }, toxic_ticks: 0, spin: 0 }],
      }),
      matchState({
        balls: [{ pos: { x: 1.4, y: 9 }, vel: { x: 15, y: 8 }, toxic_ticks: 0, spin: 0 }],
      }),
    );
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe("paddle-hit");
  });

  it("reports the serve when the ball leaves rest", () => {
    const events = deriveEvents(
      matchState({
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 }],
        serve_ticks: 10,
      }),
      matchState({
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 }],
        serve_ticks: 0,
      }),
    );
    // Rest -> motion is exact: only the serve starts the ball.
    expect(events).toEqual([{ kind: "serve" }]);
  });

  it("reports a point for the scoring side, at the edge the ball left", () => {
    const events = deriveEvents(
      matchState({
        balls: [{ pos: { x: -0.1, y: 3 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 }],
        score: { left: 0, right: 0 },
      }),
      matchState({
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 }],
        score: { left: 1, right: 0 },
      }),
    );
    // Left scored: the ball crossed the right edge.
    expect(events).toEqual([{ kind: "score", scorer: "left", at: { x: COURT_WIDTH, y: 3 } }]);
  });

  it("reports a conceded point at the left edge", () => {
    const events = deriveEvents(
      matchState({
        balls: [{ pos: { x: 32.1, y: 5 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 }],
        score: { left: 0, right: 0 },
      }),
      matchState({
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 }],
        score: { left: 0, right: 1 },
      }),
    );
    expect(events).toEqual([{ kind: "score", scorer: "right", at: { x: 0, y: 5 } }]);
  });

  it("reports nothing when nothing changed", () => {
    expect(deriveEvents(matchState(), matchState())).toEqual([]);
  });

  it("does not report a wall bounce on the same tick as a point", () => {
    // The point's velocity reset overwrites the bounce's signature — a
    // documented limitation; the score burst covers the moment.
    const events = deriveEvents(
      matchState({
        balls: [{ pos: { x: -0.2, y: 0.5 }, vel: { x: -16, y: -8 }, toxic_ticks: 0, spin: 0 }],
      }),
      matchState({
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 }],
        score: { left: 1, right: 0 },
      }),
    );
    expect(events).toEqual([{ kind: "score", scorer: "left", at: { x: COURT_WIDTH, y: 0.5 } }]);
  });

  // --- Milestone 6: multi-ball inference (ADR 0013) ---

  it("reports each ball's rebound in multi-ball play", () => {
    const events = deriveEvents(
      matchState({
        balls: [
          { pos: { x: 1.4, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 },
          { pos: { x: 30.6, y: 5 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 },
        ],
      }),
      matchState({
        balls: [
          { pos: { x: 1.4, y: 9 }, vel: { x: 15, y: 0 }, toxic_ticks: 0, spin: 0 },
          { pos: { x: 30.6, y: 5 }, vel: { x: -15, y: 0 }, toxic_ticks: 0, spin: 0 },
        ],
      }),
    );
    expect(events).toEqual([
      { kind: "paddle-hit", side: "left", at: { x: 1.4, y: 9 } },
      { kind: "paddle-hit", side: "right", at: { x: 30.6, y: 5 } },
    ]);
  });

  it("stays silent for a ball spawned this tick", () => {
    // An extra or toxic ball joins at centre with no predecessor in reach:
    // it has no history to diff, so it fires nothing. Its velocity is chosen
    // so a bogus match against the continuing ball would read as a paddle
    // hit — the reach gate is what keeps it silent.
    const events = deriveEvents(
      matchState({
        tick: 100,
        balls: [{ pos: { x: 20, y: 9 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 }],
      }),
      matchState({
        tick: 101,
        balls: [
          { pos: { x: 20.6, y: 9 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 },
          { pos: { x: 16, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 600, spin: 0 },
        ],
      }),
    );
    expect(events).toEqual([]);
  });

  it("matches across a multi-tick gap", () => {
    // A slow frame can run several ticks between renders: the match reach
    // scales with the tick gap, so the rebound is still reported.
    const before = matchState({
      tick: 100,
      balls: [{ pos: { x: 1.4, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 }],
    });
    const after = matchState({
      tick: 103,
      balls: [{ pos: { x: 2.5, y: 9 }, vel: { x: 15, y: 0 }, toxic_ticks: 0, spin: 0 }],
    });
    const events = deriveEvents(before, after);
    expect(events).toEqual([{ kind: "paddle-hit", side: "left", at: { x: 2.5, y: 9 } }]);
  });

  it("puts the score burst at the ball nearest the edge it left", () => {
    // Two balls on court; the one nearest the right edge is the one that
    // exited when the point was scored.
    const events = deriveEvents(
      matchState({
        balls: [
          { pos: { x: 10, y: 2 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 },
          { pos: { x: 31.9, y: 7 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 },
        ],
        score: { left: 0, right: 0 },
      }),
      matchState({
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 }],
        score: { left: 1, right: 0 },
      }),
    );
    expect(events).toEqual([{ kind: "score", scorer: "left", at: { x: COURT_WIDTH, y: 7 } }]);
  });

  // --- Milestone 6: the spring (ADR 0013) ---

  it("reports a collected power-up, bursting where it stood", () => {
    // The gem is gone with time left on its timer and no point on the tick:
    // it was collected.
    const events = deriveEvents(
      matchState({ power_ups: [{ kind: "paddle_longer", pos: { x: 12, y: 6 }, ticks: 700 }] }),
      matchState(),
    );
    expect(events).toEqual([{ kind: "collected", at: { x: 12, y: 6 } }]);
  });

  it("stays silent when a power-up expires untouched", () => {
    // The sim retires an expired power-up before the collection check runs,
    // so its last snapshot shows its timer spent — the two vanishings are
    // told apart exactly.
    const events = deriveEvents(
      matchState({ power_ups: [{ kind: "wall", pos: { x: 20, y: 9 }, ticks: 1 }] }),
      matchState(),
    );
    expect(events).toEqual([]);
  });

  it("stays silent when the point cleared the court", () => {
    // The court-clear rides the point's tick; the score burst covers it.
    const events = deriveEvents(
      matchState({
        power_ups: [{ kind: "extra_ball", pos: { x: 14, y: 8 }, ticks: 500 }],
        score: { left: 0, right: 0 },
      }),
      matchState({ score: { left: 1, right: 0 } }),
    );
    expect(events).toEqual([{ kind: "score", scorer: "left", at: { x: COURT_WIDTH, y: 9 } }]);
  });

  it("matches a power-up that is still on court", () => {
    // The same kind at (nearly) the same place survived the tick: nothing
    // was collected.
    const events = deriveEvents(
      matchState({
        power_ups: [{ kind: "paddle_faster", pos: { x: 12, y: 6 }, ticks: 700 }],
      }),
      matchState({
        power_ups: [{ kind: "paddle_faster", pos: { x: 12, y: 6 }, ticks: 699 }],
      }),
    );
    expect(events).toEqual([]);
  });

  // --- Milestone 13: the icicle and the freeze (ADR 0020) ---

  it("reports an icicle fired this tick", () => {
    // An icicle with no predecessor in flight was fired: it bursts where it
    // left the paddle's plane.
    const events = deriveEvents(
      matchState(),
      matchState({ icicles: [{ pos: { x: PADDLE_INSET, y: 5 }, vel: { x: 30, y: 0 } }] }),
    );
    expect(events).toEqual([{ kind: "icicle-fired", at: { x: PADDLE_INSET, y: 5 } }]);
  });

  it("stays silent for an icicle still in flight", () => {
    // The same icicle a tick later — within the reach a ball's travel bounds
    // — survived: nothing new was fired.
    const events = deriveEvents(
      matchState({ tick: 100, icicles: [{ pos: { x: 10, y: 9 }, vel: { x: 30, y: 0 } }] }),
      matchState({ tick: 101, icicles: [{ pos: { x: 10.5, y: 9 }, vel: { x: 30, y: 0 } }] }),
    );
    expect(events).toEqual([]);
  });

  it("reports a freeze landing where the iced paddle stands", () => {
    // frozen_ticks leaving rest is the icicle's arrival: the burst goes at the
    // paddle's plane, at its height.
    const events = deriveEvents(
      matchState({ right_paddle: { frozen_ticks: 0 } }),
      matchState({ right_paddle: { frozen_ticks: 60 } }),
    );
    expect(events).toEqual([
      { kind: "freeze-landed", side: "right", at: { x: COURT_WIDTH - PADDLE_INSET, y: 9 } },
    ]);
  });

  it("does not report a freeze landing on the point that aged one", () => {
    // A point ages a frozen paddle but never ices one, so the score is the
    // only event — the freeze's arrival is not mistaken for the point.
    const events = deriveEvents(
      matchState({ right_paddle: { frozen_ticks: 30 }, score: { left: 0, right: 0 } }),
      matchState({ right_paddle: { frozen_ticks: 29 }, score: { left: 1, right: 0 } }),
    );
    expect(events).toEqual([{ kind: "score", scorer: "left", at: { x: COURT_WIDTH, y: 9 } }]);
  });

  // --- The brick giving way (ADR 0031) ---

  it("reports a brick broken by the ball, where it stood", () => {
    const brick = { pos: { x: 16, y: 6.25 }, width: 1.4, height: 1.5, ghost_ticks: 0 };
    const events = deriveEvents(
      matchState({ tick: 100, bricks: [brick] }),
      matchState({ tick: 101, bricks: [] }),
    );
    expect(events).toEqual([{ kind: "brick-broken", at: { x: 16, y: 6.25 } }]);
  });

  it("reports every brick the tick broke, and stays silent for the one that stands", () => {
    const broken = { pos: { x: 14, y: 6.25 }, width: 1.4, height: 1.5, ghost_ticks: 0 };
    const standing = { pos: { x: 18, y: 11.75 }, width: 1.4, height: 1.5, ghost_ticks: 0 };
    const events = deriveEvents(
      matchState({ tick: 100, bricks: [broken, standing] }),
      matchState({ tick: 101, bricks: [standing] }),
    );
    expect(events).toEqual([{ kind: "brick-broken", at: { x: 14, y: 6.25 } }]);
  });

  it("stays silent for a break on the point that decided it", () => {
    // The point's burst covers the moment, as the power-up court-clear does.
    const brick = { pos: { x: 16, y: 6.25 }, width: 1.4, height: 1.5, ghost_ticks: 0 };
    const events = deriveEvents(
      matchState({
        tick: 100,
        bricks: [brick],
        balls: [{ pos: { x: -0.1, y: 6.25 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 }],
      }),
      matchState({
        tick: 101,
        bricks: [],
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 0, spin: 0 }],
        score: { left: 1, right: 0 },
      }),
    );
    expect(events).toEqual([{ kind: "score", scorer: "left", at: { x: COURT_WIDTH, y: 6.25 } }]);
  });

  it("stays silent when the tick has not moved", () => {
    // A rematch restarts the tick backwards, and a lobby frame is no step at
    // all: neither is a break, however the field changed between them.
    const brick = { pos: { x: 16, y: 6.25 }, width: 1.4, height: 1.5, ghost_ticks: 0 };
    expect(
      deriveEvents(matchState({ tick: 580, bricks: [brick] }), matchState({ tick: 0, bricks: [] })),
    ).toEqual([]);
    expect(
      deriveEvents(
        matchState({ tick: 100, bricks: [brick] }),
        matchState({ tick: 100, bricks: [] }),
      ),
    ).toEqual([]);
  });

  // --- The shot must strike (ADR 0033): landings and fizzles ---

  it("reports a fireball landing that won the point", () => {
    // The fireball crossed the target plane and the score moved with it: it
    // landed. The court rings in fire, and the point's burst rides alongside.
    const events = deriveEvents(
      matchState({
        tick: 100,
        fireballs: [{ pos: { x: 30, y: 9 }, vel: { x: 120, y: 0 } }],
        score: { left: 0, right: 0 },
      }),
      matchState({
        tick: 101,
        fireballs: [],
        score: { left: 1, right: 0 },
      }),
    );
    expect(events).toEqual([
      { kind: "fireball-landed", at: { x: COURT_WIDTH - PADDLE_INSET, y: 9 } },
      { kind: "score", scorer: "left", at: { x: COURT_WIDTH, y: 9 } },
    ]);
  });

  it("reports a fireball that dodged into the empty plane as a fizzle", () => {
    // The fireball crossed the plane but the score did not move: the paddle
    // was gone, and the shot spent itself on the empty plane.
    const events = deriveEvents(
      matchState({
        tick: 100,
        fireballs: [{ pos: { x: 30, y: 9 }, vel: { x: 120, y: 0 } }],
        score: { left: 0, right: 0 },
      }),
      matchState({
        tick: 101,
        fireballs: [],
        score: { left: 0, right: 0 },
      }),
    );
    expect(events).toEqual([
      { kind: "projectile-missed", at: { x: COURT_WIDTH - PADDLE_INSET, y: 9 } },
    ]);
  });

  it("reports an icicle that froze nobody as a fizzle", () => {
    // The icicle crossed the plane but iced no paddle: it spent itself on the
    // empty plane, a dodge's quiet fizzle.
    const events = deriveEvents(
      matchState({
        tick: 100,
        icicles: [{ pos: { x: 30, y: 9 }, vel: { x: 120, y: 0 } }],
        right_paddle: { frozen_ticks: 0 },
      }),
      matchState({
        tick: 101,
        icicles: [],
        right_paddle: { frozen_ticks: 0 },
      }),
    );
    expect(events).toEqual([
      { kind: "projectile-missed", at: { x: COURT_WIDTH - PADDLE_INSET, y: 9 } },
    ]);
  });

  it("stays silent for a projectile still in flight", () => {
    // The shot has not crossed the plane: nothing landed, nothing fizzled.
    const events = deriveEvents(
      matchState({ tick: 100, fireballs: [{ pos: { x: 10, y: 9 }, vel: { x: 60, y: 0 } }] }),
      matchState({ tick: 101, fireballs: [{ pos: { x: 11, y: 9 }, vel: { x: 60, y: 0 } }] }),
    );
    expect(events).toEqual([]);
  });

  it("stays silent for a projectile a point cleared before it arrived", () => {
    // The fireball was cleared beneath a point, not landed on the plane: the
    // score burst covers it, and no projectile event fires.
    const events = deriveEvents(
      matchState({
        tick: 100,
        fireballs: [{ pos: { x: 10, y: 9 }, vel: { x: 60, y: 0 } }],
        score: { left: 0, right: 0 },
      }),
      matchState({
        tick: 101,
        fireballs: [],
        score: { left: 1, right: 0 },
      }),
    );
    expect(events).toEqual([{ kind: "score", scorer: "left", at: { x: COURT_WIDTH, y: 9 } }]);
  });
});
