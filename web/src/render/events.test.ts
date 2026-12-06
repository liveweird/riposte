import { describe, expect, it } from "vitest";
import { COURT_WIDTH } from "../constants";
import { deriveEvents } from "./events";
import { matchState } from "./fixture";

describe("deriveEvents", () => {
  it("reports a left paddle hit when horizontal travel reverses", () => {
    const events = deriveEvents(
      matchState({ ball: { pos: { x: 1.4, y: 9 }, vel: { x: -16, y: 4 } } }),
      matchState({ ball: { pos: { x: 1.4, y: 9 }, vel: { x: 15, y: -6 } } }),
    );
    expect(events).toEqual([{ kind: "paddle-hit", side: "left", at: { x: 1.4, y: 9 } }]);
  });

  it("reports a right paddle hit", () => {
    const events = deriveEvents(
      matchState({ ball: { pos: { x: 30.6, y: 9 }, vel: { x: 16, y: -4 } } }),
      matchState({ ball: { pos: { x: 30.6, y: 9 }, vel: { x: -15, y: 6 } } }),
    );
    expect(events).toEqual([{ kind: "paddle-hit", side: "right", at: { x: 30.6, y: 9 } }]);
  });

  it("reports a wall bounce when only vertical travel reverses", () => {
    const events = deriveEvents(
      matchState({ ball: { pos: { x: 16, y: 0.4 }, vel: { x: 16, y: 8 } } }),
      matchState({ ball: { pos: { x: 16, y: 0.4 }, vel: { x: 16, y: -8 } } }),
    );
    expect(events).toEqual([{ kind: "wall-bounce", at: { x: 16, y: 0.4 } }]);
  });

  it("lets the paddle hit speak for a rebound that also flips vertical travel", () => {
    // A rebound rewrites the whole velocity, so the y flip is part of the hit,
    // not a separate wall bounce.
    const events = deriveEvents(
      matchState({ ball: { pos: { x: 1.4, y: 9 }, vel: { x: -16, y: -8 } } }),
      matchState({ ball: { pos: { x: 1.4, y: 9 }, vel: { x: 15, y: 8 } } }),
    );
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe("paddle-hit");
  });

  it("reports the serve when the ball leaves rest", () => {
    const events = deriveEvents(
      matchState({ ball: { pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 } }, serve_ticks: 10 }),
      matchState({ ball: { pos: { x: 16, y: 9 }, vel: { x: 16, y: 0 } }, serve_ticks: 0 }),
    );
    // Rest -> motion is exact: only the serve starts the ball.
    expect(events).toEqual([{ kind: "serve" }]);
  });

  it("reports a point for the scoring side, at the edge the ball left", () => {
    const events = deriveEvents(
      matchState({
        ball: { pos: { x: -0.1, y: 3 }, vel: { x: -16, y: 0 } },
        score: { left: 0, right: 0 },
      }),
      matchState({
        ball: { pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 } },
        score: { left: 1, right: 0 },
      }),
    );
    // Left scored: the ball crossed the right edge.
    expect(events).toEqual([{ kind: "score", scorer: "left", at: { x: COURT_WIDTH, y: 3 } }]);
  });

  it("reports a conceded point at the left edge", () => {
    const events = deriveEvents(
      matchState({
        ball: { pos: { x: 32.1, y: 5 }, vel: { x: 16, y: 0 } },
        score: { left: 0, right: 0 },
      }),
      matchState({
        ball: { pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 } },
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
      matchState({ ball: { pos: { x: -0.2, y: 0.5 }, vel: { x: -16, y: -8 } } }),
      matchState({
        ball: { pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 } },
        score: { left: 1, right: 0 },
      }),
    );
    expect(events).toEqual([{ kind: "score", scorer: "left", at: { x: COURT_WIDTH, y: 0.5 } }]);
  });
});
