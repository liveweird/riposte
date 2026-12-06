import { beforeEach, describe, expect, it, vi } from "vitest";

// The wasm bindings are a build artifact (`make wasm`); stand in for them so
// the match lifecycle can be tested without a wasm runtime.
const { calls, FakeCpuGame, setFinished } = vi.hoisted(() => {
  const calls = {
    constructed: [] as [number, number][],
    started: [] as boolean[],
    ticked: [] as boolean[][],
    freed: 0,
  };
  let finished = false;
  class FakeCpuGame {
    constructor(difficulty: number, seed: number) {
      calls.constructed.push([difficulty, seed]);
    }
    start(serveRight: boolean): void {
      calls.started.push(serveRight);
    }
    tick(humanUp: boolean, humanDown: boolean): void {
      calls.ticked.push([humanUp, humanDown]);
    }
    state_json(): string {
      return JSON.stringify({
        tick: calls.ticked.length,
        status: finished ? "Finished" : "Playing",
        ball: { pos: { x: 16, y: 9 }, vel: { x: 16, y: 0 } },
        left_paddle: { y: 9 },
        right_paddle: { y: 9 },
        score: { left: 0, right: 0 },
      });
    }
    free(): void {
      calls.freed += 1;
    }
  }
  const setFinished = (value: boolean): void => {
    finished = value;
  };
  return { calls, FakeCpuGame, setFinished };
});

vi.mock("../wasm/riposte_wasm", () => ({
  default: vi.fn(async () => undefined),
  CpuGame: FakeCpuGame,
  Difficulty: { Easy: 0, Medium: 1, Hard: 2 },
}));

import { Difficulty } from "../wasm/riposte_wasm";
import { CpuMatch } from "./cpu";

describe("CpuMatch", () => {
  beforeEach(() => {
    calls.constructed.length = 0;
    calls.started.length = 0;
    calls.ticked.length = 0;
    calls.freed = 0;
    setFinished(false);
  });

  it("creates the match at the chosen difficulty and serves toward the human", async () => {
    const match = await CpuMatch.create("hard");
    match.start();
    expect(calls.constructed).toHaveLength(1);
    expect(calls.constructed[0][0]).toBe(Difficulty.Hard);
    expect(calls.started).toEqual([false]);
    match.dispose();
    expect(calls.freed).toBe(1);
  });

  it("seeds the CPU within the u32 range", async () => {
    await CpuMatch.create("easy");
    const seed = calls.constructed[0][1];
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThan(2 ** 32);
  });

  it("steps the sim at the fixed tick rate with the human's intent", async () => {
    const match = await CpuMatch.create("medium");
    match.start();
    match.setHuman({ up: true, down: false });
    match.advance(performance.now() + 40); // ~2 ticks at 60Hz
    expect(calls.ticked).toHaveLength(2);
    expect(calls.ticked[0]).toEqual([true, false]);
  });

  it("stops stepping once the match is finished", async () => {
    setFinished(true);
    const match = await CpuMatch.create("medium");
    match.start();
    match.advance(performance.now() + 40);
    const afterFinish = calls.ticked.length;
    match.advance(performance.now() + 400);
    expect(calls.ticked).toHaveLength(afterFinish);
  });
});
