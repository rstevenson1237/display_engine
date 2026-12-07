// The ring drawn under each selected unit: a view type the page adds, sized and coloured by `selection-style`.

import { Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import { type ViewType } from 'display-engine/render';
import { Selected, SelectionStyle, Unit } from './sim/game.ts';

export const selectionRing: ViewType = {
  name: 'selection-ring',
  needs: [Unit, Selected],
  create(ctx) {
    const style = ctx.content.get(SelectionStyle, 'default');
    const geometry = new RingGeometry(style.radius - style.width, style.radius, 32).rotateX(-Math.PI / 2).translate(0, 0.02, 0);
    const material = new MeshBasicMaterial({ color: style.color });
    const object = new Mesh(geometry, material);
    return {
      object,
      dispose() {
        geometry.dispose();
        material.dispose();
      },
    };
  },
};
