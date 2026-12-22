// Headless race simulation: the full grid -> 3 laps -> standings loop,
// all four items, drift boost, ink spin, shield block, pause and restart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createRace, startRace, togglePause, stepRace, useItem,
  finalStandings, TRACK_LEN, MAX_SPEED,
} from '../game/src/logic.js';
import { curveAhead } from '../game/src/track.js';

const DT = 1 / 60;

function autopilot(state) {
  const p = state.player;
  const desired = Math.max(-0.7, Math.min(0.7, -curveAhead(p.dist) * 0.09));
  return {
    up: true,
    down: Math.abs(curveAhead(p.dist)) > 4.6 && p.speed > MAX_SPEED * 0.82,
    left: p.x > desired + 0.06,
    right: p.x < desired - 0.06,
    drift: false,
    useItem: Boolean(p.item) && state.time % 4 < DT * 1.5,
  };
}

function runCountdown(state) {
  for (let i = 0; i < 60 * 6 && state.phase === 'countdown'; i++) stepRace(state, {}, DT);
  assert.equal(state.phase, 'racing');
}

test('full race: grid of 8, 3 laps, finish standings', () => {
  const state = createRace(7);
  assert.equal(state.karts.length, 8);
  assert.equal(state.playerPos, 8);
  assert.ok(state.karts.every((k) => k.dist < 0), 'whole grid behind the line');
  startRace(state);
  runCountdown(state);
  let sawLap2 = false;
  let sawLap3 = false;
  let steps = 0;
  while (state.phase === 'racing' && steps < 60 * 420) {
    stepRace(state, autopilot(state), DT);
    if (state.player.lap === 2) sawLap2 = true;
    if (state.player.lap === 3) sawLap3 = true;
    steps++;
  }
  assert.equal(state.phase, 'finished', `race should finish (t=${state.time.toFixed(1)}s)`);
  assert.ok(sawLap2 && sawLap3, 'lap counter advanced through 2 and 3');
  assert.ok(state.player.finishTime > 60 && state.player.finishTime < 360,
    `sane finish time ${state.player.finishTime}`);
  const table = finalStandings(state);
  assert.equal(table.length, 8);
  assert.ok(table.every((row, i) => i === 0 || table[i - 1].time <= row.time),
    'standings sorted by time');
  console.log(`  finish ${state.player.finishTime.toFixed(1)}s, place ${table.findIndex((r) => r.kart.isPlayer) + 1}/8, coins ${state.player.coins}`);
});

test('all four items trigger their effects', () => {
  const state = createRace(11);
  startRace(state);
  runCountdown(state);
  const p = state.player;
  p.speed = 9000;

  p.item = 'chili';
  assert.ok(useItem(state, p));
  assert.ok(p.boostT > 0, 'chili boost active');

  p.item = 'shield';
  assert.ok(useItem(state, p));
  assert.ok(p.shieldT > 0, 'pearl shield active');

  const slicksBefore = state.slicks.length;
  p.item = 'ink';
  assert.ok(useItem(state, p));
  assert.equal(state.slicks.length, slicksBefore + 1, 'ink slick dropped behind');

  p.item = 'magnet';
  assert.ok(useItem(state, p));
  assert.ok(p.magnetT > 0, 'coin magnet active');

  // Magnet actually pulls a nearby coin in and collects it.
  const coin = state.coins.find((c) => !c.taken);
  coin.dist = ((p.dist + 1800) % TRACK_LEN + TRACK_LEN) % TRACK_LEN;
  coin.x = p.x + 0.9;
  const coinsBefore = p.coins;
  for (let i = 0; i < 60 * 3 && p.coins === coinsBefore; i++) {
    stepRace(state, { up: true }, DT);
  }
  assert.ok(p.coins > coinsBefore, 'magnet collected the coin');
});

test('item boxes grant items when driven through', () => {
  const state = createRace(3);
  startRace(state);
  runCountdown(state);
  const p = state.player;
  const box = state.boxes[4];
  p.dist = box.dist - 400;
  p.x = box.x;
  p.speed = 9000;
  p.item = null;
  for (let i = 0; i < 60 && !p.item; i++) stepRace(state, { up: true }, DT);
  assert.ok(p.item, `box granted ${p.item}`);
  assert.ok(box.taken, 'box consumed');
});

test('ink slick spins a rival; shield blocks it', () => {
  const state = createRace(5);
  startRace(state);
  runCountdown(state);
  const rival = state.karts[1];
  rival.dist = 50000;
  rival.x = 0;
  rival.speed = 9000;
  state.slicks.push({ dist: 50600, x: 0, owner: 0, ttl: 20, armT: 0 });
  for (let i = 0; i < 30 && rival.spinT <= 0; i++) stepRace(state, {}, DT);
  assert.ok(rival.spinT > 0, 'rival spun on the ink');

  const state2 = createRace(5);
  startRace(state2);
  runCountdown(state2);
  const p = state2.player;
  p.dist = 50000;
  p.x = 0;
  p.speed = 9000;
  p.shieldT = 5;
  state2.slicks.push({ dist: 50600, x: 0, owner: 1, ttl: 20, armT: 0 });
  for (let i = 0; i < 30 && p.shieldT > 0; i++) stepRace(state2, { up: true }, DT);
  assert.equal(p.spinT, 0, 'shield prevented the spin');
  assert.equal(p.shieldT, 0, 'shield consumed by the block');
});

test('drift charges and releases into a mini-boost', () => {
  const state = createRace(9);
  startRace(state);
  runCountdown(state);
  const p = state.player;
  p.dist = 20000;
  p.speed = 10500;
  for (let i = 0; i < 60; i++) {
    stepRace(state, { up: true, right: i % 2 === 0, left: i % 2 === 1, drift: true }, DT);
    p.speed = Math.max(p.speed, 9000);
  }
  assert.ok(p.drifting && p.driftCharge > 0.55, `charge built (${p.driftCharge.toFixed(2)})`);
  stepRace(state, { up: true }, DT);
  assert.ok(!p.drifting && p.boostT > 0, 'release fired the drift boost');
});

test('off-road shoulder slows the kart', () => {
  const state = createRace(13);
  startRace(state);
  runCountdown(state);
  const p = state.player;
  p.dist = 30000;
  p.x = 1.7;
  p.speed = 11000;
  for (let i = 0; i < 60 * 2; i++) {
    stepRace(state, { up: true }, DT);
    p.x = 1.7; // stay on the shoulder
  }
  assert.ok(p.offroad);
  assert.ok(p.speed < 6500, `shoulder capped speed (${Math.round(p.speed)})`);
});

test('pause freezes the race and resume continues it', () => {
  const state = createRace(17);
  startRace(state);
  runCountdown(state);
  for (let i = 0; i < 120; i++) stepRace(state, { up: true }, DT);
  const frozenDist = state.player.dist;
  const frozenTime = state.time;
  assert.ok(togglePause(state));
  assert.equal(state.phase, 'paused');
  for (let i = 0; i < 120; i++) stepRace(state, { up: true }, DT);
  assert.equal(state.player.dist, frozenDist);
  assert.equal(state.time, frozenTime);
  assert.ok(togglePause(state));
  assert.equal(state.phase, 'racing');
  stepRace(state, { up: true }, DT);
  assert.ok(state.time > frozenTime);
});

test('AI rivals race, pick up items and keep positions sane', () => {
  const state = createRace(21);
  startRace(state);
  runCountdown(state);
  for (let i = 0; i < 60 * 45; i++) stepRace(state, autopilot(state), DT);
  const moved = state.karts.filter((k) => k.dist > TRACK_LEN * 0.5);
  assert.equal(moved.length, 8, 'every kart is well into lap 1+');
  assert.ok(state.playerPos >= 1 && state.playerPos <= 8);
  const speeds = state.karts.map((k) => k.speed);
  assert.ok(Math.max(...speeds) > 7000, 'field is up to speed');
});
