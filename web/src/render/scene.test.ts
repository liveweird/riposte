import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BALL_RADIUS, COURT_HEIGHT, COURT_WIDTH, PADDLE_HEIGHT, PADDLE_INSET } from "../constants";
import { Effects } from "./effects";
import type { GameEvent } from "./events";
import { matchState } from "./fixture";
import { GameScene, WALL_HEIGHT, WALL_THICKNESS } from "./scene";

const ASPECT = 960 / 540;
const point: GameEvent = { kind: "score", scorer: "right", at: { x: 0, y: 9 } };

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
          { pos: { x: 20, y: 13 }, vel: { x: 16, y: 0 }, toxic_ticks: 0 },
          { pos: { x: 8, y: 4 }, vel: { x: -16, y: 0 }, toxic_ticks: 0 },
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

  it("tints the toxic ball and hides surplus pool meshes", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        balls: [
          { pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 600 },
          { pos: { x: 8, y: 4 }, vel: { x: -16, y: 0 }, toxic_ticks: 0 },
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

  it("places one glowing gem per power-up", () => {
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
    const material = scene.powerUps[0].material as THREE.MeshStandardMaterial;
    expect(material.emissiveIntensity).toBeGreaterThan(0);
    // The kinds differ: the gems are coloured by kind, so they read at a glance.
    const other = scene.powerUps[1].material as THREE.MeshStandardMaterial;
    expect(material.color.getHex()).not.toBe(other.color.getHex());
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

  it("orbs one glowing orb per active effect, coloured by kind", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        left_paddle: {
          y: 9,
          height: PADDLE_HEIGHT,
          effects: [
            { kind: "paddle_faster", ticks: 400 },
            { kind: "wall", ticks: 400 },
          ],
        },
      }),
      new Effects(),
    );
    expect(scene.effectOrbs).toHaveLength(2);
    // The orbs circle the left paddle at the orbit radius: its live half-
    // height plus the gap (the scene's own tuning, pinned here).
    const paddleX = PADDLE_INSET - COURT_WIDTH / 2;
    const orbit = PADDLE_HEIGHT / 2 + 0.55;
    for (const orb of scene.effectOrbs) {
      expect(orb.visible).toBe(true);
      expect(Math.hypot(orb.position.x - paddleX, orb.position.y)).toBeCloseTo(orbit, 5);
    }
    // The orb wears the colour of the effect it came from.
    const material = scene.effectOrbs[0].material as THREE.MeshStandardMaterial;
    expect(material.emissive.getHex()).toBe(0x44ccff); // paddle_faster
    // An effect that expires takes its orb out of sight; the pool stays.
    scene.sync(matchState(), new Effects());
    expect(scene.effectOrbs).toHaveLength(2);
    expect(scene.effectOrbs.every((orb) => !orb.visible)).toBe(true);
  });

  it("pulses the toxic ball and resets an ordinary one", () => {
    const scene = new GameScene(ASPECT);
    scene.sync(
      matchState({
        tick: 10,
        balls: [{ pos: { x: 16, y: 9 }, vel: { x: 0, y: 0 }, toxic_ticks: 600 }],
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

  it("fills the trail and particle clouds from the effects", () => {
    const scene = new GameScene(ASPECT);
    const effects = new Effects();
    effects.trackBall(16, 9);
    effects.trackBall(17, 10);
    effects.fire(point);
    scene.sync(matchState(), effects);
    expect(scene.trail.geometry.drawRange.count).toBe(2);
    expect(scene.particles.geometry.drawRange.count).toBeGreaterThan(0);
  });
});
