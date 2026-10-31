import * as THREE from 'three';
import { Rng } from '../core/rng';
import { toon } from '../core/gfx';
import type { Planet } from './planet';
import { FloraField, floraGlow } from './flora';
import { Creature, makeSpecies, type CreatureContext, type Special, type Species } from './creatures';
import { Landmark, RareFlora, findLand, makeRareFlora, type RareFloraSpecies, type LandmarkKind } from './landmarks';
import type { Subject } from '../game/subject';

const ACTIVE_RADIUS = 380;

/** Everything living on a planet's surface: decorative flora, creatures, rare plants and landmarks. */
export class PlanetContent {
  readonly flora: FloraField;
  readonly species: Species[];
  readonly creatures: Creature[] = [];
  readonly rareSpecies: RareFloraSpecies;
  readonly rare: RareFlora[] = [];
  readonly landmarks: Landmark[] = [];
  readonly baits: { dir: THREE.Vector3; until: number; mesh: THREE.Object3D }[] = [];
  /** Where activity is centred (player or ship), planet-local. */
  focus = new THREE.Vector3();
  ctx!: CreatureContext;

  constructor(readonly planet: Planet, rng: Rng, special: Special, tier: number, landmarkKinds: LandmarkKind[]) {
    this.flora = new FloraField(planet, rng.fork('flora'));
    planet.group.add(this.flora.group);

    this.species = makeSpecies(planet, rng.fork('species'), special, tier);
    for (const sp of this.species) {
      const r = rng.fork(sp.id);
      for (let g = 0; g < sp.groups; g++) {
        const center = findLand(planet, r, sp.biomes);
        const n = r.int(sp.groupSize[0], sp.groupSize[1]);
        for (let k = 0; k < n; k++) {
          const off = new THREE.Vector3(r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)).multiplyScalar(12 / planet.R);
          const home = center.clone().add(off).normalize();
          if (sp.gait === 'swim' ? !planet.isLiquidAt(home) : planet.isLiquidAt(home)) continue;
          const c = new Creature(sp, home, r);
          c.mount(planet.group);
          c.setActive(false);
          this.creatures.push(c);
        }
      }
    }

    this.rareSpecies = makeRareFlora(planet, rng.fork('rare'), tier);
    const rr = rng.fork('rareplace');
    for (let i = 0; i < 14; i++) {
      const f = new RareFlora(this.rareSpecies, findLand(planet, rr, ['low', 'high', 'beach']));
      f.mount(planet.group);
      this.rare.push(f);
    }

    const lr = rng.fork('landmarks');
    landmarkKinds.forEach((kind, i) => {
      const lm = new Landmark(planet, findLand(planet, lr), i, kind, lr, tier);
      planet.group.add(lm.root);
      this.landmarks.push(lm);
    });
  }

  get subjects(): Subject[] {
    return [...this.creatures, ...this.rare, ...this.landmarks];
  }

  /** Names/IDs of everything collectable on this planet (for the catalog). */
  catalogEntries(): { id: string; name: string; kind: Subject['kind']; hint: string; base: number }[] {
    const seen = new Set<string>();
    const out: { id: string; name: string; kind: Subject['kind']; hint: string; base: number }[] = [];
    for (const s of this.species) out.push({ id: s.id, name: s.name, kind: 'creature', hint: s.hint, base: s.baseValue });
    out.push({ id: this.rareSpecies.id, name: this.rareSpecies.name, kind: 'flora', hint: this.rareSpecies.hint, base: this.rareSpecies.base });
    for (const l of this.landmarks) if (!seen.has(l.id)) { seen.add(l.id); out.push({ id: l.id, name: l.name, kind: 'landmark', hint: l.hint, base: l.base }); }
    return out;
  }

  dropBait(dir: THREE.Vector3, time: number) {
    const mesh = new THREE.Group();
    const berry = new THREE.SphereGeometry(0.16, 10, 8);
    const mat = toon('#ff4f7a');
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Mesh(berry, mat);
      b.position.set(Math.cos(i * 1.3) * 0.18, 0.15 + (i === 4 ? 0.18 : 0), Math.sin(i * 1.3) * 0.18);
      mesh.add(b);
    }
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), toon('#5fbf5a'));
    leaf.scale.set(1, 0.3, 0.6);
    leaf.position.y = 0.45;
    mesh.add(leaf);
    mesh.position.copy(dir).multiplyScalar(this.planet.groundRadius(dir));
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.planet.group.add(mesh);
    this.baits.push({ dir: dir.clone(), until: time + 30, mesh });
  }

  update(dt: number, ctx: CreatureContext, cameraLocal: THREE.Vector3) {
    this.ctx = ctx;
    this.flora.cull(cameraLocal);
    // night-time glow for flora
    const night = this.planet.sunElevation(cameraLocal.clone().normalize()) < 0;
    floraGlow.value += ((night ? 0.9 : 0.15) - floraGlow.value) * Math.min(1, dt);
    // expire bait
    for (let i = this.baits.length - 1; i >= 0; i--) {
      const b = this.baits[i];
      const left = b.until - ctx.time;
      if (left < 3) b.mesh.scale.setScalar(Math.max(0.01, left / 3));
      if (left <= 0) { this.planet.group.remove(b.mesh); this.baits.splice(i, 1); }
    }
    ctx.baits = this.baits;
    const R = this.planet.R;
    const focusDir = this.focus.clone().normalize();
    const nearSurface = this.focus.length() < R * 1.6;
    for (const c of this.creatures) {
      const dist = c.dir.angleTo(focusDir) * R;
      const act = nearSurface && dist < ACTIVE_RADIUS;
      if (act !== c.active) c.setActive(act);
      if (act) c.update(dt, ctx);
    }
    for (const f of this.rare) {
      f.active = nearSurface && f.dir.angleTo(focusDir) * R < 300;
      f.root.visible = this.focus.length() < R * 3;
      if (f.active) f.update(dt, ctx.time);
    }
    for (const l of this.landmarks) l.update(dt, ctx.time);
  }
}
