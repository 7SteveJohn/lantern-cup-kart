// LANTERN CUP entry point: input, fixed-step loop, screens, and the staged
// ?shot= scenes used for screenshots (deterministic, physics frozen).

import {
  createRace, startRace, togglePause, stepRace, TRACK_LEN,
} from './logic.js';
import { SEGMENTS } from './track.js';
import {
  W, H, renderScene, drawHUD, drawTitle, drawCountdown, drawPause,
  drawFinish, getButtons, burstConfetti,
} from './render.js';
import { initAudio, setEngine, playEvent } from './audio.js';

const canvas = document.getElementById('game');
canvas.width = W;
canvas.height = H;
const ctx = canvas.getContext('2d');

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 7);
const shot = params.get('shot');

let state = createRace(seed);
const input = { up: false, down: false, left: false, right: false, drift: false, useItem: false };
let hoverId = null;
let confettiDone = false;

function reset(toTitle) {
  state = createRace(seed);
  confettiDone = false;
  if (!toTitle) startRace(state);
}

// ---- staged screenshot scenes ---------------------------------------------
function stageShot(name) {
  const s = createRace(7);
  const p = s.player;
  if (name === 'grid') {
    s.phase = 'countdown';
    s.countdownT = 3.4;
    s.countdownShown = 3;
    p.speed = 0;
  } else if (name === 'chase') {
    s.phase = 'racing';
    s.time = 74.2;
    p.dist = TRACK_LEN + 168 * 200; // lap 2, lantern arch just ahead
    p.x = -0.08;
    p.speed = 14200;
    p.boostT = 2.2;
    p.item = 'chili';
    p.coins = 12;
    p.lap = 2;
    const ahead = [[2850, -0.45], [5050, 0.48]];
    const behind = [[-4200, 0.5], [-7800, -0.5], [-12500, 0.2], [-19000, -0.3], [26000, 0.1]];
    s.karts.slice(1).forEach((kart, i) => {
      const spot = i < ahead.length ? ahead[i] : behind[i - ahead.length];
      kart.dist = p.dist + spot[0];
      kart.x = spot[1];
      kart.speed = 10200;
      kart.lap = 2;
    });
    s.bestLap = 71.4;
    stepRace(s, {}, 0.0001);
    p.boostT = 2.2;
    p.item = 'chili';
    s.popups.push({ text: 'CHILI BOOST!', color: '#ff8a5c', t: 0.4 });
  } else if (name === 'drift') {
    s.phase = 'racing';
    s.time = 118.6;
    // The ferris-wheel hairpin: find the sharpest right-hander.
    let hairpin = 0;
    SEGMENTS.forEach((seg, i) => { if (seg.curve > SEGMENTS[hairpin].curve) hairpin = i; });
    p.dist = TRACK_LEN * 2 + (hairpin - 6) * 200;
    p.x = 0.34;
    p.speed = 10100;
    p.drifting = true;
    p.driftDir = 1;
    p.driftCharge = 1.08;
    p.steerVis = 1;
    p.shieldT = 6.4;
    p.item = 'ink';
    p.coins = 21;
    p.lap = 3;
    s.message = 'FINAL LAP!';
    s.messageT = 1.5;
    s.slicks.push({
      dist: ((p.dist - 2100) % TRACK_LEN + TRACK_LEN) % TRACK_LEN,
      x: 0.15, owner: 0, ttl: 20, armT: 0,
    });
    // A rival's slick waiting on the racing line ahead.
    s.slicks.push({
      dist: ((p.dist + 2150) % TRACK_LEN + TRACK_LEN) % TRACK_LEN,
      x: -0.64, owner: 1, ttl: 20, armT: 0,
    });
    const spots = [[4600, -0.45], [8600, 0.3], [-3600, -0.55], [-8200, 0.45],
      [-15000, -0.2], [24000, 0], [-24000, 0.3]];
    s.karts.slice(1).forEach((kart, i) => {
      kart.dist = p.dist + spots[i][0];
      kart.x = spots[i][1];
      kart.speed = 9800;
      kart.lap = 3;
    });
    s.bestLap = 69.8;
    stepRace(s, {}, 0.0001);
    s.popups.length = 0;
    s.events.length = 0;
    p.boostT = 0;
    s.message = 'FINAL LAP!';
    s.messageT = 1.5;
    p.drifting = true;
    p.driftCharge = 1.08;
    p.shieldT = 6.4;
    p.item = 'ink';
    s.popups.push({ text: 'DRIFT BOOST READY!', color: '#ffb35c', t: 0.5 });
  } else if (name === 'finish') {
    s.phase = 'finished';
    s.time = 132.4;
    p.dist = TRACK_LEN * 3 - 5400;
    p.x = 0;
    p.speed = 11800;
    p.boostT = 1.6;
    p.coins = 27;
    p.lap = 3;
    p.finished = true;
    p.finishTime = 132.4;
    const gaps = [5200, 9800, 15400, 22100, 30500, 39800, 51200];
    s.karts.slice(1).forEach((kart, i) => {
      kart.dist = p.dist - gaps[i];
      kart.x = [-0.4, 0.42, -0.2, 0.3, -0.5, 0.15, -0.1][i];
      kart.speed = 10400 - i * 320;
      kart.lap = 3;
    });
    s.playerPos = 1;
    burstConfetti(170);
  }
  return s;
}

if (shot) state = stageShot(shot);

// ---- input ------------------------------------------------------------------
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ShiftLeft: 'drift', ShiftRight: 'drift',
};
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  initAudio();
  if (KEYMAP[e.code]) input[KEYMAP[e.code]] = true;
  if (e.code === 'Space' && !e.repeat) input.useItem = true;
  if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) togglePause(state);
  if (e.code === 'Enter' && !e.repeat) {
    if (state.phase === 'title') startRace(state);
    else if (state.phase === 'finished') reset(false);
    else if (state.phase === 'paused') togglePause(state);
  }
});
window.addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) input[KEYMAP[e.code]] = false;
});

function canvasPos(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) / rect.width * W,
    y: (e.clientY - rect.top) / rect.height * H,
  };
}
canvas.addEventListener('mousemove', (e) => {
  const pos = canvasPos(e);
  const hit = getButtons(state.phase).find((b) =>
    pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h);
  hoverId = hit ? hit.id : null;
  canvas.style.cursor = hit ? 'pointer' : 'default';
});
canvas.addEventListener('click', (e) => {
  initAudio();
  const pos = canvasPos(e);
  const hit = getButtons(state.phase).find((b) =>
    pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h);
  if (!hit) return;
  if (hit.id === 'start') startRace(state);
  else if (hit.id === 'resume') togglePause(state);
  else if (hit.id === 'restart' || hit.id === 'again') reset(false);
});

// ---- main loop ----------------------------------------------------------------
let last = performance.now();
let accumulator = 0;
const STEP = 1 / 60;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  if (!shot) {
    accumulator += dt;
    while (accumulator >= STEP) {
      stepRace(state, input, STEP);
      input.useItem = false;
      accumulator -= STEP;
    }
    for (const ev of state.events) {
      if (ev.kartId === 0 || ev.kartId === -1) playEvent(ev.type);
      if (ev.type === 'finish' && ev.kartId === 0 && !confettiDone) {
        burstConfetti(170);
        confettiDone = true;
      }
    }
    state.events.length = 0;
    setEngine(state.player.speed / 12000, state.phase === 'racing' || state.phase === 'countdown');
  }

  renderScene(ctx, state, t, shot ? Math.min(dt, 1 / 30) : dt);
  if (state.phase === 'title') {
    drawTitle(ctx, state, t, hoverId);
  } else if (state.phase === 'finished') {
    drawFinish(ctx, state, t, dt, hoverId);
  } else {
    drawHUD(ctx, state, t);
    if (state.phase === 'countdown') drawCountdown(ctx, state, t);
    if (state.phase === 'paused') drawPause(ctx, state, t, hoverId);
  }
}
requestAnimationFrame(frame);

// Hooks for the capture/drive script and curious consoles.
window.__lantern = {
  summary() {
    return {
      phase: state.phase,
      time: state.time,
      lap: state.player.lap,
      pos: state.playerPos,
      speed: Math.round(state.player.speed),
      dist: Math.round(state.player.dist),
      item: state.player.item,
      coins: state.player.coins,
      finished: state.player.finished,
    };
  },
  start() { startRace(state); },
  press(code, down = true) {
    if (KEYMAP[code]) input[KEYMAP[code]] = down;
    if (code === 'Space' && down) input.useItem = true;
    if (code === 'KeyP' && down) togglePause(state);
  },
  give(item) { state.player.item = item; },
  teleport(dist) { state.player.dist = dist; },
  get state() { return state; },
};
