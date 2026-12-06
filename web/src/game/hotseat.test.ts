import { beforeEach, describe, expect, it, vi } from "vitest";

// The wasm bindings are a build artifact (`make wasm`); stand in for them so
// the fixed-timestep loop logic can be tested without a wasm runtime.
const { calls, FakeGame, setFinished } = vi.hoisted(() => {
  const calls = {
    seeded: [] as bigint[],
    started: [] as boolean[],
    ticked: [] as boolean[][],
    freed: 0,
  };
  let finished = false;
  class FakeGame {
    static with_seed(seed: bigint): FakeGame {
      calls.seeded.push(seed);
      return new FakeGame();
    }
    start(serveRight: boolean): void {
      calls.started.push(serveRight);
    }
    tick(leftUp: boolean, leftDown: boolean, rightUp: boolean, rightDown: boolean): void {
      calls.ticked.push([leftUp, leftDown, rightUp, rightDown]);
    }
    state_json(): string {
      return JSON.stringify({
        tick: calls.ticked.length,
        status: finished ? "Finished" : "Playing",
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 16, y: 0 }, toxic_ticks: 0 }],
        left_paddle: { y: 9, height: 4, effects: [] },
        right_paddle: { y: 9, height: 4, effects: [] },
        score: { left: 0, right: 0 },
        serve_ticks: 0,
        serve_right: true,
        power_ups: [],
        spawn_ticks: 400,
        spawn_rng: 1,
      });
    }
    free(): void {
      calls.freed += 1;
    }
  }
  const setFinished = (value: boolean): void => {
    finished = value;
  };
  return { calls, FakeGame, setFinished };
});

vi.mock("../wasm/riposte_wasm", () => ({
  default: vi.fn(async () => undefined),
  Game: FakeGame,
}));

import { HotseatMatch } from "./hotseat";

describe("HotseatMatch", () => {
  beforeEach(() => {
    calls.seeded.length = 0;
    calls.started.length = 0;
    calls.ticked.length = 0;
    calls.freed = 0;
    setFinished(false);
  });

  it("seeds the match from the browser's clock", async () => {
    await HotseatMatch.create();
    expect(calls.seeded).toHaveLength(1);
    // The seed is a whole number below 2^53 — the browser's randomness,
    // bound for the core's spawning RNG (ADR 0013).
    const seed = calls.seeded[0];
    expect(seed).toBeGreaterThan(0n);
    expect(seed).toBeLessThan(BigInt(Number.MAX_SAFE_INTEGER));
  });

  it("starts serving toward player 2 and frees on dispose", async () => {
    const match = await HotseatMatch.create();
    match.start();
    expect(calls.started).toEqual([true]);
    match.dispose();
    expect(calls.freed).toBe(1);
  });

  it("does not step when the frame is shorter than one tick", async () => {
    const match = await HotseatMatch.create();
    match.start();
    match.advance(performance.now() + 8); // below the ~16.7ms tick
    expect(calls.ticked).toHaveLength(0);
  });

  it("steps the sim at the fixed tick rate", async () => {
    const match = await HotseatMatch.create();
    match.start();
    match.advance(performance.now() + 40); // ~2 ticks at 60Hz
    expect(calls.ticked).toHaveLength(2);
  });

  it("caps catch-up after a stalled frame and drops the backlog", async () => {
    const match = await HotseatMatch.create();
    match.start();
    match.advance(performance.now() + 5_000); // a backgrounded tab
    expect(calls.ticked).toHaveLength(8); // capped, not 300
    match.advance(performance.now() + 10_000);
    expect(calls.ticked).toHaveLength(16); // backlog dropped, not replayed
  });

  it("passes both paddles' intent to the sim", async () => {
    const match = await HotseatMatch.create();
    match.start();
    match.setInputs({ up: true, down: false }, { up: false, down: true });
    match.advance(performance.now() + 40);
    expect(calls.ticked[0]).toEqual([true, false, false, true]);
  });

  it("stops stepping once the match is finished", async () => {
    setFinished(true);
    const match = await HotseatMatch.create();
    match.start();
    match.advance(performance.now() + 40);
    const afterFinish = calls.ticked.length;
    match.advance(performance.now() + 400);
    expect(calls.ticked).toHaveLength(afterFinish);
  });
});
