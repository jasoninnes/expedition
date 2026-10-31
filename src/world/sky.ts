import * as THREE from 'three';
import { glowTexture } from '../core/gfx';
import { Rng } from '../core/rng';

/** Camera-centred sky: a gradient dome (fades out in space), stars, and the sun. */
export class Sky {
  readonly dome: THREE.Mesh;
  readonly stars: THREE.Points;
  readonly sun: THREE.Group;
  private domeMat: THREE.ShaderMaterial;
  private starMat: THREE.PointsMaterial;

  constructor(scene: THREE.Scene, rng: Rng) {
    this.domeMat = new THREE.ShaderMaterial({
      uniforms: {
        uUp: { value: new THREE.Vector3(0, 1, 0) },
        uSun: { value: new THREE.Vector3(1, 0, 0) },
        uDay: { value: new THREE.Color('#7fcbff') },
        uHorizon: { value: new THREE.Color('#dff4ff') },
        uSunset: { value: new THREE.Color('#ffb08a') },
        uNight: { value: new THREE.Color('#1b2150') },
        uDensity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uUp, uSun, uDay, uHorizon, uSunset, uNight;
        uniform float uDensity;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float el = dot(d, uUp);
          float sunEl = dot(uSun, uUp);
          float dayK = smoothstep(-0.25, 0.25, sunEl);
          float horizonK = pow(1.0 - clamp(el, 0.0, 1.0), 3.0);
          vec3 day = mix(uDay, uHorizon, horizonK);
          // sunset glow towards the sun near the horizon
          float toSun = max(dot(d, uSun), 0.0);
          float sunsetK = (1.0 - abs(sunEl) * 3.0);
          sunsetK = clamp(sunsetK, 0.0, 1.0) * horizonK;
          day = mix(day, uSunset, sunsetK * (0.4 + 0.6 * toSun));
          vec3 night = mix(uNight * 1.3, uNight * 2.2 + vec3(0.03), horizonK * 0.8);
          vec3 col = mix(night, day, dayK);
          col += vec3(1.0, 0.95, 0.8) * pow(toSun, 64.0) * 0.6 * dayK;
          // below horizon: blend to horizon colour so terrain gaps don't show space
          float below = smoothstep(0.0, -0.15, el);
          col = mix(col, mix(uNight, uHorizon, dayK) * 0.9, below);
          // at night the dome thins out so the stars twinkle through
          float a = uDensity * mix(mix(0.55, 1.0, dayK), 1.0, below);
          gl_FragColor = vec4(col, a);
        }`,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      // stays in the opaque queue (drawn first) but still alpha-blends over the stars
      transparent: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), this.domeMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -100;

    // stars
    const n = 4000;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const [x, y, z] = rng.dir();
      pos.set([x * 900, y * 900, z * 900], i * 3);
      c.setHSL(rng.pick([0.08, 0.6, 0.75, 0.95, 0.12]), 0.6, rng.range(0.7, 1));
      col.set([c.r, c.g, c.b], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.starMat = new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: false, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false });
    this.stars = new THREE.Points(sg, this.starMat);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -101;

    // sun
    this.sun = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(1400, 48, 24), new THREE.MeshBasicMaterial({ color: '#fff4c8', fog: false }));
    this.sun.add(core);
    const glowMat = new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffd27a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const glow = new THREE.Sprite(glowMat);
    glow.scale.setScalar(9000);
    this.sun.add(glow);
    const glow2 = new THREE.Sprite(glowMat.clone());
    (glow2.material as THREE.SpriteMaterial).color.set('#ff9a5a');
    glow2.scale.setScalar(20000);
    (glow2.material as THREE.SpriteMaterial).opacity = 0.35;
    this.sun.add(glow2);

    scene.add(this.stars, this.dome, this.sun);
  }

  /**
   * @param camPos world camera position
   * @param up local "up" at the camera (radial from planet centre)
   * @param density 0 in space → 1 on a planet's surface
   */
  update(camPos: THREE.Vector3, up: THREE.Vector3, density: number, colors?: { day: string; horizon: string; sunset: string; night: string }) {
    this.dome.position.copy(camPos);
    this.stars.position.copy(camPos);
    const u = this.domeMat.uniforms;
    u.uUp.value.copy(up);
    u.uSun.value.copy(camPos).negate().normalize();
    u.uDensity.value = density;
    if (colors) {
      u.uDay.value.set(colors.day);
      u.uHorizon.value.set(colors.horizon);
      u.uSunset.value.set(colors.sunset);
      u.uNight.value.set(colors.night);
    }
    const sunEl = u.uSun.value.dot(up);
    const dayK = THREE.MathUtils.smoothstep(sunEl, -0.25, 0.25);
    this.starMat.color.setScalar(1 - density * (0.1 + 0.9 * dayK));
    this.dome.visible = density > 0.001;
  }

  /** Sky colour at the horizon (for fog), given current uniforms. */
  horizonColor(out: THREE.Color): THREE.Color {
    const u = this.domeMat.uniforms;
    const sunEl = u.uSun.value.dot(u.uUp.value);
    const dayK = THREE.MathUtils.smoothstep(sunEl, -0.25, 0.25);
    const sunsetK = THREE.MathUtils.clamp(1 - Math.abs(sunEl) * 3, 0, 1);
    out.copy(u.uNight.value).multiplyScalar(1.4).lerp(u.uHorizon.value, dayK);
    out.lerp(u.uSunset.value, sunsetK * 0.35 * dayK);
    return out;
  }
}
