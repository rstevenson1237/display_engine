// The strategy slice's rules (docs/design/E6-greybox-slices.md): a `select` command names the units a box took in,
// which gain `selected`; a `move-order` sends the selected units to slots of a square formation round the ground
// point, in ascending id order. Units walk straight to their slots on flat ground. When every unit of the last order
// stands in its slot, the sim raises `arrived`. Every number is in KDL.

import { Vector3 } from 'three';
import {
  defineCommand, defineComponent, defineEvent, defineKind, defineResource, defineSystem, sameAtan2, setYaw, t, Transform, type Plugin,
} from 'display-engine/core';
import { contentOf } from 'display-engine/content';

/** A unit that the player can select and order. It walks to `goal` at `speed` metres a second. */
export const Unit = defineComponent('Unit', {
  speed: t.num(3),
  player: t.int(0),
  goal: t.vec3().state(),
  moving: t.bool(false).state(),
});

/** On a unit the player has selected. */
export const Selected = defineComponent('Selected', {});

/** How orders lay units out: `spacing` metres between formation slots. */
export const OrderSettings = defineKind('order-settings', { spacing: t.num(1) });

/**
 * How the page selects and draws selected units: a ring of `radius` and `width` metres on the ground, and `click`, the
 * size in pixels below which a dragged box counts as a click and grows to that size round the pointer.
 */
export const SelectionStyle = defineKind('selection-style', {
  radius: t.num(0.5), width: t.num(0.1), color: t.color('#80ff90'), click: t.num(8),
});

/** The last order: where to, how many units it moved, and whether they are all there. */
export const OrderState = defineResource('OrderState', {
  x: t.num(0), z: t.num(0), units: t.int(0), active: t.bool(false), orders: t.int(0),
});

/** The units a selection box took in, replacing the selection. */
export const Select = defineCommand('select', { units: t.list(t.entity()) });

/** Sends the selected units to a ground point. */
export const MoveOrder = defineCommand('move-order', { x: t.num(0), z: t.num(0) });

/** An order was given to `units` units. */
export const Ordered = defineEvent('ordered', { units: t.int(0), x: t.num(0), z: t.num(0) });

/** Every unit of the last order stands in its slot. */
export const Arrived = defineEvent('arrived', { units: t.int(0), tick: t.int(0) });

const UP = new Vector3(0, 1, 0);
const toward = new Vector3();

export const selectSystem = defineSystem({
  name: 'select',
  stage: 'before',
  run(world) {
    for (const c of world.commands(Select)) {
      for (const e of world.query(Unit, Selected).entities().slice()) {
        if (world.get(e, Unit)!.player === c.player) world.remove(e, Selected);
      }
      for (const e of c.data.units) {
        if (world.isAlive(e) && world.get(e, Unit)?.player === c.player) world.add(e, Selected);
      }
    }
  },
});

export const orderSystem = defineSystem({
  name: 'order',
  stage: 'before',
  after: ['select'],
  run(world) {
    const { spacing } = contentOf(world).content.get(OrderSettings, 'default');
    for (const c of world.commands(MoveOrder)) {
      const units = world.query(Unit, Selected).entities().filter((e) => world.get(e, Unit)!.player === c.player);
      if (units.length === 0) continue;
      const columns = Math.ceil(Math.sqrt(units.length));
      const rows = Math.ceil(units.length / columns);
      units.forEach((e, i) => {
        const u = world.get(e, Unit)!;
        u.goal.set(c.data.x + ((i % columns) - (columns - 1) / 2) * spacing, 0,
          c.data.z + (Math.floor(i / columns) - (rows - 1) / 2) * spacing);
        u.moving = true;
      });
      const order = world.resource(OrderState);
      Object.assign(order, { x: c.data.x, z: c.data.z, units: units.length, active: true, orders: order.orders + 1 });
      world.emit(Ordered, { units: units.length, x: c.data.x, z: c.data.z });
    }
  },
});

export const moveSystem = defineSystem({
  name: 'move',
  stage: 'step',
  run(world, dt) {
    for (const e of world.query(Unit, Transform)) {
      const u = world.get(e, Unit)!;
      if (!u.moving) continue;
      const tr = world.get(e, Transform)!;
      toward.subVectors(u.goal, tr.position).setY(0);
      const distance = toward.length();
      const step = u.speed * dt;
      if (distance <= step) {
        tr.position.set(u.goal.x, tr.position.y, u.goal.z);
        u.moving = false;
        continue;
      }
      tr.position.addScaledVector(toward, step / distance);
      setYaw(tr.rotation, sameAtan2(toward.x, toward.z));
    }
  },
});

export const arrivalSystem = defineSystem({
  name: 'arrival',
  stage: 'after',
  run(world) {
    const order = world.resource(OrderState);
    if (!order.active) return;
    for (const e of world.query(Unit)) if (world.get(e, Unit)!.moving) return;
    order.active = false;
    world.emit(Arrived, { units: order.units, tick: world.tick });
  },
});

export const game: Plugin = {
  name: 'rts-slice',
  requires: ['scene'],
  components: [Unit, Selected],
  kinds: [OrderSettings, SelectionStyle],
  resources: [OrderState],
  commands: [Select, MoveOrder],
  events: [Ordered, Arrived],
  systems: [selectSystem, orderSystem, moveSystem, arrivalSystem],
};
