// Tiny generated soundscape: no audio files, everything is synthesised.
// A soft pad chord under the maze, chimes for shards, a low thud for wisps.

let ctx = null;
let master = null;
let padNodes = [];

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  return ctx;
}

function tone(freq, dur, type = 'sine', gain = 0.15, when = 0, glideTo = null) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

export const sfx = {
  step() { tone(180 + Math.random() * 40, 0.07, 'triangle', 0.03); },
  bump() { tone(90, 0.12, 'sine', 0.08); },
  shard(n) {
    const scale = [523.25, 659.25, 783.99, 1046.5];
    tone(scale[n % scale.length], 0.7, 'sine', 0.16);
    tone(scale[n % scale.length] * 2, 0.5, 'sine', 0.05, 0.03);
  },
  gateOpen() { [392, 523.25, 659.25, 783.99].forEach((f, i) => tone(f, 0.9, 'triangle', 0.12, i * 0.12)); },
  wisp() { tone(220, 0.45, 'sawtooth', 0.06, 0, 110); tone(440, 0.3, 'sine', 0.08, 0, 220); },
  win() { [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, 1.1, 'triangle', 0.13, i * 0.14)); },
  click() { tone(660, 0.08, 'sine', 0.06); },
};

// Slow breathing pad; root changes with the level theme.
export function startPad(root = 130.81) {
  if (!ctx) return;
  stopPad();
  const ratios = [1, 1.5, 2, 2.52];
  padNodes = ratios.map((r, i) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    osc.type = i < 2 ? 'sine' : 'triangle';
    osc.frequency.value = root * r;
    g.gain.value = 0.022;
    lfo.frequency.value = 0.07 + i * 0.03;
    lfoGain.gain.value = 0.012;
    lfo.connect(lfoGain).connect(g.gain);
    osc.connect(g).connect(master);
    osc.start(); lfo.start();
    return { osc, lfo, g };
  });
}

export function stopPad() {
  for (const n of padNodes) { try { n.osc.stop(); n.lfo.stop(); } catch { /* already stopped */ } }
  padNodes = [];
}
