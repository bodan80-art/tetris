export const COLS = 10;
export const ROWS = 20;

export type PieceId = "I" | "O" | "T" | "S" | "Z" | "J" | "L";

export const PIECE_IDS: PieceId[] = ["I", "O", "T", "S", "Z", "J", "L"];

export const COLORS: Record<PieceId, string> = {
  I: "#00f0ff",
  O: "#ffd500",
  T: "#ff3ddb",
  S: "#00ff88",
  Z: "#ff3355",
  J: "#4d7dff",
  L: "#ff8a00",
};

const BASE: Record<PieceId, number[][]> = {
  I: [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ],
  O: [
    [1, 1],
    [1, 1],
  ],
  T: [
    [0, 1, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  S: [
    [0, 1, 1],
    [1, 1, 0],
    [0, 0, 0],
  ],
  Z: [
    [1, 1, 0],
    [0, 1, 1],
    [0, 0, 0],
  ],
  J: [
    [1, 0, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  L: [
    [0, 0, 1],
    [1, 1, 1],
    [0, 0, 0],
  ],
};

function rotateCW(m: number[][]): number[][] {
  const n = m.length;
  const out: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) out[x][n - 1 - y] = m[y][x];
  return out;
}

/** ROTATIONS[id][rot] = square matrix */
export const ROTATIONS: Record<PieceId, number[][][]> = (() => {
  const res = {} as Record<PieceId, number[][][]>;
  for (const id of PIECE_IDS) {
    const rots = [BASE[id]];
    for (let i = 1; i < 4; i++) rots.push(rotateCW(rots[i - 1]));
    res[id] = rots;
  }
  return res;
})();

export function cellsOf(id: PieceId, rot: number): [number, number][] {
  const m = ROTATIONS[id][rot & 3];
  const out: [number, number][] = [];
  for (let y = 0; y < m.length; y++)
    for (let x = 0; x < m.length; x++) if (m[y][x]) out.push([x, y]);
  return out;
}

export const SPAWN_X: Record<PieceId, number> = {
  I: 3, J: 3, L: 3, O: 4, S: 3, T: 3, Z: 3,
};
export const SPAWN_Y: Record<PieceId, number> = {
  I: -1, J: 0, L: 0, O: 0, S: 0, T: 0, Z: 0,
};

// SRS wall kicks, screen coordinates (y grows downward)
const JLSTZ: Record<string, [number, number][]> = {
  "0>1": [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  "1>0": [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  "1>2": [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  "2>1": [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  "2>3": [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  "3>2": [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  "3>0": [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  "0>3": [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
};

const IK: Record<string, [number, number][]> = {
  "0>1": [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  "1>0": [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  "1>2": [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  "2>1": [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  "2>3": [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  "3>2": [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  "3>0": [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  "0>3": [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
};

export function kicksFor(id: PieceId, from: number, to: number): [number, number][] {
  const key = `${from & 3}>${to & 3}`;
  if (id === "O") return [[0, 0]];
  return (id === "I" ? IK : JLSTZ)[key] ?? [[0, 0]];
}

export const CLEAR_ANIM_MS = 300;
export const LOCK_DELAY = 0.5;
export const MAX_LOCK_RESETS = 15;
export const DAS_DELAY = 0.15;
export const DAS_REPEAT = 0.045;

export function gravityMs(level: number): number {
  return Math.max(55, 1000 * Math.pow(0.8, level - 1));
}
