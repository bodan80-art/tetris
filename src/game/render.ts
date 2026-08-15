import { COLS, ROWS, PieceId, COLORS, cellsOf } from "./constants";
import type { Engine } from "./engine";

export const CELL = 28;
export const PAD_X = 60;
export const PAD_TOP = 26;
export const PAD_BOT = 26;
export const CANVAS_W = PAD_X * 2 + COLS * CELL;
export const CANVAS_H = PAD_TOP + ROWS * CELL + PAD_BOT;

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
  return `rgb(${r},${g},${b})`;
}

function drawCell(
  ctx: CanvasRenderingContext2D,
  px: number, py: number, size: number,
  color: string, glow = 0, alpha = 1,
) {
  const m = 1;
  ctx.globalAlpha = alpha;
  if (glow > 0) {
    ctx.shadowColor = color;
    ctx.shadowBlur = glow;
  }
  ctx.fillStyle = color;
  ctx.fillRect(px + m, py + m, size - m * 2, size - m * 2);
  ctx.shadowBlur = 0;
  // bevel light (top-left)
  ctx.fillStyle = "rgba(255,255,255,0.38)";
  ctx.fillRect(px + m, py + m, size - m * 2, 3);
  ctx.fillRect(px + m, py + m, 3, size - m * 2);
  // bevel dark (bottom-right)
  ctx.fillStyle = "rgba(0,0,20,0.42)";
  ctx.fillRect(px + m, py + size - m - 3, size - m * 2, 3);
  ctx.fillRect(px + size - m - 3, py + m, 3, size - m * 2);
  // core shine
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fillRect(px + 5, py + 5, size - 10, size - 10);
  ctx.globalAlpha = 1;
}

export function renderGame(ctx: CanvasRenderingContext2D, eng: Engine, t: number) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  ctx.clearRect(0, 0, W, H);

  ctx.save();
  // screen shake
  if (eng.shake > 0.2) {
    const s = eng.shake;
    ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
  }

  // ---------- starfield ----------
  for (const st of eng.stars) {
    const sy = ((st.y + t * st.v) % 1) * H;
    const sx = st.x * W;
    ctx.globalAlpha = 0.25 + 0.45 * Math.abs(Math.sin(t * 1.5 + st.x * 20));
    ctx.fillStyle = st.c;
    ctx.fillRect(sx, sy, st.s, st.s);
  }
  ctx.globalAlpha = 1;

  const bx = PAD_X;
  const by = PAD_TOP;
  const bw = COLS * CELL;
  const bh = ROWS * CELL;

  // ---------- board frame ----------
  ctx.fillStyle = "rgba(6,10,28,0.88)";
  ctx.fillRect(bx - 6, by - 6, bw + 12, bh + 12);

  const frameGrad = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
  frameGrad.addColorStop(0, "rgba(0,240,255,0.75)");
  frameGrad.addColorStop(0.5, "rgba(77,125,255,0.5)");
  frameGrad.addColorStop(1, "rgba(255,61,219,0.7)");
  ctx.strokeStyle = frameGrad;
  ctx.lineWidth = 2;
  ctx.strokeRect(bx - 6, by - 6, bw + 12, bh + 12);
  ctx.strokeStyle = "rgba(0,240,255,0.12)";
  ctx.lineWidth = 6;
  ctx.strokeRect(bx - 10, by - 10, bw + 20, bh + 20);

  // grid
  ctx.strokeStyle = "rgba(110,160,255,0.075)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 1; x < COLS; x++) {
    ctx.moveTo(bx + x * CELL + 0.5, by);
    ctx.lineTo(bx + x * CELL + 0.5, by + bh);
  }
  for (let y = 1; y < ROWS; y++) {
    ctx.moveTo(bx, by + y * CELL + 0.5);
    ctx.lineTo(bx + bw, by + y * CELL + 0.5);
  }
  ctx.stroke();

  // ---------- locked cells ----------
  const clearSet = eng.clearRows ? new Set(eng.clearRows) : null;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = eng.board[y][x];
      if (!c) continue;
      const color = COLORS[c as PieceId];
      const dim = eng.state === "over" ? 0.45 : 1;
      drawCell(ctx, bx + x * CELL, by + y * CELL, CELL, shade(color, dim), 0, dim < 1 ? 0.8 : 1);
    }
  }

  // ---------- clear animation flash ----------
  if (clearSet && eng.clearRows) {
    const k = eng.clearT / 0.3;
    const flick = 0.55 + 0.45 * Math.sin(t * 60);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const ry of eng.clearRows) {
      const inset = k * CELL * 0.5;
      ctx.fillStyle = `rgba(255,255,255,${(0.75 * flick * (1 - k * 0.5)).toFixed(3)})`;
      ctx.fillRect(bx + inset, by + ry * CELL + inset, bw - inset * 2, CELL - inset * 2);
    }
    ctx.restore();
  }

  // ---------- ghost ----------
  if (eng.cur && eng.state === "playing" && !eng.clearRows) {
    const { id, rot, x } = eng.cur;
    const gy = eng.ghostY;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS[id];
    ctx.globalAlpha = 0.32 + 0.1 * Math.sin(t * 5);
    for (const [cx, cy] of cellsOf(id, rot)) {
      const py = gy + cy;
      if (py < 0) continue;
      ctx.strokeRect(bx + (x + cx) * CELL + 3, by + py * CELL + 3, CELL - 6, CELL - 6);
    }
    ctx.restore();
  }

  // ---------- active piece ----------
  if (eng.cur && eng.state === "playing") {
    const { id, rot, x, y } = eng.cur;
    for (const [cx, cy] of cellsOf(id, rot)) {
      const py = y + cy;
      if (py < 0) continue;
      drawCell(ctx, bx + (x + cx) * CELL, by + py * CELL, CELL, COLORS[id], 13);
    }
  }

  // ---------- danger vignette ----------
  if (eng.danger && (eng.state === "playing" || eng.state === "paused")) {
    const a = (0.5 + 0.5 * Math.sin(t * 6)) * 0.22 + 0.08;
    const g = ctx.createLinearGradient(0, by, 0, by + bh * 0.4);
    g.addColorStop(0, `rgba(255,51,85,${a.toFixed(3)})`);
    g.addColorStop(1, "rgba(255,51,85,0)");
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh * 0.4);
    ctx.strokeStyle = `rgba(255,51,85,${(a + 0.25).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(bx - 6, by - 6, bw + 12, bh + 12);
  }

  // ---------- particles ----------
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const p of eng.particles) {
    const k = 1 - p.t / p.life;
    const px = bx + p.x * CELL;
    const py = by + p.y * CELL;
    if (py < by - 40 || py > by + bh + 60 || px < 0 || px > W) continue;
    ctx.globalAlpha = Math.max(0, k);
    ctx.fillStyle = p.color;
    const s = p.size * (p.grav === 0 ? k : 0.5 + k * 0.5);
    ctx.fillRect(px - s / 2, py - s / 2, s, s);
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  // ---------- popups ----------
  for (const p of eng.popups) {
    const k = p.t / p.life;
    const scale = p.t < 0.12 ? 0.6 + (p.t / 0.12) * 0.5 : 1.1 - Math.min(0.1, k * 0.15);
    const alpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    const px = bx + p.x * CELL;
    const py = by + p.y * CELL - k * 34;
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(scale, scale);
    ctx.font = `${p.size}px "Press Start 2P", monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 16;
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, 0, 0);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = Math.max(0, alpha) * 0.9;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(p.text, 0, 0);
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // ---------- full-screen flash ----------
  if (eng.flash > 0.01) {
    ctx.globalAlpha = Math.min(0.5, eng.flash);
    ctx.fillStyle = eng.flashColor;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}
