// Kratki 8-bit zvuci (WebAudio, bez fajlova). Iskljucuju se u zaglavlju igre.
const KEY = 'hzs-th-muted';
let ctx: AudioContext | null = null;

export const isMuted = () => localStorage.getItem(KEY) === '1';
export const setMuted = (m: boolean) => localStorage.setItem(KEY, m ? '1' : '0');

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'square', vol = 0.06) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
  gain.gain.setValueAtTime(vol, ctx.currentTime + start);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(ctx.currentTime + start);
  osc.stop(ctx.currentTime + start + dur + 0.02);
}

function play(notes: [number, number, number][], type?: OscillatorType) {
  if (isMuted()) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    for (const [f, s, d] of notes) tone(f, s, d, type);
  } catch {
    // bez zvuka
  }
}

export const sfx = {
  move: () => play([[660, 0, 0.05]]),
  select: () => play([[523, 0, 0.08], [784, 0.08, 0.08], [1047, 0.16, 0.16]]),
  error: () => play([[220, 0, 0.12], [165, 0.12, 0.2]], 'sawtooth'),
  success: () => play([[523, 0, 0.1], [659, 0.1, 0.1], [784, 0.2, 0.1], [1047, 0.3, 0.3]]),
  fanfare: () =>
    play([
      [523, 0, 0.12], [523, 0.12, 0.12], [523, 0.24, 0.12], [698, 0.36, 0.4],
      [622, 0.76, 0.12], [698, 0.88, 0.12], [784, 1.0, 0.6],
    ]),
};
