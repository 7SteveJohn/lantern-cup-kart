// LANTERN CUP race logic: karts, items, laps, standings. Pure and DOM-free
// so the whole race can be simulated headlessly in Node tests; the browser
// renderer only reads this state.
//
// Distances (`dist`) are world units along the track from the start line,
// negative on the starting grid, and keep growing past TRACK_LEN each lap.
// Lateral position `x` is in road half-widths: -1..1 is on the stone road,
// beyond that is the stall-side shoulder (slow).

import { SEG_LEN, SEGMENTS, TRACK_LEN, LAPS, segmentAt, curveAhead, hash01 } from './track.js';

export const MAX_SPEED = 12000;
export const BOOST_SPEED = 17400;
const ACCEL = 6200;
const BRAKE = 15000;
const COAST = 2600;
const OFFROAD_LIMIT = 4300;
const RACE_DIST = LAPS * TRACK_LEN;

export const ITEMS = ['chili', 'shield', 'ink', 'magnet'];
export const ITEM_LABEL = {
  chili: 'CHILI BOOST',
  shield: 'PEARL SHIELD',
  ink: 'SQUID INK',
  magnet: 'COIN MAGNET',
};

// name, body colour, accent, helmet — the night-market paddock.
const ROSTER = [
  { name: 'YOU', body: '#e63b2e', accent: '#ffd23e', helmet: '#fff3d6', skill: 1 },
  { name: 'MIMI', body: '#ff6fa5', accent: '#ffffff', helmet: '#7a1f3d', skill: 0.965 },
  { name: 'BAO', body: '#12b5a5', accent: '#ffe9a8', helmet: '#0b4f4a', skill: 0.955 },
  { name: 'TANG', body: '#ff8a1e', accent: '#5b2a86', helmet: '#fff3d6', skill: 0.945 },
  { name: 'MEI', body: '#8b5cf6', accent: '#ffd23e', helmet: '#2c1656', skill: 0.935 },
  { name: 'KAI', body: '#2e7de6', accent: '#ffffff', helmet: '#10294d', skill: 0.925 },
  { name: 'NANA', body: '#3fbf4f', accent: '#fff3d6', helmet: '#14532d', skill: 0.915 },
  { name: 'FUFU', body: '#f2c41c', accent: '#e63b2e', helmet: '#6b4e00', skill: 0.905 },
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Signed shortest distance from b to a around the loop.
export function wrapDelta(a, b) {
  let d = (a - b) % TRACK_LEN;
  if (d > TRACK_LEN / 2) d -= TRACK_LEN;
  if (d < -TRACK_LEN / 2) d += TRACK_LEN;
  return d;
}

function buildPickups() {
  const boxes = [];
  const coins = [];
  const n = SEGMENTS.length;
  for (let seg = 80; seg < n; seg += 230) {
    for (const x of [-0.55, 0, 0.55]) {
      boxes.push({ dist: seg * SEG_LEN, x, taken: false, respawnT: 0, spin: hash01(seg) * 6.28 });
    }
  }
  for (let seg = 40; seg < n; seg += 52) {
    const baseX = (hash01(seg * 3 + 1) - 0.5) * 1.1;
    for (let i = 0; i < 6; i++) {
      coins.push({
        dist: (seg + i * 2) * SEG_LEN,
        homeDist: (seg + i * 2) * SEG_LEN,
        x: baseX + Math.sin(i / 5 * Math.PI) * 0.35,
        homeX: baseX + Math.sin(i / 5 * Math.PI) * 0.35,
        taken: false, respawnT: 0, pull: -1,
      });
    }
  }
  return { boxes, coins };
}

export function createRace(seed = 7) {
  const rng = mulberry32(seed);
  const karts = ROSTER.map((r, i) => {
    // Grid: two columns behind the line, player last on the left,
    // FUFU alongside on the right of the back row.
    const SLOTS = [[3, -0.55], [0, -0.55], [0, 0.55], [1, -0.55],
      [1, 0.55], [2, -0.55], [2, 0.55], [3, 0.55]];
    const [row, col] = SLOTS[i];
    const extra = 0;
    return {
      id: i,
      ...r,
      isPlayer: i === 0,
      dist: -1750 - row * 1350 - (i === 0 ? 60 : 0) - extra,
      x: col,
      speed: 0,
      steerVis: 0,
      item: null,
      itemUseT: 0,
      boostT: 0,
      shieldT: 0,
      magnetT: 0,
      spinT: 0,
      spinAngle: 0,
      drifting: false,
      driftCharge: 0,
      driftDir: 0,
      offroad: false,
      coins: 0,
      finished: false,
      finishTime: null,
      lap: 1,
      laneBias: (rng() - 0.5) * 0.7,
      wobble: rng() * 6.28,
      bumpT: 0,
    };
  });
  const { boxes, coins } = buildPickups();
  return {
    phase: 'title', // title | countdown | racing | paused | finished
    pausedFrom: null,
    countdownT: 0,
    countdownShown: 4,
    time: 0,
    seed,
    rng,
    karts,
    player: karts[0],
    boxes,
    coins,
    slicks: [],
    events: [],
    popups: [],
    standings: [...karts],
    playerPos: 8,
    lapStart: 0,
    lastLap: null,
    bestLap: null,
    message: '',
    messageT: 0,
  };
}

export function startRace(state) {
  state.phase = 'countdown';
  state.countdownT = 3.4;
  state.countdownShown = 4;
  state.time = 0;
  state.lapStart = 0;
}

export function togglePause(state) {
  if (state.phase === 'racing' || state.phase === 'countdown') {
    state.pausedFrom = state.phase;
    state.phase = 'paused';
    return true;
  }
  if (state.phase === 'paused') {
    state.phase = state.pausedFrom || 'racing';
    return true;
  }
  return false;
}

function emit(state, type, kart, extra = {}) {
  state.events.push({ type, kartId: kart ? kart.id : -1, ...extra });
}

function popup(state, text, color = '#ffd23e') {
  state.popups.push({ text, color, t: 0 });
  if (state.popups.length > 3) state.popups.shift();
}

function grantItem(state, kart) {
  // Karts further back draw stronger items more often.
  const pos = state.standings.indexOf(kart) + 1;
  const weights = pos >= 6
    ? [['chili', 0.42], ['magnet', 0.26], ['shield', 0.17], ['ink', 0.15]]
    : pos >= 3
      ? [['chili', 0.3], ['shield', 0.28], ['ink', 0.24], ['magnet', 0.18]]
      : [['ink', 0.34], ['shield', 0.3], ['chili', 0.2], ['magnet', 0.16]];
  let r = state.rng();
  let item = 'chili';
  for (const [name, w] of weights) {
    if (r < w) { item = name; break; }
    r -= w;
  }
  kart.item = item;
  kart.itemUseT = 1 + state.rng() * 3.5;
  if (kart.isPlayer) {
    popup(state, ITEM_LABEL[item] + '!', '#7df9ff');
    emit(state, 'item', kart, { item });
  }
}

export function useItem(state, kart) {
  if (!kart.item || kart.finished) return false;
  const item = kart.item;
  kart.item = null;
  if (item === 'chili') {
    kart.boostT = Math.max(kart.boostT, 2.6);
    if (kart.isPlayer) popup(state, 'CHILI BOOST!', '#ff8a5c');
  } else if (item === 'shield') {
    kart.shieldT = 9;
    if (kart.isPlayer) popup(state, 'PEARL SHIELD UP', '#a8ecff');
  } else if (item === 'ink') {
    state.slicks.push({
      dist: ((kart.dist - 1000) % TRACK_LEN + TRACK_LEN) % TRACK_LEN,
      x: kart.x, owner: kart.id, ttl: 26, armT: 1.6,
    });
    if (kart.isPlayer) popup(state, 'INK SLICK DROPPED', '#c9a7ff');
  } else if (item === 'magnet') {
    kart.magnetT = 8;
    if (kart.isPlayer) popup(state, 'COIN MAGNET ON', '#ffe066');
  }
  emit(state, 'use-' + item, kart);
  return true;
}

function spinKart(state, kart, cause) {
  if (kart.shieldT > 0) {
    kart.shieldT = 0;
    emit(state, 'shield-block', kart);
    if (kart.isPlayer) popup(state, 'SHIELD BLOCKED IT!', '#a8ecff');
    return;
  }
  kart.spinT = 1.5;
  kart.drifting = false;
  kart.driftCharge = 0;
  emit(state, 'spin', kart, { cause });
  if (kart.isPlayer) popup(state, 'SPUN OUT!', '#ff6b6b');
}

function updateStandings(state) {
  const sorted = [...state.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.dist - a.dist;
  });
  state.standings = sorted;
  state.playerPos = sorted.indexOf(state.player) + 1;
}

function drivePlayer(state, kart, input, dt) {
  const seg = segmentAt(kart.dist);
  const speedPct = kart.speed / MAX_SPEED;
  const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  kart.steerVis += (steer - kart.steerVis) * Math.min(1, dt * 10);

  const wantDrift = input.drift && steer !== 0 && kart.speed > MAX_SPEED * 0.5 && kart.spinT <= 0;
  if (wantDrift && !kart.drifting) {
    kart.drifting = true;
    kart.driftDir = steer;
    kart.driftCharge = 0;
  }
  if (kart.drifting) {
    if (!input.drift || kart.speed < MAX_SPEED * 0.32) {
      if (kart.driftCharge > 0.55) {
        kart.boostT = Math.max(kart.boostT, kart.driftCharge > 1.2 ? 1.5 : 0.9);
        emit(state, 'drift-boost', kart);
        popup(state, 'DRIFT BOOST!', '#ffb35c');
      }
      kart.drifting = false;
      kart.driftCharge = 0;
    } else {
      kart.driftCharge = Math.min(1.7, kart.driftCharge + dt);
    }
  }

  const steerRate = 2.05 * (0.35 + 0.65 * Math.min(1, speedPct)) * (kart.drifting ? 1.45 : 1);
  if (kart.spinT <= 0) kart.x += steer * steerRate * dt;
  // Centrifugal push throws the kart wide on bends.
  kart.x -= seg.curve * speedPct * dt * 0.235;
  kart.x = Math.max(-2.1, Math.min(2.1, kart.x));
  kart.offroad = Math.abs(kart.x) > 1.04;

  const boosting = kart.boostT > 0;
  let limit = boosting ? BOOST_SPEED : MAX_SPEED;
  if (kart.offroad && !boosting) limit = OFFROAD_LIMIT;
  if (input.up && kart.speed < limit) kart.speed += ACCEL * dt * (boosting ? 1.5 : 1);
  else if (input.down) kart.speed -= BRAKE * dt;
  else if (!input.up) kart.speed -= COAST * dt;
  if (kart.drifting) kart.speed -= 900 * dt;
  if (kart.spinT > 0) kart.speed -= kart.speed * 2.4 * dt;
  // Bleed off any speed above the current limit (boost ending, shoulder).
  if (kart.speed > limit) kart.speed = Math.max(limit, kart.speed - 15000 * dt);
  kart.speed = Math.max(0, kart.speed);
}

function driveAI(state, kart, dt) {
  const curve = curveAhead(kart.dist);
  const playerGap = kart.dist - state.player.dist;
  let rubber = 1;
  if (playerGap < -26000) rubber = 1.045;
  else if (playerGap > 26000) rubber = 0.965;
  let target = MAX_SPEED * kart.skill * rubber;
  target *= 1 - Math.min(0.34, Math.abs(curve) * 0.05);
  if (kart.boostT > 0) target = BOOST_SPEED * 0.97;
  if (kart.spinT > 0) target = MAX_SPEED * 0.12;
  if (kart.finished) target = MAX_SPEED * 0.55;

  const accel = kart.speed < target ? ACCEL * 0.82 : BRAKE * 0.7;
  kart.speed += Math.sign(target - kart.speed) * Math.min(Math.abs(target - kart.speed), accel * dt);
  kart.speed = Math.max(0, kart.speed);

  // Racing line: lean into the bend, wander a little, dodge the kart ahead.
  let desired = Math.max(-0.78, Math.min(0.78, -curve * 0.1 + kart.laneBias * 0.5
    + Math.sin(state.time * 0.35 + kart.wobble) * 0.18));
  for (const other of state.karts) {
    if (other === kart) continue;
    const ahead = other.dist - kart.dist;
    if (ahead > 0 && ahead < 1500 && Math.abs(other.x - kart.x) < 0.42) {
      desired = Math.max(-0.85, Math.min(0.85, other.x + (kart.x <= other.x ? -0.62 : 0.62)));
    }
  }
  const dx = desired - kart.x;
  kart.x += Math.max(-1.5 * dt, Math.min(1.5 * dt, dx * dt * 1.7));
  kart.steerVis = Math.max(-1, Math.min(1, dx * 2.2));
  kart.offroad = Math.abs(kart.x) > 1.04;

  if (kart.item && kart.spinT <= 0 && !kart.finished) {
    kart.itemUseT -= dt;
    if (kart.itemUseT <= 0) useItem(state, kart);
  }
}

function collideKarts(state, dt) {
  const karts = state.karts;
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i];
      const b = karts[j];
      const dd = a.dist - b.dist;
      if (Math.abs(dd) > 720) continue;
      const dx = a.x - b.x;
      if (Math.abs(dx) > 0.36) continue;
      const push = (dx === 0 ? (i % 2 ? 1 : -1) : Math.sign(dx)) * dt * 1.9;
      a.x = Math.max(-2.1, Math.min(2.1, a.x + push));
      b.x = Math.max(-2.1, Math.min(2.1, b.x - push));
      const slower = a.speed < b.speed ? a : b;
      const faster = slower === a ? b : a;
      if (Math.abs(dd) < 480 && faster.speed > slower.speed + 900) {
        faster.speed = slower.speed + 900;
        if (faster.isPlayer || slower.isPlayer) {
          if (state.player.bumpT <= 0) {
            emit(state, 'bump', state.player);
            state.player.bumpT = 0.35;
          }
        }
      }
    }
  }
}

function pickups(state, dt) {
  for (const box of state.boxes) {
    if (box.taken) {
      box.respawnT -= dt;
      if (box.respawnT <= 0) box.taken = false;
      continue;
    }
    for (const kart of state.karts) {
      if (kart.item || kart.finished) continue;
      if (Math.abs(wrapDelta(kart.dist, box.dist)) < 300 && Math.abs(kart.x - box.x) < 0.3) {
        box.taken = true;
        box.respawnT = 7;
        grantItem(state, kart);
        break;
      }
    }
  }
  for (const coin of state.coins) {
    if (coin.taken) {
      coin.respawnT -= dt;
      if (coin.respawnT <= 0) {
        coin.taken = false;
        coin.dist = coin.homeDist;
        coin.x = coin.homeX;
        coin.pull = -1;
      }
      continue;
    }
    if (coin.pull >= 0) {
      const kart = state.karts[coin.pull];
      const dd = wrapDelta(kart.dist, coin.dist);
      coin.dist += dd * Math.min(1, dt * 7);
      coin.x += (kart.x - coin.x) * Math.min(1, dt * 7);
      if (Math.abs(dd) < 320 && Math.abs(kart.x - coin.x) < 0.3) {
        collectCoin(state, kart, coin);
      }
      continue;
    }
    for (const kart of state.karts) {
      if (kart.finished) continue;
      const dd = wrapDelta(kart.dist, coin.dist);
      if (kart.magnetT > 0 && Math.abs(dd) < 2400 && Math.abs(kart.x - coin.x) < 1.5) {
        coin.pull = kart.id;
        break;
      }
      if (Math.abs(dd) < 300 && Math.abs(kart.x - coin.x) < 0.3) {
        collectCoin(state, kart, coin);
        break;
      }
    }
  }
}

function collectCoin(state, kart, coin) {
  coin.taken = true;
  coin.respawnT = 45;
  coin.pull = -1;
  kart.coins += 1;
  if (kart.isPlayer) emit(state, 'coin', kart, { coins: kart.coins });
}

function slicksStep(state, dt) {
  for (const slick of state.slicks) {
    slick.ttl -= dt;
    slick.armT -= dt;
    if (slick.ttl <= 0) continue;
    for (const kart of state.karts) {
      if (kart.spinT > 0 || kart.finished) continue;
      if (kart.id === slick.owner && slick.armT > 0) continue;
      if (Math.abs(wrapDelta(kart.dist, slick.dist)) < 340
        && Math.abs(kart.x - slick.x) < 0.3 && kart.speed > 3200) {
        spinKart(state, kart, 'ink');
        slick.ttl = 0;
        break;
      }
    }
  }
  state.slicks = state.slicks.filter((s) => s.ttl > 0);
}

const NO_INPUT = { up: false, down: false, left: false, right: false, drift: false, useItem: false };

export function stepRace(state, input = NO_INPUT, dt = 1 / 60) {
  for (const p of state.popups) p.t += dt;
  state.popups = state.popups.filter((p) => p.t < 2.2);
  if (state.messageT > 0) state.messageT -= dt;

  if (state.phase === 'countdown') {
    state.countdownT -= dt;
    const shown = Math.ceil(state.countdownT - 0.4);
    if (shown !== state.countdownShown && shown >= 0) {
      state.countdownShown = shown;
      emit(state, shown === 0 ? 'go' : 'count', null, { n: shown });
    }
    if (state.countdownT <= 0.4) {
      state.phase = 'racing';
      state.message = 'GO!';
      state.messageT = 1.1;
    }
    return state;
  }
  if (state.phase !== 'racing') return state;

  state.time += dt;
  const player = state.player;

  if (input.useItem) useItem(state, player);
  drivePlayer(state, player, input, dt);
  for (const kart of state.karts) {
    if (!kart.isPlayer) driveAI(state, kart, dt);
  }
  collideKarts(state, dt);

  for (const kart of state.karts) {
    kart.dist += kart.speed * dt;
    kart.boostT = Math.max(0, kart.boostT - dt);
    kart.shieldT = Math.max(0, kart.shieldT - dt);
    kart.magnetT = Math.max(0, kart.magnetT - dt);
    kart.bumpT = Math.max(0, kart.bumpT - dt);
    if (kart.spinT > 0) {
      kart.spinT -= dt;
      kart.spinAngle += dt * 9;
    } else {
      kart.spinAngle = 0;
    }
    const lap = kart.dist < 0 ? 1 : Math.min(LAPS, Math.floor(kart.dist / TRACK_LEN) + 1);
    if (kart.isPlayer && lap !== kart.lap && !kart.finished) {
      const lapTime = state.time - state.lapStart;
      state.lastLap = lapTime;
      state.bestLap = state.bestLap === null ? lapTime : Math.min(state.bestLap, lapTime);
      state.lapStart = state.time;
      state.message = lap === LAPS ? 'FINAL LAP!' : `LAP ${lap}`;
      state.messageT = 1.6;
      emit(state, 'lap', kart, { lap });
    }
    kart.lap = lap;
    if (!kart.finished && kart.dist >= RACE_DIST) {
      kart.finished = true;
      kart.finishTime = state.time;
      emit(state, 'finish', kart);
      if (kart.isPlayer) {
        state.phase = 'finished';
        state.message = 'FINISH!';
        state.messageT = 3;
      }
    }
  }

  pickups(state, dt);
  slicksStep(state, dt);
  updateStandings(state);
  return state;
}

// Final table: finishers by time, the rest by projected time at current pace.
export function finalStandings(state) {
  return [...state.karts].map((kart) => {
    let time = kart.finishTime;
    if (time === null) {
      const remaining = Math.max(0, RACE_DIST - kart.dist);
      const pace = Math.max(4200, kart.speed);
      time = state.time + remaining / pace;
    }
    return { kart, time, projected: kart.finishTime === null };
  }).sort((a, b) => a.time - b.time);
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !isFinite(seconds)) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export { TRACK_LEN, LAPS, SEG_LEN };
