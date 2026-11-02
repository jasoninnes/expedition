import * as THREE from 'three';
import { glowTexture } from '../core/gfx';
import { Rng } from '../core/rng';
import { STAR, BINARY, binarySunAt } from './stars';

/** Camera-centred sky: a gradient dome (fades out in space), stars, and the sun. */
export class Sky {
  readonly dome: THREE.Mesh;
  readonly stars: THREE.Points;
  readonly sun: THREE.Group;
  private domeMat: THREE.ShaderMaterial;
  private starMat: THREE.PointsMaterial;
  /** The nebula a system might sit inside: it follows the camera, like the stars. */
  private nebula: THREE.Group | null = null;
  private binarySuns: THREE.Group[] = [];
  private accretion: THREE.Object3D | null = null;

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
        uBand: { value: STAR.sunsetBand },
        uTint: { value: new THREE.Color(STAR.skyTint) },
        uGlare: { value: new THREE.Color(STAR.glare) },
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
        uniform float uDensity, uBand;
        uniform vec3 uTint, uGlare;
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
          float sunsetK = (1.0 - abs(sunEl) * uBand);
          sunsetK = clamp(sunsetK, 0.0, 1.0) * horizonK;
          day = mix(day, uSunset, sunsetK * (0.4 + 0.6 * toSun));
          vec3 night = mix(uNight * 1.3, uNight * 2.2 + vec3(0.03), horizonK * 0.8);
          vec3 col = mix(night, day, dayK);
          col *= uTint;
          col += uGlare * pow(toSun, 64.0) * 0.6 * dayK;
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

    // the star (or stars) at the heart of the system
    this.sun = new THREE.Group();
    const glowSprite = (color: string, size: number, opacity = 1) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      s.scale.setScalar(size);
      return s;
    };
    const star = (radius: number, core: string, glow: string, glowSize: number, halo: string, haloSize: number, to: THREE.Object3D = this.sun, power = 1) => {
      to.add(new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), new THREE.MeshBasicMaterial({ color: core, fog: false })), glowSprite(glow, glowSize, power), glowSprite(halo, haloSize, 0.35 * power));
    };
    if (STAR.id === 'binary') {
      BINARY.forEach((b, i) => {
        const g = new THREE.Group();
        // (their glows overlap and add up, so each is gentler than a lone sun's)
        if (i === 0) star(b.size, '#fff4c8', '#ffd27a', 5000, '#ff9a5a', 13000, g, 0.5);
        else star(b.size, '#a8d4ff', '#6fb0ff', 3800, '#6a8aff', 10000, g, 0.45);
        this.sun.add(g);
        this.binarySuns.push(g);
      });
    } else if (STAR.id === 'redDwarf') {
      star(STAR.radius, '#ff8a58', '#ff5a3a', 12000, '#ff2a4a', 28000);
    } else if (STAR.id === 'blackHole') {
      this.buildBlackHole(glowSprite);
    } else star(STAR.radius, '#fff4c8', '#ffd27a', 9000, '#ff9a5a', 20000);
    if (STAR.id === 'nebula') this.buildNebula(rng);

    scene.add(this.stars, this.dome, this.sun);
    if (this.nebula) scene.add(this.nebula);
  }

  /** A soft disc of pinks, blues and golds round a black heart, always ringed with light. */
  private buildBlackHole(glowSprite: (color: string, size: number, opacity?: number) => THREE.Sprite) {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(256, 256, 60, 256, 256, 256);
    grd.addColorStop(0, 'rgba(255,240,210,0)');
    grd.addColorStop(0.1, 'rgba(255,236,190,1)');
    grd.addColorStop(0.32, 'rgba(255,150,120,0.85)');
    grd.addColorStop(0.62, 'rgba(190,110,255,0.45)');
    grd.addColorStop(1, 'rgba(90,90,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 512);
    // swirls, so you can see it turn
    g.globalCompositeOperation = 'destination-out';
    g.translate(256, 256);
    for (let i = 0; i < 26; i++) {
      g.rotate(0.9);
      g.beginPath();
      g.ellipse(70 + i * 7, 0, 60, 3 + (i % 3), 1.3, 0, Math.PI * 2);
      g.fillStyle = 'rgba(0,0,0,0.13)';
      g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(4300, 64), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    const tilt = new THREE.Group();
    tilt.rotation.set(-Math.PI / 2 + 0.28, 0, 0.12);
    tilt.add(disc);
    this.accretion = disc;
    const hole = new THREE.Mesh(new THREE.SphereGeometry(STAR.radius, 48, 24), new THREE.MeshBasicMaterial({ color: '#05030c', fog: false }));
    // a bright ring that always faces you, as the light bends round the hole
    const rc = document.createElement('canvas');
    rc.width = rc.height = 256;
    const rg = rc.getContext('2d')!;
    const ring = rg.createRadialGradient(128, 128, 60, 128, 128, 128);
    ring.addColorStop(0, 'rgba(255,240,220,0)');
    ring.addColorStop(0.24, 'rgba(255,240,220,0)');
    ring.addColorStop(0.29, 'rgba(255,245,230,1)');
    ring.addColorStop(0.44, 'rgba(255,170,190,0.4)');
    ring.addColorStop(1, 'rgba(190,120,255,0)');
    rg.fillStyle = ring;
    rg.fillRect(0, 0, 256, 256);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(rc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    halo.scale.setScalar(3600);
    this.sun.add(tilt, hole, halo, glowSprite('#b48aff', 15000, 0.3));
  }

  /** Great soft clouds, far behind everything, drawn in with the stars so that a daytime sky hides them. */
  private buildNebula(rng: Rng) {
    this.nebula = new THREE.Group();
    const colors = ['#ff6fc8', '#a86fff', '#5f8fff', '#ff8fa8', '#6fe0ff'];
    for (let i = 0; i < 46; i++) {
      const [x, y, z] = rng.dir();
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: rng.pick(colors), opacity: rng.range(0.16, 0.36), transparent: false, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      s.position.set(x * 880, y * 500, z * 880);
      s.scale.setScalar(rng.range(420, 1050));
      s.frustumCulled = false;
      s.renderOrder = -102;
      this.nebula.add(s);
    }
  }

  /** The star's own movement. */
  updateStar(time: number, dt: number) {
    this.binarySuns.forEach((g, i) => binarySunAt(i as 0 | 1, time, g.position));
    if (this.accretion) this.accretion.rotation.z += dt * 0.06;
  }

  /**
   * @param camPos world camera position
   * @param up local "up" at the camera (radial from planet centre)
   * @param density 0 in space → 1 on a planet's surface
   */
  update(camPos: THREE.Vector3, up: THREE.Vector3, density: number, colors?: { day: string; horizon: string; sunset: string; night: string }) {
    this.dome.position.copy(camPos);
    this.stars.position.copy(camPos);
    this.nebula?.position.copy(camPos);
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
    const sunsetK = THREE.MathUtils.clamp(1 - Math.abs(sunEl) * u.uBand.value, 0, 1);
    out.copy(u.uNight.value).multiplyScalar(1.4).lerp(u.uHorizon.value, dayK);
    out.lerp(u.uSunset.value, sunsetK * 0.35 * dayK);
    return out.multiply(u.uTint.value);
  }
}
