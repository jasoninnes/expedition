/** The view from inside a warp, while the next system loads: streaks of light rushing past. Returns a function that stops it. */
export function startWarpTunnel(canvas: HTMLCanvasElement): () => void {
  const g = canvas.getContext('2d')!;
  const colors = ['#ffffff', '#9ff6ff', '#ffb8e0', '#c8b8ff', '#fff1a8'];
  const stars = Array.from({ length: 260 }, () => ({ a: Math.random() * Math.PI * 2, z: Math.random(), speed: 0.5 + Math.random(), color: colors[Math.floor(Math.random() * colors.length)] }));
  let running = true;
  let last = performance.now();
  const frame = (now: number) => {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const w = (canvas.width = canvas.clientWidth);
    const h = (canvas.height = canvas.clientHeight);
    const reach = Math.hypot(w, h) / 2;
    g.fillStyle = '#06041a';
    g.fillRect(0, 0, w, h);
    g.lineCap = 'round';
    for (const s of stars) {
      s.z += dt * s.speed * 0.7;
      if (s.z > 1) { s.z = 0; s.a = Math.random() * Math.PI * 2; }
      // they start at the middle and speed up as they come past
      const r0 = s.z * s.z * reach;
      const r1 = r0 + (0.02 + s.z * s.z * 0.28) * reach;
      g.strokeStyle = s.color;
      g.globalAlpha = Math.min(1, s.z * 3);
      g.lineWidth = 0.6 + s.z * 2.4;
      g.beginPath();
      g.moveTo(w / 2 + Math.cos(s.a) * r0, h / 2 + Math.sin(s.a) * r0);
      g.lineTo(w / 2 + Math.cos(s.a) * r1, h / 2 + Math.sin(s.a) * r1);
      g.stroke();
    }
    g.globalAlpha = 1;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return () => { running = false; };
}
