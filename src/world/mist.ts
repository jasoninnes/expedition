import * as THREE from 'three';
import { glowTexture } from '../core/gfx';

/** Soft banks of mist drifting around you, close to the ground, on the steamiest worlds. They wrap around you as you walk. */
export class Mist {
  private group = new THREE.Group();
  private banks: { s: THREE.Sprite; x: number; z: number; y: number; vx: number; vz: number; ph: number; op: number }[] = [];

  constructor(parent: THREE.Object3D, color: string) {
    for (let i = 0; i < 48; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, depthWrite: false, fog: false }));
      s.scale.set(70 + Math.random() * 110, 18 + Math.random() * 26, 1);
      this.group.add(s);
      this.banks.push({
        s,
        x: (Math.random() - 0.5) * SPREAD, z: (Math.random() - 0.5) * SPREAD, y: -5 + Math.random() * 18,
        vx: (Math.random() - 0.5) * 3, vz: (Math.random() - 0.5) * 3, ph: Math.random() * 6, op: 0.28 + Math.random() * 0.3,
      });
    }
    this.group.visible = false;
    parent.add(this.group);
  }

  setActive(on: boolean) { this.group.visible = on; }

  /** Around the camera (planet-local), thinning out as you climb. */
  update(dt: number, t: number, camLocal: THREE.Vector3, altitude: number) {
    const strength = 1 - THREE.MathUtils.smoothstep(altitude, 40, 320);
    this.group.visible = strength > 0.01;
    if (!this.group.visible) return;
    this.group.position.copy(camLocal);
    this.group.quaternion.setFromUnitVectors(UP, _v.copy(camLocal).normalize());
    for (const b of this.banks) {
      b.x = wrap(b.x + b.vx * dt);
      b.z = wrap(b.z + b.vz * dt);
      b.s.position.set(b.x, b.y + Math.sin(t * 0.2 + b.ph) * 3, b.z);
      // (fading out at the edge, so they never pop as they wrap round)
      const edge = 1 - THREE.MathUtils.smoothstep(Math.hypot(b.x, b.z), SPREAD * 0.3, SPREAD * 0.5);
      b.s.material.opacity = b.op * edge * strength;
    }
  }
}

const SPREAD = 420;
const wrap = (v: number) => (v > SPREAD / 2 ? v - SPREAD : v < -SPREAD / 2 ? v + SPREAD : v);
const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
