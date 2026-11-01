import * as THREE from 'three';

/** Static collision shapes, all in a planet's local space. */
export type Collider = (
  | { kind: 'sphere'; c: THREE.Vector3; r: number }
  /** Upright cylinder from `base` along unit `axis` for `h` metres. Its top can be stood on. */
  | { kind: 'cyl'; base: THREE.Vector3; axis: THREE.Vector3; r: number; h: number }
  /** Ellipsoid in a local frame (e.g. the ship): `m` maps that frame to planet-local, `inv` back. */
  | { kind: 'ellipsoid'; center: THREE.Vector3; radii: THREE.Vector3; m: THREE.Matrix4; inv: THREE.Matrix4 }
) & { /** Switched off (e.g. a plant tucked away under the landed ship). */ off?: boolean };

/** Spatial hash so the walker only tests nearby decorations. */
export class ColliderGrid {
  private map = new Map<string, Collider[]>();
  constructor(private cell = 10) {}

  private key(x: number, y: number, z: number) {
    return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)},${Math.floor(z / this.cell)}`;
  }

  add(c: Collider) {
    const p = c.kind === 'sphere' ? c.c : c.kind === 'cyl' ? c.base : c.center;
    const k = this.key(p.x, p.y, p.z);
    let l = this.map.get(k);
    if (!l) this.map.set(k, (l = []));
    l.push(c);
  }

  query(p: THREE.Vector3, out: Collider[] = []): Collider[] {
    const cx = Math.floor(p.x / this.cell), cy = Math.floor(p.y / this.cell), cz = Math.floor(p.z / this.cell);
    for (let x = cx - 1; x <= cx + 1; x++)
      for (let y = cy - 1; y <= cy + 1; y++)
        for (let z = cz - 1; z <= cz + 1; z++) {
          const l = this.map.get(`${x},${y},${z}`);
          if (l) for (const c of l) out.push(c);
        }
    return out;
  }
}

const _q = new THREE.Vector3();
const _n = new THREE.Vector3();
const _l = new THREE.Vector3();
const _s = new THREE.Vector3();
const _d = new THREE.Vector3();
const STAND = 0.6;

/**
 * Push an upright capsule (feet at `pos`, height `height`, radius `r`) out of colliders.
 * Removes velocity into each surface. Returns true if the capsule ends up standing on something.
 */
export function resolveCapsule(pos: THREE.Vector3, vel: THREE.Vector3, up: THREE.Vector3, colliders: Collider[], r = 0.4, height = 1.7): boolean {
  let standing = false;
  for (const c of colliders) {
    if (c.off) continue;
    if (c.kind === 'sphere') {
      // closest point on the capsule's spine to the sphere centre
      const t = Math.max(r, Math.min(height - r, _q.copy(c.c).sub(pos).dot(up)));
      _q.copy(pos).addScaledVector(up, t);
      _n.copy(_q).sub(c.c);
      const d = _n.length();
      const min = c.r + r;
      if (d < min && d > 1e-6) {
        _n.divideScalar(d);
        pos.addScaledVector(_n, min - d);
        const vn = vel.dot(_n);
        if (vn < 0) vel.addScaledVector(_n, -vn);
        if (_n.dot(up) > STAND) standing = true;
      }
    } else if (c.kind === 'cyl') {
      _l.copy(pos).sub(c.base);
      const along = _l.dot(c.axis);
      if (along > c.h + 0.05 || along < -height) continue;
      _s.copy(_l).addScaledVector(c.axis, -along);
      const d = _s.length();
      const min = c.r + r;
      if (d >= min) continue;
      if (along > c.h - 0.5 && vel.dot(c.axis) <= 0.5) {
        // landed on top
        pos.addScaledVector(c.axis, c.h - along);
        const vn = vel.dot(c.axis);
        if (vn < 0) vel.addScaledVector(c.axis, -vn);
        standing = true;
      } else if (d > 1e-6) {
        _s.divideScalar(d);
        pos.addScaledVector(_s, min - d);
        const vn = vel.dot(_s);
        if (vn < 0) vel.addScaledVector(_s, -vn);
      }
    } else {
      // test a low and a high point of the capsule against the inflated ellipsoid
      for (const h of [r, height - r]) {
        _l.copy(pos).addScaledVector(up, h).applyMatrix4(c.inv).sub(c.center);
        const rx = c.radii.x + r, ry = c.radii.y + r, rz = c.radii.z + r;
        const L = Math.hypot(_l.x / rx, _l.y / ry, _l.z / rz);
        if (L >= 1 || L < 1e-6) continue;
        // nearest-ish surface point along the scaled ray, and the true surface normal there
        _s.copy(_l).divideScalar(L);
        _n.set(_s.x / (rx * rx), _s.y / (ry * ry), _s.z / (rz * rz)).normalize();
        _d.copy(_s).sub(_l);
        const len = _d.length();
        // local → planet-local (rotation only)
        _d.transformDirection(c.m).multiplyScalar(len);
        _n.transformDirection(c.m);
        pos.add(_d);
        const vn = vel.dot(_n);
        if (vn < 0) vel.addScaledVector(_n, -vn);
        if (_n.dot(up) > STAND) standing = true;
      }
    }
  }
  return standing;
}
