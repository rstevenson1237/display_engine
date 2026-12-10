// What the strategy kit draws over the scene (docs/design/E14-strategy-kit.md section 3): a side-coloured disc under
// every unit and building (wider when selected), health bars, shot tracers and the placement ghost. The bars are the
// plan's batch renderer: every bar is one instance of one mesh, so all of them cost one draw call. Drawn right after
// the scene, against its depth, from the blended positions the frame drew. It reads the world and never writes it.

import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh,
  LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, RingGeometry, Scene, ShaderMaterial,
  Vector3, type Material,
} from 'three';
import { Transform, type Entity } from '../core/index.ts';
import { type ClientPlugin, type Engine } from '../render/index.ts';
import { alive, Health } from '../kit-common/sim/index.ts';
import { RtsBuilding, RtsFired, RtsSide, RtsUnit, RtsViewKind } from './sim/components.ts';
import { footprintOf } from './sim/economy.ts';
import { halfSize, sideEntity, sideOf } from './sim/common.ts';
import { drawnAt } from './ground.ts';
import { type RtsControls } from './controls.ts';

export interface OverlayStats {
  discs: number;
  bars: number;
  tracers: number;
  /** Draw calls the overlay made last frame: one per mesh with anything in it. */
  calls: number;
  /** Draw calls the bars alone made. */
  barCalls: number;
}

export interface RtsOverlay extends ClientPlugin {
  stats(): OverlayStats;
}

const BAR_VERTEX = /* glsl */ `
attribute float fill;
attribute vec3 tint;
varying vec2 vUv;
varying float vFill;
varying vec3 vTint;
uniform float height;
void main() {
  vUv = uv;
  vFill = fill;
  vTint = tint;
  vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float width = length(instanceMatrix[0].xyz);
  centre.xy += position.xy * vec2(width, height);
  gl_Position = projectionMatrix * centre;
}`;

const BAR_FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying float vFill;
varying vec3 vTint;
uniform vec3 back;
void main() {
  float edge = step(vUv.x, vFill);
  gl_FragColor = vec4(mix(back, vTint, edge), 1.0);
}`;

class Instances {
  mesh: InstancedMesh;
  readonly #make: (n: number) => InstancedMesh;
  readonly #scene: Scene;
  constructor(scene: Scene, make: (n: number) => InstancedMesh) {
    this.#scene = scene;
    this.#make = make;
    this.mesh = make(64);
    scene.add(this.mesh);
  }

  /** Makes room for n instances, growing by doubling. */
  reserve(n: number): void {
    const cap = this.mesh.instanceMatrix.count;
    if (n <= cap) return;
    let next = cap;
    while (next < n) next *= 2;
    this.#scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.mesh = this.#make(next);
    this.#scene.add(this.mesh);
  }

  dispose(): void {
    this.#scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

export function rtsOverlay(controls: RtsControls): RtsOverlay {
  let stats: OverlayStats = { discs: 0, bars: 0, tracers: 0, calls: 0, barCalls: 0 };
  return {
    name: 'rts-overlay',
    requires: ['kit-rts'],
    stats: () => ({ ...stats }),
    client(engine: Engine) {
      const content = engine.content;
      const style = content.get(RtsViewKind, content.ids(RtsViewKind).includes('default') ? 'default' : content.ids(RtsViewKind)[0]!);
      const scene = new Scene();
      const materials: Material[] = [];
      const ringMaterial = new MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true,
        polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      materials.push(ringMaterial);
      const ring = (inner: number) => (n: number) => {
        const geometry = new RingGeometry(1 - inner, 1, 28).rotateX(-Math.PI / 2);
        const mesh = new InstancedMesh(geometry, ringMaterial, n);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.count = 0;
        return mesh;
      };
      const discs = new Instances(scene, ring(style.ring));
      const chosen = new Instances(scene, ring(style.selectedRing));

      const barMaterial = new ShaderMaterial({
        vertexShader: BAR_VERTEX, fragmentShader: BAR_FRAGMENT, depthTest: false, depthWrite: false,
        uniforms: { height: { value: style.barHeight }, back: { value: new Color(style.barBack) } },
      });
      materials.push(barMaterial);
      const bars = new Instances(scene, (n) => {
        const geometry = new PlaneGeometry(1, 1);
        geometry.setAttribute('fill', new InstancedBufferAttribute(new Float32Array(n), 1).setUsage(DynamicDrawUsage));
        geometry.setAttribute('tint', new InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage));
        const mesh = new InstancedMesh(geometry, barMaterial, n);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.renderOrder = 10;
        mesh.count = 0;
        return mesh;
      });

      // Tracers: one line buffer, a segment per recent shot.
      const MAX_TRACERS = 256;
      const tracerGeometry = new BufferGeometry();
      const tracerPositions = new Float32Array(MAX_TRACERS * 6);
      tracerGeometry.setAttribute('position', new BufferAttribute(tracerPositions, 3).setUsage(DynamicDrawUsage));
      const tracerMaterial = new LineBasicMaterial({ color: style.tracer, transparent: true, opacity: 0.9 });
      materials.push(tracerMaterial);
      const tracerLines = new LineSegments(tracerGeometry, tracerMaterial);
      tracerLines.frustumCulled = false;
      scene.add(tracerLines);
      const tracers: { a: Entity; b: Entity; left: number }[] = [];
      const stop = engine.sim.on(RtsFired, (f) => {
        tracers.push({ a: f.attacker, b: f.target, left: style.tracerTime });
        if (tracers.length > MAX_TRACERS) tracers.shift();
      });

      const ghostMaterial = new MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false });
      materials.push(ghostMaterial);
      const ghostGeometry = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      const ghost = new Mesh(ghostGeometry, ghostMaterial);
      ghost.visible = false;
      scene.add(ghost);

      const m = new Matrix4();
      const at = new Vector3();
      const bt = new Vector3();
      const color = new Color();
      const good = new Color(style.barGood), low = new Color(style.barLow), hostileColor = new Color(style.hostile);
      let last = 0;

      return {
        frameStart(dt) { last = dt; },
        overlay(frame) {
          const world = engine.world;
          const selected = new Set(controls.selection);
          const team = controls.team;
          const sideColor = new Map<string, number>();
          const colorOf = (side: string): number => {
            let c = sideColor.get(side);
            if (c === undefined) { c = world.get(sideEntity(world, side), RtsSide)?.color ?? 0xcccccc; sideColor.set(side, c); }
            return c;
          };
          const things = [...world.query(RtsUnit, Transform).entities(), ...world.query(RtsBuilding, Transform).entities()];
          discs.reserve(things.length);
          chosen.reserve(things.length);
          bars.reserve(things.length);
          let nd = 0, nc = 0, nb = 0;
          const fill = bars.mesh.geometry.getAttribute('fill') as InstancedBufferAttribute;
          const tint = bars.mesh.geometry.getAttribute('tint') as InstancedBufferAttribute;
          for (const e of things) {
            if (!alive(world, e) || !controls.shown(e) || drawnAt(engine, e, at) === null) continue;
            const unit = world.get(e, RtsUnit);
            let radius: number, height: number;
            if (unit !== undefined) { radius = unit.radius * 1.35; height = unit.height; } else {
              const { hx, hz } = halfSize(world, e);
              radius = Math.max(hx, hz) * 1.15;
              height = world.get(e, RtsBuilding)!.height;
            }
            const side = sideOf(world, e);
            color.set(colorOf(side));
            if (team !== '' && side !== team && side !== '') color.lerp(hostileColor, 0.35);
            const target = selected.has(e) ? chosen : discs;
            m.makeScale(radius, 1, radius).setPosition(at.x, at.y + 0.04, at.z);
            const k = selected.has(e) ? nc++ : nd++;
            target.mesh.setMatrixAt(k, m);
            target.mesh.setColorAt(k, color);
            const h = world.get(e, Health);
            if (h !== undefined && h.max > 0 && (h.hp < h.max || selected.has(e))) {
              const f = Math.max(0, Math.min(1, h.hp / h.max));
              m.makeScale(style.barWidth * (unit !== undefined ? 1 : 2.2), 1, 1).setPosition(at.x, at.y + height + 0.35, at.z);
              bars.mesh.setMatrixAt(nb, m);
              fill.setX(nb, f);
              color.copy(low).lerp(good, f);
              tint.setXYZ(nb, color.r, color.g, color.b);
              nb++;
            }
          }
          for (const [mesh, n] of [[discs.mesh, nd], [chosen.mesh, nc], [bars.mesh, nb]] as const) {
            mesh.count = n;
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
          }
          fill.needsUpdate = true;
          tint.needsUpdate = true;

          let nt = 0;
          for (let k = tracers.length - 1; k >= 0; k--) {
            const t = tracers[k]!;
            t.left -= last;
            if (t.left <= 0 || drawnAt(engine, t.a, at) === null || drawnAt(engine, t.b, bt) === null) { tracers.splice(k, 1); continue; }
            at.y += (world.get(t.a, RtsUnit)?.height ?? 1.5) * 0.7;
            bt.y += (world.get(t.b, RtsUnit)?.height ?? world.get(t.b, RtsBuilding)?.height ?? 1.5) * 0.5;
            tracerPositions.set([at.x, at.y, at.z, bt.x, bt.y, bt.z], nt * 6);
            nt++;
          }
          tracerGeometry.setDrawRange(0, nt * 2);
          (tracerGeometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
          tracerLines.visible = nt > 0;

          const gh = controls.ghost;
          ghost.visible = gh !== null;
          if (gh !== null) {
            const size = footprintOf(world, gh.type) ?? { x: 2, z: 2 };
            ghost.scale.set(size.x, 2, size.z);
            ghost.position.set(gh.x, gh.y, gh.z);
            ghostMaterial.color.set(gh.ok ? style.ghostGood : style.ghostBad);
          }

          stats = {
            discs: nd + nc, bars: nb, tracers: nt, barCalls: nb > 0 ? 1 : 0,
            calls: (nd > 0 ? 1 : 0) + (nc > 0 ? 1 : 0) + (nb > 0 ? 1 : 0) + (nt > 0 ? 1 : 0) + (gh !== null ? 1 : 0),
          };
          const renderer = engine.renderer;
          const auto = renderer.autoClear;
          renderer.autoClear = false;
          renderer.render(scene, frame.camera);
          renderer.autoClear = auto;
        },
        dispose() {
          stop();
          discs.dispose();
          chosen.dispose();
          bars.dispose();
          tracerGeometry.dispose();
          ghostGeometry.dispose();
          for (const mat of materials) mat.dispose();
        },
      };
    },
  };
}
