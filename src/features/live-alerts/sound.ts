/**
 * Alert chimes, synthesised with Web Audio (no files to load). Browsers only allow sound after the person has
 * interacted with the page once, so the first click/key press anywhere "unlocks" audio; until then a chime is
 * silently skipped (the popup still shows). The on/off choice is remembered per browser.
 */
export type ChimeTone = "order" | "attention" | "update";

const KEY = "stockout.alerts.sound";
let ctx: AudioContext | null = null;
let unlockInstalled = false;

function audioContext(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    return null;
  }
  return ctx;
}

export function soundEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* private mode: keep the in-memory default */
  }
}

/** Call once when alerts are mounted: the first gesture resumes the audio context. */
export function installAudioUnlock() {
  if (unlockInstalled || typeof document === "undefined") return;
  unlockInstalled = true;
  const unlock = () => {
    const c = audioContext();
    if (c && c.state === "suspended") void c.resume().catch(() => {});
    if (c?.state === "running") {
      document.removeEventListener("pointerdown", unlock, true);
      document.removeEventListener("keydown", unlock, true);
    }
  };
  document.addEventListener("pointerdown", unlock, true);
  document.addEventListener("keydown", unlock, true);
}

/** Note sequences (Hz, start s, length s): bright rising arpeggio for orders, a firm double tone for attention. */
const TONES: Record<ChimeTone, Array<[number, number, number]>> = {
  order: [[784, 0, 0.18], [988, 0.14, 0.18], [1319, 0.28, 0.42]],
  attention: [[659, 0, 0.22], [523, 0.2, 0.22], [659, 0.5, 0.22], [523, 0.7, 0.3]],
  update: [[880, 0, 0.16], [1175, 0.13, 0.34]],
};

export function playChime(tone: ChimeTone, force = false) {
  if (!force && !soundEnabled()) return;
  const c = audioContext();
  if (!c || c.state !== "running") return;
  const now = c.currentTime + 0.02;
  const master = c.createGain();
  master.gain.value = 0.32;
  master.connect(c.destination);
  for (const [freq, start, len] of TONES[tone]) {
    for (const [mult, level] of [[1, 1], [2, 0.18]] as const) {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = mult === 1 ? "sine" : "triangle";
      osc.frequency.value = freq * mult;
      g.gain.setValueAtTime(0.0001, now + start);
      g.gain.exponentialRampToValueAtTime(level, now + start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + start + len);
      osc.connect(g).connect(master);
      osc.start(now + start);
      osc.stop(now + start + len + 0.05);
    }
  }
}
