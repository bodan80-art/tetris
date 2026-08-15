import { useEffect, useRef, useState } from "react";
import { Engine, HudData } from "./game/engine";
import { AudioSys } from "./game/audio";
import { renderGame, CANVAS_W, CANVAS_H } from "./game/render";
import { PieceId, PIECE_IDS, COLORS, cellsOf } from "./game/constants";

const HUD0: HudData = {
  state: "menu", score: 0, high: 0, level: 1, lines: 0, combo: 0, b2b: false,
  hold: null, holdUsed: false, next: [], danger: false, timeMs: 0, tetrises: 0,
  maxCombo: 0, pieces: 0, muted: false,
};

/* ---------- tiny tetromino svg ---------- */
function TetrominoSVG({ id, cell = 12 }: { id: PieceId; cell?: number }) {
  const cells = cellsOf(id, 0);
  const xs = cells.map((c) => c[0]);
  const ys = cells.map((c) => c[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = (Math.max(...xs) - minX + 1) * cell;
  const h = (Math.max(...ys) - minY + 1) * cell;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      {cells.map(([x, y], i) => (
        <rect
          key={i}
          x={(x - minX) * cell + 1}
          y={(y - minY) * cell + 1}
          width={cell - 2}
          height={cell - 2}
          fill={COLORS[id]}
        />
      ))}
    </svg>
  );
}

/* ---------- piece preview for HUD ---------- */
function PiecePreview({ id, cell = 16, dim = false, box = 4 }: { id: PieceId | null; cell?: number; dim?: boolean; box?: number }) {
  const area = box * cell;
  if (!id) {
    return (
      <div style={{ width: area, height: area * 0.62 }} className="flex items-center justify-center">
        <span className="font-arcade text-[8px] text-[#3d5590]">ПУСТО</span>
      </div>
    );
  }
  const cells = cellsOf(id, 0);
  const xs = cells.map((c) => c[0]);
  const ys = cells.map((c) => c[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = (Math.max(...xs) - minX + 1) * cell;
  const h = (Math.max(...ys) - minY + 1) * cell;
  return (
    <div style={{ width: area, height: area * 0.62 }} className="flex items-center justify-center">
      <div
        className="relative transition-all duration-150"
        style={{ width: w, height: h, opacity: dim ? 0.3 : 1, filter: dim ? "grayscale(0.9)" : "none" }}
      >
        {cells.map(([x, y], i) => (
          <div
            key={i}
            className="absolute"
            style={{
              left: (x - minX) * cell,
              top: (y - minY) * cell,
              width: cell - 1,
              height: cell - 1,
              background: COLORS[id],
              boxShadow: `0 0 ${Math.round(cell * 0.55)}px ${COLORS[id]}55, inset -2px -2px 0 rgba(0,0,20,0.38), inset 2px 2px 0 rgba(255,255,255,0.4)`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value, accent = "#cfe3ff", big = false }: { label: string; value: string; accent?: string; big?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="panel-label">{label}</span>
      <span className={`hud-num ${big ? "text-lg" : "text-sm"}`} style={{ color: accent, textShadow: `0 0 12px ${accent}55` }}>
        {value}
      </span>
    </div>
  );
}

const fmtTime = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

const CONTROLS: [string, string][] = [
  ["← →", "ДВИЖЕНИЕ"],
  ["↓", "МЯГКИЙ СБРОС"],
  ["SPACE", "ЖЁСТКИЙ СБРОС"],
  ["↑ / X", "ПОВОРОТ ⟳"],
  ["Z", "ПОВОРОТ ⟲"],
  ["C / SHIFT", "УДЕРЖАНИЕ"],
  ["P / ESC", "ПАУЗА"],
  ["M", "ЗВУК ВКЛ/ВЫКЛ"],
];

const FLOATERS: { id: PieceId; left: string; dur: number; delay: number; scale: number }[] = [
  { id: "T", left: "6%", dur: 26, delay: -4, scale: 1.4 },
  { id: "I", left: "16%", dur: 34, delay: -18, scale: 1.1 },
  { id: "S", left: "27%", dur: 29, delay: -9, scale: 0.9 },
  { id: "L", left: "72%", dur: 31, delay: -22, scale: 1.2 },
  { id: "O", left: "84%", dur: 24, delay: -2, scale: 1.3 },
  { id: "Z", left: "93%", dur: 36, delay: -15, scale: 1 },
  { id: "J", left: "50%", dur: 40, delay: -28, scale: 0.8 },
];

const TITLE_LETTERS = [
  { ch: "Т", c: "#00f0ff" },
  { ch: "Е", c: "#ffd500" },
  { ch: "Т", c: "#ff3ddb" },
  { ch: "Р", c: "#00ff88" },
  { ch: "И", c: "#ff8a00" },
  { ch: "С", c: "#4d7dff" },
];

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engRef = useRef<Engine | null>(null);
  const [hud, setHud] = useState<HudData>(HUD0);

  useEffect(() => {
    const audio = new AudioSys();
    const eng = new Engine(audio, setHud);
    engRef.current = eng;

    const canvas = canvasRef.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = CANVAS_W * dpr;
    canvas.height = CANVAS_H * dpr;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(dpr, dpr);

    if (document.fonts) {
      void document.fonts.load('12px "Press Start 2P"');
    }

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      eng.update(dt);
      renderGame(ctx, eng, now / 1000);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const down = (e: KeyboardEvent) => {
      const c = e.code;
      if (
        ["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "Space", "KeyZ", "KeyX",
          "KeyC", "KeyP", "Escape", "Enter", "ShiftLeft", "ShiftRight", "KeyM"].includes(c)
      ) {
        e.preventDefault();
      }
      if (e.repeat) return;
      switch (c) {
        case "ArrowLeft": eng.press(-1); break;
        case "ArrowRight": eng.press(1); break;
        case "ArrowDown": eng.setSoft(true); break;
        case "ArrowUp":
        case "KeyX": eng.rotate(1); break;
        case "KeyZ": eng.rotate(-1); break;
        case "Space":
          if (eng.state === "playing") eng.hardDrop();
          else if (eng.state === "menu" || eng.state === "over") eng.start();
          break;
        case "KeyC":
        case "ShiftLeft":
        case "ShiftRight": eng.holdPiece(); break;
        case "KeyP":
        case "Escape":
          if (eng.state === "playing" || eng.state === "paused") eng.togglePause();
          break;
        case "KeyM": eng.toggleMute(); break;
        case "Enter":
          if (eng.state === "menu" || eng.state === "over") eng.start();
          else if (eng.state === "paused") eng.togglePause();
          break;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft") eng.release(-1);
      if (e.code === "ArrowRight") eng.release(1);
      if (e.code === "ArrowDown") eng.setSoft(false);
    };
    const blur = () => {
      eng.release(-1);
      eng.release(1);
      eng.setSoft(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      eng.audio.stopMusic();
    };
  }, []);

  const eng = () => engRef.current;
  const touch = (fn: (e: Engine) => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      const g = eng();
      if (g) fn(g);
    },
  });
  const pressDir = (d: -1 | 1) => ({
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); eng()?.press(d); },
    onPointerUp: () => eng()?.release(d),
    onPointerLeave: () => eng()?.release(d),
    onPointerCancel: () => eng()?.release(d),
  });
  const softBtn = {
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); eng()?.setSoft(true); },
    onPointerUp: () => eng()?.setSoft(false),
    onPointerLeave: () => eng()?.setSoft(false),
    onPointerCancel: () => eng()?.setSoft(false),
  };

  const isRecord = hud.state === "over" && hud.score > 0 && hud.score >= hud.high;

  return (
    <div className="arena-bg scanlines crt-vignette relative h-full overflow-hidden select-none">
      <div className="grid-floor absolute inset-0" />

      {/* floating ambient tetrominoes */}
      {FLOATERS.map((f, i) => (
        <div
          key={i}
          className="float-piece pointer-events-none absolute -top-24 z-0"
          style={{
            left: f.left,
            animationDuration: `${f.dur}s`,
            animationDelay: `${f.delay}s`,
            opacity: 0.1,
            transform: `scale(${f.scale})`,
            filter: `drop-shadow(0 0 10px ${COLORS[f.id]})`,
          }}
        >
          <TetrominoSVG id={f.id} cell={16} />
        </div>
      ))}

      <div className="relative z-10 flex h-full flex-col">
        {/* ======= header ======= */}
        <header className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-6">
          <div className="flex items-center gap-3">
            <div className="title-glow flex items-end gap-[3px]">
              <TetrominoSVG id="T" cell={9} />
              <TetrominoSVG id="I" cell={9} />
            </div>
            <div className="leading-none">
              <div className="font-arcade text-[13px] tracking-wide text-white" style={{ textShadow: "0 0 14px rgba(0,240,255,0.8)" }}>
                НЕОН<span className="text-ncyan">·</span>ТЕТРИС
              </div>
              <div className="mt-1 text-[10px] font-medium uppercase tracking-[0.3em] text-[#5d7ec7]">
                аркадный протокол v2
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <div className="panel-label">РЕКОРД</div>
              <div className="hud-num text-sm text-nyel" style={{ textShadow: "0 0 12px rgba(255,213,0,0.5)" }}>
                {hud.high.toLocaleString("ru-RU")}
              </div>
            </div>
            <button
              onClick={() => eng()?.toggleMute()}
              className="btn-neon flex h-9 w-9 items-center justify-center"
              aria-label="звук"
            >
              {hud.muted ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <path d="M11 5 6 9H3v6h3l5 4V5z" fill="currentColor" stroke="none" />
                  <path d="m16 9 6 6M22 9l-6 6" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <path d="M11 5 6 9H3v6h3l5 4V5z" fill="currentColor" stroke="none" />
                  <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9.5 9.5 0 0 1 0 13" />
                </svg>
              )}
            </button>
          </div>
        </header>

        {/* ======= mobile top strip ======= */}
        <div className="mx-3 mb-1 flex items-center justify-between gap-2 md:hidden">
          <div className="panel-cut flex items-center gap-2 px-2.5 py-1.5">
            <span className="panel-label">ХОЛД</span>
            <PiecePreview id={hud.hold} cell={10} dim={hud.holdUsed} box={3.2} />
          </div>
          <div className="panel-cut flex items-center gap-4 px-3 py-1.5">
            <div className="text-center">
              <div className="panel-label">СЧЁТ</div>
              <div className="hud-num text-[11px] text-nyel">{hud.score.toLocaleString("ru-RU")}</div>
            </div>
            <div className="text-center">
              <div className="panel-label">УРВ</div>
              <div className="hud-num text-[11px] text-ncyan">{hud.level}</div>
            </div>
            <div className="text-center">
              <div className="panel-label">ЛИН</div>
              <div className="hud-num text-[11px] text-ngrn">{hud.lines}</div>
            </div>
          </div>
          <div className="panel-cut flex items-center gap-1.5 px-2 py-1.5">
            {hud.next.slice(0, 3).map((p, i) => (
              <PiecePreview key={i} id={p} cell={9} box={2.6} />
            ))}
          </div>
        </div>

        {/* ======= main ======= */}
        <main className="flex min-h-0 flex-1 items-center justify-center gap-5 px-3 pb-2">
          {/* left panel */}
          <aside className="hidden w-44 flex-col gap-3 md:flex">
            <div className="panel-cut px-4 py-3">
              <div className="mb-1 flex items-center justify-between">
                <span className="panel-label">УДЕРЖАНИЕ</span>
                <span className="kbd">C</span>
              </div>
              <div className="flex justify-center py-1">
                <PiecePreview id={hud.hold} cell={15} dim={hud.holdUsed} box={4.4} />
              </div>
            </div>
            <div className="panel-cut flex flex-col gap-3 px-4 py-3">
              <Stat label="ВРЕМЯ" value={fmtTime(hud.timeMs)} accent="#9feaff" />
              <Stat label="ФИГУР" value={String(hud.pieces)} />
              <Stat label="ТЕТРИСОВ" value={String(hud.tetrises)} accent="#ff3ddb" />
              <Stat label="МАКС КОМБО" value={`×${hud.maxCombo + 1}`} accent="#ffd500" />
            </div>
            <div className="panel-cut px-4 py-3">
              <span className="panel-label">УПРАВЛЕНИЕ</span>
              <div className="mt-2 flex flex-col gap-1.5">
                {CONTROLS.map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-2">
                    <span className="kbd">{k}</span>
                    <span className="text-[10px] font-medium tracking-wider text-[#7f9ad0]">{v}</span>
                  </div>
                ))}
              </div>
            </div>
          </aside>

          {/* board */}
          <div className="relative shrink-0">
            <canvas ref={canvasRef} className="board-canvas relative z-10" />

            {/* ---------- MENU ---------- */}
            {hud.state === "menu" && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-[rgba(4,6,15,0.82)] p-4 backdrop-blur-[2px]">
                <div className="flex items-end gap-2">
                  {(["I", "T", "O", "S"] as PieceId[]).map((p, i) => (
                    <div key={p} className="drop-block" style={{ animationDelay: `${i * 0.12}s`, filter: `drop-shadow(0 0 8px ${COLORS[p]})` }}>
                      <TetrominoSVG id={p} cell={11} />
                    </div>
                  ))}
                </div>
                <div className="pop-in text-center" style={{ animationDelay: "0.35s" }}>
                  <div className="font-arcade text-[10px] tracking-[0.5em] text-nmag" style={{ textShadow: "0 0 12px rgba(255,61,219,0.7)" }}>
                    НЕОН
                  </div>
                  <h1 className="title-glow mt-2 flex justify-center gap-1">
                    {TITLE_LETTERS.map((l, i) => (
                      <span
                        key={i}
                        className="font-arcade text-3xl md:text-4xl"
                        style={{ color: l.c, textShadow: `0 0 22px ${l.c}` }}
                      >
                        {l.ch}
                      </span>
                    ))}
                  </h1>
                  <div className="mt-2 text-[11px] font-semibold uppercase tracking-[0.34em] text-[#7f9ad0]">
                    классика · светомузыка · рекорды
                  </div>
                </div>
                <button onClick={() => eng()?.start()} className="btn-neon btn-mag pop-in mt-2 px-8 py-4 text-xs" style={{ animationDelay: "0.5s" }}>
                  ► СТАРТ
                </button>
                <div className="blink-hard font-arcade text-[8px] text-[#9feaff]">НАЖМИ ENTER ИЛИ SPACE</div>
                {hud.high > 0 && (
                  <div className="font-arcade text-[9px] text-nyel" style={{ textShadow: "0 0 10px rgba(255,213,0,0.6)" }}>
                    РЕКОРД: {hud.high.toLocaleString("ru-RU")}
                  </div>
                )}
                <div className="pop-in mt-1 grid grid-cols-2 gap-x-5 gap-y-1.5" style={{ animationDelay: "0.6s" }}>
                  {CONTROLS.map(([k, v]) => (
                    <div key={k} className="flex items-center gap-2">
                      <span className="kbd">{k}</span>
                      <span className="text-[10px] font-medium text-[#7f9ad0]">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ---------- PAUSE ---------- */}
            {hud.state === "paused" && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-5 bg-[rgba(4,6,15,0.85)] backdrop-blur-[2px]">
                <div className="font-arcade text-xl text-ncyan" style={{ textShadow: "0 0 22px rgba(0,240,255,0.8)" }}>
                  ПАУЗА
                </div>
                <div className="hud-num text-xs text-[#7f9ad0]">
                  СЧЁТ {hud.score.toLocaleString("ru-RU")} · УРОВЕНЬ {hud.level}
                </div>
                <button onClick={() => eng()?.togglePause()} className="btn-neon px-7 py-3.5 text-[10px]">
                  ПРОДОЛЖИТЬ
                </button>
                <div className="blink-hard font-arcade text-[8px] text-[#9feaff]">P / ESC</div>
              </div>
            )}

            {/* ---------- GAME OVER ---------- */}
            {hud.state === "over" && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-[rgba(10,3,10,0.86)] p-4 backdrop-blur-[2px]">
                <div className="pop-in font-arcade text-lg leading-relaxed text-nred" style={{ textShadow: "0 0 22px rgba(255,51,85,0.85)" }}>
                  ИГРА
                  <br />
                  ОКОНЧЕНА
                </div>
                {isRecord && (
                  <div className="blink-hard font-arcade text-[10px] text-nyel" style={{ textShadow: "0 0 14px rgba(255,213,0,0.8)" }}>
                    ★ НОВЫЙ РЕКОРД ★
                  </div>
                )}
                <div className="panel-cut pop-in grid grid-cols-2 gap-x-6 gap-y-2 px-5 py-4" style={{ animationDelay: "0.15s" }}>
                  <Stat label="СЧЁТ" value={hud.score.toLocaleString("ru-RU")} accent="#ffd500" big />
                  <Stat label="РЕКОРД" value={hud.high.toLocaleString("ru-RU")} accent="#ff3ddb" big />
                  <Stat label="ЛИНИИ" value={String(hud.lines)} accent="#00ff88" />
                  <Stat label="УРОВЕНЬ" value={String(hud.level)} accent="#00f0ff" />
                  <Stat label="ТЕТРИСЫ" value={String(hud.tetrises)} accent="#ff3ddb" />
                  <Stat label="МАКС КОМБО" value={`×${hud.maxCombo + 1}`} accent="#ffd500" />
                  <Stat label="ФИГУР" value={String(hud.pieces)} />
                  <Stat label="ВРЕМЯ" value={fmtTime(hud.timeMs)} accent="#9feaff" />
                </div>
                <button onClick={() => eng()?.start()} className="btn-neon pop-in px-8 py-4 text-xs" style={{ animationDelay: "0.3s" }}>
                  ► ЕЩЁ РАЗ
                </button>
                <div className="blink-hard font-arcade text-[8px] text-[#9feaff]">ENTER — РЕВАНШ</div>
              </div>
            )}
          </div>

          {/* right panel */}
          <aside className="hidden w-52 flex-col gap-3 md:flex">
            <div className="panel-cut px-4 py-3">
              <span className="panel-label">СЧЁТ</span>
              <div className="hud-num mt-1 text-xl text-nyel" style={{ textShadow: "0 0 16px rgba(255,213,0,0.55)" }}>
                {hud.score.toLocaleString("ru-RU")}
              </div>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-[10px] font-semibold tracking-widest text-[#5d7ec7]">РЕКОРД</span>
                <span className="hud-num text-[10px] text-[#c9b6ff]">{hud.high.toLocaleString("ru-RU")}</span>
              </div>
            </div>

            <div className="panel-cut grid grid-cols-2 gap-3 px-4 py-3">
              <Stat label="УРОВЕНЬ" value={String(hud.level)} accent="#00f0ff" big />
              <Stat label="ЛИНИИ" value={String(hud.lines)} accent="#00ff88" big />
            </div>

            <div className="panel-cut px-4 py-3">
              <div className="flex items-center justify-between">
                <span className="panel-label">КОМБО</span>
                {hud.b2b && (
                  <span className="font-arcade text-[7px] text-norg" style={{ textShadow: "0 0 8px rgba(255,138,0,0.7)" }}>
                    B2B
                  </span>
                )}
              </div>
              <div key={hud.combo} className={`hud-num mt-1 text-lg ${hud.combo >= 1 ? "combo-flash" : ""}`}
                style={{ color: hud.combo >= 1 ? "#ffd500" : "#3d5590", textShadow: hud.combo >= 1 ? "0 0 14px rgba(255,213,0,0.6)" : "none" }}>
                ×{hud.combo + 1}
              </div>
              {hud.danger && (
                <div className="blink-hard mt-1 font-arcade text-[8px] text-nred" style={{ textShadow: "0 0 10px rgba(255,51,85,0.8)" }}>
                  ▲ ОПАСНОСТЬ
                </div>
              )}
            </div>

            <div className="panel-cut px-4 py-3">
              <span className="panel-label">ОЧЕРЕДЬ</span>
              <div className="mt-2 flex flex-col items-center gap-1">
                <PiecePreview id={hud.next[0] ?? null} cell={15} box={4.6} />
                <div className="my-0.5 h-px w-full bg-[rgba(0,240,255,0.15)]" />
                {hud.next.slice(1, 5).map((p, i) => (
                  <div key={i} style={{ opacity: 1 - i * 0.18 }}>
                    <PiecePreview id={p} cell={11} box={4.2} />
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </main>

        {/* ======= touch controls ======= */}
        <div className="pointer-coarse:grid relative z-20 hidden grid-cols-2 gap-3 px-4 pb-4 pt-1">
          <div className="flex gap-2">
            <button className="touch-btn flex h-14 flex-1 items-center justify-center" {...pressDir(-1)} aria-label="влево">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="m14 6-6 6 6 6" /></svg>
            </button>
            <button className="touch-btn flex h-14 flex-1 items-center justify-center" {...pressDir(1)} aria-label="вправо">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="m10 6 6 6-6 6" /></svg>
            </button>
            <button className="touch-btn flex h-14 flex-1 items-center justify-center" {...softBtn} aria-label="вниз">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="m6 10 6 6 6-6" /></svg>
            </button>
          </div>
          <div className="flex gap-2">
            <button className="touch-btn flex h-14 flex-1 items-center justify-center" {...touch((g) => g.holdPiece())} aria-label="удержание">
              <span className="font-arcade text-[9px]">ХОЛД</span>
            </button>
            <button className="touch-btn flex h-14 flex-1 items-center justify-center" {...touch((g) => g.rotate(1))} aria-label="поворот">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 3v5h-5" /></svg>
            </button>
            <button className="touch-btn flex h-14 flex-1 items-center justify-center" {...touch((g) => g.hardDrop())} aria-label="сброс">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M12 3v14m0 0 5-5m-5 5-5-5M5 21h14" /></svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export { PIECE_IDS };
