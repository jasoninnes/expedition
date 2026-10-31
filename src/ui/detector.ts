export interface Blip {
  /** Tangent-plane offset from the player: x = right, z = forward (metres). */
  x: number;
  z: number;
  kind: 'known' | 'new' | 'flora' | 'burrow' | 'faint';
}

const RANGE = 150;
const ARC = Math.PI / 4; // ±45° = 90° forward arc

/** Draws the forward-facing lifeform radar (a 90° fan). */
export class Detector {
  private ctx: CanvasRenderingContext2D;
  private sweep = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const dpr = Math.min(2, devicePixelRatio);
    canvas.width = 300 * dpr;
    canvas.height = 170 * dpr;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
  }

  /** Is a tangent-plane offset inside the detector's arc and range? */
  static sees(x: number, z: number): boolean {
    const d = Math.hypot(x, z);
    return d <= RANGE && d > 0.5 && Math.abs(Math.atan2(x, z)) <= ARC;
  }

  draw(blips: Blip[], dt: number) {
    const g = this.ctx;
    const W = 300, H = 170;
    const cx = W / 2, cy = H - 8, R = 150;
    this.sweep = (this.sweep + dt * 1.2) % 1;
    g.clearRect(0, 0, W, H);
    // fan background
    const a0 = -Math.PI / 2 - ARC, a1 = -Math.PI / 2 + ARC;
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, R, a0, a1);
    g.closePath();
    const bg = g.createRadialGradient(cx, cy, 10, cx, cy, R);
    bg.addColorStop(0, 'rgba(40, 30, 70, 0.85)');
    bg.addColorStop(1, 'rgba(60, 45, 110, 0.75)');
    g.fillStyle = bg;
    g.fill();
    g.strokeStyle = 'rgba(255, 250, 242, 0.9)';
    g.lineWidth = 2.5;
    g.stroke();
    // range rings
    g.strokeStyle = 'rgba(159, 231, 255, 0.25)';
    g.lineWidth = 1;
    for (const f of [1 / 3, 2 / 3]) { g.beginPath(); g.arc(cx, cy, R * f, a0, a1); g.stroke(); }
    // sweep
    const sr = R * this.sweep;
    g.strokeStyle = `rgba(159, 231, 255, ${0.5 * (1 - this.sweep)})`;
    g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, sr, a0, a1); g.stroke();
    // blips
    const t = performance.now() / 1000;
    for (const b of blips) {
      const px = cx + (b.x / RANGE) * R;
      const py = cy - (b.z / RANGE) * R;
      switch (b.kind) {
        case 'new': {
          const pulse = 4 + Math.sin(t * 6) * 1.5;
          g.fillStyle = 'rgba(255, 143, 200, 0.35)';
          g.beginPath(); g.arc(px, py, pulse + 4, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#ff8fc8';
          g.beginPath(); g.arc(px, py, 4, 0, Math.PI * 2); g.fill();
          break;
        }
        case 'known':
          g.fillStyle = '#9fe7ff';
          g.beginPath(); g.arc(px, py, 3, 0, Math.PI * 2); g.fill();
          break;
        case 'flora':
          g.fillStyle = '#b6ff7f';
          g.beginPath(); g.moveTo(px, py - 4); g.lineTo(px + 4, py); g.lineTo(px, py + 4); g.lineTo(px - 4, py); g.fill();
          break;
        case 'burrow':
          g.strokeStyle = '#ffcf8a';
          g.lineWidth = 2;
          g.beginPath(); g.arc(px, py, 4, 0, Math.PI * 2); g.stroke();
          break;
        case 'faint':
          g.fillStyle = `rgba(200, 160, 255, ${0.35 + 0.35 * Math.sin(t * 3 + b.x)})`;
          g.beginPath(); g.arc(px, py, 3.5, 0, Math.PI * 2); g.fill();
          break;
      }
    }
    // you
    g.fillStyle = '#ffb36b';
    g.beginPath(); g.moveTo(cx, cy - 9); g.lineTo(cx + 6, cy + 3); g.lineTo(cx - 6, cy + 3); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.font = '600 11px Fredoka, sans-serif';
    g.textAlign = 'left';
    g.fillText('LIFEFORMS', 18, H - 6);
  }
}
