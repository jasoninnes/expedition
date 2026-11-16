import * as THREE from 'three';
import { buildRig, RigAnimator, ACT_SOUND, type Rig, type CreatureSound } from '../world/creatureRig';
import type { Species } from '../world/creatures';
import { damp } from '../core/rng';
import { INT, type Interior } from './interior';
import { AIRLOCK_SIDE } from './shipModel';
import { berryMesh } from '../world/planetContent';

/** Snack Berries used up by each Bio Reconstructor rebuild. */
export const PET_COST = 4;
/** How many pets you can keep aboard, and how many of them fit in the aquarium. */
export const PET_LIMIT = 20;
export const AQUARIUM_MAX = 4;
/** Seconds to hold the key to dismiss a pet. */
export const DISMISS_HOLD = 1.2;

/** Walkable spots aboard ship (ship-local x, z) and the paths between them, so the pet can wander from room to room. */
const NODES: [number, number][] = [
  [0, -6.0], [-1.8, -6.6], [1.8, -6.6], // 0-2 cockpit
  [0, -4.0], [0, -2.5], [0, 0], [0, 2.5], [0, 4.3], // 3-7 corridor
  [-2.2, -2.6], [-2.2, -0.8], // 8-9 science room
  [1.45, -2.2], [2.3, -3.4], [2.3, -0.9], // 10-12 galley
  [-1.75 * AIRLOCK_SIDE, 2.4], [-1.75 * AIRLOCK_SIDE, 0.5], [-3.0 * AIRLOCK_SIDE, 0.5], // 13-15 stateroom (13 is by the bed)
  [2.6 * AIRLOCK_SIDE, 2.6], [2.6 * AIRLOCK_SIDE, 4.2], // 16-17 airlock room (on its side of the ship)
  [0, 6.6], [-1.8, 6.4], [1.8, 6.4], // 18-20 cargo hold
];
const EDGES: [number, number][] = [
  [0, 1], [0, 2], [0, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 18], [18, 19], [18, 20],
  [4, 8], [8, 9], [4, 10], [10, 11], [10, 12], [6, 13], [13, 14], [14, 15], [6, 16], [16, 17],
];
const BED = 13;
const nodePos = (i: number) => new THREE.Vector3(NODES[i][0], 0, NODES[i][1]);
const ADJ: number[][] = NODES.map(() => []);
for (const [a, b] of EDGES) { ADJ[a].push(b); ADJ[b].push(a); }

function nearestNode(p: THREE.Vector3): number {
  let best = 0, bd = Infinity;
  NODES.forEach(([x, z], i) => { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = i; } });
  return best;
}

/** Breadth-first route between two nodes (inclusive of the end, exclusive of the start). */
function route(from: number, to: number): number[] {
  const prev = new Map<number, number>([[from, -1]]);
  const q = [from];
  while (q.length) {
    const n = q.shift()!;
    if (n === to) break;
    for (const m of ADJ[n]) if (!prev.has(m)) { prev.set(m, n); q.push(m); }
  }
  const out: number[] = [];
  for (let n = to; n !== from && n !== undefined && n !== -1; n = prev.get(n)!) out.unshift(n);
  return out;
}

let heartTex: THREE.Texture | null = null;
function heartTexture() {
  if (heartTex) return heartTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '52px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ff6f91';
  g.fillText('♥', 32, 36);
  heartTex = new THREE.CanvasTexture(c);
  heartTex.colorSpace = THREE.SRGBColorSpace;
  return heartTex;
}

type PetState = 'spawn' | 'idle' | 'walk' | 'sleep' | 'eat' | 'happy' | 'leave';

/** Each swimmer's height in the tank, by its place there. */
const TANK_Y = [0.72, 0.82, 0.66, 0.88];

/** Nudge pets apart so they don't stand on top of each other (swimmers keep to their own lanes in the tank). */
export function separatePets(pets: ShipPet[], interior: Interior, dt: number) {
  const k = Math.min(1, dt * 5);
  for (let i = 0; i < pets.length; i++) {
    const a = pets[i];
    if (a.aquatic || !a.solid) continue;
    for (let j = i + 1; j < pets.length; j++) {
      const b = pets[j];
      if (b.aquatic || !b.solid) continue;
      let dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const min = a.radius + b.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      // exactly on top of each other: pick a direction
      if (d2 < 1e-6) { dx = Math.random() - 0.5; dz = Math.random() - 0.5; }
      const d = Math.hypot(dx, dz);
      const push = ((min - Math.sqrt(d2)) / 2) * k;
      // (one that's being held still doesn't budge: the other makes way)
      if (!a.heldStill) { a.pos.x -= (dx / d) * push * (b.heldStill ? 2 : 1); a.pos.z -= (dz / d) * push * (b.heldStill ? 2 : 1); interior.collide(a.pos, 0.22); }
      if (!b.heldStill) { b.pos.x += (dx / d) * push * (a.heldStill ? 2 : 1); b.pos.z += (dz / d) * push * (a.heldStill ? 2 : 1); interior.collide(b.pos, 0.22); }
    }
  }
}

/** A creature rebuilt from a photo by the Bio Reconstructor. Wanders the ship (swimmers live in the aquarium), never runs off. */
export class ShipPet {
  readonly rig: Rig;
  readonly anim: RigAnimator;
  readonly pos = new THREE.Vector3();
  readonly aquatic: boolean;
  private readonly scale: number;
  private heading = 0;
  private state: PetState = 'spawn';
  private timer = 1.6;
  private path: THREE.Vector3[] = [];
  private following = false;
  private goingToBed = false;
  private alt = 0;
  private vAlt = 0;
  private speedNow = 0;
  private hops = 0;
  private hearts: { s: THREE.Sprite; life: number }[] = [];
  private napCooldown = 40;
  /** The Snack Berry it's munching on, set down in front of it. */
  private berry: THREE.Group | null = null;
  private swimA = Math.random() * 6;
  /** How long it's been heading for the current waypoint (a crowd there mustn't hold it up for ever). */
  private legT = 0;
  /** How keen it is to trot after you (less so in a crowd, or they'd all come at once). */
  followChance = 0.4;
  /** Someone's holding the dismiss key on it: it stays put until they decide. */
  heldStill = false;
  /** Its place in the aquarium (swimmers only). */
  readonly tankSlot: number;

  constructor(readonly species: Species, public name: string, private interior: Interior, private sound: (kind: CreatureSound, pitch: number, vol: number) => void, tankSlot = 0) {
    this.tankSlot = tankSlot;
    this.swimA = tankSlot * (Math.PI / 2) + Math.random() * 0.4;
    this.aquatic = species.gait === 'swim';
    this.rig = buildRig(species);
    this.anim = new RigAnimator(this.rig, species);
    // shrink to fit: always well below the explorer's height; swimmers to fit the tank
    this.scale = this.aquatic ? 0.1 / this.rig.extent : Math.min(species.size, (species.gait === 'float' ? 0.55 : 0.75) / this.rig.height);
    this.rig.root.scale.setScalar(0);
    if (this.aquatic) this.pos.set(INT.tank.x, 0, INT.tank.z);
    else this.pos.set(INT.pod.x, 0, INT.pod.z + 0.8);
    interior.petLayer.add(this.rig.root);
    const mat = new THREE.SpriteMaterial({ map: heartTexture(), transparent: true, depthWrite: false });
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(mat.clone());
      s.visible = false;
      s.scale.setScalar(0.18);
      interior.petLayer.add(s);
      this.hearts.push({ s, life: 0 });
    }
  }

  /** Skip the materialising effect (restoring a saved pet). */
  settle() {
    this.state = 'idle';
    this.timer = 1;
    this.rig.root.scale.setScalar(this.scale);
    // scattered about the ship, not all in one spot
    if (!this.aquatic) {
      const n = NODES[Math.floor(Math.random() * NODES.length)];
      this.pos.set(n[0] + (Math.random() - 0.5) * 0.5, 0, n[1] + (Math.random() - 0.5) * 0.5);
    }
  }

  /** Dismissed: shrink away (then `gone`). */
  leave() {
    this.state = 'leave';
    this.timer = 0.6;
    this.path = [];
    this.anim.stopAct();
    this.berry?.removeFromParent();
    this.berry = null;
    this.say('voice', 0.14);
    this.puffHearts(4);
  }

  get gone() { return this.state === 'leave' && this.timer <= 0; }
  /** Here to be petted, and to bump into? (Not while materialising or fading away.) */
  get solid() { return this.state !== 'spawn' && this.state !== 'leave'; }
  /** Roughly how much floor it takes up. */
  get radius() { return Math.max(0.18, this.rig.footprint * this.scale); }

  get speed() { return Math.min(1.4, Math.max(0.6, this.species.speed * 0.45)); }
  private get flying() { return this.species.gait === 'float'; }

  /** Where to stand to interact (ship-local). */
  focusPoint(out: THREE.Vector3) {
    return this.aquatic ? out.set(this.pos.x, TANK_Y[this.tankSlot] + 0.05, this.pos.z) : out.set(this.pos.x, 0.4 + this.alt, this.pos.z);
  }

  dispose() {
    this.berry?.removeFromParent();
    this.rig.root.removeFromParent();
    for (const h of this.hearts) h.s.removeFromParent();
  }

  private say(kind: CreatureSound | 'voice', vol = 0.12) {
    this.sound(kind === 'voice' ? this.species.voice : kind, this.species.pitch, vol);
  }

  private puffHearts(n: number) {
    let k = 0;
    for (const h of this.hearts) {
      if (h.life > 0 || k >= n) continue;
      h.life = 1.2 + k * 0.15;
      h.s.position.set(this.pos.x + (Math.random() - 0.5) * 0.3, this.rig.height * this.scale + this.alt + 0.1 + (this.aquatic ? 0.6 : 0), this.pos.z + (Math.random() - 0.5) * 0.3);
      h.s.visible = true;
      k++;
    }
  }

  /** E: a happy little hop, a sound, and hearts. */
  pet() {
    if (!this.solid) return;
    this.state = 'happy';
    this.timer = 2.2;
    this.hops = this.aquatic ? 1 : 2;
    this.path = [];
    this.anim.stopAct();
    this.berry?.removeFromParent();
    this.berry = null;
    this.say('voice', 0.16);
    this.puffHearts(3);
  }

  /** B: set a Snack Berry down in front of it; it munches, then does a happy dance. */
  feed() {
    if (!this.solid) return;
    this.state = 'eat';
    this.timer = 2.6;
    this.path = [];
    this.anim.stopAct();
    this.say('munch', 0.18);
    this.berry?.removeFromParent();
    this.berry = berryMesh();
    if (this.aquatic) {
      this.berry.scale.setScalar(0.35);
      this.berry.position.set(INT.tank.x, INT.tankWater - 0.1, INT.tank.z);
    } else {
      const reach = 0.25 + this.rig.footprint * this.scale;
      this.berry.scale.setScalar(0.6);
      this.berry.position.set(this.pos.x + Math.sin(this.heading) * reach, 0.02, this.pos.z + Math.cos(this.heading) * reach);
    }
    this.interior.root.add(this.berry);
  }

  update(dt: number, time: number, player: THREE.Vector3 | null) {
    const s = this.species;
    this.timer -= dt;
    this.napCooldown -= dt;
    let speed = 0;
    const toPlayer = player ? Math.hypot(player.x - this.pos.x, player.z - this.pos.z) : Infinity;

    switch (this.state) {
      case 'spawn': {
        // materialise in the reconstructor's glow
        const k = 1 - Math.max(0, this.timer) / 1.6;
        this.rig.root.scale.setScalar(this.scale * k * k * (3 - 2 * k));
        this.rig.root.rotation.y = k * Math.PI * 4;
        if (this.timer <= 0) { this.state = 'happy'; this.timer = 1.5; this.hops = 2; this.say('voice', 0.16); this.puffHearts(4); }
        break;
      }
      case 'idle':
        if (player && toPlayer < 2.2 && !this.aquatic) this.faceToward(player.x, player.z, dt, 4);
        if (this.anim.act) break;
        if (this.timer <= 0) this.decide(player, toPlayer);
        break;
      case 'walk': {
        if (this.aquatic) break;
        const target = this.path[0];
        if (!target) {
          if (this.goingToBed) { this.state = 'sleep'; this.timer = 20 + Math.random() * 20; this.goingToBed = false; break; }
          this.state = 'idle'; this.timer = 1 + Math.random() * 3;
          if (this.following) { this.following = false; this.say('voice', 0.1); }
          break;
        }
        // when following, aim straight for the player on the final stretch
        if (this.following && player && this.path.length === 1) target.set(player.x, 0, player.z);
        const dx = target.x - this.pos.x, dz = target.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        const arrive = this.following && this.path.length === 1 ? 1.1 : 0.2;
        if (!this.heldStill) this.legT += dt;
        if (d < arrive || this.legT > 10) { this.path.shift(); this.legT = 0; break; }
        this.faceToward(target.x, target.z, dt, 6);
        speed = this.speed * (this.following ? 1.3 : 1);
        break;
      }
      case 'sleep':
        if (this.timer <= 0 || (player && toPlayer < 0.9)) { this.state = 'idle'; this.timer = 2; this.anim.start('stretch'); this.say('yawn', 0.1); }
        break;
      case 'eat':
        if (Math.random() < dt * 2.5) this.say('munch', 0.12);
        // the berry gets smaller as it's eaten (and sinks to a swimmer)
        if (this.berry) {
          const k = Math.max(0, this.timer / 2.6);
          this.berry.scale.setScalar((this.aquatic ? 0.35 : 0.6) * (0.25 + 0.75 * k));
          if (this.aquatic) this.berry.position.y = THREE.MathUtils.lerp(0.75, INT.tankWater - 0.1, k);
          else this.faceToward(this.berry.position.x, this.berry.position.z, dt, 6);
          if (this.timer <= 0) { this.berry.removeFromParent(); this.berry = null; }
        }
        if (this.timer <= 0) { this.state = 'happy'; this.timer = 1.4; this.hops = 1; this.puffHearts(4); this.anim.start(s.acts.includes('dance') ? 'dance' : s.acts[0]); }
        break;
      case 'leave': {
        const k = Math.max(0, this.timer / 0.6);
        this.rig.root.scale.setScalar(this.scale * k);
        this.rig.root.rotation.y += dt * 8;
        break;
      }
      case 'happy':
        if (player && !this.aquatic) this.faceToward(player.x, player.z, dt, 6);
        if (this.hops > 0 && this.alt <= 0.001 && this.vAlt <= 0) { this.vAlt = this.aquatic ? 1.6 : 2.6; this.hops--; }
        // (flyers never touch down, so they don't wait for that)
        if (this.timer <= 0 && (this.flying || this.alt <= 0.001)) { this.state = 'idle'; this.timer = 1.5; }
        break;
    }

    // movement on the floor (swimmers circle their tank instead)
    this.speedNow += (speed - this.speedNow) * damp(6, dt);
    if (this.heldStill) this.speedNow = 0;
    if (this.aquatic) {
      if (!this.heldStill) this.swimA += dt * (this.state === 'sleep' ? 0.1 : 0.6);
      const r = 0.2;
      this.pos.set(INT.tank.x + Math.cos(this.swimA) * r, 0, INT.tank.z + Math.sin(this.swimA) * r);
      this.heading = -this.swimA;
      this.speedNow = this.state === 'sleep' || this.heldStill ? 0 : 0.6;
    } else if (this.speedNow > 0.01) {
      this.pos.x += Math.sin(this.heading) * this.speedNow * dt;
      this.pos.z += Math.cos(this.heading) * this.speedNow * dt;
      this.interior.collide(this.pos, 0.22);
    }

    // hops / flying height
    const g = 12;
    if (this.flying && this.state !== 'sleep' && this.state !== 'spawn') {
      const want = (s.form === 'ghost' ? 0.35 : 1.2) + Math.sin(time * 1.3 + this.anim.phase) * 0.12;
      this.alt += (want - this.alt) * damp(2, dt);
      if (this.state === 'happy' && this.vAlt > 0) { this.alt += this.vAlt * dt; this.vAlt -= g * dt; }
    } else {
      if (s.gait === 'hop' && this.speedNow > 0.3 && this.alt <= 0) this.vAlt = 2 + this.speedNow * 0.5;
      this.vAlt -= g * dt;
      this.alt += this.vAlt * dt;
      if (this.alt < 0) {
        if (this.vAlt < -2 && this.aquatic) this.say('splash', 0.1);
        this.alt = 0; this.vAlt = 0;
      }
    }

    // little acts now and then while idle
    if (this.state === 'idle' && !this.anim.act && Math.random() < dt * 0.12 && s.acts.length) {
      const a = s.acts[Math.floor(Math.random() * s.acts.length)];
      this.anim.start(a);
      const snd = ACT_SOUND[a];
      if (snd) this.say(snd === 'voice' ? 'voice' : snd, 0.1);
    } else if (this.state === 'idle' && Math.random() < dt * 0.05) this.say('voice', 0.07);

    this.anim.update(dt, {
      time, speed: this.speedNow, vAlt: this.vAlt, alt: this.alt, scale: this.scale,
      sleeping: this.state === 'sleep', eating: this.state === 'eat', breach: false,
    });
    // place the rig
    const r = this.rig.root;
    if (this.state !== 'spawn' && this.state !== 'leave') { r.scale.setScalar(this.scale); r.rotation.set(0, this.heading, 0); }
    const baseY = this.aquatic ? TANK_Y[this.tankSlot] : 0;
    r.position.set(this.pos.x, baseY + this.alt, this.pos.z);
    this.rig.shadow.visible = !this.aquatic;

    // hearts float up and fade
    for (const h of this.hearts) {
      if (h.life <= 0) continue;
      h.life -= dt;
      h.s.position.y += dt * 0.5;
      h.s.material.opacity = Math.min(1, h.life * 1.5);
      if (h.life <= 0) h.s.visible = false;
    }
  }

  /** Pick what to do next: wander to another room, trot after the player, nap by the bed, or just sit a while. */
  private decide(player: THREE.Vector3 | null, toPlayer: number) {
    if (this.aquatic) { this.timer = 3; if (Math.random() < 0.35) { this.state = 'happy'; this.hops = 1; this.timer = 1; } return; }
    const r = Math.random();
    const here = nearestNode(this.pos);
    if (player && toPlayer > 2.6 && r < this.followChance) {
      this.following = true;
      this.goTo(route(here, nearestNode(player)), new THREE.Vector3(player.x, 0, player.z));
      this.say('voice', 0.1);
    } else if (this.napCooldown < 0 && r < this.followChance + 0.1) {
      this.napCooldown = 90 + Math.random() * 60;
      this.goingToBed = true;
      this.goTo(route(here, BED));
    } else if (r < 0.85) {
      this.goTo(route(here, Math.floor(Math.random() * NODES.length)));
    } else this.timer = 2 + Math.random() * 3;
  }

  private goTo(nodes: number[], finalPoint?: THREE.Vector3) {
    this.path = [nodePos(nearestNode(this.pos)), ...nodes.map(nodePos)];
    this.legT = 0;
    if (finalPoint) this.path.push(finalPoint);
    this.state = 'walk';
    this.anim.stopAct();
  }

  private faceToward(x: number, z: number, dt: number, rate: number) {
    const want = Math.atan2(x - this.pos.x, z - this.pos.z);
    let d = want - this.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.heading += d * damp(rate, dt);
  }
}
