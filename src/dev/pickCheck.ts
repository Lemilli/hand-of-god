import * as THREE from 'three';
import type { Kind } from '../game/creature.ts';
import type { Game } from '../game/game.ts';

/** Points at a creature that is visibly under the cursor and asks the game who would be taken. */
export function pickCheck(game: Game, tries = 250) {
  const ray = new THREE.Raycaster(), out: Record<string, string> = {}, cam = game.camera;
  for (const kind of ['grunt', 'runner', 'brute', 'villager'] as Kind[]) {
    for (const crowd of [0, 4]) {
      let asked = 0, right = 0, none = 0;
      while (asked < tries) {
        game.practice();
        const a = Math.random() * 6.28, r = 2 + Math.random() * 6, x = Math.cos(a) * r, z = Math.sin(a) * r, me = game.add(kind, x, z);
        for (let i = 0; i < crowd; i++) {
          const b = Math.random() * 6.28, d = 0.8 + Math.random() * 1;
          game.add((['grunt', 'runner', 'villager', 'grunt'] as Kind[])[i], x + Math.cos(b) * d, z + Math.sin(b) * d);
        }
        game.world.scene.updateMatrixWorld(true);
        // Somewhere on the body, as the player sees it.
        const p = new THREE.Vector3(x + (Math.random() - 0.5) * 0.6 * me.stats.scale, me.pos.y + Math.random() * me.height, z).project(cam);
        ray.setFromCamera(new THREE.Vector2(p.x, p.y), cam);
        const hit = ray.intersectObjects(game.creatures.map((c) => c.group), true)[0];
        let o: THREE.Object3D | null = hit?.object ?? null;
        while (o && o !== me.group) o = o.parent;
        if (!o) continue;
        asked++;
        const got = game.pick((p.x + 1) / 2, (1 - p.y) / 2);
        if (got === me) right++; else if (!got) none++;
      }
      out[`${kind}, ${crowd ? 'in a crowd' : 'alone'}`] = `${Math.round((right / asked) * 100)}% right, ${Math.round((none / asked) * 100)}% nobody`;
    }
  }
  game.practice();
  return out;
}
