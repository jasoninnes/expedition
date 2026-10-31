import * as THREE from 'three';
import { toon, addOutline, glowTexture } from '../core/gfx';
import type { Planet } from './planet';

/** Home base: a sleek white station that orbits near the home planet. */
export class Station {
  readonly group = new THREE.Group();
  readonly name = 'Home Station';
  readonly ring: THREE.Group;
  /** Ship docking transform, station-local. */
  readonly dockPos = new THREE.Vector3(0, 0, 178);
  readonly dockQuat = new THREE.Quaternion(); // ship forward (-Z) points into the port
  readonly colliders: { c: THREE.Vector3; r: number }[] = [];
  private beacons: THREE.Sprite[] = [];
  readonly angleOffset: number;

  constructor(readonly home: Planet) {
    const white = toon('#f7f8fc');
    const pearl = toon('#e6ecf6');
    const accent = toon('#ff9f5a');
    const teal = toon('#6fe0e6', { emissive: '#3fc6d6', emissiveIntensity: 0.6 });
    const window = toon('#ffe9a8', { emissive: '#ffd47a', emissiveIntensity: 0.9 });

    // long, smooth body
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(34, 180, 12, 32), white);
    body.rotation.x = Math.PI / 2;
    addOutline(body, 1.2);
    this.group.add(body);
    // lit window band
    const band = new THREE.Mesh(new THREE.CylinderGeometry(34.6, 34.6, 120, 40, 1, true), window);
    band.rotation.x = Math.PI / 2;
    band.scale.set(1, 1, 0.12);
    this.group.add(band);
    for (let i = -3; i <= 3; i++) {
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(34.8, 1.4, 8, 40), i % 2 ? accent : pearl);
      stripe.position.z = i * 22;
      this.group.add(stripe);
    }
    // top dome (observation deck)
    const dome = new THREE.Mesh(new THREE.SphereGeometry(22, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), toon('#a8e6ff', { transparent: true, opacity: 0.7, emissive: '#6fc8ff', emissiveIntensity: 0.3 }));
    dome.position.set(0, 30, -30);
    this.group.add(dome);
    // spinning habitat ring
    this.ring = new THREE.Group();
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(110, 9, 14, 64), pearl);
    addOutline(ringMesh, 0.8);
    this.ring.add(ringMesh);
    for (let i = 0; i < 4; i++) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 110, 8), white);
      spoke.rotation.z = (i * Math.PI) / 2;
      spoke.position.set(Math.cos((i * Math.PI) / 2 + Math.PI / 2) * 55, Math.sin((i * Math.PI) / 2 + Math.PI / 2) * 55, 0);
      this.ring.add(spoke);
    }
    const ringLights = new THREE.Mesh(new THREE.TorusGeometry(110, 9.3, 4, 64), window);
    ringLights.scale.z = 0.25;
    this.ring.add(ringLights);
    this.ring.position.z = -40;
    this.group.add(this.ring);

    // docking port at +Z
    const port = new THREE.Mesh(new THREE.TorusGeometry(18, 3, 10, 32), teal);
    port.position.z = 152;
    this.group.add(port);
    const port2 = new THREE.Mesh(new THREE.TorusGeometry(14, 1.5, 8, 32), accent);
    port2.position.z = 160;
    this.group.add(port2);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(12, 16, 12, 24), pearl);
    pad.rotation.x = Math.PI / 2;
    pad.position.z = 146;
    this.group.add(pad);
    // guide lights leading to the port
    for (let i = 0; i < 8; i++) {
      for (const side of [-1, 1]) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#7ff6ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        s.scale.setScalar(8);
        s.position.set(side * 22, 0, 170 + i * 25);
        this.group.add(s);
        this.beacons.push(s);
      }
    }
    // antenna + rear engines
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 60, 6), white);
    mast.position.set(0, 60, 40);
    this.group.add(mast);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8), accent);
    tip.position.set(0, 92, 40);
    this.group.add(tip);
    for (const x of [-26, 26]) {
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(10, 14, 30, 16), pearl);
      eng.rotation.x = Math.PI / 2;
      eng.position.set(x, -14, -120);
      this.group.add(eng);
      const glow = new THREE.Mesh(new THREE.CircleGeometry(10, 16), teal);
      glow.position.set(x, -14, -135.5);
      glow.rotation.y = Math.PI;
      this.group.add(glow);
    }

    for (let z = -110; z <= 130; z += 30) this.colliders.push({ c: new THREE.Vector3(0, 0, z), r: 40 });
    this.colliders.push({ c: new THREE.Vector3(0, 0, 150), r: 22 });

    // keep a fixed angular offset ahead of the home planet on its orbit
    this.angleOffset = (home.R * 4 + 1400) / home.orbit.radius;
  }

  centerAt(time: number, out: THREE.Vector3) {
    const o = this.home.orbit;
    const a = o.angle0 + o.angVel * time + this.angleOffset;
    return out.set(Math.cos(a) * o.radius, 0, Math.sin(a) * o.radius);
  }

  update(time: number, dt: number) {
    this.centerAt(time, this.group.position);
    const o = this.home.orbit;
    const a = o.angle0 + o.angVel * time + this.angleOffset;
    // face along the orbit, tilted slightly, so the port faces "forward"
    this.group.rotation.set(0, -a, 0);
    this.ring.rotation.z += dt * 0.05;
    this.beacons.forEach((b, i) => (b.material.opacity = 0.4 + 0.6 * Math.max(0, Math.sin(time * 4 - Math.floor(i / 2) * 0.6))));
    this.group.updateMatrixWorld(true);
  }

  frameVelocity(time: number, worldPos: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const o = this.home.orbit;
    const a = o.angle0 + o.angVel * time + this.angleOffset;
    out.set(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(o.radius * o.angVel);
    // rotation about Y at angVel (negative because rotation.y = -a)
    const r = worldPos.clone().sub(this.group.position);
    const w = new THREE.Vector3(0, -o.angVel, 0);
    return out.add(w.cross(r));
  }
}
