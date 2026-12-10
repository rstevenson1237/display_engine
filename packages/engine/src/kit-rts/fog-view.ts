// The fog of war on screen (docs/design/E14-strategy-kit.md section 3): a grid mesh over the `rts-map` that follows the
// ground, drawn over it with a shader that reads the player's fog as a texture, sampled smoothly: clear where the
// player sees, dimmed where it has seen, dark where it never has. Enemy units outside what the player sees are hidden,
// and enemy buildings until the player has seen where they stand. It reads the world and never writes it.

import {
  BufferAttribute, Color, DataTexture, LinearFilter, Mesh, PlaneGeometry, RedFormat, ShaderMaterial, UnsignedByteType,
} from 'three';
import { Transform } from '../core/index.ts';
import { type ClientPlugin, type Engine } from '../render/index.ts';
import { RtsBuilding, RtsFog, RtsUnit, RtsViewKind } from './sim/components.ts';
import { groundAt } from './sim/common.ts';
import { bitAt } from './sim/fog.ts';
import { type RtsControls } from './controls.ts';

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D fog;
uniform vec3 color;
uniform float explored;
uniform float unexplored;
void main() {
  float v = texture2D(fog, vUv).r;
  float a = mix(unexplored, explored, smoothstep(0.1, 0.5, v));
  a = mix(a, 0.0, smoothstep(0.55, 0.95, v));
  gl_FragColor = vec4(color, a);
}`;

export interface FogView extends ClientPlugin {
  /** For checks: how many times the fog texture was rewritten, and the share of cells visible and explored. */
  stats(): { updates: number; visible: number; explored: number; hidden: number };
}

export function fogView(controls: RtsControls): FogView {
  let updates = 0, visibleShare = 0, exploredShare = 0, hidden = 0;
  return {
    name: 'rts-fog-view',
    requires: ['kit-rts'],
    stats: () => ({ updates, visible: visibleShare, explored: exploredShare, hidden }),
    client(engine: Engine) {
      const content = engine.content;
      const style = content.get(RtsViewKind, content.ids(RtsViewKind).includes('default') ? 'default' : content.ids(RtsViewKind)[0]!);
      let mesh: Mesh | undefined;
      let texture: DataTexture | undefined;
      let shape = '';
      let seen: number[] | undefined;
      let seenExplored: number[] | undefined;
      const material = new ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
        uniforms: {
          fog: { value: null }, color: { value: new Color(style.fogColor) },
          explored: { value: style.explored }, unexplored: { value: style.unexplored },
        },
      });

      const drop = (): void => {
        if (mesh !== undefined) { engine.scene.remove(mesh); mesh.geometry.dispose(); mesh = undefined; }
        texture?.dispose();
        texture = undefined;
        shape = '';
        seen = undefined;
      };

      /** A new map (or level): a mesh that follows the ground, two segments a fog cell, and a texture a cell a texel. */
      const build = (fog: { cols: number; rows: number; cell: number; x0: number; z0: number }): void => {
        drop();
        const w = fog.cols * fog.cell, d = fog.rows * fog.cell;
        const geometry = new PlaneGeometry(w, d, fog.cols * 2, fog.rows * 2).rotateX(-Math.PI / 2);
        const pos = geometry.getAttribute('position') as BufferAttribute;
        const uv = geometry.getAttribute('uv') as BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i) + fog.x0 + w / 2, z = pos.getZ(i) + fog.z0 + d / 2;
          pos.setXYZ(i, x, (groundAt(engine.world, x, z) ?? 0) + 0.25, z);
          // Rows of the texture run along z from the map's low edge.
          uv.setXY(i, (x - fog.x0) / w, (z - fog.z0) / d);
        }
        geometry.computeBoundingSphere();
        texture = new DataTexture(new Uint8Array(fog.cols * fog.rows), fog.cols, fog.rows, RedFormat, UnsignedByteType);
        texture.magFilter = LinearFilter;
        texture.minFilter = LinearFilter;
        texture.needsUpdate = true;
        material.uniforms['fog']!.value = texture;
        mesh = new Mesh(geometry, material);
        mesh.renderOrder = 5;
        mesh.frustumCulled = false;
        engine.scene.add(mesh);
        shape = `${engine.level}:${fog.cols}x${fog.rows}@${fog.x0},${fog.z0}`;
      };

      const refresh = (): void => {
          const world = engine.world;
          const fog = world.resource(RtsFog);
          const team = controls.team;
          const mine = fog.sides.find((s) => s.team === team);
          if (fog.cols === 0 || team === '' || mine === undefined) { if (mesh !== undefined) drop(); return; }
          const key = `${engine.level}:${fog.cols}x${fog.rows}@${fog.x0},${fog.z0}`;
          if (key !== shape) build(fog);
          if (mine.visible !== seen || mine.explored !== seenExplored) {
            seen = mine.visible;
            seenExplored = mine.explored;
            const data = texture!.image.data as Uint8Array;
            const n = fog.cols * fog.rows;
            let v = 0, x = 0;
            for (let i = 0; i < n; i++) {
              const vis = bitAt(mine.visible, i), exp = bitAt(mine.explored, i);
              data[i] = vis ? 255 : exp ? 128 : 0;
              if (vis) v++;
              if (exp) x++;
            }
            texture!.needsUpdate = true;
            updates++;
            visibleShare = v / n;
            exploredShare = x / n;
          }
          // Hide what the player may not see: the views' own objects, which the host does not reset.
          hidden = 0;
          for (const comp of [RtsUnit, RtsBuilding]) {
            for (const e of world.query(comp, Transform)) {
              const root = engine.views.rootOf(e);
              if (root === undefined) continue;
              const show = controls.shown(e);
              if (!show) hidden++;
              // A site rises from the ground as it is built: drawn at its progress of full height, a fifth at least.
              const b = comp === RtsBuilding ? world.get(e, RtsBuilding) : undefined;
              const rise = b === undefined || b.done ? 1 : Math.max(0.2, b.progress);
              for (const child of root.children) {
                child.visible = show;
                if (b === undefined) continue;
                const base = (child.userData['siteBase'] ??= { y: child.position.y, sy: child.scale.y }) as { y: number; sy: number };
                child.position.y = base.y * rise;
                child.scale.y = base.sy * rise;
              }
            }
          }
      };

      return {
        // Before the frame's ticks and after its drawing, so a new level's fog shows in the first frame that has it.
        frameStart: refresh,
        frameEnd: refresh,
        dispose() {
          drop();
          material.dispose();
        },
      };
    },
  };
}
