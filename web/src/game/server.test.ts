import { beforeEach, describe, expect, it, vi } from "vitest";

// The wasm bindings are a build artifact (`make wasm`); stand in for them so
// the prediction loop can be tested without a wasm runtime.
const { calls, FakeGame } = vi.hoisted(() => {
  const calls = {
    ticked: [] as boolean[][],
    reconciled: [] as string[],
    freed: 0,
  };
  class FakeGame {
    static with_config(_configJson: string, _seed: bigint): FakeGame {
      return new FakeGame();
    }
    reconcile(json: string): boolean {
      calls.reconciled.push(json);
      return true;
    }
    tick(
      leftUp: boolean,
      leftDown: boolean,
      leftAction: boolean,
      rightUp: boolean,
      rightDown: boolean,
      rightAction: boolean,
    ): void {
      calls.ticked.push([leftUp, leftDown, leftAction, rightUp, rightDown, rightAction]);
    }
    state_json(): string {
      return JSON.stringify({
        tick: calls.ticked.length,
        status: "Playing",
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 }],
        bricks: [],
        brick_wave_ticks: 240,
        left_paddle: {
          y: 9,
          height: 4,
          effects: [],
          buffs: [],
          frozen_ticks: 0,
          action_held: false,
          shield_ticks: 0,
        },
        right_paddle: {
          y: 9,
          height: 4,
          effects: [],
          buffs: [],
          frozen_ticks: 0,
          action_held: false,
          shield_ticks: 0,
        },
        score: { left: 0, right: 0 },
        serve_ticks: 0,
        serve_right: true,
        power_ups: [],
        spawn_ticks: 400,
        spawn_rng: 1,
        icicles: [],
        fireballs: [],
        magnets: [],
        buff_pickups: [],
        buff_spawn_ticks: 400,
        nitro_ticks: 0,
        config: DEFAULT_CONFIG,
      });
    }
    free(): void {
      calls.freed += 1;
    }
  }
  return { calls, FakeGame };
});

vi.mock("../wasm/riposte_wasm", () => ({
  default: vi.fn(async () => undefined),
  Game: FakeGame,
}));

import type { GameState, MatchConfig } from "../protocol";
import { DEFAULT_SETTINGS, toConfig } from "../settings";
import { ServerMatch } from "./server";

const DEFAULT_CONFIG: MatchConfig = toConfig(DEFAULT_SETTINGS);

const snapshot = (): GameState => ({
  tick: 7,
  status: "Playing",
  balls: [{ pos: { x: 16, y: 9 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 }],
  bricks: [],
  brick_wave_ticks: 240,
  left_paddle: {
    y: 9,
    height: 4,
    effects: [],
    buffs: [],
    frozen_ticks: 0,
    action_held: false,
    shield_ticks: 0,
  },
  right_paddle: {
    y: 9,
    height: 4,
    effects: [],
    buffs: [],
    frozen_ticks: 0,
    action_held: false,
    shield_ticks: 0,
  },
  score: { left: 0, right: 0 },
  serve_ticks: 0,
  serve_right: true,
  power_ups: [],
  spawn_ticks: 400,
  spawn_rng: 1,
  icicles: [],
  fireballs: [],
  magnets: [],
  buff_pickups: [],
  buff_spawn_ticks: 400,
  nitro_ticks: 0,
  config: DEFAULT_CONFIG,
});

describe("ServerMatch", () => {
  beforeEach(() => {
    calls.ticked.length = 0;
    calls.reconciled.length = 0;
    calls.freed = 0;
  });

  it("predicts nothing until the welcome identifies the player", async () => {
    const match = await ServerMatch.create(DEFAULT_CONFIG);
    expect(match.advance(performance.now() + 40)).toBeNull();
    expect(calls.ticked).toHaveLength(0);
  });

  it("steps the prediction with the player's own input, opponent neutral", async () => {
    const match = await ServerMatch.create(DEFAULT_CONFIG);
    match.setPlayer(0);
    match.setInput({ up: true, down: false, action: false });
    match.advance(performance.now() + 40); // ~2 ticks at 60Hz
    expect(calls.ticked).toHaveLength(2);
    // Player 1 owns the left paddle; the right paddle is held neutral.
    expect(calls.ticked[0]).toEqual([true, false, false, false, false, false]);
    expect(calls.ticked[1]).toEqual([true, false, false, false, false, false]);
  });

  it("maps player 2 to the right paddle", async () => {
    const match = await ServerMatch.create(DEFAULT_CONFIG);
    match.setPlayer(1);
    match.setInput({ up: false, down: true, action: false });
    match.advance(performance.now() + 40);
    expect(calls.ticked).toHaveLength(2);
    // Player 2 owns the right paddle; the left paddle is held neutral.
    expect(calls.ticked[0]).toEqual([false, false, false, false, true, false]);
  });

  it("re-anchors to every authoritative snapshot", async () => {
    const match = await ServerMatch.create(DEFAULT_CONFIG);
    match.setPlayer(0);
    const state = snapshot();
    match.reconcile(state);
    expect(calls.reconciled).toEqual([JSON.stringify(state)]);
  });

  it("returns the predicted state for rendering", async () => {
    const match = await ServerMatch.create(DEFAULT_CONFIG);
    match.setPlayer(0);
    const state = match.advance(performance.now() + 40);
    expect(state).not.toBeNull();
    expect(state?.status).toBe("Playing");
  });

  it("frees the WASM match on dispose", async () => {
    const match = await ServerMatch.create(DEFAULT_CONFIG);
    match.setPlayer(0);
    match.dispose();
    expect(calls.freed).toBe(1);
    // A disposed match no longer steps.
    match.advance(performance.now() + 40);
    expect(calls.ticked).toHaveLength(0);
  });
});
