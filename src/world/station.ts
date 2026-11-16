import * as THREE from 'three';
import { toon, addOutline, glowTexture } from '../core/gfx';
import { airlockHatch, AIRLOCK, AIRLOCK_SIDE, HATCH_DEPTH } from '../ship/shipModel';
import type { Planet } from './planet';

/** The face of the docking port (station-local z), and where the gangway's hatch reaches when it's out. */
const PORT_FACE = 152;
const GANGWAY_TIP = 160;

/** Home base: a sleek white station that orbits near the home planet. */
export class Station {
  readonly group = new THREE.Group();
  readonly name = 'Home Station';
  readonly ring: THREE.Group;
  /** Ship docking transform, station-local: the ship lies side-on to the port, its airlock side against the gangway. */
  readonly dockQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), AIRLOCK_SIDE * Math.PI / 2);
  readonly dockPos = new THREE.Vector3(0, 0, GANGWAY_TIP).sub(AIRLOCK.at.clone().addScaledVector(AIRLOCK.normal, HATCH_DEPTH).applyQuaternion(this.dockQuat));
  // the telescoping gangway: 0 tucked into the port, 1 reaching out to the ship
  private gangTube!: THREE.Mesh;
  private gangHatch!: THREE.Group;
  private gangT = 0;
  private gangWant = 0;
  readonly colliders: { c: THREE.Vector3; r: number }[] = [];
  private beacons: THREE.Sprite[] = [];
  private portGlows: THREE.Sprite[] = [];
  private flares: THREE.Sprite[] = [];
  private plumes: THREE.Mesh[] = [];
  /** The warp: how charged the engines are (0..1), how stretched out the station is, and how far it's gone along its way (metres). */
  warpCharge = 0;
  warpStretch = 1;
  warpOffset = 0;
  /** Turned this far off its usual heading, to leave without going through the home planet. */
  warpTurn = 0;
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

    // docking port at +Z, on a neck out of the body
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(10, 12, 26, 24), white);
    neck.rotation.x = Math.PI / 2;
    neck.position.z = 129;
    addOutline(neck, 0.4);
    this.group.add(neck);
    const port = new THREE.Mesh(new THREE.TorusGeometry(12.6, 2.1, 10, 32), teal);
    port.position.z = PORT_FACE;
    this.group.add(port);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(8.4, 11.2, 12, 24), pearl);
    pad.rotation.x = Math.PI / 2;
    pad.position.z = PORT_FACE - 6.8; // (just behind the face)
    this.group.add(pad);
    // its face is a pearl circle, with four alignment lights pointing in at the middle…
    const face = new THREE.Mesh(new THREE.CylinderGeometry(10.9, 10.9, 0.6, 48).rotateX(Math.PI / 2), pearl);
    face.position.z = PORT_FACE - 0.4;
    this.group.add(face);
    const arrow = new THREE.ShapeGeometry(new THREE.Shape().moveTo(0, 3.85).lineTo(1.9, 8.1).quadraticCurveTo(2.25, 9, 1.35, 9).lineTo(-1.35, 9).quadraticCurveTo(-2.25, 9, -1.9, 8.1).closePath(), 8);
    const arrowMat = new THREE.MeshBasicMaterial({ color: '#2fc4d6' });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const light = new THREE.Mesh(arrow, arrowMat);
      light.position.z = PORT_FACE;
      light.rotation.z = a;
      // (a soft tint rather than added light, which would only wash out against the pearl)
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#6fe0e6', transparent: true, depthWrite: false }));
      s.scale.setScalar(9);
      s.position.set(-Math.sin(a) * 6.65, Math.cos(a) * 6.65, PORT_FACE + 0.5);
      this.group.add(light, s);
      this.portGlows.push(s);
    }
    const port2 = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.25, 8, 40), accent);
    port2.position.z = PORT_FACE;
    this.group.add(port2);
    // …where a slim gangway telescopes out, ending in a ship-sized hatch to meet the ship's own
    this.gangTube = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1, 20).rotateX(Math.PI / 2).translate(0, 0, 0.5), pearl);
    this.gangTube.position.z = PORT_FACE;
    this.gangHatch = airlockHatch();
    this.group.add(this.gangTube, this.gangHatch);
    this.placeGangway();
    // guide lights leading to the port
    for (let i = 0; i < 8; i++) {
      for (const side of [-1, 1]) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#7ff6ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        s.scale.setScalar(8);
        s.position.set(side * 15, 0, 170 + i * 25);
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
      // the big engines, for warping: a flare at the nozzle and a long plume behind it
      const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#9ff6ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      flare.position.set(x, -14, -142);
      flare.visible = false;
      // (a cone, widest at the nozzle, that fades to nothing at its tip)
      const plumeGeo = new THREE.ConeGeometry(10, 1, 20, 1, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2);
      const pos = plumeGeo.attributes.position;
      plumeGeo.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: pos.count * 3 }, (_, i) => (pos.getZ(Math.floor(i / 3)) > -0.5 ? 1 : 0)), 3));
      const plume = new THREE.Mesh(plumeGeo, new THREE.MeshBasicMaterial({ color: '#9ff0ff', vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
      plume.position.set(x, -14, -136);
      plume.visible = false;
      this.group.add(flare, plume);
      this.flares.push(flare);
      this.plumes.push(plume);
    }

    for (let z = -110; z <= 130; z += 30) this.colliders.push({ c: new THREE.Vector3(0, 0, z), r: 40 });
    this.colliders.push({ c: new THREE.Vector3(0, 0, 150), r: 16 });

    // keep a fixed angular offset ahead of the home planet on its orbit
    this.angleOffset = (home.R * 4 + 1400) / home.orbit.radius;
  }

  /** Send the gangway out to a docking ship, or tuck it away (`now`: without the slow slide). */
  extendGangway(out: boolean, now = false) {
    this.gangWant = out ? 1 : 0;
    if (now) this.gangT = this.gangWant;
  }

  private placeGangway() {
    const reach = (GANGWAY_TIP - HATCH_DEPTH - PORT_FACE) * this.gangT;
    this.gangTube.scale.z = Math.max(0.01, reach);
    this.gangHatch.position.z = PORT_FACE + reach;
    // (tucked away, the hatch sits in the middle of the port's face, with no tube showing)
    this.gangTube.visible = this.gangT > 0.02;
  }

  private updateFlares(time: number) {
    const c = this.warpCharge;
    const on = c > 0.005;
    const flicker = 1 + Math.sin(time * 37) * 0.06 + Math.sin(time * 61) * 0.05;
    for (const f of this.flares) {
      f.visible = on;
      if (on) f.scale.setScalar((26 + c * c * 190) * flicker);
    }
    for (const p of this.plumes) {
      p.visible = on;
      if (!on) continue;
      p.scale.z = (30 + c * c * 300) * flicker;
      (p.material as THREE.MeshBasicMaterial).opacity = 0.2 + c * 0.5;
    }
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
    // the docking port faces the home planet, so that's what's ahead of you as you leave
    const h = this.home.group.position;
    this.group.rotation.set(0, Math.atan2(h.x - this.group.position.x, h.z - this.group.position.z) + this.warpTurn, 0);
    this.group.position.addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(this.group.quaternion), this.warpOffset);
    this.group.scale.z = this.warpStretch;
    this.updateFlares(time);
    this.ring.rotation.z += dt * 0.05;
    this.gangT += (this.gangWant - this.gangT) * Math.min(1, dt * 1.5);
    this.placeGangway();
    this.beacons.forEach((b, i) => (b.material.opacity = 0.4 + 0.6 * Math.max(0, Math.sin(time * 4 - Math.floor(i / 2) * 0.6))));
    for (const g of this.portGlows) g.material.opacity = 0.35 + 0.25 * Math.sin(time * 2);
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
