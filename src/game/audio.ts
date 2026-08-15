/* Chiptune audio: Korobeiniki lead + bass + hats, plus synth SFX. Pure WebAudio. */

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function freq(note: string): number {
  const letter = note[0];
  let i = 1;
  let acc = 0;
  if (note[i] === "#" || note[i] === "b") {
    acc = note[i] === "#" ? 1 : -1;
    i++;
  }
  const oct = parseInt(note.slice(i), 10);
  const midi = 12 * (oct + 1) + PC[letter] + acc;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// [note, eighths] — null = rest
const MELODY: (readonly [string | null, number])[] = [
  ["E5", 2], ["B4", 1], ["C5", 1], ["D5", 2], ["C5", 1], ["B4", 1],
  ["A4", 2], ["A4", 1], ["C5", 1], ["E5", 2], ["D5", 1], ["C5", 1],
  ["B4", 3], ["C5", 1], ["D5", 2], ["E5", 2],
  ["C5", 2], ["A4", 2], ["A4", 2], [null, 2],
  [null, 1], ["D5", 2], ["F5", 1], ["A5", 2], ["G5", 1], ["F5", 1],
  ["E5", 3], ["C5", 1], ["E5", 2], ["D5", 1], ["C5", 1],
  ["B4", 2], ["B4", 1], ["C5", 1], ["D5", 2], ["E5", 2],
  ["C5", 2], ["A4", 2], ["A4", 2], [null, 2],
];

const BASS_ROOTS = ["E2", "E2", "A2", "B2", "D2", "C2", "B2", "E2"];

export class AudioSys {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  muted = false;

  private playing = false;
  private timer: number | null = null;
  private nextTime = 0;
  private stepIdx = 0;
  private steps: { note: string | null; dur: number }[] = [];
  private bpm = 148;

  ensure() {
    if (!this.ctx) {
      const AC: typeof AudioContext =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.32;
      this.musicBus.connect(this.master);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.55;
      this.sfxBus.connect(this.master);
      this.steps = MELODY.map(([note, e]) => ({
        note,
        dur: (60 / this.bpm / 2) * e,
      }));
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.ctx)
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.02);
    return this.muted;
  }

  setTempo(bpm: number) {
    this.bpm = Math.min(208, Math.max(120, bpm));
    const eighth = 60 / this.bpm / 2;
    let t = 0;
    this.steps = MELODY.map(([note, e]) => {
      const s = { note, dur: eighth * e };
      t += s.dur;
      return s;
    });
    void t;
  }

  /* ---------- SFX ---------- */
  private tone(
    f: number,
    dur: number,
    type: OscillatorType = "square",
    vol = 0.2,
    slideTo?: number,
    delay = 0,
    bus: GainNode | null = null,
  ) {
    if (!this.ctx || !this.sfxBus) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(bus ?? this.sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  private noise(dur: number, vol = 0.2, delay = 0, cutoff = 1800) {
    if (!this.ctx || !this.sfxBus) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(this.sfxBus);
    src.start(t0);
  }

  sfx(name: string, arg = 0) {
    if (!this.ctx) return;
    switch (name) {
      case "move": this.tone(300, 0.035, "square", 0.1); break;
      case "rotate": this.tone(470, 0.05, "square", 0.12); this.tone(700, 0.04, "square", 0.06, undefined, 0.02); break;
      case "soft": this.tone(230, 0.025, "square", 0.06); break;
      case "hard": this.noise(0.12, 0.3, 0, 900); this.tone(150, 0.12, "sine", 0.3, 50); break;
      case "lock": this.tone(190, 0.05, "square", 0.12); break;
      case "hold": this.tone(600, 0.06, "sine", 0.16); this.tone(900, 0.06, "sine", 0.1, undefined, 0.04); break;
      case "clear":
        [523, 659, 784].forEach((f, i) => this.tone(f, 0.09, "square", 0.16, undefined, i * 0.05));
        break;
      case "tetris":
        [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.12, "square", 0.18, undefined, i * 0.055));
        this.noise(0.4, 0.14, 0.05, 4000);
        break;
      case "combo": this.tone(660 + arg * 70, 0.08, "square", 0.14); this.tone(990 + arg * 70, 0.08, "triangle", 0.12, undefined, 0.03); break;
      case "levelup":
        [392, 523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.1, "triangle", 0.2, undefined, i * 0.07));
        break;
      case "b2b": this.tone(880, 0.1, "sawtooth", 0.12); this.tone(1174, 0.14, "sawtooth", 0.12, undefined, 0.08); break;
      case "danger": this.tone(110, 0.16, "sawtooth", 0.08, 90); break;
      case "gameover":
        [392, 330, 262, 196, 131].forEach((f, i) => this.tone(f, 0.28, "sawtooth", 0.14, undefined, i * 0.16));
        this.noise(0.7, 0.1, 0.2, 600);
        break;
      case "ui": this.tone(523, 0.07, "square", 0.14); this.tone(784, 0.09, "square", 0.12, undefined, 0.06); break;
    }
  }

  /* ---------- Music ---------- */
  startMusic() {
    this.ensure();
    if (!this.ctx || this.playing) return;
    this.playing = true;
    this.stepIdx = 0;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 40);
  }

  stopMusic() {
    this.playing = false;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private schedule() {
    if (!this.ctx || !this.musicBus || !this.playing) return;
    const eighth = 60 / this.bpm / 2;
    while (this.nextTime < this.ctx.currentTime + 0.18) {
      const step = this.steps[this.stepIdx % this.steps.length];
      const t = this.nextTime;
      const bar = Math.floor((this.stepIdx % this.steps.length) / 8) % BASS_ROOTS.length;
      const root = BASS_ROOTS[bar];
      // bass: eighth-note pulse, alternating octave
      const bf = freq(root) * (this.stepIdx % 2 === 0 ? 1 : 2);
      this.tone(bf, eighth * 0.85, "triangle", 0.3, undefined, t - this.ctx.currentTime, this.musicBus);
      // hat on off-beats
      if (this.stepIdx % 2 === 1) this.hat(t - this.ctx.currentTime);
      // lead
      if (step.note) {
        this.tone(freq(step.note), step.dur * 0.92, "square", 0.22, undefined, t - this.ctx.currentTime, this.musicBus);
        this.tone(freq(step.note) / 2, step.dur * 0.92, "triangle", 0.06, undefined, t - this.ctx.currentTime, this.musicBus);
      }
      this.nextTime += eighth;
      this.stepIdx++;
    }
  }

  private hat(delay: number) {
    if (!this.ctx || !this.musicBus) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.floor(this.ctx.sampleRate * 0.03);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 6000;
    const g = this.ctx.createGain();
    g.gain.value = 0.09;
    src.connect(hp).connect(g).connect(this.musicBus);
    src.start(t0);
  }
}
