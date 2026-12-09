// Stand-in components, kinds, events and actions for the content tests (data contract 7.2 test 1), and the five files
// of PLAN.md Appendix B. Later modules own the real versions of these; the tests only need their shapes.

import {
  defineComponent, defineEvent, defineGenerator, defineKind, defineLevelBlock, t, type Plugin,
} from '../core/index.ts';
import { type CompileOptions, compileContent, type ContentLayer, type SourceFile } from './compile.ts';
import { defineAction } from './rules.ts';
import { loadContent } from './plugin.ts';
import { type Content } from './store.ts';

export const ArtModel = defineComponent('ArtModel', {
  model: t.str(),
  bake: t.oneOf('load', 'build'),
  vary: t.bool(),
  params: t.list(t.struct({ name: t.str(), value: t.num() }, { args: ['name', 'value'] }), { each: 'param' }),
}, { args: ['model'] });
export const Animator = defineComponent('Animator', { state: t.str('idle') });
export const Health = defineComponent('Health', { hp: t.num(100).state(), max: t.num(100) });
export const Regen = defineComponent('Regen', { rate: t.num(1) });
export const CharacterBody = defineComponent('CharacterBody', { radius: t.num(0.3), height: t.num(1.8), stepHeight: t.num(0.3) });
export const Team = defineComponent('Team', { id: t.str() }, { args: ['id'] });
export const SoundOn = defineComponent('SoundOn', { event: t.str(), cue: t.ref('cue') }, { args: ['event'] });
export const Follow = defineComponent('Follow', { target: t.entity(), distance: t.num(1) });
export const Tags = defineComponent('Tags', { list: t.list(t.str()) }, { args: ['list'] });
export const Loadout = defineComponent('Loadout', {
  slots: t.list(t.struct({ place: t.str(), item: t.str(), count: t.int(1) }, { args: ['place'] }), { each: 'slot' }),
});
export const Look = defineComponent('Look', {
  tint: t.color('#ffffff'),
  turn: t.angle(0),
  size: t.vec2(1, 1),
  label: t.maybe(t.str()),
  offset: t.maybe(t.vec3()),
});
export const Door = defineComponent('Door', { open: t.bool() });

export const Environment = defineLevelBlock('environment', {
  fog: t.struct({ color: t.color('#000000'), near: t.num(1), far: t.num(100) }, { args: ['color'] }),
  ambient: t.struct({ color: t.color('#ffffff'), intensity: t.num(1) }, { args: ['color'] }),
});
export const Dungeon = defineGenerator('dungeon', { seed: t.int(0), rooms: t.int(8), theme: t.str('stone') });

export const TriggerEntered = defineEvent('trigger-entered', { zone: t.str(), entity: t.entity() });
export const Damaged = defineEvent('damaged', { target: t.entity(), amount: t.num(), by: t.entity() });
export const BossAngry = defineEvent('boss-angry', { level: t.int(1) });
export const SoundPlayed = defineEvent('sound-played', { cue: t.str() });

export const PlaySound = defineAction('play-sound', { cue: t.str() }, (world, data) => {
  world.emit(SoundPlayed, { cue: data['cue'] as string });
}, { args: ['cue'] });
export const ShowText = defineAction('show-text', { text: t.ref('text') }, () => {}, { args: ['text'] });

export const Cue = defineKind('cue', {
  bus: t.oneOf('effects', 'music', 'interface'),
  spatial: t.bool(),
  synth: t.struct({
    wave: t.oneOf('sine', 'square', 'noise'), attack: t.num(0.01), decay: t.num(0.1), pitch: t.num(440), slide: t.num(0),
  }),
  vary: t.struct({ pitch: t.num(0), volume: t.num(0) }),
});
export const InputAction = defineKind('action', { key: t.list(t.str()), pad: t.list(t.str()) });
export const Axis2 = defineKind('axis2', { keys: t.list(t.str()), pad: t.list(t.str()) });

/** Everything the Appendix B files and the tests name. */
export const standIns: Plugin = {
  name: 'stand-ins',
  components: [ArtModel, Animator, Health, Regen, CharacterBody, Team, SoundOn, Follow, Tags, Loadout, Look, Door],
  levelBlocks: [Environment],
  generators: [Dungeon],
  events: [TriggerEntered, Damaged, BossAngry, SoundPlayed],
  actions: [PlaySound, ShowText],
  kinds: [Cue, InputAction, Axis2],
};

/** The five files of PLAN.md Appendix B, unchanged. */
export const APPENDIX_B: SourceFile[] = [
  { path: 'content/prefabs/warden.kdl', text: `prefab "warden" {
    art-model "warden" bake="load" vary=#true {
        param "height" 1.7
    }
    animator state="idle"
    health hp=60 max=60
    regen rate=2
    character-body radius=0.3 height=1.7
    team "wardens"
    sound-on "damaged" cue="grunt"
}
` },
  { path: 'content/levels/crypt-1.kdl', text: `level "crypt-1" {
    environment {
        fog "#06070c" near=2.5 far=9
        ambient "#8090b0" intensity=0.35
    }
    generate "dungeon" seed=42 rooms=8 theme="crypt"
    spawn "warden" anchor="room-3"
    on "trigger-entered" zone="vault" once=#true {
        spawn "warden" count=2 anchor="room-5"
        play-sound "alarm"
        show-text "vault-alarm"
    }
}
` },
  { path: 'content/audio.kdl', text: `cue "grunt" bus="effects" spatial=#true {
    synth wave="noise" attack=0.01 decay=0.18 pitch=180 slide=-60
    vary pitch=0.1 volume=0.15
}
` },
  { path: 'content/input.kdl', text: `action "fire" {
    key "Mouse0"
    pad "RightTrigger"
}
axis2 "move" {
    keys "KeyW" "KeyS" "KeyA" "KeyD"
    pad "LeftStick"
}
` },
  { path: 'content/text/en.kdl', text: `language "en" {
    text "vault-alarm" "The vault is open. Something heard it."
}
` },
];

/** One game layer from files given as `{ path: text }`. */
export function gameLayer(files: Record<string, string>): ContentLayer[] {
  return [{ name: 'game', files: Object.entries(files).map(([path, text]) => ({ path, text })) }];
}

/** Compiles files against the stand-ins and loads them, failing with every error when they do not compile. */
export function compileOrThrow(files: Record<string, string>, plugins: Plugin[] = [standIns], options: CompileOptions = {}): Content {
  const result = compileContent(gameLayer(files), plugins, options);
  if (result.content === undefined) {
    throw new Error(result.errors.map((e) => `${e.file}:${e.line}:${e.column} ${e.code} ${e.message}`).join('\n'));
  }
  return loadContent(result.content);
}
