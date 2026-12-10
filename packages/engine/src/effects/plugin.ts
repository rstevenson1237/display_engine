// The effects plugin (docs/design/E16-effects-and-performance.md section 3): plays `effect` records when the sim asks,
// as the audio plugin plays cues. Particles draw through `ParticleField`; sprite effects through artgen's effect player.

import { Object3D, Quaternion, Vector3, type DataTexture } from 'three';
import { type ArtSprite as RuntimeSprite, type EffectPlayer, type Pack } from 'artgen-runtime';
import { Transform, type Entity, type EventType, type World } from '../core/index.ts';
import { type Handle } from '../assets/index.ts';
import { type ClientPart, type ClientPlugin, type Engine } from '../render/index.ts';
import { SpriteKind } from '../scene/index.ts';
import { ParticleField } from './particles.ts';
import { EffectKind, EffectRequested, Effects, ParticlesKind, effectsContent } from './sim/index.ts';

export interface EffectsOptions {
  /** Whether the player may see an effect at this entity. Default: always. A strategy game passes its fog. */
  sees?: (world: World, e: Entity) => boolean;
}

/** What checks read. */
export interface EffectsStats {
  /** Particle fields alive, and particles alive in them. */
  fields: number;
  particles: number;
  /** Sprite effects playing. */
  sprites: number;
  /** Effects played since the page started. */
  played: number;
}

export interface EffectsPlugin extends ClientPlugin {
  stats(): EffectsStats;
  /** Plays an effect now, at an entity's anchor or at a point: what an `effect-requested` event does. */
  play(effect: string, entity: Entity, at?: Vector3): void;
}

type AnyPack = Pack<DataTexture, Object3D, Object3D>;
type Sprite = RuntimeSprite<DataTexture, Object3D>;

interface Follower {
  entity: Entity;
  effect: string;
  sprite?: Sprite | undefined;
  player?: EffectPlayer<DataTexture, Object3D, Object3D> | undefined;
  /** Seconds until its particles burst again; below 0 for never. */
  again: number;
}

const point = new Vector3();
const turn = new Quaternion();
const offset = new Vector3();

/** Draws effects. Content configs and sims list `effectsContent` (`display-engine/effects/sim`); pages list this. */
export function effectsPlugin(options: EffectsOptions = {}): EffectsPlugin {
  let engine: Engine | undefined;
  let time = 0;
  let played = 0;
  const fields = new Map<string, ParticleField>();
  const packs = new Map<string, Handle<AnyPack>>();
  const players = new Map<string, EffectPlayer<DataTexture, Object3D, Object3D>>();
  const followers = new Map<string, Follower>();
  /** Effects asked for before their pack loaded: played once it has. */
  const waiting: { effect: string; entity: Entity; at: Vector3 | undefined }[] = [];
  let holder: Object3D | undefined;

  const need = (): Engine => {
    if (engine === undefined) throw new Error('effects: the engine has not started yet');
    return engine;
  };

  /** Where an entity's anchor is, and how it is turned. False when the entity has nothing to place it by. */
  const anchor = (e: Entity, name: string, out: Vector3, rotation: Quaternion): boolean => {
    const en = need();
    const root = en.views.rootOf(e);
    if (root === undefined) {
      const t = en.world.isAlive(e) ? en.world.get(e, Transform) : undefined;
      if (t === undefined) return false;
      out.copy(t.position);
      rotation.copy(t.rotation);
      return true;
    }
    root.updateWorldMatrix(true, true);
    if (name !== '') {
      const node = root.getObjectByName(name);
      if (node !== undefined) {
        node.getWorldPosition(out);
        node.getWorldQuaternion(rotation);
        return true;
      }
      const sprite = en.views.viewOf(e, 'art-sprite') as { anchorAt?(n: string, c: Object3D, o: Vector3): Vector3 | undefined }
        | undefined;
      if (sprite?.anchorAt?.(name, en.view, out) !== undefined) {
        root.getWorldQuaternion(rotation);
        return true;
      }
    }
    root.getWorldPosition(out);
    root.getWorldQuaternion(rotation);
    return true;
  };

  const field = (id: string): ParticleField | undefined => {
    let f = fields.get(id);
    if (f !== undefined) return f;
    const en = need();
    if (!en.content.has(ParticlesKind, id)) {
      en.assets.warnOnce(`particles:${id}`, `effects: no particles "${id}"`);
      return undefined;
    }
    f = new ParticleField(id, en.content.get(ParticlesKind, id), fields.size + 1);
    en.scene.add(f.points);
    fields.set(id, f);
    return f;
  };

  /** The effect player of a pack sprite, once its pack has loaded. */
  const player = (sprite: string): EffectPlayer<DataTexture, Object3D, Object3D> | undefined => {
    const hit = players.get(sprite);
    if (hit !== undefined) return hit;
    const en = need();
    if (!en.content.has(SpriteKind, sprite)) {
      en.assets.warnOnce(`effect-sprite:${sprite}`, `effects: no sprite "${sprite}"`);
      return undefined;
    }
    const packId = en.content.get(SpriteKind, sprite).pack;
    let handle = packs.get(packId);
    if (handle === undefined) {
      handle = en.assets.acquire<AnyPack>(`pack:${packId}`);
      packs.set(packId, handle);
    }
    const pack = handle.value;
    if (pack === undefined) return undefined;
    if (!pack.ids.includes(sprite)) {
      en.assets.warnOnce(`effect-sprite:${sprite}:pack`, `effects: sprite ${sprite} is missing from its pack`);
      return undefined;
    }
    holder ??= new Object3D();
    holder.name = 'effects';
    if (holder.parent === null) en.scene.add(holder);
    const p = pack.effect(sprite, { parent: holder });
    players.set(sprite, p);
    return p;
  };

  /** Plays an effect once at an entity's anchor or at a point. Returns false when its sprite is not ready yet. */
  const playOnce = (id: string, e: Entity, at: Vector3 | undefined): boolean => {
    const en = need();
    if (!en.content.has(EffectKind, id)) {
      en.assets.warnOnce(`effect:${id}`, `effects: no effect "${id}"`);
      return true;
    }
    if (e !== 0 && options.sees !== undefined && !options.sees(en.world, e)) return true;
    const r = en.content.get(EffectKind, id);
    if (e !== 0) {
      if (!anchor(e, r.anchor, point, turn)) return true;
    } else {
      point.copy(at ?? offset.set(0, 0, 0));
      turn.identity();
    }
    point.add(offset.copy(r.offset).applyQuaternion(turn));
    let ready = true;
    if (r.sprite !== '') {
      const p = player(r.sprite);
      if (p === undefined) ready = false;
      else {
        const s = p.spawn(point.x, point.y, point.z) as Sprite;
        s.node.scale.multiplyScalar(r.scale);
      }
    }
    if (r.particles !== '') field(r.particles)?.burst(time, point, turn);
    played += 1;
    return ready;
  };

  /** Keeps each entity's `always` effects playing, and ends those whose entity is gone. */
  const follow = (dt: number): void => {
    const en = need();
    const world = en.world;
    const seen = new Set<string>();
    for (const e of world.query(Effects)) {
      const always = world.get(e, Effects)!.always;
      for (const id of always) {
        const key = `${e}|${id}`;
        seen.add(key);
        if (!en.content.has(EffectKind, id)) continue;
        const r = en.content.get(EffectKind, id);
        let f = followers.get(key);
        if (f === undefined) {
          f = { entity: e, effect: id, again: 0 };
          followers.set(key, f);
        }
        const visible = options.sees === undefined || options.sees(world, e);
        if (!anchor(e, r.anchor, point, turn)) continue;
        point.add(offset.copy(r.offset).applyQuaternion(turn));
        if (r.sprite !== '' && f.sprite === undefined) {
          const p = player(r.sprite);
          if (p !== undefined) {
            f.player = p;
            f.sprite = p.spawn(point.x, point.y, point.z) as Sprite;
            f.sprite.node.scale.multiplyScalar(r.scale);
            if (r.loop) f.sprite.loop = true;
          }
        }
        if (f.sprite !== undefined) {
          f.sprite.node.position.copy(point);
          f.sprite.node.visible = visible;
        }
        if (r.particles !== '' && f.again >= 0) {
          f.again -= dt;
          if (f.again <= 0) {
            if (visible) field(r.particles)?.burst(time, point, turn);
            f.again = r.every > 0 ? r.every : -1;
          }
        }
      }
    }
    for (const [key, f] of followers) {
      if (seen.has(key)) continue;
      stopFollower(f);
      followers.delete(key);
    }
  };

  const stopFollower = (f: Follower): void => {
    if (f.sprite === undefined || f.player === undefined) return;
    const i = f.player.active.indexOf(f.sprite);
    if (i >= 0) f.player.active.splice(i, 1);
    f.sprite.node.removeFromParent();
    f.sprite.dispose();
    f.sprite = undefined;
  };

  /** Frees everything the last level used. Particle fields and packs come back when the next level asks. */
  const clear = (): void => {
    for (const f of followers.values()) stopFollower(f);
    followers.clear();
    for (const p of players.values()) p.clear();
    players.clear();
    for (const f of fields.values()) f.dispose();
    fields.clear();
    const en = engine;
    for (const h of packs.values()) en?.assets.release(h);
    packs.clear();
    waiting.length = 0;
  };

  const api: EffectsPlugin = {
    ...effectsContent,
    stats() {
      let particles = 0;
      for (const f of fields.values()) particles += f.count(time);
      let sprites = 0;
      for (const p of players.values()) sprites += p.active.length;
      return { fields: fields.size, particles, sprites, played };
    },
    play(effect, entity, at) {
      if (!playOnce(effect, entity, at)) waiting.push({ effect, entity, at: at?.clone() });
    },
    client(e: Engine): ClientPart {
      engine = e;
      const stops: (() => void)[] = [];
      const world = e.world;
      for (const type of e.sim.registry.events.values()) {
        if (type.name === EffectRequested.name) {
          stops.push(e.sim.on(EffectRequested, (ev) => api.play(ev.effect, ev.entity, ev.at)));
          continue;
        }
        const names = Object.entries(type.schema).filter(([, f]) => f.kind === 'entity').map(([k]) => k);
        if (names.length === 0) continue;
        stops.push(e.sim.on(type as EventType, (ev) => {
          const data = ev as Record<string, unknown>;
          for (const n of names) {
            const entity = data[n] as Entity;
            if (entity === 0 || !world.isAlive(entity)) continue;
            const fx = world.get(entity, Effects);
            if (fx === undefined) continue;
            for (const on of fx.on) if (on.event === type.name) api.play(on.effect, entity);
          }
        }));
      }
      return {
        // Before the frame's ticks: bursts the ticks raise are born at this frame's time and drawn from where they start.
        frameStart(dt) {
          time += dt;
          // Sprite effects whose pack was loading when they were asked for.
          for (let i = waiting.length - 1; i >= 0; i--) {
            const w = waiting[i]!;
            if (playOnce(w.effect, w.entity, w.at)) waiting.splice(i, 1);
          }
          follow(dt);
          for (const p of players.values()) p.update(dt * 1000);
          const height = e.renderer.domElement.height;
          for (const f of fields.values()) f.frame(time, height);
        },
        levelLoaded() { clear(); },
        restored() { clear(); },
        dispose() {
          for (const stop of stops) stop();
          clear();
          holder?.removeFromParent();
        },
      };
    },
  };
  return api;
}
