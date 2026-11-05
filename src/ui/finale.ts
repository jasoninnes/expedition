import * as THREE from 'three';
import { Rng } from '../core/rng';
import { glowTexture } from '../core/gfx';
import { Planet } from '../world/planet';
import { PlanetFeatures } from '../world/features';
import { PLANET_TYPES } from '../world/planetTypes';
import { buildShip } from '../ship/shipModel';

/**
 * The picture for the last postcard of the expedition: your ship from behind and below, engines blazing, heading for a ringed
 * garden world. It's built and drawn just this once, in a scene (and renderer) of its own.
 */
export async function renderFinale(): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 960;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#120d2e');

  // stars, and a soft purple haze across them
  const n = 1800;
  const pos = new Float32Array(n * 3);
  const rng = new Rng('finale');
  for (let i = 0; i < n; i++) {
    const [x, y, z] = rng.dir();
    pos.set([x * 6000, y * 6000, z * 6000], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: '#ffffff', size: 2.2, sizeAttenuation: false })));
  const haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#8a5fd8', transparent: true, opacity: 0.35, depthWrite: false }));
  haze.position.set(-2500, 1400, 4500);
  haze.scale.setScalar(5000);
  scene.add(haze);

  scene.add(new THREE.AmbientLight('#c8c4ff', 0.9));
  const sun = new THREE.DirectionalLight('#fff4dc', 2.6);
  sun.position.set(-0.5, 0.8, -0.3);
  scene.add(sun);

  // the garden world, with rings and a moon
  await new Promise((r) => setTimeout(r, 0));
  const planet = new Planet(0, 'Finale', PLANET_TYPES.verdant, { radius: 1, angle0: 0, angVel: 0 }, new Rng('finale-world'));
  planet.build();
  planet.features = new PlanetFeatures(planet, new Rng('finale-features'), { rings: true, moon: true, aurora: false });
  planet.group.position.set(1100, -650, 3600);
  planet.group.rotation.set(0.4, 0.3, 0.3);
  planet.features.update(40);
  scene.add(planet.group);

  // the ship, banking towards it
  const ship = buildShip();
  ship.root.rotation.set(0.12, Math.PI + 0.55, 0);
  ship.hull.rotation.z = -0.4;
  for (const leg of ship.legs) leg.visible = false;
  for (const f of ship.flames) {
    f.visible = true;
    f.scale.multiplyScalar(1.8);
    (f.material as THREE.SpriteMaterial).opacity = 1;
  }
  scene.add(ship.root);

  const camera = new THREE.PerspectiveCamera(40, canvas.width / canvas.height, 0.5, 20000);
  camera.position.set(-32, -9, -58);
  camera.lookAt(20, -10, 40);
  renderer.render(scene, camera);

  // copy it out, then let the renderer go
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  out.getContext('2d')!.drawImage(canvas, 0, 0);
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
