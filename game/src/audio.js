// WebAudio synth: engine hum, pickups, boosts, countdown and finish jingle.
// Everything is generated — no audio files. Starts on first user gesture.

let ctx = null;
let engineOsc = null;
let engineGain = null;
let master = null;

export function initAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  // Little two-stroke engine: sawtooth through a lowpass, pitch follows speed.
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  engineOsc.frequency.value = 55;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 620;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(filter).connect(engineGain).connect(master);
  engineOsc.start();
}

export function setEngine(speedPct, racing) {
  if (!ctx || !engineOsc) return;
  const t = ctx.currentTime;
  engineOsc.frequency.setTargetAtTime(52 + speedPct * 168, t, 0.06);
  engineGain.gain.setTargetAtTime(racing ? 0.045 + speedPct * 0.05 : 0, t, 0.09);
}

function tone(freq, dur, type = 'sine', vol = 0.22, slideTo = null, delay = 0) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur, vol, filterFreq, delay = 0) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.floor(ctx.sampleRate * dur);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = filterFreq;
  const gain = ctx.createGain();
  gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

export function playEvent(type) {
  if (!ctx) return;
  switch (type) {
    case 'count': tone(440, 0.16, 'square', 0.16); break;
    case 'go': tone(880, 0.42, 'square', 0.2); tone(1320, 0.42, 'sine', 0.14); break;
    case 'coin': tone(1568, 0.09, 'sine', 0.16); tone(2093, 0.16, 'sine', 0.14, null, 0.06); break;
    case 'item': tone(784, 0.1, 'triangle', 0.2); tone(1047, 0.12, 'triangle', 0.2, null, 0.08); tone(1319, 0.2, 'triangle', 0.2, null, 0.16); break;
    case 'use-chili': noise(0.55, 0.3, 900); tone(220, 0.5, 'sawtooth', 0.12, 660); break;
    case 'use-shield': tone(523, 0.35, 'sine', 0.2, 1047); break;
    case 'use-ink': tone(392, 0.28, 'sine', 0.18, 131); break;
    case 'use-magnet': tone(1047, 0.3, 'triangle', 0.16, 1568); break;
    case 'drift-boost': noise(0.4, 0.24, 1400); tone(330, 0.38, 'sawtooth', 0.1, 880); break;
    case 'bump': noise(0.14, 0.32, 300); tone(98, 0.16, 'sine', 0.28, 55); break;
    case 'spin': tone(880, 0.6, 'square', 0.13, 220); break;
    case 'shield-block': tone(1568, 0.25, 'sine', 0.2, 2093); break;
    case 'lap': tone(1047, 0.14, 'triangle', 0.2); tone(1568, 0.24, 'triangle', 0.2, null, 0.12); break;
    case 'finish':
      [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0.32, 'triangle', 0.22, null, i * 0.14));
      break;
    default: break;
  }
}
