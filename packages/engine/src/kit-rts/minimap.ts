// The minimap (docs/design/E14-strategy-kit.md section 3): a canvas in the HUD layer showing the `rts-map`: ground
// shades from the terrain, the player's fog, resource nodes, units and buildings as side-coloured dots, and the
// camera's view on the ground as an outline. The left button moves the camera there, the right button orders the
// selection there; both go through the controls, which act in the next frame. It reads the world and never writes it.

import { Color } from 'three';
import { Transform } from '../core/index.ts';
import { type ClientPlugin, type Engine } from '../render/index.ts';
import { type UiPlugin } from '../ui/index.ts';
import { Terrain } from '../procgen/gen/index.ts';
import { alive } from '../kit-common/sim/index.ts';
import { ResourceNode, RtsBuilding, RtsFog, RtsResourceKind, RtsSide, RtsUnit, RtsViewKind } from './sim/components.ts';
import { groundAt, halfSize, mapOf, sideEntity, sideOf } from './sim/common.ts';
import { bitAt } from './sim/fog.ts';
import { groundPoint } from './ground.ts';
import { type RtsControls } from './controls.ts';

export interface RtsMinimap extends ClientPlugin {
  /** The canvas, for checks; undefined until the first frame of play. */
  readonly canvas: HTMLCanvasElement | undefined;
  /** CSS pixels on the page for a map point, for checks that click the minimap. */
  pagePoint(x: number, z: number): { x: number; y: number } | null;
  /** How many times it was drawn. */
  readonly draws: number;
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

export function rtsMinimap(ui: UiPlugin, controls: RtsControls): RtsMinimap {
  let canvas: HTMLCanvasElement | undefined;
  let draws = 0;
  let mapNow: ReturnType<typeof mapOf>;
  return {
    name: 'rts-minimap',
    requires: ['kit-rts'],
    get canvas() { return canvas; },
    get draws() { return draws; },
    pagePoint(x, z) {
      if (canvas === undefined || mapNow === undefined) return null;
      const box = canvas.getBoundingClientRect();
      return {
        x: box.left + ((x - mapNow.x0) / (mapNow.x1 - mapNow.x0)) * box.width,
        y: box.top + ((z - mapNow.z0) / (mapNow.z1 - mapNow.z0)) * box.height,
      };
    },
    client(engine: Engine) {
      const content = engine.content;
      const style = content.get(RtsViewKind, content.ids(RtsViewKind).includes('default') ? 'default' : content.ids(RtsViewKind)[0]!);
      const size = style.minimap;
      let ctx: CanvasRenderingContext2D | null = null;
      let ground: ImageData | undefined;
      let groundKey = '';
      const fogCanvas = engine.canvas.ownerDocument.createElement('canvas');
      const corners = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

      const toMap = (ev: MouseEvent): { x: number; z: number } | null => {
        const m = mapOf(engine.world);
        if (canvas === undefined || m === undefined) return null;
        const box = canvas.getBoundingClientRect();
        return {
          x: m.x0 + ((ev.clientX - box.left) / box.width) * (m.x1 - m.x0),
          z: m.z0 + ((ev.clientY - box.top) / box.height) * (m.z1 - m.z0),
        };
      };
      let dragging = false;
      const down = (ev: MouseEvent): void => {
        ev.preventDefault();
        ev.stopPropagation();
        const p = toMap(ev);
        if (p === null) return;
        if (ev.button === 0) { dragging = true; controls.request({ kind: 'focus', ...p }); }
        if (ev.button === 2) controls.request({ kind: 'order', ...p });
      };
      const move = (ev: MouseEvent): void => {
        if (!dragging) return;
        const p = toMap(ev);
        if (p !== null) controls.request({ kind: 'focus', ...p });
      };
      const up = (): void => { dragging = false; };
      const menu = (ev: Event): void => { ev.preventDefault(); };

      const make = (): void => {
        const layer = ui.root.querySelector<HTMLElement>('.de-layer-hud');
        if (layer === null) return;
        canvas = engine.canvas.ownerDocument.createElement('canvas');
        canvas.className = 'de-rts-minimap';
        canvas.width = size;
        canvas.height = size;
        Object.assign(canvas.style, {
          position: 'absolute', right: '0.6em', bottom: '0.6em', width: `${size}px`, height: `${size}px`,
          pointerEvents: 'auto', border: '2px solid var(--ui-panel, #222)', background: '#000', imageRendering: 'pixelated',
        });
        canvas.addEventListener('mousedown', down);
        canvas.addEventListener('contextmenu', menu);
        engine.canvas.ownerDocument.addEventListener('mousemove', move);
        engine.canvas.ownerDocument.addEventListener('mouseup', up);
        layer.appendChild(canvas);
        ctx = canvas.getContext('2d');
      };

      const paintGround = (m: NonNullable<ReturnType<typeof mapOf>>): void => {
        const world = engine.world;
        const terrain = world.query(Terrain).first();
        const lo = new Color(terrain === 0 ? 0x4b6b3a : world.get(terrain, Terrain)!.low);
        const hi = new Color(terrain === 0 ? 0x9a8f6a : world.get(terrain, Terrain)!.high);
        let top = 0;
        const heights = new Float32Array(size * size);
        for (let j = 0; j < size; j++) {
          for (let i = 0; i < size; i++) {
            const x = m.x0 + ((i + 0.5) / size) * (m.x1 - m.x0), z = m.z0 + ((j + 0.5) / size) * (m.z1 - m.z0);
            const h = groundAt(world, x, z) ?? 0;
            heights[j * size + i] = h;
            top = Math.max(top, h);
          }
        }
        ground = new ImageData(size, size);
        const c = new Color();
        for (let k = 0; k < heights.length; k++) {
          c.copy(lo).lerp(hi, top > 0 ? heights[k]! / top : 0);
          ground.data.set([c.r * 255, c.g * 255, c.b * 255, 255], k * 4);
        }
      };

      return {
        frameEnd() {
          const world = engine.world;
          const m = mapOf(world);
          mapNow = m;
          if (canvas === undefined) make();
          if (canvas === undefined || ctx === null) return;
          const playing = ui.state === 'play' && m !== undefined;
          canvas.style.display = playing ? '' : 'none';
          if (!playing) return;
          const key = `${engine.level}:${m.x0},${m.z0},${m.x1},${m.z1}`;
          if (key !== groundKey) { paintGround(m); groundKey = key; }
          draws++;
          ctx.putImageData(ground!, 0, 0);
          const sx = size / (m.x1 - m.x0), sz = size / (m.z1 - m.z0);
          const px = (x: number) => (x - m.x0) * sx, pz = (z: number) => (z - m.z0) * sz;

          // The fog: a texel a cell, scaled up smoothly.
          const fog = world.resource(RtsFog);
          const mine = fog.sides.find((s) => s.team === controls.team);
          if (mine !== undefined && fog.cols > 0) {
            fogCanvas.width = fog.cols;
            fogCanvas.height = fog.rows;
            const fctx = fogCanvas.getContext('2d');
            if (fctx !== null) {
              const img = fctx.createImageData(fog.cols, fog.rows);
              const fc = new Color(style.fogColor);
              for (let i = 0; i < fog.cols * fog.rows; i++) {
                const a = bitAt(mine.visible, i) ? 0 : bitAt(mine.explored, i) ? style.explored : style.unexplored;
                img.data.set([fc.r * 255, fc.g * 255, fc.b * 255, a * 255], i * 4);
              }
              fctx.putImageData(img, 0, 0);
              ctx.imageSmoothingEnabled = true;
              ctx.drawImage(fogCanvas, px(fog.x0), pz(fog.z0), fog.cols * fog.cell * sx, fog.rows * fog.cell * sz);
            }
          }

          for (const e of world.query(ResourceNode, Transform)) {
            const p = world.get(e, Transform)!.position;
            const res = world.get(e, ResourceNode)!.resource;
            ctx.fillStyle = content.has(RtsResourceKind, res) ? hex(content.get(RtsResourceKind, res).color) : '#60e0c0';
            ctx.fillRect(px(p.x) - 1, pz(p.z) - 1, 2, 2);
          }
          const selected = new Set(controls.selection);
          for (const e of world.query(RtsBuilding, Transform)) {
            if (!alive(world, e) || !controls.shown(e)) continue;
            const p = world.get(e, Transform)!.position;
            const { hx, hz } = halfSize(world, e);
            ctx.fillStyle = hex(world.get(sideEntity(world, sideOf(world, e)), RtsSide)?.color ?? 0xcccccc);
            ctx.fillRect(px(p.x - hx), pz(p.z - hz), Math.max(3, hx * 2 * sx), Math.max(3, hz * 2 * sz));
          }
          for (const e of world.query(RtsUnit, Transform)) {
            if (!alive(world, e) || !controls.shown(e)) continue;
            const p = world.get(e, Transform)!.position;
            ctx.fillStyle = selected.has(e) ? '#ffffff' : hex(world.get(sideEntity(world, sideOf(world, e)), RtsSide)?.color ?? 0xcccccc);
            ctx.fillRect(px(p.x) - 1, pz(p.z) - 1, 3, 3);
          }

          // The camera's view on the ground.
          const view = engine.size;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1;
          ctx.beginPath();
          let ok = true;
          corners.forEach(([u, v], k) => {
            const g = groundPoint(engine, u * view.x, v * view.y);
            if (g === null) { ok = false; return; }
            if (k === 0) ctx!.moveTo(px(g.x), pz(g.z)); else ctx!.lineTo(px(g.x), pz(g.z));
          });
          if (ok) { ctx.closePath(); ctx.stroke(); }
        },
        dispose() {
          if (canvas !== undefined) {
            canvas.removeEventListener('mousedown', down);
            canvas.removeEventListener('contextmenu', menu);
            canvas.remove();
          }
          engine.canvas.ownerDocument.removeEventListener('mousemove', move);
          engine.canvas.ownerDocument.removeEventListener('mouseup', up);
        },
      };
    },
  };
}
