import * as THREE from 'three';
import { toon, addOutline } from '../core/gfx';
import { Rng, cuteName } from '../core/rng';
import type { Planet } from './planet';

const LOGDEPTH_V = /* glsl */ `#include <common>
#include <logdepthbuf_pars_vertex>`;

/** Rare, planet-scale surprises: rings, a little moon, polar aurora. Not every seed gets them. */
export class PlanetFeatures {
  rings: THREE.Mesh | null = null;
  moon: THREE.Mesh | null = null;
  moonName = '';
  aurora: THREE.Mesh | null = null;
  private auroraMat: THREE.ShaderMaterial | null = null;
  private moonDist = 0;
  private moonRate = 0;
  private moonTilt = new THREE.Quaternion();

  constructor(readonly planet: Planet, rng: Rng, want: { rings: boolean; moon: boolean; aurora: boolean }) {
    const R = planet.R;
    if (want.rings) {
      const inner = R * 1.55, outer = R * 2.5;
      const geo = new THREE.RingGeometry(inner, outer, 160, 1);
      geo.rotateX(-Math.PI / 2);
      const c1 = new THREE.Color(rng.pick([planet.type.colors.low, planet.type.atmosphere, '#ffd6e8', '#fff1c4', '#c8f0ff']));
      const c2 = new THREE.Color(rng.pick(['#ffffff', planet.type.colors.sand, planet.type.colors.high]));
      const mat = new THREE.ShaderMaterial({
        uniforms: { uInner: { value: inner }, uOuter: { value: outer }, uC1: { value: c1 }, uC2: { value: c2 }, uSeed: { value: rng.range(0, 100) } },
        vertexShader: `${LOGDEPTH_V}
          varying vec3 vP;
          void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <logdepthbuf_pars_fragment>
          uniform float uInner, uOuter, uSeed; uniform vec3 uC1, uC2; varying vec3 vP;
          void main() {
            #include <logdepthbuf_fragment>
            float t = (length(vP.xz) - uInner) / (uOuter - uInner);
            float bands = 0.5 + 0.5 * sin(t * 38.0 + uSeed) * sin(t * 11.0 + uSeed * 0.3);
            float gap = smoothstep(0.55, 0.57, t) * (1.0 - smoothstep(0.62, 0.64, t));
            float edge = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.92, 1.0, t));
            float a = edge * (0.35 + 0.45 * bands) * (1.0 - gap * 0.85);
            gl_FragColor = vec4(mix(uC1, uC2, bands), a);
          }`,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.rings = new THREE.Mesh(geo, mat);
      this.rings.renderOrder = 4;
      planet.group.add(this.rings);
    }

    if (want.moon) {
      const r = R * rng.range(0.1, 0.15);
      const moon = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 3), toon(rng.pick(['#d8d0e8', '#e8dcc8', '#c8d8e8', '#f0d0d8'])));
      addOutline(moon, r * 0.03);
      for (let i = 0; i < 7; i++) {
        const cr = new THREE.Mesh(new THREE.CircleGeometry(r * rng.range(0.12, 0.25), 14), toon('#b8b0c8'));
        const d = new THREE.Vector3(...rng.dir());
        cr.position.copy(d).multiplyScalar(r * 0.99);
        cr.lookAt(d.multiplyScalar(r * 2));
        moon.add(cr);
      }
      this.moon = moon;
      this.moonName = cuteName(rng) + ' (moon)';
      this.moonDist = R * rng.range(2.3, 2.8);
      // the moon drifts across the sky over a few minutes
      this.moonRate = -planet.spinRate * rng.range(0.4, 0.7);
      this.moonTilt.setFromAxisAngle(new THREE.Vector3(1, 0, 0), rng.range(-0.35, 0.35));
      planet.group.add(moon);
    }

    if (want.aurora) {
      // a glowing curtain circling the north pole, visible at night
      const segs = 160;
      const lat = 0.42;
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      // one curtain around each pole, so whichever pole is in polar night shows it
      for (const pole of [1, -1]) {
        const base = pos.length / 3;
        for (let i = 0; i <= segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          const wob = 0.06 * Math.sin(a * 3 + pole) + 0.03 * Math.sin(a * 7 + 1);
          const d = new THREE.Vector3(Math.sin(lat + wob) * Math.cos(a), pole * Math.cos(lat + wob), Math.sin(lat + wob) * Math.sin(a));
          const lo = d.clone().multiplyScalar(R + 45);
          const hi = d.clone().multiplyScalar(R + 160);
          pos.push(lo.x, lo.y, lo.z, hi.x, hi.y, hi.z);
          uv.push(i / segs, 0, i / segs, 1);
          if (i < segs) { const b = base + i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      this.auroraMat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uSun: { value: new THREE.Vector3(1, 0, 0) } },
        vertexShader: `${LOGDEPTH_V}
          uniform vec3 uSun;
          varying vec2 vUv;
          varying float vNight;
          void main() { vUv = uv; vNight = smoothstep(0.05, -0.25, dot(normalize(position), uSun)); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <logdepthbuf_pars_fragment>
          uniform float uTime; varying vec2 vUv; varying float vNight;
          void main() {
            #include <logdepthbuf_fragment>
            float u = vUv.x * 60.0;
            float rays = 0.5 + 0.5 * sin(u + uTime * 0.7) * sin(u * 0.37 - uTime * 0.4);
            float v = vUv.y;
            float fade = smoothstep(0.0, 0.15, v) * (1.0 - smoothstep(0.4, 1.0, v));
            vec3 col = mix(vec3(0.35, 1.0, 0.7), vec3(1.0, 0.45, 0.9), v);
            gl_FragColor = vec4(col * (0.4 + rays), fade * (0.25 + 0.75 * rays) * vNight * 0.85);
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      this.aurora = new THREE.Mesh(geo, this.auroraMat);
      this.aurora.renderOrder = 5;
      this.aurora.frustumCulled = false;
      planet.group.add(this.aurora);
    }
  }

  update(time: number) {
    if (this.moon) {
      const a = this.moonRate * time;
      this.moon.position.set(Math.cos(a) * this.moonDist, 0, Math.sin(a) * this.moonDist).applyQuaternion(this.moonTilt);
      this.moon.rotation.y = a * 0.5;
    }
    if (this.auroraMat) {
      this.auroraMat.uniforms.uTime.value = time;
      const sun = this.planet.group.position.clone().negate().normalize().applyQuaternion(this.planet.group.quaternion.clone().invert());
      this.auroraMat.uniforms.uSun.value.copy(sun);
    }
  }
}
