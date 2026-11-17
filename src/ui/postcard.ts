/** Shareable postcards: a photo in a polaroid frame on a pastel card, with a stamp, a caption and the game's link. */
import { CONFIG } from '../config';

// (set in src/config.ts, so they're easy to change when publishing somewhere new)
export const POSTCARD_TAG = CONFIG.postcardTag;
export const POSTCARD_LINK = CONFIG.postcardLink;

export interface PostcardInfo {
  name: string;
  stars: number;
  planet: string;
  planetColor: string;
  kind: string;
}

const W = 1600;
const H = 1060;

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Draw the postcard. `img` is the photo (full-size when we have it, else the thumbnail). */
export async function renderPostcard(img: CanvasImageSource & { width: number; height: number }, info: PostcardInfo): Promise<HTMLCanvasElement> {
  try { await Promise.all([document.fonts.load('700 48px Fredoka'), document.fonts.load('500 28px Fredoka')]); } catch { /* fall back to system font */ }
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const font = (w: number, px: number) => `${w} ${px}px Fredoka, "Nunito", system-ui, sans-serif`;

  // card background: pastel gradient with a dotted inner border
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#fff2c8');
  bg.addColorStop(0.5, '#ffe3ec');
  bg.addColorStop(1, '#e3f3ff');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.setLineDash([2, 14]);
  g.lineCap = 'round';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(42,33,64,0.18)';
  roundRect(g, 26, 26, W - 52, H - 52, 30);
  g.stroke();
  g.setLineDash([]);

  // the photo, in a slightly tilted polaroid
  const maxW = 960, maxH = 720;
  const k = Math.min(maxW / img.width, maxH / img.height);
  const pw = img.width * k, ph = img.height * k;
  g.save();
  g.translate(90 + pw / 2 + 28, 90 + ph / 2 + 28);
  g.rotate(-0.035);
  g.shadowColor = 'rgba(42,33,64,0.28)';
  g.shadowBlur = 40;
  g.shadowOffsetY = 14;
  g.fillStyle = '#ffffff';
  g.fillRect(-pw / 2 - 28, -ph / 2 - 28, pw + 56, ph + 150);
  g.shadowColor = 'transparent';
  g.drawImage(img, -pw / 2, -ph / 2, pw, ph);
  g.fillStyle = '#2a2140';
  g.font = font(700, 50);
  g.textAlign = 'center';
  g.fillText(info.name + (info.stars ? '  ' + '★'.repeat(info.stars) : ''), 0, ph / 2 + 80);
  g.restore();

  // stamp: scalloped edge, planet disc, sparkle
  const sx = W - 300, sy = 90, sw = 190, sh = 230;
  g.save();
  g.translate(sx, sy);
  g.rotate(0.05);
  g.fillStyle = '#ffffff';
  g.shadowColor = 'rgba(42,33,64,0.18)';
  g.shadowBlur = 16;
  g.fillRect(0, 0, sw, sh);
  g.shadowColor = 'transparent';
  g.fillStyle = bg;
  for (let x = 0; x <= sw; x += 19) for (const y of [0, sh]) { g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill(); }
  for (let y = 0; y <= sh; y += 19) for (const x of [0, sw]) { g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill(); }
  const sky = g.createLinearGradient(0, 18, 0, sh - 18);
  sky.addColorStop(0, '#1e1a3e');
  sky.addColorStop(1, '#3b3f6b');
  g.fillStyle = sky;
  g.fillRect(18, 18, sw - 36, sh - 36);
  g.fillStyle = info.planetColor;
  g.beginPath(); g.arc(sw / 2, sh / 2 + 10, 52, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.6)';
  g.lineWidth = 5;
  g.beginPath(); g.ellipse(sw / 2, sh / 2 + 10, 82, 20, -0.3, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#ffe27a';
  g.font = font(700, 30);
  g.textAlign = 'center';
  g.fillText('✦', 48, 62);
  g.fillText('✦', sw - 50, sh - 40);
  g.fillStyle = '#fffaf2';
  // the game's name along the bottom, smaller if it's long
  const label = CONFIG.gameName.toUpperCase();
  g.font = font(700, 20);
  const fit = Math.min(1, (sw - 44) / g.measureText(label).width);
  g.font = font(700, Math.floor(20 * fit));
  g.fillText(label, sw / 2, sh - 28);
  g.restore();

  // postmark waves next to the stamp
  g.strokeStyle = 'rgba(42,33,64,0.35)';
  g.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    for (let x = 0; x <= 200; x += 4) {
      const y = sy + 70 + i * 26 + Math.sin(x / 16) * 7;
      if (x === 0) g.moveTo(W - 520 + x, y); else g.lineTo(W - 520 + x, y);
    }
    g.stroke();
  }
  g.beginPath(); g.arc(W - 470, sy + 110, 64, 0, Math.PI * 2); g.stroke();

  // message
  const tx = 1135, tw = W - tx - 80;
  g.textAlign = 'left';
  g.fillStyle = '#2a2140';
  g.font = font(700, 54);
  wrap(g, `Greetings from ${info.planet}!`, tx, 420, tw, 62);
  g.font = font(500, 30);
  g.fillStyle = 'rgba(42,33,64,0.75)';
  const end = wrap(g, info.kind, tx, 590, tw, 40);
  // lined writing area below the message
  g.strokeStyle = 'rgba(42,33,64,0.15)';
  g.lineWidth = 3;
  for (let y = end + 60; y < H - 140; y += 52) { g.beginPath(); g.moveTo(tx, y); g.lineTo(W - 80, y); g.stroke(); }

  // caption with the link
  g.fillStyle = '#2a2140';
  g.font = font(700, 36);
  g.textAlign = 'center';
  g.fillText(`🚀 ${POSTCARD_TAG}  ·  ${POSTCARD_LINK}`, W / 2, H - 62);
  return c;
}

/** Draw word-wrapped text; returns the baseline of the last line. */
function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, lh: number): number {
  const words = text.split(' ');
  let line = '';
  for (const word of words) {
    const t = line ? line + ' ' + word : word;
    if (g.measureText(t).width > w && line) { g.fillText(line, x, y); y += lh; line = word; } else line = t;
  }
  if (line) g.fillText(line, x, y);
  return y;
}
