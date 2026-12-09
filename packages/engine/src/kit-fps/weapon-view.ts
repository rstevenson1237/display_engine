// The weapon view (docs/design/E11-first-person-kit.md section 3.3): the player's held weapon, built from its
// `weapon-view` record's greybox parts, drawn in its own scene after the main one with the depth cleared, so it never
// sinks into a wall. It kicks back on each of the player's shots and sways as the player walks. It never writes the
// world; its motion steps with the frame time, so a manual-loop page draws the same picture each time.

import {
  AmbientLight, DirectionalLight, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, type BufferGeometry,
} from 'three';
import { type Entity } from '../core/index.ts';
import { buildGeometry, type ClientPlugin, type Engine } from '../render/index.ts';
import { CharacterBody } from '../physics/index.ts';
import { Armed, Health, Shot } from '../kit-common/sim/index.ts';
import { WeaponViewKind } from './sim/index.ts';
import { findPlayer } from './controls.ts';

const deg = Math.PI / 180;

export interface WeaponView extends ClientPlugin {
  /** What the view drew last frame, for checks: the weapon id ('' for none) and how far it is kicked back. */
  readonly state: { weapon: string; kick: number; drawn: boolean; meshes: number };
}

export function weaponView(options: { player?: number } = {}): WeaponView {
  const state = { weapon: '', kick: 0, drawn: false, meshes: 0 };
  return {
    name: 'weapon-view',
    requires: ['kit-fps'],
    state,
    client(engine: Engine) {
      const scene = new Scene();
      scene.add(new AmbientLight(0xffffff, 0.9));
      const key = new DirectionalLight(0xfff0d8, 1.6);
      key.position.set(-1, 2, 1);
      scene.add(key);
      const camera = new PerspectiveCamera(60, 1, 0.01, 10);
      const holder = new Group();
      scene.add(holder);
      const made: { geometry: BufferGeometry; material: MeshStandardMaterial }[] = [];
      let shown = '';
      let kick = 0;
      let phase = 0;
      let player: Entity = 0;

      const clear = (): void => {
        holder.clear();
        for (const m of made) { m.geometry.dispose(); m.material.dispose(); }
        made.length = 0;
        state.meshes = 0;
      };
      const build = (weapon: string): void => {
        clear();
        shown = weapon;
        if (weapon === '' || !engine.content.has(WeaponViewKind, weapon)) return;
        for (const p of engine.content.get(WeaponViewKind, weapon).parts) {
          const geometry = buildGeometry(p.shape, p.size.x, p.size.y, p.size.z).translate(0, -p.size.y / 2, 0);
          const material = new MeshStandardMaterial({
            color: p.color, roughness: 0.7, metalness: 0.1,
            ...(p.glow ? { emissive: p.color, emissiveIntensity: 1.2 } : {}),
          });
          const mesh = new Mesh(geometry, material);
          mesh.position.copy(p.at);
          mesh.rotation.set(p.turn.x * deg, p.turn.y * deg, p.turn.z * deg);
          holder.add(mesh);
          made.push({ geometry, material });
        }
        state.meshes = made.length;
      };

      const stop = engine.sim.on(Shot, (e) => { if (e.shooter === player && player !== 0) kick = 1; });

      return {
        frameEnd(dt) {
          kick = Math.max(0, kick - dt / 0.15);
          const speed = player === 0 ? 0 : engine.world.get(player, CharacterBody)?.velocity.length() ?? 0;
          phase += Math.min(speed, 6) * dt * 2.2;
        },
        overlay() {
          const world = engine.world;
          player = findPlayer(world, options.player ?? 0);
          const armed = player === 0 ? undefined : world.get(player, Armed);
          const weapon = armed?.weapon ?? '';
          if (weapon !== shown) build(weapon);
          const visible = armed !== undefined && engine.cameras.active !== null && world.get(player, Health)?.dead !== true
            && made.length > 0;
          state.weapon = weapon;
          state.kick = Math.round(kick * 1000) / 1000;
          state.drawn = visible;
          if (!visible) return;
          const look = engine.content.get(WeaponViewKind, weapon);
          const speed = world.get(player, CharacterBody)?.velocity.length() ?? 0;
          const sway = Math.min(1, speed / 4) * look.bob;
          holder.position.set(look.offset.x + Math.sin(phase) * sway, look.offset.y + Math.abs(Math.cos(phase)) * sway,
            look.offset.z + kick * look.kick);
          holder.rotation.set(kick * 0.08, 0, 0);
          const main = engine.camera;
          camera.fov = main.fov;
          camera.aspect = main.aspect;
          camera.updateProjectionMatrix();
          const renderer = engine.renderer;
          const auto = renderer.autoClear;
          renderer.autoClear = false;
          renderer.clearDepth();
          renderer.render(scene, camera);
          renderer.autoClear = auto;
        },
        dispose() {
          stop();
          clear();
        },
      };
    },
  };
}
