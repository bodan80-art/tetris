import {
  COLS, ROWS, PieceId, PIECE_IDS, COLORS,
  cellsOf, kicksFor, SPAWN_X, SPAWN_Y,
  LOCK_DELAY, MAX_LOCK_RESETS, DAS_DELAY, DAS_REPEAT,
  gravityMs,
} from "./constants";
import { AudioSys } from "./audio";

export type GameState = "menu" | "playing" | "paused" | "over";

export interface Popup { text: string; x: number; y: number; color: string; t: number; life: number; size: number }
export interface Particle {
  x: number; y: number; vx: number; vy: number;
  color: string; t: number; life: number; size: number; grav: number;
}
export interface Star { x: number; y: number; s: number; v: number; c: string }

export interface HudData {
  state: GameState;
  score: number;
  high: number;
  level: number;
  lines: number;
  combo: number;
  b2b: boolean;
  hold: PieceId | null;
  holdUsed: boolean;
  next: PieceId[];
  danger: boolean;
  timeMs: number;
  tetrises: number;
  maxCombo: number;
  pieces: number;
  muted: boolean;
}

const CLEAR_NAMES: Record<number, string> = { 1: "", 2: "ДАБЛ!", 3: "ТРИПЛ!", 4: "ТЕТРИС!" };
const CLEAR_COLORS: Record<number, string> = {
  1: "#9feaff", 2: "#00ff88", 3: "#ffd500", 4: "#ff3ddb",
};

export class Engine {
  audio: AudioSys;
  private onHud: (h: HudData) => void;

  state: GameState = "menu";
  board: (PieceId | 0)[][] = [];
  cur: { id: PieceId; rot: number; x: number; y: number } | null = null;
  ghostY = 0;
  holdId: PieceId | null = null;
  holdUsed = false;
  queue: PieceId[] = [];
  private bag: PieceId[] = [];

  score = 0;
  high = 0;
  lines = 0;
  level = 1;
  combo = -1;
  b2b = false;
  danger = false;

  clearRows: number[] | null = null;
  clearT = 0;

  particles: Particle[] = [];
  popups: Popup[] = [];
  stars: Star[] = [];
  shake = 0;
  flash = 0;
  flashColor = "#ffffff";
  time = 0;
  playMs = 0;
  stats = { tetrises: 0, maxCombo: 0, pieces: 0 };

  private gravAcc = 0;
  private lockT = 0;
  private lockResets = 0;
  private dasDir: -1 | 0 | 1 = 0;
  private dasT = 0;
  private arrT = 0;
  private soft = false;
  private softTick = 0;
  private dangerPulse = 0;

  constructor(audio: AudioSys, onHud: (h: HudData) => void) {
    this.audio = audio;
    this.onHud = onHud;
    this.high = Number(localStorage.getItem("neon-tetris-high") || 0) || 0;
    this.resetBoard();
    const starColors = ["#9feaff", "#ff9df0", "#ffe9a8", "#a8ffdc"];
    for (let i = 0; i < 70; i++) {
      this.stars.push({
        x: Math.random(),
        y: Math.random(),
        s: Math.random() < 0.2 ? 2 : 1,
        v: 0.008 + Math.random() * 0.03,
        c: starColors[(Math.random() * starColors.length) | 0],
      });
    }
    this.hud();
  }

  private resetBoard() {
    this.board = Array.from({ length: ROWS }, () => Array<PieceId | 0>(COLS).fill(0));
  }

  /* ---------------- flow ---------------- */
  start() {
    this.audio.ensure();
    this.resetBoard();
    this.score = 0; this.lines = 0; this.level = 1; this.combo = -1; this.b2b = false;
    this.holdId = null; this.holdUsed = false;
    this.queue = []; this.bag = [];
    this.particles = []; this.popups = [];
    this.clearRows = null; this.clearT = 0;
    this.shake = 0; this.flash = 0; this.playMs = 0;
    this.stats = { tetrises: 0, maxCombo: 0, pieces: 0 };
    this.danger = false;
    this.gravAcc = 0; this.lockT = 0; this.dasDir = 0; this.soft = false;
    this.state = "playing";
    this.audio.setTempo(148);
    this.audio.startMusic();
    this.audio.sfx("ui");
    this.refill();
    this.spawn();
    this.popup("ПОЕХАЛИ!", "#00f0ff", 13);
    this.hud();
  }

  toggleMute() {
    this.audio.toggleMute();
    this.hud();
  }

  togglePause() {
    if (this.state === "playing") {
      this.state = "paused";
      this.audio.stopMusic();
      this.audio.sfx("ui");
    } else if (this.state === "paused") {
      this.state = "playing";
      this.audio.startMusic();
      this.audio.sfx("ui");
    }
    this.hud();
  }

  private gameOver() {
    this.state = "over";
    this.audio.stopMusic();
    this.audio.sfx("gameover");
    this.shake = 14;
    if (this.score > this.high) {
      this.high = this.score;
      localStorage.setItem("neon-tetris-high", String(this.high));
    }
    // explosion of the whole stack
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++)
        if (this.board[y][x])
          this.burst(x, y, COLORS[this.board[y][x] as PieceId], 2, 130, 240);
    this.hud();
  }

  /* ---------------- pieces ---------------- */
  private refill() {
    while (this.queue.length < 6) {
      if (this.bag.length === 0) {
        this.bag = [...PIECE_IDS];
        for (let i = this.bag.length - 1; i > 0; i--) {
          const j = (Math.random() * (i + 1)) | 0;
          [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
        }
      }
      this.queue.push(this.bag.pop()!);
    }
  }

  private collides(id: PieceId, rot: number, px: number, py: number): boolean {
    for (const [cx, cy] of cellsOf(id, rot)) {
      const x = px + cx;
      const y = py + cy;
      if (x < 0 || x >= COLS || y >= ROWS) return true;
      if (y >= 0 && this.board[y][x]) return true;
    }
    return false;
  }

  private spawn() {
    this.refill();
    const id = this.queue.shift()!;
    this.refill();
    const rot = 0;
    let x = SPAWN_X[id];
    let y = SPAWN_Y[id];
    if (this.collides(id, rot, x, y)) { y -= 1; }
    if (this.collides(id, rot, x, y)) {
      this.cur = { id, rot, x, y };
      this.gameOver();
      return;
    }
    this.cur = { id, rot, x, y };
    this.holdUsed = false;
    this.lockT = 0;
    this.lockResets = 0;
    this.gravAcc = 0;
    this.updateGhost();
    this.hud();
  }

  private updateGhost() {
    if (!this.cur) return;
    let gy = this.cur.y;
    while (!this.collides(this.cur.id, this.cur.rot, this.cur.x, gy + 1)) gy++;
    this.ghostY = gy;
  }

  private onSuccessfulMove(resetLock: boolean) {
    this.updateGhost();
    if (resetLock && this.lockResets < MAX_LOCK_RESETS && this.isOnGround()) {
      this.lockT = 0;
      this.lockResets++;
    }
  }

  private isOnGround(): boolean {
    if (!this.cur) return false;
    return this.collides(this.cur.id, this.cur.rot, this.cur.x, this.cur.y + 1);
  }

  tryMove(dx: number, dy: number, byPlayer = false): boolean {
    if (!this.cur || this.state !== "playing" || this.clearRows) return false;
    const { id, rot, x, y } = this.cur;
    if (this.collides(id, rot, x + dx, y + dy)) return false;
    this.cur.x += dx;
    this.cur.y += dy;
    this.onSuccessfulMove(byPlayer && dx !== 0);
    return true;
  }

  rotate(dir: 1 | -1) {
    if (!this.cur || this.state !== "playing" || this.clearRows) return;
    const { id, rot, x, y } = this.cur;
    if (id === "O") { this.audio.sfx("rotate"); return; }
    const to = (rot + dir + 4) % 4;
    for (const [kx, ky] of kicksFor(id, rot, to)) {
      if (!this.collides(id, to, x + kx, y + ky)) {
        this.cur.rot = to;
        this.cur.x += kx;
        this.cur.y += ky;
        this.onSuccessfulMove(true);
        this.audio.sfx("rotate");
        this.burstAtPiece(3, COLORS[id], 60);
        return;
      }
    }
  }

  hardDrop() {
    if (!this.cur || this.state !== "playing" || this.clearRows) return;
    const { id, rot, x, y } = this.cur;
    const dist = this.ghostY - y;
    if (dist > 0) {
      this.score += dist * 2;
      this.cur.y = this.ghostY;
      // trail particles
      for (const [cx, cy] of cellsOf(id, rot)) {
        const px = x + cx;
        for (let i = 1; i <= Math.min(dist, 14); i += 2) {
          this.particles.push({
            x: px, y: this.ghostY + cy - i, vx: (Math.random() - 0.5) * 12,
            vy: -30 - Math.random() * 40, color: COLORS[id],
            t: 0, life: 0.25 + Math.random() * 0.15, size: 3 + Math.random() * 3, grav: 0,
          });
        }
        this.particles.push({
          x: px, y: this.ghostY + cy, vx: 0, vy: 0, color: "#ffffff",
          t: 0, life: 0.12, size: 26, grav: 0,
        });
      }
    }
    this.shake = Math.min(16, 7 + dist * 0.4);
    this.audio.sfx("hard");
    this.lockPiece();
  }

  holdPiece() {
    if (!this.cur || this.state !== "playing" || this.clearRows || this.holdUsed) return;
    this.audio.sfx("hold");
    const curId = this.cur.id;
    if (this.holdId) {
      const h = this.holdId;
      this.holdId = curId;
      const x = SPAWN_X[h];
      const y = SPAWN_Y[h];
      if (this.collides(h, 0, x, y)) {
        this.cur = { id: h, rot: 0, x, y };
        this.gameOver();
        return;
      }
      this.cur = { id: h, rot: 0, x, y };
      this.lockT = 0; this.lockResets = 0; this.gravAcc = 0;
      this.updateGhost();
    } else {
      this.holdId = curId;
      this.spawn();
    }
    this.holdUsed = true;
    this.hud();
  }

  /* ---------------- input intents ---------------- */
  press(dir: -1 | 1) {
    if (this.state !== "playing") return;
    this.dasDir = dir;
    this.dasT = 0;
    this.arrT = 0;
    if (this.tryMove(dir, 0, true)) this.audio.sfx("move");
  }

  release(dir: -1 | 1) {
    if (this.dasDir === dir) this.dasDir = 0;
  }

  setSoft(on: boolean) {
    this.soft = on;
    if (on) this.gravAcc = 0;
  }

  /* ---------------- locking & clearing ---------------- */
  private lockPiece() {
    if (!this.cur) return;
    const { id, rot, x, y } = this.cur;
    let topOut = false;
    for (const [cx, cy] of cellsOf(id, rot)) {
      const by = y + cy;
      const bx = x + cx;
      if (by < 0) { topOut = true; continue; }
      this.board[by][bx] = id;
      this.burst(bx, by, COLORS[id], 1, 40, 90);
    }
    this.stats.pieces++;
    this.cur = null;
    this.audio.sfx("lock");
    if (topOut) {
      this.gameOver();
      return;
    }

    const full: number[] = [];
    for (let yy = 0; yy < ROWS; yy++)
      if (this.board[yy].every((c) => c !== 0)) full.push(yy);

    if (full.length > 0) {
      this.beginClear(full);
    } else {
      this.combo = -1;
      this.updateDanger();
      this.spawn();
    }
    this.hud();
  }

  private beginClear(rows: number[]) {
    const n = rows.length;
    this.clearRows = rows;
    this.clearT = 0;
    this.combo++;

    let base = [0, 100, 300, 500, 800][n] * this.level;
    const isTetris = n === 4;
    let b2bNow = false;
    if (isTetris) {
      this.stats.tetrises++;
      if (this.b2b) {
        base = Math.floor(base * 1.5);
        b2bNow = true;
        this.popup("BACK-TO-BACK!", "#ff8a00", 11);
        this.audio.sfx("b2b");
      }
      this.b2b = true;
    } else {
      this.b2b = false;
    }
    const comboBonus = this.combo > 0 ? 50 * this.combo * this.level : 0;
    this.score += base + comboBonus;
    this.lines += n;
    this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);

    // popups
    const midRow = rows[Math.floor(rows.length / 2)];
    if (CLEAR_NAMES[n]) {
      this.popups.push({
        text: CLEAR_NAMES[n], x: COLS / 2, y: midRow - 1.2,
        color: CLEAR_COLORS[n], t: 0, life: 1.1, size: isTetris ? 17 : 13,
      });
    }
    if (this.combo >= 1) {
      this.popups.push({
        text: `КОМБО ×${this.combo + 1}`, x: COLS / 2, y: midRow + 0.6,
        color: "#ffd500", t: 0, life: 0.9, size: 10,
      });
      this.audio.sfx("combo", this.combo);
    }
    this.popups.push({
      text: `+${base + comboBonus}`, x: COLS - 1.2, y: midRow + (this.combo >= 1 ? 1.9 : 0.4),
      color: "#eaffff", t: 0, life: 0.8, size: 8,
    });

    // particles from cleared cells
    for (const ry of rows)
      for (let x = 0; x < COLS; x++) {
        const c = this.board[ry][x];
        if (c) this.burst(x, ry, COLORS[c as PieceId], 3, 90, 210);
      }

    // shake + flash + sfx
    if (isTetris) {
      this.shake = 16;
      this.flash = 0.55;
      this.flashColor = "#ff3ddb";
      this.audio.sfx("tetris");
    } else {
      this.shake = Math.max(this.shake, 3 + n * 1.6);
      this.flash = Math.max(this.flash, 0.12 + n * 0.05);
      this.flashColor = "#bfefff";
      this.audio.sfx("clear");
    }

    // level up
    const newLevel = Math.floor(this.lines / 10) + 1;
    if (newLevel > this.level) {
      this.level = newLevel;
      this.popup(`УРОВЕНЬ ${newLevel}`, "#00f0ff", 13);
      this.flash = Math.max(this.flash, 0.35);
      this.flashColor = "#00f0ff";
      this.audio.sfx("levelup");
      this.audio.setTempo(148 + (newLevel - 1) * 6);
    }
  }

  private applyClear() {
    if (!this.clearRows) return;
    const set = new Set(this.clearRows);
    this.board = this.board.filter((_, y) => !set.has(y));
    while (this.board.length < ROWS) this.board.unshift(Array<PieceId | 0>(COLS).fill(0));
    this.clearRows = null;
    this.clearT = 0;
    this.updateDanger();
    this.spawn();
    this.hud();
  }

  private updateDanger() {
    const d = this.board.slice(0, 5).some((row) => row.some((c) => c !== 0));
    if (d && !this.danger) this.audio.sfx("danger");
    this.danger = d;
  }

  private popup(text: string, color: string, size: number) {
    this.popups.push({ text, x: COLS / 2, y: 6, color, t: 0, life: 1.2, size });
  }

  private burst(cx: number, cy: number, color: string, count: number, min: number, max: number) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = min + Math.random() * (max - min);
      this.particles.push({
        x: cx + 0.5, y: cy + 0.5,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        color, t: 0, life: 0.4 + Math.random() * 0.5,
        size: 2 + Math.random() * 4, grav: 420,
      });
    }
  }

  private burstAtPiece(count: number, color: string, speed: number) {
    if (!this.cur) return;
    for (const [cx, cy] of cellsOf(this.cur.id, this.cur.rot)) {
      const px = this.cur.x + cx + 0.5;
      const py = this.cur.y + cy + 0.5;
      if (py < 0) continue;
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.4 + Math.random());
        this.particles.push({
          x: px, y: py, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          color, t: 0, life: 0.25 + Math.random() * 0.2, size: 2 + Math.random() * 2.5, grav: 160,
        });
      }
    }
  }

  /* ---------------- update ---------------- */
  update(dt: number) {
    this.time += dt;
    dt = Math.min(dt, 0.05);

    // ambient decay always
    this.shake = Math.max(0, this.shake - dt * 34);
    this.flash = Math.max(0, this.flash - dt * 1.6);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.t += dt;
      if (p.t >= p.life) { this.particles.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt / 26; // board-cell units
      p.y += p.vy * dt / 26;
    }
    if (this.particles.length > 700) this.particles.splice(0, this.particles.length - 700);
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.t += dt;
      if (p.t >= p.life) this.popups.splice(i, 1);
    }

    if (this.state === "playing") this.playMs += dt * 1000;

    if (this.state !== "playing") return;

    // line-clear animation
    if (this.clearRows) {
      this.clearT += dt;
      if (this.clearT >= 0.3) this.applyClear();
      return;
    }
    if (!this.cur) return;

    // DAS auto-shift
    if (this.dasDir !== 0) {
      this.dasT += dt;
      if (this.dasT >= DAS_DELAY) {
        this.arrT += dt;
        while (this.arrT >= DAS_REPEAT) {
          this.arrT -= DAS_REPEAT;
          if (!this.tryMove(this.dasDir, 0, true)) { this.arrT = 0; break; }
          else this.audio.sfx("move");
        }
      }
    }

    // gravity
    const grav = (this.soft ? Math.min(0.038, gravityMs(this.level) / 1000 / 2) : gravityMs(this.level) / 1000);
    this.gravAcc += dt;
    while (this.gravAcc >= grav) {
      this.gravAcc -= grav;
      if (this.tryMove(0, 1)) {
        if (this.soft) {
          this.score += 1;
          this.softTick += 1;
          if (this.softTick % 3 === 0) this.audio.sfx("soft");
        }
      } else {
        this.gravAcc = 0;
        break;
      }
    }

    // lock delay
    if (this.isOnGround()) {
      this.lockT += dt;
      if (this.lockT >= LOCK_DELAY) this.lockPiece();
    } else {
      this.lockT = 0;
    }

    // danger heartbeat
    if (this.danger) {
      this.dangerPulse += dt;
      if (this.dangerPulse > 1.4) {
        this.dangerPulse = 0;
        this.audio.sfx("danger");
      }
    }

    this.hud();
  }

  private hud() {
    this.onHud({
      state: this.state,
      score: this.score,
      high: this.high,
      level: this.level,
      lines: this.lines,
      combo: Math.max(0, this.combo),
      b2b: this.b2b,
      hold: this.holdId,
      holdUsed: this.holdUsed,
      next: this.queue.slice(0, 5),
      danger: this.danger,
      timeMs: this.playMs,
      tetrises: this.stats.tetrises,
      maxCombo: this.stats.maxCombo,
      pieces: this.stats.pieces,
      muted: this.audio.muted,
    });
  }
}
