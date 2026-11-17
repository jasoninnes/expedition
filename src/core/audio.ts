/** Fully synthesized audio: sound effects, engine/jetpack loops and gentle generative music. */
export class Audio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private musicBus!: GainNode;
  private delay!: DelayNode;
  private noiseBuf!: AudioBuffer;
  private engineGain!: GainNode;
  private engineOsc!: OscillatorNode;
  private engineFilter!: BiquadFilterNode;
  private jetGain!: GainNode;
  private jetFilter!: BiquadFilterNode;
  musicOn = true;
  private nextNote = 0;
  private chordIdx = 0;
  private nextChord = 0;
  private scale = [0, 2, 4, 7, 9];
  private root = 57; // A3

  start() {
    // (a context made without a click starts suspended; the next click or key press wakes it)
    if (this.ctx) { if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {}); return; }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.22;
    // simple feedback delay "reverb" for the music
    this.delay = ctx.createDelay(1.5);
    this.delay.delayTime.value = 0.45;
    const fb = ctx.createGain();
    fb.gain.value = 0.45;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    this.musicBus.connect(this.master);
    this.musicBus.connect(this.delay);
    this.delay.connect(lp);
    lp.connect(fb);
    fb.connect(this.delay);
    lp.connect(this.master);

    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // engine: a deep rocket rumble — brown noise through a low lowpass, a sub-bass sine, and a slow throb
    const blen = ctx.sampleRate * 4;
    const brown = ctx.createBuffer(1, blen, ctx.sampleRate);
    const bd = brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < blen; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      bd[i] = last * 3.5;
    }
    const rumble = ctx.createBufferSource();
    rumble.buffer = brown;
    rumble.loop = true;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 120;
    this.engineFilter.Q.value = 0.5;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sine';
    this.engineOsc.frequency.value = 38;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.35;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    // gentle throb (thrum) on the whole engine
    const throb = ctx.createGain();
    throb.gain.value = 0.85;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.5;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.15;
    lfo.connect(lfoDepth).connect(throb.gain);
    rumble.connect(this.engineFilter);
    this.engineOsc.connect(subGain).connect(this.engineFilter);
    this.engineFilter.connect(throb).connect(this.engineGain).connect(this.sfx);
    rumble.start();
    this.engineOsc.start();
    lfo.start();

    // jetpack loop
    const jn = this.noiseSource(true);
    this.jetFilter = ctx.createBiquadFilter();
    this.jetFilter.type = 'bandpass';
    this.jetFilter.frequency.value = 700;
    this.jetFilter.Q.value = 0.8;
    this.jetGain = ctx.createGain();
    this.jetGain.gain.value = 0;
    jn.connect(this.jetFilter).connect(this.jetGain).connect(this.sfx);
    jn.start();
  }

  private noiseSource(loop = false): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = loop;
    return s;
  }

  private env(g: GainNode, t: number, a: number, peak: number, r: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + r);
  }

  private tone(freq: number, type: OscillatorType, t: number, a: number, r: number, vol: number, dest?: AudioNode, slideTo?: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + a + r);
    const g = ctx.createGain();
    this.env(g, t, a, vol, r);
    o.connect(g).connect(dest ?? this.sfx);
    o.start(t);
    o.stop(t + a + r + 0.05);
  }

  private noiseBurst(t: number, dur: number, vol: number, freq: number, q = 1, type: BiquadFilterType = 'bandpass') {
    const ctx = this.ctx!;
    const s = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    this.env(g, t, 0.005, vol, dur);
    s.connect(f).connect(g).connect(this.sfx);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  shutter() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseBurst(t, 0.05, 0.5, 3000, 2);
    this.noiseBurst(t + 0.09, 0.08, 0.35, 1800, 2);
    this.tone(2400, 'square', t, 0.002, 0.03, 0.05);
  }

  chime(n = 3, vol = 0.18) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const notes = [72, 76, 79, 84, 88];
    for (let i = 0; i < n; i++) this.tone(mtof(notes[i % notes.length]), 'triangle', t + i * 0.07, 0.01, 0.5, vol);
  }

  /** A sky whale's song: slow, low, gliding tones. */
  whaleSong(vol = 0.2) {
    if (!this.ctx || vol < 0.01) return;
    const t = this.ctx.currentTime;
    this.tone(180, 'sine', t, 0.6, 2.2, vol, this.musicBus, 260);
    this.tone(260, 'sine', t + 1.6, 0.5, 2.4, vol * 0.8, this.musicBus, 150);
    this.tone(120, 'triangle', t + 0.2, 0.8, 3, vol * 0.5, this.musicBus, 140);
  }

  coin() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(mtof(84), 'square', t, 0.005, 0.08, 0.06);
    this.tone(mtof(91), 'square', t + 0.07, 0.005, 0.25, 0.06);
  }

  blip(high = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(high ? 880 : 520, 'sine', t, 0.005, 0.09, 0.12);
  }

  error() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(220, 'triangle', t, 0.01, 0.15, 0.15);
    this.tone(180, 'triangle', t + 0.12, 0.01, 0.2, 0.15);
  }

  discovery() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [67, 71, 74, 79, 83].forEach((m, i) => this.tone(mtof(m), 'sine', t + i * 0.08, 0.01, 0.7, 0.14));
  }

  /** The critter whistle: a cheery two-note "wheet-whoo". */
  whistle() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(1400, 'sine', t, 0.02, 0.18, 0.16, undefined, 2100);
    this.tone(2000, 'sine', t + 0.22, 0.02, 0.3, 0.14, undefined, 1500);
  }

  fanfare() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [60, 64, 67, 72].forEach((m, i) => this.tone(mtof(m), 'triangle', t + i * 0.12, 0.01, 0.35, 0.16));
    [72, 76, 79, 84].forEach((m) => this.tone(mtof(m), 'triangle', t + 0.55, 0.02, 1.6, 0.1));
    [84, 88, 91, 96].forEach((m, i) => this.tone(mtof(m), 'sine', t + 0.7 + i * 0.07, 0.005, 0.5, 0.06));
  }

  /** A creature sound: its voice, or a yawn, giggle, splash or munch. `pitch` 0 (big, low) … 1 (tiny, high). */
  creature(kind: string, pitch: number, vol = 0.12) {
    if (!this.ctx || vol < 0.005) return;
    const t = this.ctx.currentTime;
    const f = 400 + pitch * 900;
    switch (kind) {
      case 'chirp': this.chirp(pitch, vol); break;
      case 'squeak':
        for (let i = 0; i < 2; i++) this.tone(f * 1.6, 'sine', t + i * 0.11, 0.005, 0.07, vol, undefined, f * 2.6);
        break;
      case 'boop':
        this.tone(f * 0.6, 'sine', t, 0.005, 0.14, vol * 1.2, undefined, f * 0.42);
        break;
      case 'trill':
        for (let i = 0; i < 6; i++) this.tone(f * (i % 2 ? 1.12 : 1), 'triangle', t + i * 0.045, 0.004, 0.05, vol * 0.8);
        break;
      case 'honk':
        this.tone(120 + pitch * 150, 'triangle', t, 0.03, 0.35, vol * 1.4, undefined, 95 + pitch * 120);
        this.tone(240 + pitch * 300, 'sine', t, 0.03, 0.3, vol * 0.4);
        break;
      case 'yawn':
        this.tone(f * 1.3, 'sine', t, 0.08, 0.7, vol, undefined, f * 0.6);
        break;
      case 'giggle':
        for (let i = 0; i < 5; i++) this.tone(f * (1 + i * 0.08), 'sine', t + i * 0.08, 0.005, 0.06, vol, undefined, f * (1.3 + i * 0.08));
        break;
      case 'splash':
        this.noiseBurst(t, 0.35, vol * 1.6, 900, 0.6, 'lowpass');
        this.noiseBurst(t + 0.05, 0.25, vol * 0.8, 3500, 1.5);
        break;
      case 'munch':
        for (let i = 0; i < 3; i++) this.noiseBurst(t + i * 0.13, 0.05, vol * 1.5, 1300, 2);
        break;
    }
  }

  chirp(pitch: number, vol = 0.12) {
    if (!this.ctx || vol < 0.005) return;
    const t = this.ctx.currentTime;
    const f = 400 + pitch * 900;
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) this.tone(f * (0.9 + Math.random() * 0.3), 'sine', t + i * 0.09, 0.01, 0.08, vol, undefined, f * 1.6);
  }

  thump(vol = 0.4) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(90, 'sine', t, 0.005, 0.25, vol, undefined, 40);
    this.noiseBurst(t, 0.15, vol * 0.4, 300, 0.7, 'lowpass');
  }

  step(vol = 0.06) {
    if (!this.ctx) return;
    this.noiseBurst(this.ctx.currentTime, 0.06, vol, 500 + Math.random() * 400, 1.2);
  }

  whoosh() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.noiseSource();
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(2500, t + 0.6);
    const g = this.ctx.createGain();
    this.env(g, t, 0.2, 0.25, 0.6);
    s.connect(f).connect(g).connect(this.sfx);
    s.start(t);
    s.stop(t + 1);
  }

  pop() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(300, 'sine', t, 0.005, 0.12, 0.2, undefined, 900);
  }

  setEngine(throttle: number, speedFrac: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0.06 + throttle * 0.3, t, 0.15);
    this.engineOsc.frequency.setTargetAtTime(34 + speedFrac * 14 + throttle * 6, t, 0.3);
    this.engineFilter.frequency.setTargetAtTime(80 + throttle * 200 + speedFrac * 140, t, 0.25);
  }
  engineOff() {
    if (!this.ctx) return;
    this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
  }
  setJet(v: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.jetGain.gain.setTargetAtTime(v * 0.25, t, 0.05);
    this.jetFilter.frequency.setTargetAtTime(600 + v * 600, t, 0.1);
  }

  /** Change the music's mood (called when arriving at a new place). */
  setMood(root: number, scale: number[]) {
    this.root = root;
    this.scale = scale;
  }

  toggleMusic() {
    this.musicOn = !this.musicOn;
    if (this.ctx) this.musicBus.gain.setTargetAtTime(this.musicOn ? 0.22 : 0, this.ctx.currentTime, 0.3);
    return this.musicOn;
  }

  /** Generative ambient music; call every frame. */
  update() {
    if (!this.ctx || !this.musicOn) return;
    const t = this.ctx.currentTime;
    const chords = [0, 5, 3, 4];
    if (t >= this.nextChord) {
      this.nextChord = t + 9;
      const deg = chords[this.chordIdx++ % chords.length];
      for (let i = 0; i < 3; i++) {
        const m = this.root - 12 + this.degree(deg + i * 2);
        this.tone(mtof(m), 'sine', t, 2.5, 6.5, 0.07, this.musicBus);
        this.tone(mtof(m) * 1.003, 'triangle', t, 3, 6, 0.025, this.musicBus);
      }
    }
    if (t >= this.nextNote) {
      this.nextNote = t + [0.6, 1.2, 1.2, 1.8, 2.4][Math.floor(Math.random() * 5)];
      if (Math.random() < 0.7) {
        const m = this.root + 12 + this.degree(Math.floor(Math.random() * 8));
        this.tone(mtof(m), 'sine', t, 0.01, 1.6, 0.06, this.musicBus);
        this.tone(mtof(m) * 2, 'sine', t, 0.01, 0.6, 0.012, this.musicBus);
      }
    }
  }

  private degree(d: number): number {
    const s = this.scale;
    const oct = Math.floor(d / s.length);
    return s[((d % s.length) + s.length) % s.length] + oct * 12;
  }
}

function mtof(m: number) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

export const audio = new Audio();
