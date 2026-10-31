import * as THREE from 'three';
import { toon, addOutline, glowTexture, rbox } from '../core/gfx';

export interface ShipModel {
  root: THREE.Group;
  /** Visual-only child that banks and wobbles. */
  hull: THREE.Group;
  legs: THREE.Group[];
  flames: THREE.Sprite[];
  beacon: THREE.Mesh;
  /** Height of the ship origin above the ground when landed. */
  legHeight: number;
}

/** A chunky, friendly ship: pearl-white hull, bubble canopy, two engine pods. Forward = -Z. */
export function buildShip(): ShipModel {
  const root = new THREE.Group();
  const hull = new THREE.Group();
  root.add(hull);
  const white = toon('#f7f8fc');
  const orange = toon('#ff9f5a');
  const teal = toon('#5fd0cf');
  const dark = toon('#3b3f6b');

  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), white);
  body.scale.set(6, 4.2, 15);
  body.position.y = 1.2;
  addOutline(body, 0.25);
  hull.add(body);
  // belly stripe + nose cap
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 8, 48), orange);
  stripe.scale.set(6.05, 4.25, 1);
  stripe.position.set(0, 1.2, 1.8);
  hull.add(stripe);
  const stripe2 = stripe.clone();
  stripe2.position.z = 3.6;
  stripe2.scale.set(5.9, 4.1, 1);
  stripe2.material = teal;
  hull.add(stripe2);

  // bubble canopy
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 20),
    new THREE.MeshToonMaterial({ color: '#8fe0ff', emissive: '#3a9fd0', emissiveIntensity: 0.35, transparent: true, opacity: 0.85, gradientMap: white.gradientMap }),
  );
  canopy.scale.set(3.6, 2.4, 4.6);
  canopy.position.set(0, 3.0, -9.0);
  hull.add(canopy);
  const shine = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7 }));
  shine.scale.set(0.9, 0.35, 1.4);
  shine.position.set(-1.4, 4.6, -10);
  shine.rotation.z = 0.4;
  hull.add(shine);

  // portholes
  for (const [x, z] of [[-5.75, -2.5], [-5.75, 2.6], [5.75, -2.5]] as const) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(0.8, 20), toon('#ffe9a8', { emissive: '#ffd47a', emissiveIntensity: 0.8 }));
    p.position.set(x, 2.0, z);
    p.rotation.y = x < 0 ? -Math.PI / 2 : Math.PI / 2;
    hull.add(p);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.12, 8, 20), orange);
    ring.position.copy(p.position);
    ring.rotation.copy(p.rotation);
    hull.add(ring);
  }
  // airlock door (right side)
  const door = new THREE.Mesh(rbox(0.3, 2.8, 2.0, 0.3), orange);
  door.position.set(5.75, 1.0, 2.5);
  door.rotation.z = -0.15;
  hull.add(door);

  // wings + engine pods
  const flames: THREE.Sprite[] = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(rbox(5, 0.5, 4, 0.25), white);
    wing.position.set(side * 7.5, 0.2, 5);
    wing.rotation.z = side * -0.12;
    addOutline(wing, 0.15);
    hull.add(wing);
    const pod = new THREE.Mesh(new THREE.CapsuleGeometry(1.5, 5, 8, 16), white);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(side * 10, 0.6, 6);
    addOutline(pod, 0.15);
    hull.add(pod);
    const band = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.18, 8, 24), orange);
    band.position.set(side * 10, 0.6, 4.5);
    hull.add(band);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 0.8, 20), dark);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(side * 10, 0.6, 10.2);
    hull.add(nozzle);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(1.0, 20), toon('#8ff6ff', { emissive: '#5fe6ff', emissiveIntensity: 1.2 }));
    glow.position.set(side * 10, 0.6, 10.62);
    hull.add(glow);
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#7ff0ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    flame.position.set(side * 10, 0.6, 12);
    flame.scale.set(3, 3, 1);
    hull.add(flame);
    flames.push(flame);
  }
  // tail fin + antenna with a blinking light
  const fin = new THREE.Mesh(rbox(0.6, 3.2, 3.8, 0.3), white);
  fin.position.set(0, 5.6, 9.2);
  fin.rotation.x = -0.35;
  addOutline(fin, 0.12);
  hull.add(fin);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2, 6), dark);
  ant.position.set(0, 6.0, -1);
  hull.add(ant);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 10), toon('#ff6f91', { emissive: '#ff3f6f', emissiveIntensity: 1 }));
  beacon.position.set(0, 7.1, -1);
  hull.add(beacon);

  // landing legs
  const legs: THREE.Group[] = [];
  for (const [x, z] of [[-4, -7], [4, -7], [-4.5, 7], [4.5, 7]] as const) {
    const leg = new THREE.Group();
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 2.2, 8), dark);
    strut.position.y = -1.1;
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), orange);
    foot.position.y = -2.2;
    leg.add(strut, foot);
    leg.position.set(x, -1.4, z);
    hull.add(leg);
    legs.push(leg);
  }

  return { root, hull, legs, flames, beacon, legHeight: 3.6 };
}
