import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  BALL_RADIUS,
  BALL_SPEED,
  COURT_HEIGHT,
  COURT_WIDTH,
  MAGNET_RANGE,
  MAX_BALL_SPEED,
  PADDLE_HEIGHT,
  PADDLE_INSET,
} from "../constants";
import { DEFAULT_SETTINGS, toConfig } from "../settings";
import { Effects } from "./effects";
import type { GameEvent } from "./events";
import { matchState } from "./fixture";
import { REPLAY_TICKS, Replay } from "./replay";
import { GameScene, paddleLook, WALL_HEIGHT, WALL_THICKNESS } from "./scene";

const ASPECT = 960 / 540;
const point: Extract<GameEvent, { kind: "score" }> = {
  kind: "score",
  scorer: "right",
  at: { x: 0, y: 9 },
};

/** A replay with a recorded rally and a fired playback: one ball crossing the
 * court toward the edge it leaves, recorded over the full replay window. */
function firedReplay(): Replay {
  const replay = new Replay();
  for (let i = 0; i < REPLAY_TICKS; i += 1) {
    replay.record(
      matchState({
        tick: i,
        balls: [{ pos: { x: 28 - i * 0.3, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 }],
      }),
    );
  }
  replay.fire(point);
  return replay;
}

describe("paddleLook", () => {
  it("leaves a plain paddle plain", () => {
    const look = paddleLook([], 0);
    expect(look.color).toBe(0xf5f5f5);
    expect(look.opacity).toBe(1);
    expect(look.emissiveIntensity).toBe(0);
  });

  it("freezes a slowed paddle: icy, semi-transparent", () => {
    const look = paddleLook([{ kind: "paddle_slower", ticks: 100 }], 0);
    expect(look.opacity).toBeLessThan(1);
    expect(look.color).not.toBe(0xf5f5f5);
  });

  it("ices a paddle frozen by an icicle, even with no effects running", () => {
    // The freeze is its own signal: frozen ticks alone frost the paddle.
    const look = paddleLook([], 0, 60);
    expect(look.opacity).toBeLessThan(1);
    expect(look.color).not.toBe(0xf5f5f5);
  });

  it("charges a sped-up paddle: hot and pulsing with the tick", () => {
    const effect = { kind: "paddle_faster" as const, ticks: 100 };
    const at = paddleLook([effect], 0);
    const later = paddleLook([effect], 30);
    expect(at.emissive).toBe(0xff7733);
    expect(at.emissiveIntensity).not.toBe(later.emissiveIntensity);
    // The pulse stays within its band.
    for (let tick = 0; tick < 60; tick += 1) {
      const intensity = paddleLook([effect], tick).emissiveIntensity;
      expect(intensity).toBeGreaterThanOrEqual(0.5);
      expect(intensity).toBeLessThanOrEqual(1);
    }
  });

  it("pulses a reversed paddle: the debuff owns the glow, over the charge", () => {
    const effect = { kind: "controls_reversed" as const, ticks: 100 };
    const at = paddleLook([effect], 0);
    const later = paddleLook([effect], 30);
    expect(at.emissive).toBe(0xff4499);
    expect(at.emissiveIntensity).not.toBe(later.emissiveIntensity);
    // The pulse stays within its band.
    for (let tick = 0; tick < 60; tick += 1) {
      const intensity = paddleLook([effect], tick).emissiveIntensity;
      expect(intensity).toBeGreaterThanOrEqual(0.4);
      expect(intensity).toBeLessThanOrEqual(0.9);
    }
    // The debuff is the loudest signal: with the charge running too, it owns
    // the glow rather than the charge's hot orange.
    const both = paddleLook(
      [
        { kind: "paddle_faster" as const, ticks: 100 },
        { kind: "controls_reversed" as const, ticks: 100 },
      ],
      0,
    );
    expect(both.emissive).toBe(0xff4499);
  });

  it("tints the paddle with the gem hues of its other effects", () => {
    const look = paddleLook([{ kind: "paddle_longer", ticks: 100 }], 0);
    // The gem hue of paddle_longer is green; the tint leans that way.
    const green = (look.emissive >> 8) & 0xff;
    const red = (look.emissive >> 16) & 0xff;
    expect(green).toBeGreaterThan(red);
    expect(look.emissiveIntensity).toBeGreaterThan(0);
  });
});

describe("GameScene", () => {
  it("builds headlessly with a perspective camera", () => {
    const scene = new GameScene(ASPECT);
    expect(scene.camera).toBeInstanceOf(THREE.PerspectiveCamera);
    expect(scene.camera.fov).toBe(50);
    expect(scene.scene.children.length).toBeGreaterThan(0);
  });

  it("fits the whole court in frame", () => {
    // The fit envelope: the court corners and the wall tops, at floor and
    // object height. If this fails, the camera constants need retuning.
    const scene = new GameScene(ASPECT);
    scene.camera.updateMatrixWorld(); // headless: no render loop to do it
    const halfWidth = COURT_WIDTH / 2 + WALL_THICKNESS;
    const halfHeight = COURT_HEIGHT / 2 + WALL_THICKNESS;
    for (const x of [-halfWidth, 0, halfWidth]) {
      for (const y of [-halfHeight, 0, halfHeight]) {
        for (const z of [0, WALL_HEIGHT]) {
          const ndc = new THREE.Vector3(x, y, z).project(scene.camera);
          expect(Math.abs(ndc.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(ndc.y)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("places the paddles and balls from a snapshot", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        balls: [
          { pos: { x: 20, y: 13 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 },
          { pos: { x: 8, y: 4 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 },
        ],
        left_paddle: { y: 4, height: PADDLE_HEIGHT, effects: [] },
        right_paddle: { y: 14, height: PADDLE_HEIGHT, effects: [] },
      }),
      new Effects(),
    );
    expect(scene.balls).toHaveLength(2);
    expect(scene.balls[0].position.x).toBeCloseTo(20 - COURT_WIDTH / 2);
    expect(scene.balls[0].position.y).toBeCloseTo(13 - 9);
    expect(scene.balls[0].position.z).toBeCloseTo(BALL_RADIUS);
    expect(scene.balls[1].position.x).toBeCloseTo(8 - COURT_WIDTH / 2);
    expect(scene.leftPaddle.position.x).toBeCloseTo(PADDLE_INSET - COURT_WIDTH / 2);
    expect(scene.leftPaddle.position.y).toBeCloseTo(4 - 9);
    expect(scene.rightPaddle.position.y).toBeCloseTo(14 - 9);
  });

  it("scales the paddles to their live height", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        left_paddle: { y: 9, height: PADDLE_HEIGHT * 1.5, effects: [] },
        right_paddle: { y: 9, height: PADDLE_HEIGHT * 0.6, effects: [] },
      }),
      new Effects(),
    );
    expect(scene.leftPaddle.scale.y).toBeCloseTo(1.5);
    expect(scene.rightPaddle.scale.y).toBeCloseTo(0.6);
  });

  it("dresses each paddle in the look its effects earn", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        left_paddle: {
          y: 9,
          height: PADDLE_HEIGHT,
          effects: [{ kind: "paddle_slower", ticks: 100 }],
        },
        right_paddle: {
          y: 9,
          height: PADDLE_HEIGHT,
          effects: [{ kind: "paddle_faster", ticks: 100 }],
        },
      }),
      new Effects(),
    );
    const left = scene.leftPaddle.material as THREE.MeshStandardMaterial;
    const right = scene.rightPaddle.material as THREE.MeshStandardMaterial;
    // The slowed paddle is frozen: semi-transparent and off-white.
    expect(left.opacity).toBeLessThan(1);
    expect(left.color.getHex()).not.toBe(0xf5f5f5);
    // The sped-up paddle is charged: hot orange glow.
    expect(right.emissive.getHex()).toBe(0xff7733);
    expect(right.opacity).toBe(1);
  });

  it("tints the toxic ball and hides surplus pool meshes", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        balls: [
          { pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 600, spin: 0 },
          { pos: { x: 8, y: 4 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 },
        ],
      }),
      new Effects(),
    );
    const material = scene.balls[0].material as THREE.MeshStandardMaterial;
    expect(material.color.getHex()).toBe(0x77ff33);
    // The ordinary ball keeps its own look: each mesh owns its material.
    expect((scene.balls[1].material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xffffff);
    // A later snapshot with fewer balls hides the surplus, never drops it.
    scene.sync(matchState(), new Effects());
    expect(scene.balls).toHaveLength(2);
    expect(scene.balls[0].visible).toBe(true);
    expect(scene.balls[1].visible).toBe(false);
  });

  it("runs the ball hot with its speed", () => {
    const scene = new GameScene(ASPECT);
    // A ball at serve speed glows cool; one at top speed runs red-hot.
    scene.sync(
      matchState({
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: BALL_SPEED, y: 0 }, toxic_ticks: 0, spin: 0 }],
      }),
      new Effects(),
    );
    const cold = (scene.balls[0].material as THREE.MeshStandardMaterial).emissive.getHex();
    scene.sync(
      matchState({
        balls: [
          { pos: { x: 16, y: 9 }, vel: { x: MAX_BALL_SPEED, y: 0 }, toxic_ticks: 0, spin: 0 },
        ],
      }),
      new Effects(),
    );
    const hot = (scene.balls[0].material as THREE.MeshStandardMaterial).emissive.getHex();
    expect(cold).toBe(0x6688cc);
    expect(hot).toBe(0xff5522);
    // The glow's strength rises with the heat, too.
    const intensity = (scene.balls[0].material as THREE.MeshStandardMaterial).emissiveIntensity;
    expect(intensity).toBeGreaterThan(0.5);
  });

  it("drips poison from the toxic ball and no other", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        tick: 10,
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 600, spin: 0 }],
      }),
      new Effects(),
    );
    // One drip per cursed ball, falling below it and fading as they go.
    expect(scene.drips).toHaveLength(5);
    expect(scene.drips.every((drip) => drip.visible)).toBe(true);
    for (const drip of scene.drips) {
      expect(drip.position.y).toBeLessThan(9 - COURT_HEIGHT / 2);
      const material = drip.material as THREE.MeshStandardMaterial;
      expect(material.opacity).toBeGreaterThanOrEqual(0);
      expect(material.opacity).toBeLessThanOrEqual(1);
    }
    // An ordinary ball drips nothing: the surplus hides, the pool stays.
    scene.sync(matchState(), new Effects());
    expect(scene.drips).toHaveLength(5);
    expect(scene.drips.every((drip) => !drip.visible)).toBe(true);
  });

  it("dresses each power-up in the themed mesh its kind wears", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        power_ups: [
          { kind: "paddle_longer", pos: { x: 12, y: 6 }, ticks: 700 },
          { kind: "toxic_ball", pos: { x: 22, y: 12 }, ticks: 700 },
        ],
      }),
      new Effects(),
    );
    expect(scene.powerUps).toHaveLength(2);
    expect(scene.powerUps[0].position.x).toBeCloseTo(12 - COURT_WIDTH / 2);
    expect(scene.powerUps[0].position.y).toBeCloseTo(6 - 9);
    // The slot wears its kind's form: a child mesh in the kind's hue.
    expect(scene.powerUps[0].userData.kind).toBe("paddle_longer");
    const material = (scene.powerUps[0].children[0] as THREE.Mesh)
      .material as THREE.MeshStandardMaterial;
    expect(material.emissiveIntensity).toBeGreaterThan(0);
    expect(material.color.getHex()).toBe(0x44dd77);
    // The kinds differ: the forms are coloured by kind, so they read at a
    // glance.
    expect(scene.powerUps[1].userData.kind).toBe("toxic_ball");
    const other = (scene.powerUps[1].children[0] as THREE.Mesh)
      .material as THREE.MeshStandardMaterial;
    expect(other.color.getHex()).toBe(0x77ff33);
  });

  it("rebuilds the slot when its kind changes", () => {
    const scene = new GameScene(ASPECT);
    // A cluster wears three balls...
    scene.sync(
      matchState({ power_ups: [{ kind: "extra_ball", pos: { x: 12, y: 6 }, ticks: 700 }] }),
      new Effects(),
    );
    const slot = scene.powerUps[0];
    expect(slot.children).toHaveLength(3);
    // ...the same slot, a different kind: rebuilt in the new kind's form, the
    // surplus children gone.
    scene.sync(
      matchState({ power_ups: [{ kind: "toxic_ball", pos: { x: 12, y: 6 }, ticks: 700 }] }),
      new Effects(),
    );
    expect(slot.userData.kind).toBe("toxic_ball");
    expect(slot.children).toHaveLength(1);
    const material = (slot.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    expect(material.color.getHex()).toBe(0x77ff33);
  });

  it("turns each drifting power-up's slow tumble by the match tick", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        tick: 60,
        power_ups: [{ kind: "toxic_ball", pos: { x: 12, y: 6 }, ticks: 700 }],
      }),
      new Effects(),
    );
    const slot = scene.powerUps[0];
    // The tumble turns about every axis: no still gem, no single-axis spin.
    expect(slot.rotation.x).not.toBe(0);
    expect(slot.rotation.y).not.toBe(0);
    expect(slot.rotation.z).not.toBe(0);
    // The tumble is the tick's: a later tick has turned the gem further.
    const turned = slot.rotation.y;
    scene.sync(
      matchState({
        tick: 120,
        power_ups: [{ kind: "toxic_ball", pos: { x: 12, y: 6 }, ticks: 700 }],
      }),
      new Effects(),
    );
    expect(scene.powerUps[0].rotation.y).not.toBe(turned);
  });

  it("places one icy shard per icicle in flight, tipped where it flies", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        icicles: [
          { pos: { x: 10, y: 6 }, vel: { x: 30, y: 0 } },
          { pos: { x: 20, y: 12 }, vel: { x: -30, y: 0 } },
        ],
      }),
      new Effects(),
    );
    expect(scene.icicles).toHaveLength(2);
    expect(scene.icicles[0].position.x).toBeCloseTo(10 - COURT_WIDTH / 2);
    expect(scene.icicles[0].position.y).toBeCloseTo(6 - 9);
    // A right-bound shard tips right; a left-bound one tips left.
    expect(scene.icicles[0].rotation.z).toBeCloseTo(-Math.PI / 2);
    expect(scene.icicles[1].rotation.z).toBeCloseTo(Math.PI / 2);
    // A later snapshot with fewer icicles hides the surplus, never drops it.
    scene.sync(
      matchState({ icicles: [{ pos: { x: 10, y: 6 }, vel: { x: 30, y: 0 } }] }),
      new Effects(),
    );
    expect(scene.icicles).toHaveLength(2);
    expect(scene.icicles[0].visible).toBe(true);
    expect(scene.icicles[1].visible).toBe(false);
  });

  it("places one sphere of fire per fireball in flight, hiding the surplus", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        fireballs: [
          { pos: { x: 10, y: 6 }, vel: { x: 30, y: 0 } },
          { pos: { x: 20, y: 12 }, vel: { x: -30, y: 0 } },
        ],
      }),
      new Effects(),
    );
    expect(scene.fireballs).toHaveLength(2);
    expect(scene.fireballs[0].position.x).toBeCloseTo(10 - COURT_WIDTH / 2);
    expect(scene.fireballs[0].position.y).toBeCloseTo(6 - 9);
    const material = scene.fireballs[0].material as THREE.MeshStandardMaterial;
    expect(material.emissiveIntensity).toBeGreaterThan(0);
    // A later snapshot with fewer fireballs hides the surplus, never drops it.
    scene.sync(
      matchState({ fireballs: [{ pos: { x: 10, y: 6 }, vel: { x: 30, y: 0 } }] }),
      new Effects(),
    );
    expect(scene.fireballs).toHaveLength(2);
    expect(scene.fireballs[0].visible).toBe(true);
    expect(scene.fireballs[1].visible).toBe(false);
  });

  it("dresses each buff pickup in its themed mesh, hiding the surplus", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({ buff_pickups: [{ kind: "freeze", pos: { x: 14, y: 8 }, ticks: 700 }] }),
      new Effects(),
    );
    expect(scene.buffPickups).toHaveLength(1);
    expect(scene.buffPickups[0].position.x).toBeCloseTo(14 - COURT_WIDTH / 2);
    expect(scene.buffPickups[0].position.y).toBeCloseTo(8 - 9);
    // The slot wears the freeze's form: the icicle, in the buff's frost hue.
    expect(scene.buffPickups[0].userData.kind).toBe("freeze");
    const material = (scene.buffPickups[0].children[0] as THREE.Mesh)
      .material as THREE.MeshStandardMaterial;
    expect(material.emissiveIntensity).toBeGreaterThan(0);
    expect(material.color.getHex()).toBe(0xa8d8f0);
    // A later snapshot with no pickups hides the surplus, never drops it.
    scene.sync(matchState(), new Effects());
    expect(scene.buffPickups).toHaveLength(1);
    expect(scene.buffPickups[0].visible).toBe(false);
  });

  it("raises the wall exactly while its paddle carries the effect", () => {
    const scene = new GameScene(ASPECT);
    const wall = { kind: "wall" as const, ticks: 480 };
    scene.sync(matchState(), new Effects());
    expect(scene.leftWall.visible).toBe(false);
    expect(scene.rightWall.visible).toBe(false);
    scene.sync(
      matchState({ left_paddle: { y: 9, height: PADDLE_HEIGHT, effects: [wall] } }),
      new Effects(),
    );
    expect(scene.leftWall.visible).toBe(true);
    expect(scene.rightWall.visible).toBe(false);
  });

  it("places one floating magnet per deployed field, hiding its surplus", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(matchState(), new Effects());
    expect(scene.magnetFields).toHaveLength(0);
    expect(scene.magnetOrbs).toHaveLength(0);
    scene.sync(
      matchState({
        magnets: [{ pos: { x: 16, y: 9 }, attracting: true, ticks: 100 }],
      }),
      new Effects(),
    );
    expect(scene.magnetFields).toHaveLength(1);
    expect(scene.magnetOrbs).toHaveLength(1);
    expect(scene.magnetFields[0].visible).toBe(true);
    expect(scene.magnetOrbs[0].visible).toBe(true);
    // A later snapshot with no magnets hides the surplus, never drops it.
    scene.sync(matchState(), new Effects());
    expect(scene.magnetFields).toHaveLength(1);
    expect(scene.magnetFields[0].visible).toBe(false);
    expect(scene.magnetOrbs).toHaveLength(1);
    expect(scene.magnetOrbs[0].visible).toBe(false);
  });

  it("centres the field and orb on the magnet and colours them by polarity", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        magnets: [{ pos: { x: 20, y: 12 }, attracting: false, ticks: 100 }],
      }),
      new Effects(),
    );
    // The field and the orb centre on the magnet's position.
    expect(scene.magnetFields[0].position.x).toBeCloseTo(20 - COURT_WIDTH / 2);
    expect(scene.magnetFields[0].position.y).toBeCloseTo(12 - COURT_HEIGHT / 2);
    expect(scene.magnetOrbs[0].position.x).toBeCloseTo(20 - COURT_WIDTH / 2);
    expect(scene.magnetOrbs[0].position.y).toBeCloseTo(12 - COURT_HEIGHT / 2);
    // The repel magnet is hot; the pull's is cool — the two read apart.
    const fieldMaterial = scene.magnetFields[0].material as THREE.MeshBasicMaterial;
    expect(fieldMaterial.color.getHex()).toBe(0xee44ff);
    const orbMaterial = scene.magnetOrbs[0].material as THREE.MeshStandardMaterial;
    expect(orbMaterial.color.getHex()).toBe(0xee44ff);
  });

  it("scales the field disc to the config's reach", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        magnets: [{ pos: { x: 16, y: 9 }, attracting: true, ticks: 100 }],
        config: { ...toConfig(DEFAULT_SETTINGS), magnet_range: 12 },
      }),
      new Effects(),
    );
    // The disc is built at the standing reach; a doubled reach doubles the
    // drawn field, so the renderer never draws a stale reach (ADR 0029).
    expect(scene.magnetFields[0].scale.x).toBeCloseTo(12 / MAGNET_RANGE);
    expect(scene.magnetFields[0].scale.y).toBeCloseTo(12 / MAGNET_RANGE);
  });

  it("places one block per standing brick, scaled to the snapshot", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        bricks: [
          { pos: { x: 16, y: 6.25 }, width: 1.4, height: 1.5, ghost_ticks: 0 },
          { pos: { x: 16, y: 11.75 }, width: 1.4, height: 1.5, ghost_ticks: 0 },
        ],
      }),
      new Effects(),
    );
    expect(scene.bricks).toHaveLength(2);
    expect(scene.bricks[0].position.x).toBeCloseTo(16 - COURT_WIDTH / 2);
    expect(scene.bricks[0].position.y).toBeCloseTo(6.25 - COURT_HEIGHT / 2);
    // The block is drawn at the size the snapshot carries, so the field the
    // player sees is exactly the field the simulation ticks.
    expect(scene.bricks[0].scale.x).toBeCloseTo(1.4);
    expect(scene.bricks[0].scale.y).toBeCloseTo(1.5);
    expect(scene.bricks[0].visible).toBe(true);
  });

  it("draws a ghosting brick translucent and a solid one opaque", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        bricks: [
          { pos: { x: 16, y: 6.25 }, width: 1.4, height: 1.5, ghost_ticks: 20 },
          { pos: { x: 16, y: 11.75 }, width: 1.4, height: 1.5, ghost_ticks: 0 },
        ],
      }),
      new Effects(),
    );
    // The ghosting brick is not yet solid: translucent. The solid one: opaque.
    const ghost = scene.bricks[0].material as THREE.MeshStandardMaterial;
    const solid = scene.bricks[1].material as THREE.MeshStandardMaterial;
    expect(ghost.transparent).toBe(true);
    expect(ghost.opacity).toBeLessThan(1);
    expect(solid.transparent).toBe(false);
    expect(solid.opacity).toBe(1);
  });

  it("hides the surplus as the field erodes", () => {
    const scene = new GameScene(ASPECT);
    const full = Array.from({ length: 8 }, (_, row) => ({
      pos: { x: 16, y: 1.75 + row * 1.5 },
      width: 1.4,
      height: 1.5,
      ghost_ticks: 0,
    }));
    scene.sync(matchState({ bricks: full }), new Effects());
    expect(scene.bricks).toHaveLength(8);
    expect(scene.bricks.every((brick) => brick.visible)).toBe(true);
    // Erode to three: the pool stays, the surplus hides.
    scene.sync(matchState({ bricks: full.slice(0, 3) }), new Effects());
    expect(scene.bricks).toHaveLength(8);
    expect(scene.bricks.slice(0, 3).every((brick) => brick.visible)).toBe(true);
    expect(scene.bricks.slice(3).every((brick) => !brick.visible)).toBe(true);
  });

  it("draws no bricks for an empty field", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(matchState({ bricks: [] }), new Effects());
    expect(scene.bricks).toHaveLength(0);
  });

  it("pulses the toxic ball and resets an ordinary one", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        tick: 10,
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 600, spin: 0 }],
      }),
      new Effects(),
    );
    expect(scene.balls[0].scale.x).not.toBe(1);
    // The pooled mesh returns to an ordinary ball's still look.
    scene.sync(matchState(), new Effects());
    expect(scene.balls[0].scale.x).toBe(1);
  });

  it("keeps the camera at rest when there is no shake", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(matchState(), new Effects());
    expect(scene.camera.position.x).toBe(0);
    expect(scene.camera.position.y).toBe(-6);
    expect(scene.camera.position.z).toBe(26);
  });

  it("jitters the camera while shaking, within bounds", () => {
    const scene = new GameScene(ASPECT);
    const effects = new Effects();
    effects.fire(point); // shake = 1, amplitude 0.9
    scene.sync(matchState(), effects);
    expect(Math.abs(scene.camera.position.x)).toBeLessThanOrEqual(0.9);
    expect(Math.abs(scene.camera.position.y - -6)).toBeLessThanOrEqual(0.9);
    expect(scene.camera.position.z).toBe(26);
  });

  it("moves the camera off its base while a replay plays", () => {
    const scene = new GameScene(ASPECT);
    const replay = firedReplay();
    // Age it partway in, where the camera is leaning toward the ghost ball.
    replay.update(0.5);
    scene.sync(matchState(), new Effects(), replay);
    // Some part of the camera has left its resting pose.
    const moved =
      scene.camera.position.x !== 0 ||
      scene.camera.position.y !== -6 ||
      scene.camera.position.z !== 26 ||
      scene.camera.fov !== 50;
    expect(moved).toBe(true);
  });

  it("returns the camera to its base once the replay has played out", () => {
    const scene = new GameScene(ASPECT);
    // The resting orientation, as the constructor left it.
    const restQuat = scene.camera.quaternion.clone();

    const replay = firedReplay();
    // Play one frame mid-move, so the camera leaves its base...
    replay.update(0.5);
    scene.sync(matchState(), new Effects(), replay);
    // ...then play it out: the next frame rests the camera at its base.
    replay.update(10);
    scene.sync(matchState(), new Effects(), replay);

    expect(scene.camera.position.x).toBe(0);
    expect(scene.camera.position.y).toBe(-6);
    expect(scene.camera.position.z).toBe(26);
    expect(scene.camera.fov).toBe(50);
    // The orientation is back where the constructor left it, too.
    expect(scene.camera.quaternion.x).toBeCloseTo(restQuat.x);
    expect(scene.camera.quaternion.y).toBeCloseTo(restQuat.y);
    expect(scene.camera.quaternion.z).toBeCloseTo(restQuat.z);
    expect(scene.camera.quaternion.w).toBeCloseTo(restQuat.w);
  });

  it("composes a replay with a shake in one frame", () => {
    const scene = new GameScene(ASPECT);
    const effects = new Effects();
    effects.fire(point); // shake = 1, amplitude 0.9
    const replay = firedReplay();
    replay.update(0.5); // mid-move
    scene.sync(matchState(), effects, replay);
    // The shake never touches z, so a z offset proves the replay is in play
    // alongside it; the camera stays finite and off its base.
    expect(Math.abs(scene.camera.position.z - 26)).toBeGreaterThan(0.9);
    expect(Number.isFinite(scene.camera.position.x)).toBe(true);
    expect(Number.isFinite(scene.camera.position.y)).toBe(true);
  });

  it("draws the ghost ball while a replay plays and hides it after", () => {
    const scene = new GameScene(ASPECT);
    const replay = firedReplay();
    // With no replay, the ghost is hidden.
    scene.sync(matchState(), new Effects(), null);
    expect(scene.ghostBall.visible).toBe(false);
    // Mid-replay, the ghost is on court, tracing the recorded path.
    replay.update(0.5);
    scene.sync(matchState(), new Effects(), replay);
    expect(scene.ghostBall.visible).toBe(true);
    expect(scene.ghostBall.position.x).toBeGreaterThan(-COURT_WIDTH / 2);
    expect(scene.ghostBall.position.x).toBeLessThan(COURT_WIDTH / 2);
    expect(Number.isFinite(scene.ghostBall.position.y)).toBe(true);
    // Played out, the ghost hides again.
    replay.update(10);
    scene.sync(matchState(), new Effects(), replay);
    expect(scene.ghostBall.visible).toBe(false);
  });

  // --- The replay takes the court over (ADR 0031) ---

  it("hides the live court and draws the ghosts while a replay plays", () => {
    const scene = new GameScene(ASPECT);
    // The live court stands first...
    scene.sync(matchState(), new Effects());
    expect(scene.balls[0].visible).toBe(true);
    // ...then the replay takes it over.
    const replay = firedReplay();
    replay.update(0.5);
    scene.sync(matchState(), new Effects(), replay);
    expect(scene.balls[0].visible).toBe(false);
    expect(scene.leftPaddle.visible).toBe(false);
    expect(scene.rightPaddle.visible).toBe(false);
    expect(scene.leftWall.visible).toBe(false);
    expect(scene.ghostTrail.visible).toBe(true);
    // ...and the echoes stand in, at the rally's own paddle heights.
    expect(scene.ghostBall.visible).toBe(true);
    expect(scene.ghostPaddles[0].visible).toBe(true);
    expect(scene.ghostPaddles[1].visible).toBe(true);
    expect(scene.ghostPaddles[0].position.y).toBeCloseTo(9 - COURT_HEIGHT / 2);
  });

  it("restores the live court once the replay has played out", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(matchState(), new Effects());
    const replay = firedReplay();
    replay.update(0.5);
    scene.sync(matchState(), new Effects(), replay);
    replay.update(10);
    scene.sync(matchState(), new Effects(), replay);
    expect(scene.balls[0].visible).toBe(true);
    expect(scene.leftPaddle.visible).toBe(true);
    expect(scene.rightPaddle.visible).toBe(true);
    expect(scene.ghostTrail.visible).toBe(false);
    expect(scene.ghostBall.visible).toBe(false);
    expect(scene.ghostPaddles[0].visible).toBe(false);
    expect(scene.ghostPaddles[1].visible).toBe(false);
  });

  it("echoes the whole court the replay carried", () => {
    const scene = new GameScene(ASPECT);
    const replay = new Replay();
    for (let i = 0; i < REPLAY_TICKS; i += 1) {
      replay.record(
        matchState({
          tick: i,
          balls: [
            { pos: { x: 28 - i * 0.3, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 },
          ],
          bricks: [{ pos: { x: 16, y: 6.25 }, width: 1.4, height: 1.5, ghost_ticks: 0 }],
          power_ups: [{ kind: "toxic_ball", pos: { x: 12, y: 6 }, ticks: 700 }],
        }),
      );
    }
    replay.fire(point);
    replay.update(0.5);
    scene.sync(matchState(), new Effects(), replay);
    // The standing brick and the drifting power-up echo too, at the sizes and
    // hues the rally carried.
    expect(scene.ghostBricks).toHaveLength(1);
    expect(scene.ghostBricks[0].visible).toBe(true);
    expect(scene.ghostBricks[0].scale.x).toBeCloseTo(1.4);
    expect(scene.ghostPowerUps).toHaveLength(1);
    expect(scene.ghostPowerUps[0].visible).toBe(true);
    // The echo wears the toxic ball's translucent plasma form.
    expect(scene.ghostPowerUps[0].userData.kind).toBe("toxic_ball");
    const material = (scene.ghostPowerUps[0].children[0] as THREE.Mesh)
      .material as THREE.MeshStandardMaterial;
    expect(material.color.getHex()).toBe(0x77ff33);
    expect(material.transparent).toBe(true);
  });

  it("turns the echoes' tumble by the recorded tick", () => {
    const scene = new GameScene(ASPECT);
    const replay = new Replay();
    for (let i = 0; i < REPLAY_TICKS; i += 1) {
      replay.record(
        matchState({
          tick: i,
          balls: [
            { pos: { x: 28 - i * 0.3, y: 9 }, vel: { x: -16, y: 0 }, toxic_ticks: 0, spin: 0 },
          ],
          power_ups: [{ kind: "toxic_ball", pos: { x: 12, y: 6 }, ticks: 700 }],
        }),
      );
    }
    replay.fire(point);
    replay.update(0.5);
    scene.sync(matchState(), new Effects(), replay);
    // The echo drifts turned like the rally's gem: about every axis, by the
    // recorded tick the cursor sits on.
    const slot = scene.ghostPowerUps[0];
    expect(slot.rotation.x).not.toBe(0);
    expect(slot.rotation.y).not.toBe(0);
    expect(slot.rotation.z).not.toBe(0);
  });

  it("draws a shockwave ring per live ring, widening and fading", () => {
    const scene = new GameScene(ASPECT);
    const effects = new Effects();
    effects.fire(point);
    scene.sync(matchState(), effects);
    expect(scene.rings).toHaveLength(1);
    expect(scene.rings[0].visible).toBe(true);
    expect(scene.rings[0].scale.x).toBeGreaterThan(0);
    const material = scene.rings[0].material as THREE.MeshBasicMaterial;
    expect(material.opacity).toBeGreaterThan(0);
    // The ring ages out with the effect, and its mesh hides.
    effects.update(1);
    scene.sync(matchState(), effects);
    expect(scene.rings[0].visible).toBe(false);
  });

  it("lays a ribbon trail behind each ball and fills the particle cloud", () => {
    const scene = new GameScene(ASPECT);
    const effects = new Effects();
    effects.fire(point);
    // Two samples lay a ribbon; one sample hides it.
    scene.sync(
      matchState({
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 }],
      }),
      effects,
    );
    scene.sync(
      matchState({
        balls: [{ pos: { x: 17, y: 9 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 }],
      }),
      effects,
    );
    expect(scene.trails).toHaveLength(1);
    expect(scene.trails[0].visible).toBe(true);
    // One segment of ribbon: two triangles.
    expect(scene.trails[0].geometry.drawRange.count).toBe(6);
    expect(scene.particles.geometry.drawRange.count).toBeGreaterThan(0);
  });

  it("restarts the ribbon when the ball jumps beyond reach", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 }],
      }),
      new Effects(),
    );
    scene.sync(
      matchState({
        balls: [{ pos: { x: 17, y: 9 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 }],
      }),
      new Effects(),
    );
    expect(scene.trails[0].visible).toBe(true);
    // A jump beyond the court's reach — a point decided, the ball reset —
    // restarts the ribbon rather than streaking it across the court.
    scene.sync(
      matchState({
        balls: [{ pos: { x: 2, y: 9 }, vel: { x: 16, y: 0 }, toxic_ticks: 0, spin: 0 }],
      }),
      new Effects(),
    );
    expect(scene.trails[0].visible).toBe(false);
  });

  it("traces the ghost's ribbon while the replay plays", () => {
    const scene = new GameScene(ASPECT);
    const replay = firedReplay();
    replay.update(0.5);
    scene.sync(matchState(), new Effects(), replay);
    expect(scene.ghostTrail.visible).toBe(true);
    expect(scene.ghostTrail.geometry.drawRange.count).toBeGreaterThan(0);
    // Played out, the ribbon retires with the ghosts.
    replay.update(10);
    scene.sync(matchState(), new Effects(), replay);
    expect(scene.ghostTrail.visible).toBe(false);
  });

  it("wears the panel texture and glowing seams on the bricks", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        bricks: [{ pos: { x: 16, y: 6.25 }, width: 1.4, height: 1.5, ghost_ticks: 0 }],
      }),
      new Effects(),
    );
    const material = scene.bricks[0].material as THREE.MeshStandardMaterial;
    expect(material.map).toBeInstanceOf(THREE.DataTexture);
    expect(material.emissiveMap).toBeInstanceOf(THREE.DataTexture);
    expect(material.emissive.getHex()).toBe(0xff9944);
    expect(material.emissiveIntensity).toBeCloseTo(0.45);
    expect(material.color.getHex()).toBe(0xc0765a);
  });

  it("scatters a starfield beyond the backdrop", () => {
    const scene = new GameScene(ASPECT);
    expect(scene.stars).toBeInstanceOf(THREE.Points);
    const positions = scene.stars.geometry.getAttribute("position") as THREE.BufferAttribute;
    expect(positions.count).toBe(160);
    for (let i = 0; i < positions.count; i += 1) {
      // Just in front of the backdrop, behind the court.
      expect(positions.getZ(i)).toBeCloseTo(-6.6);
    }
    const material = scene.stars.material as THREE.PointsMaterial;
    expect(material.map).toBeInstanceOf(THREE.DataTexture);
  });
});
