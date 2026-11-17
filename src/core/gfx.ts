import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

let gradient: THREE.DataTexture | null = null;
/** 3-band cel-shading ramp shared by every toon material. */
export function toonRamp(): THREE.DataTexture {
  if (gradient) return gradient;
  const data = new Uint8Array([90, 170, 235, 255]);
  gradient = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  gradient.minFilter = THREE.NearestFilter;
  gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  return gradient;
}

const matCache = new Map<string, THREE.MeshToonMaterial>();
export function toon(color: THREE.ColorRepresentation, opts: { emissive?: THREE.ColorRepresentation; emissiveIntensity?: number; vertexColors?: boolean; transparent?: boolean; opacity?: number; side?: THREE.Side } = {}): THREE.MeshToonMaterial {
  const key = JSON.stringify([color, opts]);
  const hit = matCache.get(key);
  if (hit) return hit;
  const m = new THREE.MeshToonMaterial({
    color,
    gradientMap: toonRamp(),
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    vertexColors: opts.vertexColors ?? false,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
  });
  matCache.set(key, m);
  return m;
}

const outlineMat = new THREE.MeshBasicMaterial({ color: 0x2a2140, side: THREE.BackSide });
/** Inverted-hull outline: adds a slightly inflated back-face copy of the mesh. */
export function addOutline(mesh: THREE.Mesh, thickness = 0.06): THREE.Mesh {
  const o = new THREE.Mesh(mesh.geometry, outlineMat);
  const s = mesh.geometry.boundingSphere ?? (mesh.geometry.computeBoundingSphere(), mesh.geometry.boundingSphere!);
  const sc = (Math.abs(mesh.scale.x) + Math.abs(mesh.scale.y) + Math.abs(mesh.scale.z)) / 3;
  const k = 1 + thickness / Math.max(0.05, s.radius * sc);
  o.scale.setScalar(k);
  o.position.copy(s.center).multiplyScalar(1 - k);
  mesh.add(o);
  return o;
}

export function rbox(w: number, h: number, d: number, r = 0.15, seg = 3): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
}

/** Bake a solid colour into a geometry (for merging multi-coloured props into one mesh). */
export function colored(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4): THREE.BufferGeometry {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (m) g.applyMatrix4(m);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
  return g;
}

export function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(geos, false)!;
  g.computeBoundingSphere();
  return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
export function mat(x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  _q.setFromEuler(_e.set(rx, ry, rz));
  return _m.clone().compose(new THREE.Vector3(x, y, z), _q.clone(), new THREE.Vector3(sx, sy, sz));
}

/** Where a color sits in a radial gradient (0 to 1), then red, green, blue (0 to 255) and alpha (0 to 1). */
export type GradientStop = [at: number, r: number, g: number, b: number, a: number];

/**
 * A radial gradient as a texture, with its pixels calculated instead of drawn.
 * Safari turns the faint parts of a 2D canvas blocky when it's uploaded to WebGL, so soft glows can't come from one.
 * `inner` is the radius in pixels where the gradient starts. `shade` can scale each pixel's alpha.
 */
export function radialTexture(size: number, stops: GradientStop[], inner = 0, shade?: (x: number, y: number) => number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const mid = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = THREE.MathUtils.clamp((Math.hypot(x + 0.5 - mid, y + 0.5 - mid) - inner) / (mid - inner), 0, 1);
      let s = 0;
      while (s < stops.length - 2 && t > stops[s + 1][0]) s++;
      const a = stops[s], b = stops[s + 1];
      const k = b[0] > a[0] ? THREE.MathUtils.clamp((t - a[0]) / (b[0] - a[0]), 0, 1) : 0;
      const i = (y * size + x) * 4;
      data[i] = Math.round(a[1] + (b[1] - a[1]) * k);
      data[i + 1] = Math.round(a[2] + (b[2] - a[2]) * k);
      data[i + 2] = Math.round(a[3] + (b[3] - a[3]) * k);
      data[i + 3] = Math.round((a[4] + (b[4] - a[4]) * k) * (shade ? shade(x, y) : 1) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Soft round glow texture for sprites. */
let glowTex: THREE.Texture | null = null;
export function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  glowTex = radialTexture(128, [[0, 255, 255, 255, 1], [0.25, 255, 255, 255, 0.6], [1, 255, 255, 255, 0]]);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** Dark soft disc used as a cheap contact shadow under creatures. */
let shadowGeo: THREE.BufferGeometry | null = null;
let shadowMat: THREE.MeshBasicMaterial | null = null;
export function blobShadow(radius: number): THREE.Mesh {
  if (!shadowGeo) {
    shadowGeo = new THREE.CircleGeometry(1, 20);
    shadowGeo.rotateX(-Math.PI / 2);
    shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false, map: glowTexture() });
  }
  const m = new THREE.Mesh(shadowGeo, shadowMat!);
  m.scale.setScalar(radius);
  m.renderOrder = 1;
  return m;
}

/** A little pink heart, for pets and critters that have just been petted. */
let heartTex: THREE.Texture | null = null;
export function heartTexture() {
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
