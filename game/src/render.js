// LANTERN CUP renderer: pseudo-3D segment road (curves + hills), hand-drawn
// Canvas 2D night market — lantern arches, glowing food stalls, paifang gate
// and ferris wheel silhouettes — plus HUD, minimap and menu screens.
// No images, no libraries; everything is vector shapes drawn each frame.

import { SEG_LEN, SEGMENTS, TRACK_LEN, ROAD_W, segmentAt, minimapOutline, hash01 } from './track.js';
import { MAX_SPEED, formatTime, finalStandings, wrapDelta } from './logic.js';

export const W = 1280;
export const H = 720;
const CAM_H = 1150;
const CAM_DEPTH = 0.84;
const PLAYER_Z = CAM_H * CAM_DEPTH;
const DRAW_DIST = 150;
const FOG_DENSITY = 4.2;

const OUTLINE = minimapOutline();
let skyOff = 0;
let camBackCur = PLAYER_Z;
let hillOff = 0;
const particles = [];
const confetti = [];

function glowSprite(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, outer);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return c;
}
let GLOW_RED = null;
let GLOW_GOLD = null;
let GLOW_CYAN = null;
function ensureGlows() {
  if (GLOW_RED) return;
  GLOW_RED = glowSprite('rgba(255,120,80,0.85)', 'rgba(255,45,45,0.28)');
  GLOW_GOLD = glowSprite('rgba(255,220,130,0.9)', 'rgba(255,170,40,0.3)');
  GLOW_CYAN = glowSprite('rgba(170,240,255,0.8)', 'rgba(60,190,255,0.25)');
}
function drawGlow(ctx, sprite, x, y, r, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function poly(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

function text(ctx, str, x, y, size, color, align = 'center', weight = 900) {
  ctx.font = `${weight} ${size}px "Arial Black", Arial, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(3, size / 7);
  ctx.strokeStyle = 'rgba(16,8,38,0.9)';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

// ---------- background: indigo sky, moon, ferris wheel, paifang, rooftops --
function drawBackground(ctx, t, speedPct, curve) {
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  sky.addColorStop(0, '#120e33');
  sky.addColorStop(0.45, '#2a1a5e');
  sky.addColorStop(0.78, '#6d2a6e');
  sky.addColorStop(1, '#c94f5e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Stars (fixed hash field, slow parallax).
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 110; i++) {
    const sx = ((hash01(i * 7 + 1) * 1600 - skyOff * 0.25) % 1600 + 1600) % 1600 - 160;
    const sy = hash01(i * 13 + 5) * 300;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.4 + i));
    ctx.globalAlpha = tw * (1 - sy / 340);
    const s = hash01(i * 3) > 0.85 ? 2.4 : 1.4;
    ctx.fillRect(sx, sy, s, s);
  }
  ctx.globalAlpha = 1;

  // Moon with halo, upper left.
  const moonX = 344 - skyOff * 0.12 % 60;
  drawGlow(ctx, GLOW_GOLD, moonX, 96, 120, 0.55);
  ctx.fillStyle = '#ffeec2';
  ctx.beginPath(); ctx.arc(moonX, 96, 40, 0, 6.29); ctx.fill();
  ctx.fillStyle = 'rgba(230,200,150,0.5)';
  ctx.beginPath(); ctx.arc(moonX - 13, 84, 8, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(moonX + 15, 110, 6, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(moonX + 4, 78, 5, 0, 6.29); ctx.fill();

  // Ferris wheel silhouette, right side, cabins lit and slowly turning.
  const fwX = 1060 - (skyOff * 0.35 % 140);
  const fwY = 252;
  const fwR = 148;
  ctx.strokeStyle = 'rgba(24,14,54,0.92)';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.arc(fwX, fwY, fwR, 0, 6.29); ctx.stroke();
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(fwX, fwY, fwR * 0.72, 0, 6.29); ctx.stroke();
  const cabinColors = ['#ff5a4e', '#ffb340', '#3fd9c0', '#ff7ab8', '#7ab8ff', '#ffe066'];
  for (let i = 0; i < 12; i++) {
    const a = t * 0.07 + i / 12 * Math.PI * 2;
    const cx = fwX + Math.cos(a) * fwR;
    const cy = fwY + Math.sin(a) * fwR;
    ctx.strokeStyle = 'rgba(24,14,54,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(fwX, fwY); ctx.lineTo(cx, cy); ctx.stroke();
    drawGlow(ctx, GLOW_GOLD, cx, cy + 9, 20, 0.5);
    ctx.fillStyle = cabinColors[i % cabinColors.length];
    rr(ctx, cx - 10, cy + 2, 20, 15, 5); ctx.fill();
    ctx.fillStyle = 'rgba(255,246,200,0.95)';
    ctx.fillRect(cx - 6, cy + 5, 12, 6);
  }
  ctx.strokeStyle = 'rgba(24,14,54,0.95)';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(fwX - 62, 448); ctx.lineTo(fwX, fwY);
  ctx.lineTo(fwX + 62, 448);
  ctx.stroke();
  ctx.fillStyle = '#ffd23e';
  ctx.beginPath(); ctx.arc(fwX, fwY, 9, 0, 6.29); ctx.fill();

  // Paifang gate silhouette, left of centre.
  const pgX = 430 - (skyOff * 0.5 % 200);
  ctx.fillStyle = 'rgba(30,16,62,0.94)';
  ctx.fillRect(pgX - 118, 318, 20, 132);
  ctx.fillRect(pgX + 98, 318, 20, 132);
  ctx.fillRect(pgX - 58, 344, 15, 106);
  ctx.fillRect(pgX + 43, 344, 15, 106);
  // Double upturned roofs.
  for (const [ry, rw] of [[292, 330], [330, 262]]) {
    ctx.beginPath();
    ctx.moveTo(pgX - rw / 2 - 26, ry + 14);
    ctx.quadraticCurveTo(pgX - rw / 2 + 30, ry - 8, pgX - rw / 4, ry - 4);
    ctx.lineTo(pgX + rw / 4, ry - 4);
    ctx.quadraticCurveTo(pgX + rw / 2 - 30, ry - 8, pgX + rw / 2 + 26, ry + 14);
    ctx.quadraticCurveTo(pgX, ry + 26, pgX - rw / 2 - 26, ry + 14);
    ctx.fill();
  }
  ctx.fillRect(pgX - 96, 356, 192, 13);
  // Lit plaque + hanging lanterns on the gate.
  ctx.fillStyle = '#7a1f2b';
  rr(ctx, pgX - 52, 300, 104, 30, 5); ctx.fill();
  ctx.strokeStyle = '#ffd23e'; ctx.lineWidth = 2.5;
  rr(ctx, pgX - 52, 300, 104, 30, 5); ctx.stroke();
  text(ctx, '灯 会 杯', pgX, 316, 21, '#ffe9a8');
  for (let i = -3; i <= 3; i++) {
    const lx = pgX + i * 34;
    const sway = Math.sin(t * 1.6 + i * 1.3) * 2.5;
    drawGlow(ctx, GLOW_RED, lx + sway, 388, 21, 0.8);
    ctx.fillStyle = i % 2 ? '#ffb340' : '#e63b2e';
    ctx.beginPath(); ctx.ellipse(lx + sway, 388, 8, 10, 0, 0, 6.29); ctx.fill();
  }

  // Rooftop skyline with lit windows along the horizon.
  const horizon = 452;
  for (let i = 0; i < 26; i++) {
    const bw = 74 + hash01(i * 11) * 66;
    const bx = ((i * 97 - hillOff * 0.8) % 1560 + 1560) % 1560 - 140;
    const bh = 52 + hash01(i * 17 + 3) * 96;
    ctx.fillStyle = i % 2 ? 'rgba(34,20,70,0.96)' : 'rgba(27,16,58,0.96)';
    ctx.fillRect(bx, horizon - bh, bw, bh);
    // Upturned eave roof.
    ctx.beginPath();
    ctx.moveTo(bx - 9, horizon - bh + 6);
    ctx.quadraticCurveTo(bx + bw / 2, horizon - bh - 17, bx + bw + 9, horizon - bh + 6);
    ctx.quadraticCurveTo(bx + bw / 2, horizon - bh + 12, bx - 9, horizon - bh + 6);
    ctx.fill();
    for (let wy = 0; wy < 3; wy++) {
      for (let wx = 0; wx < 3; wx++) {
        if (hash01(i * 31 + wy * 7 + wx) > 0.45) {
          ctx.fillStyle = hash01(i + wx * 3 + wy) > 0.3 ? 'rgba(255,205,110,0.92)' : 'rgba(150,230,255,0.85)';
          ctx.fillRect(bx + 10 + wx * (bw - 24) / 2, horizon - bh + 16 + wy * 24, 9, 12);
        }
      }
    }
  }
  // Horizon glow band where the market lights bloom.
  const band = ctx.createLinearGradient(0, horizon - 60, 0, horizon + 30);
  band.addColorStop(0, 'rgba(255,150,80,0)');
  band.addColorStop(1, 'rgba(255,150,80,0.22)');
  ctx.fillStyle = band;
  ctx.fillRect(0, horizon - 60, W, 90);
}

// ---------- roadside props -------------------------------------------------
function drawLantern(ctx, x, y, r, color, t, phase = 0) {
  const sway = Math.sin(t * 2 + phase) * r * 0.12;
  drawGlow(ctx, color === '#ffb340' ? GLOW_GOLD : GLOW_RED, x + sway, y, r * 3.1, 0.75);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x + sway, y, r * 0.82, r, 0, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,20,20,0.55)';
  ctx.lineWidth = Math.max(1, r * 0.09);
  for (const k of [-0.45, 0, 0.45]) {
    ctx.beginPath();
    ctx.ellipse(x + sway, y, Math.abs(r * 0.82 * (1 - Math.abs(k) * 1.15)) + 0.5, r, 0, 0, 6.29);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffd23e';
  ctx.fillRect(x + sway - r * 0.34, y - r * 1.14, r * 0.68, r * 0.2);
  ctx.fillRect(x + sway - r * 0.34, y + r * 0.94, r * 0.68, r * 0.2);
  // Tassel.
  ctx.strokeStyle = '#ffd23e';
  ctx.lineWidth = Math.max(1, r * 0.12);
  ctx.beginPath();
  ctx.moveTo(x + sway, y + r * 1.14);
  ctx.lineTo(x + sway + Math.sin(t * 2.4 + phase) * r * 0.2, y + r * 1.75);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,240,190,0.95)';
  ctx.beginPath();
  ctx.ellipse(x + sway - r * 0.28, y - r * 0.3, r * 0.2, r * 0.34, -0.4, 0, 6.29);
  ctx.fill();
}

const STALL_KINDS = [
  { awning: '#e63b2e', awning2: '#fff3d6', sign: '#7a1f2b', label: '糖葫芦' },
  { awning: '#12b5a5', awning2: '#eafff8', sign: '#0b4f4a', label: '蒸笼' },
  { awning: '#ff8a1e', awning2: '#fff3d6', sign: '#8a3b12', label: '珍珠茶' },
  { awning: '#8b5cf6', awning2: '#f3eaff', sign: '#3b1d7a', label: '灯笼' },
  { awning: '#2e7de6', awning2: '#eaf4ff', sign: '#173a6e', label: '烤串' },
];

function drawStall(ctx, cx, baseY, w, kind, flip, t, seed) {
  if (w < 14) {
    drawGlow(ctx, GLOW_GOLD, cx, baseY - w * 0.5, w * 1.5, 0.7);
    ctx.fillStyle = kind.awning;
    ctx.fillRect(cx - w / 2, baseY - w * 0.85, w, w * 0.85);
    return;
  }
  const h = w * 0.92;
  const x = cx - w / 2;
  const top = baseY - h;
  drawGlow(ctx, GLOW_GOLD, cx, baseY - h * 0.42, w * 0.95, 0.5);
  // Body + counter.
  ctx.fillStyle = '#2e1d38';
  ctx.fillRect(x + w * 0.06, top + h * 0.3, w * 0.88, h * 0.7);
  ctx.fillStyle = '#5b3a2e';
  ctx.fillRect(x, baseY - h * 0.3, w, h * 0.3);
  ctx.fillStyle = '#7a4a33';
  ctx.fillRect(x, baseY - h * 0.3, w, h * 0.07);
  // Warm interior.
  const inner = ctx.createLinearGradient(0, top + h * 0.3, 0, baseY - h * 0.3);
  inner.addColorStop(0, '#ffca7a');
  inner.addColorStop(1, '#c96a35');
  ctx.fillStyle = inner;
  ctx.fillRect(x + w * 0.13, top + h * 0.36, w * 0.74, h * 0.34);
  // Shelf of coloured jars inside.
  if (w > 60) {
    ctx.fillStyle = 'rgba(90,40,20,0.75)';
    ctx.fillRect(x + w * 0.16, top + h * 0.52, w * 0.68, h * 0.025);
    const jarColors = ['#e63b2e', '#ffb340', '#3fd9c0', '#ff7ab8', '#7ab8ff'];
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = jarColors[(i + Math.floor(seed)) % jarColors.length];
      const jx = x + w * (0.2 + i * 0.14);
      rr(ctx, jx, top + h * 0.42, w * 0.085, h * 0.1, w * 0.02);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(jx + w * 0.015, top + h * 0.435, w * 0.02, h * 0.07);
    }
  }
  // Goods silhouettes on the counter.
  ctx.fillStyle = 'rgba(90,40,20,0.85)';
  for (let i = 0; i < 4; i++) {
    const gx = x + w * (0.2 + i * 0.19);
    ctx.beginPath();
    ctx.arc(gx, baseY - h * 0.34, w * 0.055, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(gx - w * 0.055, baseY - h * 0.34, w * 0.11, h * 0.035);
  }
  // Striped awning with scalloped edge.
  const awnY = top + h * 0.08;
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 ? kind.awning2 : kind.awning;
    const sx = x - w * 0.04 + i * w * 1.08 / 6;
    ctx.beginPath();
    ctx.moveTo(sx, awnY + h * 0.2);
    ctx.lineTo(sx + w * 0.05, awnY);
    ctx.lineTo(sx + w * 1.08 / 6 + w * 0.05, awnY);
    ctx.lineTo(sx + w * 1.08 / 6, awnY + h * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx + w * 1.08 / 12, awnY + h * 0.2, w * 1.08 / 12, 0, Math.PI);
    ctx.fill();
  }
  // Sign board.
  if (w > 56) {
    ctx.fillStyle = kind.sign;
    rr(ctx, cx - w * 0.3, top - h * 0.13, w * 0.6, h * 0.17, w * 0.03);
    ctx.fill();
    ctx.strokeStyle = '#ffd23e';
    ctx.lineWidth = Math.max(1.5, w * 0.014);
    rr(ctx, cx - w * 0.3, top - h * 0.13, w * 0.6, h * 0.17, w * 0.03);
    ctx.stroke();
    text(ctx, kind.label, cx, top - h * 0.045, w * 0.105, '#ffe9a8');
  }
  // Hanging lanterns under the awning.
  const lr = Math.max(2.5, w * 0.045);
  for (let i = 0; i < 3; i++) {
    drawLantern(ctx, x + w * (0.18 + i * 0.32), top + h * 0.36, lr,
      i % 2 ? '#ffb340' : '#e63b2e', t, seed + i * 1.7);
  }
  // Side posts.
  ctx.fillStyle = '#2a1a30';
  ctx.fillRect(x + w * 0.03, top + h * 0.2, w * 0.045, h * 0.8);
  ctx.fillRect(x + w * 0.925, top + h * 0.2, w * 0.045, h * 0.8);
  void flip;
}

function drawLanternPole(ctx, cx, baseY, h, flip, t, seed) {
  if (h < 16) {
    drawGlow(ctx, GLOW_RED, cx, baseY - h, h * 0.9, 0.7);
    return;
  }
  ctx.strokeStyle = '#241636';
  ctx.lineWidth = Math.max(2, h * 0.035);
  ctx.beginPath();
  ctx.moveTo(cx, baseY);
  ctx.lineTo(cx, baseY - h);
  ctx.quadraticCurveTo(cx, baseY - h * 1.06, cx + flip * h * 0.34, baseY - h * 1.02);
  ctx.stroke();
  const lx = cx + flip * h * 0.34;
  ctx.lineWidth = Math.max(1, h * 0.014);
  ctx.beginPath();
  ctx.moveTo(lx, baseY - h * 1.02);
  ctx.lineTo(lx, baseY - h * 0.92);
  ctx.stroke();
  drawLantern(ctx, lx, baseY - h * 0.8, h * 0.11, seed % 2 ? '#ffb340' : '#e63b2e', t, seed);
  drawLantern(ctx, cx + flip * h * 0.12, baseY - h * 0.88, h * 0.08, '#e63b2e', t, seed + 2);
}

function drawArch(ctx, cx, baseY, roadHalfW, scale, t, grand) {
  const postX = roadHalfW * 1.28;
  const postH = roadHalfW * (grand ? 1.5 : 1.18);
  if (postH < 26) {
    drawGlow(ctx, GLOW_RED, cx, baseY - postH, postH * 1.6, 0.6);
    return;
  }
  const topY = baseY - postH;
  ctx.fillStyle = grand ? '#8a2432' : '#5e2a3a';
  const pw = Math.max(3, roadHalfW * 0.09);
  ctx.fillRect(cx - postX - pw / 2, topY, pw, postH);
  ctx.fillRect(cx + postX - pw / 2, topY, pw, postH);
  ctx.fillStyle = '#ffd23e';
  ctx.fillRect(cx - postX - pw / 2, topY + postH * 0.32, pw, Math.max(2, postH * 0.03));
  ctx.fillRect(cx + postX - pw / 2, topY + postH * 0.32, pw, Math.max(2, postH * 0.03));
  // Sagging lantern string across the road.
  const sag = postH * 0.16;
  ctx.strokeStyle = 'rgba(20,10,40,0.85)';
  ctx.lineWidth = Math.max(1.5, roadHalfW * 0.012);
  ctx.beginPath();
  ctx.moveTo(cx - postX, topY + postH * 0.04);
  ctx.quadraticCurveTo(cx, topY + sag * 2, cx + postX, topY + postH * 0.04);
  ctx.stroke();
  const count = grand ? 9 : 7;
  for (let i = 0; i < count; i++) {
    const f = i / (count - 1);
    const lx = cx - postX + f * postX * 2;
    const ly = topY + postH * 0.04 + Math.sin(f * Math.PI) * sag + postH * 0.09;
    drawLantern(ctx, lx, ly, Math.max(3, roadHalfW * (grand ? 0.085 : 0.07)),
      i % 2 ? '#ffb340' : '#e63b2e', t, i * 1.31);
  }
  if (grand) {
    // Double roof + plaque for the start/finish gate.
    ctx.fillStyle = '#33204f';
    for (const [ry, rw] of [[topY - postH * 0.16, postX * 2.5], [topY - postH * 0.02, postX * 2.15]]) {
      ctx.beginPath();
      ctx.moveTo(cx - rw / 2 - roadHalfW * 0.14, ry + postH * 0.05);
      ctx.quadraticCurveTo(cx - rw / 2 + roadHalfW * 0.2, ry - postH * 0.07, cx - rw / 4, ry - postH * 0.03);
      ctx.lineTo(cx + rw / 4, ry - postH * 0.03);
      ctx.quadraticCurveTo(cx + rw / 2 - roadHalfW * 0.2, ry - postH * 0.07, cx + rw / 2 + roadHalfW * 0.14, ry + postH * 0.05);
      ctx.quadraticCurveTo(cx, ry + postH * 0.11, cx - rw / 2 - roadHalfW * 0.14, ry + postH * 0.05);
      ctx.fill();
    }
    ctx.fillStyle = '#7a1f2b';
    const plaqueW = postX * 0.92;
    rr(ctx, cx - plaqueW / 2, topY - postH * 0.005, plaqueW, postH * 0.17, 6);
    ctx.fill();
    ctx.strokeStyle = '#ffd23e';
    ctx.lineWidth = Math.max(2, roadHalfW * 0.014);
    rr(ctx, cx - plaqueW / 2, topY - postH * 0.005, plaqueW, postH * 0.17, 6);
    ctx.stroke();
    if (roadHalfW > 90) text(ctx, '灯 会 杯 · LANTERN CUP', cx, topY + postH * 0.08, Math.min(34, roadHalfW * 0.13), '#ffe9a8');
  }
  void scale;
}

// ---------- item icons (shared by HUD, boxes, legend) ----------------------
export function drawItemIcon(ctx, item, cx, cy, s, t = 0) {
  ctx.save();
  ctx.translate(cx, cy);
  if (item === 'chili') {
    ctx.rotate(-0.35 + Math.sin(t * 6) * 0.06);
    // Long curved chili, tip curling up.
    const body = ctx.createLinearGradient(-s * 0.3, -s * 0.4, s * 0.4, s * 0.5);
    body.addColorStop(0, '#ff5a3c');
    body.addColorStop(1, '#c81e1e');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(-s * 0.28, -s * 0.38);
    ctx.quadraticCurveTo(s * 0.34, -s * 0.34, s * 0.4, s * 0.12);
    ctx.quadraticCurveTo(s * 0.44, s * 0.5, s * 0.08, s * 0.62);
    ctx.quadraticCurveTo(s * 0.3, s * 0.3, s * 0.12, s * 0.02);
    ctx.quadraticCurveTo(-s * 0.06, -s * 0.24, -s * 0.28, -s * 0.38);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,170,0.9)';
    ctx.lineWidth = s * 0.07;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-s * 0.12, -s * 0.26);
    ctx.quadraticCurveTo(s * 0.2, -s * 0.16, s * 0.26, s * 0.16);
    ctx.stroke();
    // Green calyx + stem.
    ctx.fillStyle = '#2f9e44';
    ctx.beginPath();
    ctx.moveTo(-s * 0.42, -s * 0.3);
    ctx.quadraticCurveTo(-s * 0.18, -s * 0.58, s * 0.08, -s * 0.44);
    ctx.quadraticCurveTo(-s * 0.14, -s * 0.3, -s * 0.42, -s * 0.3);
    ctx.fill();
    ctx.strokeStyle = '#2f9e44';
    ctx.lineWidth = s * 0.09;
    ctx.beginPath();
    ctx.moveTo(-s * 0.16, -s * 0.46);
    ctx.quadraticCurveTo(-s * 0.1, -s * 0.68, s * 0.12, -s * 0.7);
    ctx.stroke();
    // Flame lick at the tip.
    ctx.fillStyle = '#ffb340';
    ctx.beginPath();
    ctx.moveTo(s * 0.02, s * 0.6);
    ctx.quadraticCurveTo(s * 0.34, s * 0.72, s * 0.2, s * 0.9);
    ctx.quadraticCurveTo(-s * 0.06, s * 0.8, s * 0.02, s * 0.6);
    ctx.fill();
  } else if (item === 'shield') {
    drawGlow(ctx, GLOW_CYAN, 0, 0, s * 0.85, 0.8);
    const grad = ctx.createRadialGradient(-s * 0.2, -s * 0.25, s * 0.1, 0, 0, s * 0.55);
    grad.addColorStop(0, 'rgba(230,252,255,0.95)');
    grad.addColorStop(0.55, 'rgba(140,220,255,0.55)');
    grad.addColorStop(1, 'rgba(70,160,255,0.35)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, 0, s * 0.52, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(210,245,255,0.95)';
    ctx.lineWidth = s * 0.05;
    ctx.beginPath(); ctx.arc(0, 0, s * 0.52, 0, 6.29); ctx.stroke();
    // Pearl inside.
    const pearl = ctx.createRadialGradient(-s * 0.1, -s * 0.14, 2, 0, 0, s * 0.3);
    pearl.addColorStop(0, '#ffffff');
    pearl.addColorStop(1, '#f3c6d8');
    ctx.fillStyle = pearl;
    ctx.beginPath(); ctx.arc(0, s * 0.05, s * 0.27, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.ellipse(-s * 0.2, -s * 0.28, s * 0.1, s * 0.16, -0.6, 0, 6.29); ctx.fill();
  } else if (item === 'ink') {
    // Squid-ink bottle with a splat.
    ctx.fillStyle = '#241636';
    ctx.beginPath();
    ctx.ellipse(0, s * 0.28, s * 0.46, s * 0.24, 0, 0, 6.29);
    ctx.fill();
    for (const [dx, dy, r] of [[-0.48, 0.12, 0.13], [0.5, 0.18, 0.1], [0.3, 0.48, 0.12], [-0.3, 0.5, 0.09]]) {
      ctx.beginPath(); ctx.arc(dx * s, dy * s, r * s, 0, 6.29); ctx.fill();
    }
    ctx.fillStyle = '#3b2a63';
    rr(ctx, -s * 0.2, -s * 0.42, s * 0.4, s * 0.62, s * 0.1); ctx.fill();
    ctx.fillStyle = '#8b5cf6';
    rr(ctx, -s * 0.2, -s * 0.12, s * 0.4, s * 0.2, s * 0.05); ctx.fill();
    ctx.fillStyle = '#ffd23e';
    ctx.fillRect(-s * 0.13, -s * 0.58, s * 0.26, s * 0.17);
    ctx.fillStyle = 'rgba(200,170,255,0.9)';
    ctx.beginPath(); ctx.ellipse(-s * 0.08, -s * 0.26, s * 0.05, s * 0.12, 0.2, 0, 6.29); ctx.fill();
  } else if (item === 'magnet') {
    ctx.rotate(Math.sin(t * 5) * 0.08);
    // Horseshoe magnet.
    ctx.lineWidth = s * 0.34;
    ctx.strokeStyle = '#e63b2e';
    ctx.beginPath();
    ctx.arc(0, -s * 0.05, s * 0.34, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#e63b2e';
    ctx.fillRect(-s * 0.51, -s * 0.05, s * 0.34, s * 0.42);
    ctx.fillRect(s * 0.17, -s * 0.05, s * 0.34, s * 0.42);
    ctx.fillStyle = '#f1f3f5';
    ctx.fillRect(-s * 0.51, s * 0.16, s * 0.34, s * 0.21);
    ctx.fillRect(s * 0.17, s * 0.16, s * 0.34, s * 0.21);
    // Coins being pulled in.
    for (const [dx, dy] of [[-0.62, 0.55], [0, 0.68], [0.62, 0.55]]) {
      ctx.fillStyle = '#ffd23e';
      ctx.beginPath(); ctx.arc(dx * s, dy * s, s * 0.14, 0, 6.29); ctx.fill();
      ctx.strokeStyle = '#e09f00'; ctx.lineWidth = s * 0.035;
      ctx.beginPath(); ctx.arc(dx * s, dy * s, s * 0.09, 0, 6.29); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawCoin(ctx, cx, cy, r, t, phase) {
  const squish = Math.abs(Math.cos(t * 3.4 + phase));
  drawGlow(ctx, GLOW_GOLD, cx, cy, r * 2.6, 0.55);
  ctx.fillStyle = '#ffd23e';
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(1.5, r * squish), r, 0, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = '#e09f00';
  ctx.lineWidth = Math.max(1, r * 0.16);
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(1, r * 0.68 * squish), r * 0.68, 0, 0, 6.29);
  ctx.stroke();
  if (r > 9) text(ctx, '福', cx, cy + 1, r * 0.95, '#b87700');
}

function drawItemBox(ctx, cx, cy, s, t, phase) {
  const bob = Math.sin(t * 3 + phase) * s * 0.1;
  const y = cy + bob;
  drawGlow(ctx, GLOW_CYAN, cx, y, s * 1.5, 0.65);
  const squish = 0.72 + 0.28 * Math.abs(Math.cos(t * 2.6 + phase));
  const w = s * squish;
  // Glowing lantern-cube.
  const grad = ctx.createLinearGradient(cx, y - s / 2, cx, y + s / 2);
  grad.addColorStop(0, '#a8ecff');
  grad.addColorStop(0.5, '#3fb6e6');
  grad.addColorStop(1, '#1d6fb8');
  ctx.fillStyle = grad;
  rr(ctx, cx - w / 2, y - s / 2, w, s, s * 0.16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(230,252,255,0.95)';
  ctx.lineWidth = Math.max(1.5, s * 0.045);
  rr(ctx, cx - w / 2, y - s / 2, w, s, s * 0.16);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,210,62,0.9)';
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, y); ctx.lineTo(cx + w / 2, y);
  ctx.stroke();
  if (s > 26) text(ctx, '?', cx, y + 1, s * 0.62, '#ffffff');
  // Cap + tassel like a little lantern.
  ctx.fillStyle = '#e63b2e';
  ctx.fillRect(cx - w * 0.22, y - s * 0.62, w * 0.44, s * 0.13);
  ctx.strokeStyle = '#ffd23e';
  ctx.lineWidth = Math.max(1.5, s * 0.05);
  ctx.beginPath();
  ctx.moveTo(cx, y + s * 0.5);
  ctx.lineTo(cx + Math.sin(t * 4 + phase) * s * 0.08, y + s * 0.78);
  ctx.stroke();
}

// ---------- karts ----------------------------------------------------------
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
  return `rgb(${r},${g},${b})`;
}

// Rear chase view of a kart. (cx, baseY) = centre of the contact patch,
// w = overall width in pixels.
export function drawKart(ctx, kart, cx, baseY, w, t, opts = {}) {
  const h = w * 0.78;
  const angle = opts.angle || 0;
  ctx.save();
  ctx.translate(cx, baseY);
  if (angle) ctx.rotate(angle);
  // Shadow.
  ctx.fillStyle = 'rgba(8,4,24,0.45)';
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.015, w * 0.52, h * 0.075, 0, 0, 6.29);
  ctx.fill();

  const boosting = kart.boostT > 0 || opts.flames;
  // Exhaust flames first, behind the body.
  if (boosting) {
    for (const side of [-1, 1]) {
      const ex = side * w * 0.3;
      const ey = -h * 0.16;
      const flick = 0.85 + 0.3 * Math.sin(t * 34 + side * 2.1);
      const len = h * 0.62 * flick;
      drawGlow(ctx, GLOW_GOLD, ex + side * w * 0.08, ey + len * 0.22, w * 0.34, 0.85);
      for (const [col, k] of [['#ff6a1e', 1], ['#ffb340', 0.68], ['#fff3b0', 0.4], ['#7dd3fc', 0.2]]) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(ex - w * 0.115 * k, ey);
        ctx.quadraticCurveTo(ex + side * w * 0.2 * k, ey + len * 0.62 * k, ex + w * 0.115 * k, ey);
        ctx.quadraticCurveTo(ex + side * w * 0.05 * k, ey + len * 0.3 * k, ex - w * 0.115 * k, ey);
        ctx.fill();
      }
    }
  }

  // Rear wheels (big) + front wheels peeking out.
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#17121f';
    rr(ctx, side * w * 0.5 - w * 0.11, -h * 0.42, w * 0.22, h * 0.42, w * 0.07);
    ctx.fill();
    ctx.fillStyle = '#2b2438';
    rr(ctx, side * w * 0.5 - w * 0.085, -h * 0.4, w * 0.17, h * 0.38, w * 0.06);
    ctx.fill();
    ctx.fillStyle = kart.accent;
    ctx.beginPath();
    ctx.ellipse(side * w * 0.5, -h * 0.2, w * 0.055, h * 0.09, 0, 0, 6.29);
    ctx.fill();
    ctx.fillStyle = '#17121f';
    rr(ctx, side * w * 0.44 - w * 0.07, -h * 0.52, w * 0.14, h * 0.3, w * 0.05);
    ctx.fill();
  }

  // Body shell.
  const bodyGrad = ctx.createLinearGradient(0, -h * 0.72, 0, 0);
  bodyGrad.addColorStop(0, shade(kart.body, 1.22));
  bodyGrad.addColorStop(0.55, kart.body);
  bodyGrad.addColorStop(1, shade(kart.body, 0.62));
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-w * 0.46, -h * 0.1);
  ctx.quadraticCurveTo(-w * 0.5, -h * 0.42, -w * 0.34, -h * 0.52);
  ctx.lineTo(-w * 0.2, -h * 0.66);
  ctx.lineTo(w * 0.2, -h * 0.66);
  ctx.lineTo(w * 0.34, -h * 0.52);
  ctx.quadraticCurveTo(w * 0.5, -h * 0.42, w * 0.46, -h * 0.1);
  ctx.quadraticCurveTo(0, h * 0.02, -w * 0.46, -h * 0.1);
  ctx.fill();
  // Accent stripe + side pods.
  ctx.fillStyle = kart.accent;
  ctx.beginPath();
  ctx.moveTo(-w * 0.13, -h * 0.66);
  ctx.lineTo(w * 0.13, -h * 0.66);
  ctx.lineTo(w * 0.2, -h * 0.12);
  ctx.lineTo(-w * 0.2, -h * 0.12);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = shade(kart.body, 0.78);
  rr(ctx, -w * 0.47, -h * 0.34, w * 0.2, h * 0.2, w * 0.05); ctx.fill();
  rr(ctx, w * 0.27, -h * 0.34, w * 0.2, h * 0.2, w * 0.05); ctx.fill();
  // Number roundel.
  ctx.fillStyle = '#fff8e6';
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.34, w * 0.13, h * 0.155, 0, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = shade(kart.body, 0.7);
  ctx.lineWidth = Math.max(1.5, w * 0.012);
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.34, w * 0.13, h * 0.155, 0, 0, 6.29);
  ctx.stroke();
  if (w > 54) text(ctx, String(kart.id + 1), 0, -h * 0.33, w * 0.17, '#241636');
  // Exhaust pipes.
  ctx.fillStyle = '#c7ccd6';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * w * 0.3, -h * 0.15, w * 0.055, h * 0.05, 0, 0, 6.29);
    ctx.fill();
    ctx.fillStyle = '#3a3f4a';
    ctx.beginPath();
    ctx.ellipse(side * w * 0.3, -h * 0.15, w * 0.034, h * 0.03, 0, 0, 6.29);
    ctx.fill();
    ctx.fillStyle = '#c7ccd6';
  }
  // Rear wing on struts.
  ctx.fillStyle = shade(kart.body, 0.72);
  ctx.fillRect(-w * 0.3, -h * 0.78, w * 0.055, h * 0.2);
  ctx.fillRect(w * 0.245, -h * 0.78, w * 0.055, h * 0.2);
  const wingGrad = ctx.createLinearGradient(0, -h * 0.92, 0, -h * 0.74);
  wingGrad.addColorStop(0, shade(kart.accent.startsWith('#') ? kart.accent : '#ffd23e', 1.1));
  wingGrad.addColorStop(1, shade(kart.accent.startsWith('#') ? kart.accent : '#ffd23e', 0.72));
  ctx.fillStyle = wingGrad;
  rr(ctx, -w * 0.44, -h * 0.92, w * 0.88, h * 0.15, w * 0.04);
  ctx.fill();
  ctx.fillStyle = shade(kart.body, 0.85);
  rr(ctx, -w * 0.47, -h * 0.96, w * 0.06, h * 0.22, w * 0.03); ctx.fill();
  rr(ctx, w * 0.41, -h * 0.96, w * 0.06, h * 0.22, w * 0.03); ctx.fill();

  // Driver: seat, torso, arms, helmet, fluttering scarf.
  ctx.fillStyle = '#241636';
  rr(ctx, -w * 0.17, -h * 0.78, w * 0.34, h * 0.3, w * 0.08);
  ctx.fill();
  ctx.fillStyle = shade(kart.body, 0.9);
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.72, w * 0.155, h * 0.17, 0, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = shade(kart.body, 0.8);
  ctx.lineWidth = w * 0.075;
  ctx.lineCap = 'round';
  const lean = (opts.lean || 0) * w * 0.05;
  ctx.beginPath();
  ctx.moveTo(-w * 0.13, -h * 0.74);
  ctx.quadraticCurveTo(-w * 0.24, -h * 0.66, -w * 0.19 + lean, -h * 0.6);
  ctx.moveTo(w * 0.13, -h * 0.74);
  ctx.quadraticCurveTo(w * 0.24, -h * 0.66, w * 0.19 + lean, -h * 0.6);
  ctx.stroke();
  // Scarf tails streaming in the wind.
  const flutter = Math.sin(t * 11 + kart.id * 2.4) * w * 0.03;
  ctx.strokeStyle = kart.accent;
  ctx.lineWidth = w * 0.055;
  ctx.beginPath();
  ctx.moveTo(-w * 0.05, -h * 0.86);
  ctx.quadraticCurveTo(-w * 0.16, -h * 0.8 + flutter, -w * 0.2, -h * 0.68 + flutter * 1.6);
  ctx.moveTo(w * 0.05, -h * 0.86);
  ctx.quadraticCurveTo(w * 0.15, -h * 0.82 - flutter, w * 0.19, -h * 0.7 - flutter * 1.4);
  ctx.stroke();
  // Helmet.
  const helmGrad = ctx.createRadialGradient(-w * 0.05, -h * 1.02, w * 0.03, 0, -h * 0.94, w * 0.19);
  helmGrad.addColorStop(0, shade(kart.helmet, 1.25));
  helmGrad.addColorStop(1, shade(kart.helmet, 0.78));
  ctx.fillStyle = helmGrad;
  ctx.beginPath();
  ctx.arc(lean * 0.6, -h * 0.94, w * 0.148, 0, 6.29);
  ctx.fill();
  ctx.fillStyle = kart.body;
  ctx.beginPath();
  ctx.arc(lean * 0.6, -h * 0.94, w * 0.148, Math.PI * 1.18, Math.PI * 1.82);
  ctx.lineTo(lean * 0.6, -h * 0.94);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.ellipse(lean * 0.6 - w * 0.07, -h * 1.03, w * 0.045, h * 0.06, -0.5, 0, 6.29);
  ctx.fill();
  // Little lantern charm on the wing.
  if (w > 90) drawLantern(ctx, w * 0.47, -h * 0.66, w * 0.045, '#e63b2e', t, kart.id * 1.9);

  // Pearl shield bubble.
  if (kart.shieldT > 0 || opts.shield) {
    const pulse = 1 + Math.sin(t * 5) * 0.02;
    drawGlow(ctx, GLOW_CYAN, 0, -h * 0.48, w * 0.72, 0.55);
    const bubble = ctx.createRadialGradient(-w * 0.2, -h * 0.85, w * 0.1, 0, -h * 0.48, w * 0.62 * pulse);
    bubble.addColorStop(0, 'rgba(230,252,255,0.28)');
    bubble.addColorStop(0.75, 'rgba(140,220,255,0.13)');
    bubble.addColorStop(1, 'rgba(90,190,255,0.34)');
    ctx.fillStyle = bubble;
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.48, w * 0.6 * pulse, h * 0.68 * pulse, 0, 0, 6.29);
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,242,255,0.85)';
    ctx.lineWidth = Math.max(1.5, w * 0.014);
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.48, w * 0.6 * pulse, h * 0.68 * pulse, 0, 0, 6.29);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.ellipse(-w * 0.3, -h * 0.92, w * 0.09, h * 0.16, -0.6, 0, 6.29);
    ctx.fill();
    for (let i = 0; i < 3; i++) {
      const a = t * 2.2 + i * 2.09;
      const px = Math.cos(a) * w * 0.6 * pulse;
      const py = -h * 0.48 + Math.sin(a) * h * 0.68 * pulse;
      ctx.fillStyle = '#fff0f6';
      ctx.beginPath(); ctx.arc(px, py, Math.max(2, w * 0.028), 0, 6.29); ctx.fill();
    }
  }
  ctx.restore();

  // Name tag for rivals big enough to read.
  if (!kart.isPlayer && w > 66 && !opts.noTag) {
    const label = kart.name;
    ctx.font = `900 ${Math.min(19, w * 0.13)}px "Arial Black", Arial, sans-serif`;
    const tw = ctx.measureText(label).width + 18;
    const ty = baseY - h * 1.32;
    ctx.fillStyle = 'rgba(18,10,42,0.72)';
    rr(ctx, cx - tw / 2, ty - 13, tw, 26, 13);
    ctx.fill();
    ctx.fillStyle = kart.body;
    ctx.beginPath(); ctx.arc(cx - tw / 2 + 13, ty, 5.5, 0, 6.29); ctx.fill();
    text(ctx, label, cx + 7, ty + 1, Math.min(19, w * 0.13), '#ffffff');
  }
}

// ---------- particles ------------------------------------------------------
function spawnParticle(x, y, vx, vy, life, size, color, grow = 0) {
  if (particles.length > 340) particles.shift();
  particles.push({ x, y, vx, vy, life, maxLife: life, size, color, grow });
}
function updateParticles(ctx, dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy -= 26 * dt;
    p.size += p.grow * dt;
    ctx.globalAlpha = Math.min(0.55, p.life / p.maxLife * 0.7);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, 6.29);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
export function burstConfetti(n = 130) {
  const colors = ['#ff5a4e', '#ffd23e', '#3fd9c0', '#ff7ab8', '#7ab8ff', '#ffe9a8'];
  for (let i = 0; i < n; i++) {
    confetti.push({
      x: Math.random() * W, y: -30 - Math.random() * 260,
      vx: (Math.random() - 0.5) * 90, vy: 130 + Math.random() * 190,
      rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 9,
      w: 7 + Math.random() * 8, h: 4 + Math.random() * 6,
      color: colors[i % colors.length],
    });
  }
}
function updateConfetti(ctx, dt, keep) {
  if (keep && confetti.length < 90 && Math.random() < 0.35) burstConfetti(3);
  for (let i = confetti.length - 1; i >= 0; i--) {
    const c = confetti[i];
    c.x += (c.vx + Math.sin(c.rot * 2) * 34) * dt;
    c.y += c.vy * dt;
    c.rot += c.vr * dt;
    if (c.y > H + 24) { confetti.splice(i, 1); continue; }
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
    ctx.restore();
  }
}

// ---------- the road -------------------------------------------------------
function project(cameraX, cameraY, cameraZ, worldX, worldY, worldZ) {
  const dz = worldZ - cameraZ;
  const scale = CAM_DEPTH / Math.max(1, dz);
  return {
    scale,
    x: W / 2 + scale * (worldX - cameraX) * W / 2,
    y: H / 2 - scale * (worldY - cameraY) * H / 2,
    w: scale * ROAD_W * W / 2,
  };
}

const GROUND_A = '#2b1f47';
const GROUND_B = '#33255a';
const WALK_A = '#5c4058';
const WALK_B = '#654763';
const ROAD_A = '#45425f';
const ROAD_B = '#4c4968';

export function renderScene(ctx, state, t, dt) {
  ensureGlows();
  const player = state.player;
  const speedPct = player.speed / MAX_SPEED;
  const playerSeg = segmentAt(player.dist);
  skyOff += playerSeg.curve * speedPct * dt * 26;
  hillOff += playerSeg.curve * speedPct * dt * 52;
  drawBackground(ctx, t, speedPct, playerSeg.curve);

  // Pull the camera back on the grid / title so the whole field is in
  // frame, then push in smoothly when the lights go out.
  const camTarget = (state.phase === 'title' || state.phase === 'countdown') ? 2380 : PLAYER_Z;
  camBackCur += (camTarget - camBackCur) * Math.min(1, dt * 2.6);
  const position = player.dist - camBackCur;
  const baseSeg = segmentAt(position);
  const basePct = (((position % SEG_LEN) + SEG_LEN) % SEG_LEN) / SEG_LEN;
  const playerPct = (((player.dist % SEG_LEN) + SEG_LEN) % SEG_LEN) / SEG_LEN;
  const playerY = playerSeg.y1 + (playerSeg.y2 - playerSeg.y1) * playerPct;
  const cameraY = CAM_H + playerY;
  const cameraX = player.x * ROAD_W * 0.72;

  const nSegs = SEGMENTS.length;
  const drawn = [];
  let maxy = H;
  let x = 0;
  let dx = -(baseSeg.curve * basePct);
  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = SEGMENTS[(baseSeg.index + n) % nSegs];
    const looped = seg.index < baseSeg.index;
    const zBase = looped ? TRACK_LEN : 0;
    const p1 = project(cameraX, cameraY, position, x, seg.y1, seg.z1 + zBase + Math.floor(player.dist / TRACK_LEN) * 0);
    // World z must be relative to the player's lap frame: shift by whole
    // laps so segments ahead stay ahead even after crossing the line.
    const lapShift = Math.floor(position / TRACK_LEN) * TRACK_LEN;
    const q1 = project(cameraX, cameraY, position - lapShift, x, seg.y1, seg.z1 + zBase);
    const q2 = project(cameraX, cameraY, position - lapShift, x + dx, seg.y2, seg.z2 + zBase);
    void p1;
    const worldX1 = x;
    const worldX2 = x + dx;
    x += dx;
    dx += seg.curve;
    const fog = Math.exp(-FOG_DENSITY * Math.pow(n / DRAW_DIST, 2) * 2.4);
    const entry = { seg, p1: q1, p2: q2, fog, clip: maxy, n, worldX1, worldX2 };
    drawn.push(entry);
    if (q2.y >= q1.y || q2.y >= maxy) continue;
    drawSegment(ctx, entry);
    maxy = q1.y;
    entry.clip = maxy;
  }

  // Sprites far -> near so nearer props paint over farther ones.
  const boxesBySeg = new Map();
  for (const box of state.boxes) {
    if (box.taken) continue;
    const idx = Math.floor(box.dist / SEG_LEN) % nSegs;
    if (!boxesBySeg.has(idx)) boxesBySeg.set(idx, []);
    boxesBySeg.get(idx).push(box);
  }
  const coinsBySeg = new Map();
  for (const coin of state.coins) {
    if (coin.taken) continue;
    const idx = ((Math.floor(coin.dist / SEG_LEN) % nSegs) + nSegs) % nSegs;
    if (!coinsBySeg.has(idx)) coinsBySeg.set(idx, []);
    coinsBySeg.get(idx).push(coin);
  }
  const kartsBySeg = new Map();
  for (const kart of state.karts) {
    if (kart.isPlayer) continue;
    const rel = wrapDelta(kart.dist, player.dist);
    if (rel < -180 || rel > DRAW_DIST * SEG_LEN) continue;
    const idx = segmentAt(kart.dist).index;
    if (!kartsBySeg.has(idx)) kartsBySeg.set(idx, []);
    kartsBySeg.get(idx).push(kart);
  }

  for (let n = drawn.length - 1; n >= 0; n--) {
    const { seg, p1, p2, fog, clip, worldX1, worldX2 } = drawn[n];
    if (p1.scale <= 0 || p1.y < -80) continue;
    const fogAlpha = 1 - fog;
    ctx.save();
    if (clip < H) {
      ctx.beginPath();
      ctx.rect(0, 0, W, clip + 2);
      ctx.clip();
    }
    drawRoadside(ctx, seg, p1, t);
    // Ink slicks lying on the stone.
    for (const slick of state.slicks) {
      if (Math.floor(slick.dist / SEG_LEN) % nSegs !== seg.index) continue;
      const sx = p1.x + slick.x * p1.w;
      ctx.fillStyle = 'rgba(24,14,44,0.88)';
      ctx.beginPath();
      ctx.ellipse(sx, p1.y, p1.w * 0.38, Math.max(2.5, p1.w * 0.075), 0, 0, 6.29);
      ctx.fill();
      ctx.fillStyle = 'rgba(150,110,255,0.5)';
      ctx.beginPath();
      ctx.ellipse(sx - p1.w * 0.1, p1.y - p1.w * 0.018, p1.w * 0.18, Math.max(1.2, p1.w * 0.028), 0, 0, 6.29);
      ctx.fill();
    }
    const coins = coinsBySeg.get(seg.index);
    if (coins) {
      for (const coin of coins) {
        const pct = (((coin.dist % SEG_LEN) + SEG_LEN) % SEG_LEN) / SEG_LEN;
        const cx = p1.x + (p2.x - p1.x) * pct + coin.x * (p1.w + (p2.w - p1.w) * pct);
        const cy = p1.y + (p2.y - p1.y) * pct;
        const scale = p1.scale + (p2.scale - p1.scale) * pct;
        const r = scale * 620 * W / 2 * 0.16;
        if (r > 1.6 && r < 30) drawCoin(ctx, cx, cy - r * 1.5, r, t, coin.dist * 0.01);
      }
    }
    const boxes = boxesBySeg.get(seg.index);
    if (boxes) {
      for (const box of boxes) {
        const s = p1.scale * 1500 * W / 2 * 0.34;
        if (s > 5 && s < 86) drawItemBox(ctx, p1.x + box.x * p1.w, p1.y - s * 0.95, s, t, box.spin);
      }
    }
    const karts = kartsBySeg.get(seg.index);
    if (karts) {
      for (const kart of karts) {
        const pct = (((kart.dist % SEG_LEN) + SEG_LEN) % SEG_LEN) / SEG_LEN;
        // Project from the kart's true distance to the camera: linear
        // interpolation across a near segment would balloon its size.
        const rel = wrapDelta(kart.dist, player.dist);
        const scale = CAM_DEPTH / Math.max(240, rel + camBackCur);
        const roadCx = W / 2 + scale * ((worldX1 + (worldX2 - worldX1) * pct) - cameraX) * W / 2;
        const kx = roadCx + kart.x * scale * ROAD_W * W / 2;
        const segY = seg.y1 + (seg.y2 - seg.y1) * pct;
        const ky = H / 2 - scale * (segY - cameraY) * H / 2;
        const kw = scale * 700 * W / 2;
        if (kw < 7) continue;
        const bounce = Math.abs(Math.sin(t * 9 + kart.id * 2.2)) * kw * 0.012 * Math.min(1, kart.speed / MAX_SPEED);
        drawKart(ctx, kart, kx, ky - bounce, kw, t, {
          angle: kart.spinT > 0 ? Math.sin(kart.spinAngle) * 0.5 : kart.steerVis * 0.05,
          lean: kart.steerVis,
        });
      }
    }
    ctx.restore();
    if (fogAlpha > 0.03 && p1.y > 0) {
      ctx.fillStyle = `rgba(74,44,110,${(fogAlpha * 0.55).toFixed(3)})`;
      const top = Math.max(0, p2.y);
      ctx.fillRect(0, top, W, Math.max(0, p1.y - top));
    }
  }

  // Player kart, big at the bottom centre, leaning and shaking.
  const shake = player.offroad && player.speed > 1200 ? (Math.random() - 0.5) * 7 : 0;
  const bounce = Math.abs(Math.sin(t * 10)) * 3 * Math.min(1, speedPct);
  const zoomF = PLAYER_Z / camBackCur;
  const playerW = 330 * (0.6 + 0.4 * zoomF);
  const playerX = W / 2 + player.x * 150 * zoomF + player.steerVis * 26 + shake;
  const playerBaseY = H - 42 + (1 - zoomF) * 30 - bounce + (player.boostT > 0 ? 6 : 0);
  if (player.drifting && player.speed > 2000) {
    for (const side of [-1, 1]) {
      spawnParticle(playerX + side * playerW * 0.44, playerBaseY - 8,
        -player.driftDir * (40 + Math.random() * 70) + side * 46,
        -14 - Math.random() * 40, 0.7 + Math.random() * 0.4,
        12 + Math.random() * 10, '#e8e2f2', 38);
      spawnParticle(playerX + side * playerW * 0.44, playerBaseY - 8,
        -player.driftDir * (60 + Math.random() * 90) + side * 30,
        -20 - Math.random() * 46, 0.55 + Math.random() * 0.4,
        9 + Math.random() * 8, '#e8e2f2', 30);
    }
  }
  if (player.offroad && player.speed > 1500) {
    spawnParticle(playerX + (Math.random() - 0.5) * playerW * 0.8, playerBaseY - 4,
      (Math.random() - 0.5) * 130, -30 - Math.random() * 60, 0.5, 7, '#9a7a5c', 22);
  }
  updateParticles(ctx, dt);
  const driftAngle = player.drifting ? player.driftDir * 0.16 : player.steerVis * 0.045;
  const spinAngle = player.spinT > 0 ? Math.sin(player.spinAngle) * 0.55 : 0;
  drawKart(ctx, player, playerX, playerBaseY, playerW, t, {
    angle: driftAngle + spinAngle,
    lean: player.steerVis,
    noTag: true,
  });

  // Speed streaks while boosting.
  if (player.boostT > 0) {
    ctx.strokeStyle = 'rgba(255,220,160,0.5)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 14; i++) {
      const a = hash01(i * 7 + Math.floor(t * 14)) * 6.28;
      const r0 = 330 + hash01(i * 3 + Math.floor(t * 14)) * 220;
      const sx = W / 2 + Math.cos(a) * r0 * 1.25;
      const sy = H / 2 + Math.sin(a) * r0 * 0.72;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(a) * 66, sy + Math.sin(a) * 40);
      ctx.stroke();
    }
  }
  // Vignette to seat the scene.
  const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  vig.addColorStop(0, 'rgba(10,6,30,0)');
  vig.addColorStop(1, 'rgba(10,6,30,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);
}

function drawSegment(ctx, { seg, p1, p2 }) {
  const stripe = seg.stripe;
  // Plaza ground strip.
  ctx.fillStyle = stripe ? GROUND_A : GROUND_B;
  ctx.fillRect(0, p2.y, W, p1.y - p2.y + 1);
  // Warm stone sidewalk.
  poly(ctx, p1.x - p1.w * 1.52, p1.y, p1.x + p1.w * 1.52, p1.y,
    p2.x + p2.w * 1.52, p2.y, p2.x - p2.w * 1.52, p2.y, stripe ? WALK_A : WALK_B);
  // Red/white curbs.
  poly(ctx, p1.x - p1.w * 1.13, p1.y, p1.x + p1.w * 1.13, p1.y,
    p2.x + p2.w * 1.13, p2.y, p2.x - p2.w * 1.13, p2.y, stripe ? '#e63b2e' : '#fff3d6');
  // Stone road.
  poly(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y,
    p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, stripe ? ROAD_A : ROAD_B);
  if (stripe === 0) {
    poly(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y,
      p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, 'rgba(255,170,80,0.055)');
  }
  // Stone seams across the road.
  if (stripe === 0 && p1.w > 26) {
    ctx.strokeStyle = 'rgba(20,16,44,0.35)';
    ctx.lineWidth = Math.max(1, p1.w * 0.006);
    ctx.beginPath();
    ctx.moveTo(p1.x - p1.w, p1.y);
    ctx.lineTo(p1.x + p1.w, p1.y);
    ctx.stroke();
  }
  // Gold centre dashes + faint lane lines.
  if (stripe === 0) {
    poly(ctx, p1.x - p1.w * 0.022, p1.y, p1.x + p1.w * 0.022, p1.y,
      p2.x + p2.w * 0.022, p2.y, p2.x - p2.w * 0.022, p2.y, '#ffd23e');
  }
  for (const laneX of [-0.5, 0.5]) {
    poly(ctx, p1.x + p1.w * (laneX - 0.012), p1.y, p1.x + p1.w * (laneX + 0.012), p1.y,
      p2.x + p2.w * (laneX + 0.012), p2.y, p2.x + p2.w * (laneX - 0.012), p2.y,
      'rgba(255,243,214,0.4)');
  }
  // Chequered start/finish line.
  if (seg.index === 0 || seg.index === 1) {
    const cols = 10;
    for (let c = 0; c < cols; c++) {
      const f1 = -1 + c * 2 / cols;
      const f2 = -1 + (c + 1) * 2 / cols;
      poly(ctx, p1.x + p1.w * f1, p1.y, p1.x + p1.w * f2, p1.y,
        p2.x + p2.w * f2, p2.y, p2.x + p2.w * f1, p2.y,
        (c + seg.index) % 2 ? '#17121f' : '#fff8e6');
    }
  }
  // Painted grid slots on the final straight behind the line.
  if (seg.index > SEGMENTS.length - 36 && seg.index % 8 === 0) {
    for (const gx of [-0.42, 0.42]) {
      ctx.strokeStyle = 'rgba(255,248,230,0.75)';
      ctx.lineWidth = Math.max(1.5, p1.w * 0.014);
      ctx.beginPath();
      ctx.moveTo(p1.x + p1.w * (gx - 0.24), p1.y);
      ctx.lineTo(p1.x + p1.w * (gx + 0.24), p1.y);
      ctx.stroke();
    }
  }
}

function drawRoadside(ctx, seg, p1, t) {
  const idx = seg.index;
  const scaleW = p1.w;
  // Lantern arches: grand gate at the line, strings around the course.
  if (idx === 2) drawArch(ctx, p1.x, p1.y, scaleW, p1.scale, t, true);
  else if (idx % 120 === 60) drawArch(ctx, p1.x, p1.y, scaleW, p1.scale, t, false);
  // Food stalls, alternating sides with a deterministic kind.
  if (idx % 11 === 3) {
    const kind = STALL_KINDS[Math.floor(hash01(idx * 3) * STALL_KINDS.length)];
    drawStall(ctx, p1.x - scaleW * 2.28, p1.y, scaleW * 0.84, kind, -1, t, idx);
  }
  if (idx % 11 === 8) {
    const kind = STALL_KINDS[Math.floor(hash01(idx * 5 + 2) * STALL_KINDS.length)];
    drawStall(ctx, p1.x + scaleW * 2.28, p1.y, scaleW * 0.84, kind, 1, t, idx + 40);
  }
  // Lantern poles between stalls.
  if (idx % 9 === 1) drawLanternPole(ctx, p1.x - scaleW * 1.38, p1.y, scaleW * 0.94, 1, t, idx);
  if (idx % 9 === 5) drawLanternPole(ctx, p1.x + scaleW * 1.38, p1.y, scaleW * 0.94, -1, t, idx + 9);
  // Paper-lantern bunting strung from poles toward the stalls.
  if (idx % 18 === 8 && scaleW > 30) {
    for (const side of [-1, 1]) {
      const x0 = p1.x + side * scaleW * 1.42;
      const y0 = p1.y - scaleW * 1.02;
      const x1 = p1.x + side * scaleW * 2.6;
      const y1 = p1.y - scaleW * 0.8;
      ctx.strokeStyle = 'rgba(20,10,40,0.7)';
      ctx.lineWidth = Math.max(1, scaleW * 0.008);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2, Math.max(y0, y1) + scaleW * 0.16, x1, y1);
      ctx.stroke();
      for (let i = 1; i <= 4; i++) {
        const f = i / 5;
        const lx = x0 + (x1 - x0) * f;
        const ly = y0 + (y1 - y0) * f + Math.sin(f * Math.PI) * scaleW * 0.15;
        drawLantern(ctx, lx, ly + scaleW * 0.06, Math.max(2.5, scaleW * 0.05),
          i % 2 ? '#ffb340' : '#e63b2e', t, idx + i);
      }
    }
  }
}

// ---------- HUD ------------------------------------------------------------
function panel(ctx, x, y, w, h, alpha = 0.62) {
  ctx.fillStyle = `rgba(16,10,40,${alpha})`;
  rr(ctx, x, y, w, h, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,62,0.55)';
  ctx.lineWidth = 2;
  rr(ctx, x, y, w, h, 16);
  ctx.stroke();
}

export function drawHUD(ctx, state, t) {
  ensureGlows();
  const player = state.player;
  // Lap + position, top left, big enough to read at a glance.
  panel(ctx, 22, 20, 252, 128);
  text(ctx, 'LAP', 48, 52, 25, '#a8ecff', 'left');
  text(ctx, `${player.lap}/3`, 118, 54, 52, '#ffffff', 'left');
  text(ctx, 'POS', 48, 112, 25, '#ffb3ab', 'left');
  const posColor = state.playerPos === 1 ? '#ffd23e' : '#ffffff';
  text(ctx, `${state.playerPos}/8`, 118, 114, 52, posColor, 'left');
  if (state.playerPos === 1) drawGlow(ctx, GLOW_GOLD, 190, 112, 62, 0.5);

  // Race clock, top centre.
  panel(ctx, W / 2 - 108, 20, 216, 62);
  text(ctx, formatTime(state.time), W / 2, 52, 40, '#ffffff');
  if (state.bestLap !== null) {
    text(ctx, `BEST ${formatTime(state.bestLap)}`, W / 2, 104, 19, '#a8ecff');
  }

  // Minimap, top right: whole course + all eight karts.
  const mapX = W - 222;
  const mapY = 20;
  const mapS = 200;
  panel(ctx, mapX, mapY, mapS, mapS + 44, 0.8);
  ctx.strokeStyle = 'rgba(255,243,214,0.28)';
  ctx.lineWidth = 13;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  OUTLINE.forEach((p, i) => {
    const px = mapX + 14 + p.x * (mapS - 28);
    const py = mapY + 12 + p.y * (mapS - 28);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = '#4c4968';
  ctx.lineWidth = 8;
  ctx.stroke();
  // Start tick.
  const start = OUTLINE[0];
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(mapX + 14 + start.x * (mapS - 28) - 5, mapY + 12 + start.y * (mapS - 28) - 2, 10, 4);
  for (const kart of state.karts) {
    const idx = segmentAt(kart.dist).index;
    const p = OUTLINE[idx];
    const px = mapX + 14 + p.x * (mapS - 28);
    const py = mapY + 12 + p.y * (mapS - 28);
    ctx.fillStyle = kart.body;
    ctx.beginPath();
    ctx.arc(px, py, kart.isPlayer ? 8 : 6, 0, 6.29);
    ctx.fill();
    ctx.strokeStyle = kart.isPlayer ? '#ffffff' : 'rgba(16,10,40,0.8)';
    ctx.lineWidth = kart.isPlayer ? 3 : 1.5;
    ctx.beginPath();
    ctx.arc(px, py, kart.isPlayer ? 8 : 6, 0, 6.29);
    ctx.stroke();
  }
  drawCoin(ctx, mapX + 34, mapY + mapS + 22, 13, t, 0);
  text(ctx, `× ${player.coins}`, mapX + 58, mapY + mapS + 23, 26, '#ffd23e', 'left');
  text(ctx, 'COINS', mapX + mapS - 16, mapY + mapS + 23, 17, '#cbb8ff', 'right');

  // Item slot + speed, bottom right.
  const slotX = W - 150;
  const slotY = H - 168;
  panel(ctx, slotX, slotY, 128, 128, 0.7);
  if (player.item) {
    const pulse = 1 + Math.sin(t * 6) * 0.05;
    drawGlow(ctx, GLOW_GOLD, slotX + 64, slotY + 56, 62 * pulse, 0.75);
    drawItemIcon(ctx, player.item, slotX + 64, slotY + 54, 96 * pulse, t);
    text(ctx, 'SPACE!', slotX + 64, slotY + 112, 20, '#ffd23e');
  } else {
    ctx.strokeStyle = 'rgba(255,243,214,0.35)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 7]);
    rr(ctx, slotX + 18, slotY + 14, 92, 84, 14);
    ctx.stroke();
    ctx.setLineDash([]);
    text(ctx, '?', slotX + 64, slotY + 56, 46, 'rgba(255,243,214,0.45)');
    text(ctx, 'ITEM', slotX + 64, slotY + 112, 19, '#cbb8ff');
  }
  const kmh = Math.round(player.speed / MAX_SPEED * 168);
  text(ctx, String(kmh), W - 176, H - 74, 62, player.boostT > 0 ? '#ffb340' : '#ffffff', 'right');
  text(ctx, 'km/h', W - 168, H - 74, 22, '#a8ecff', 'left');

  // Drift charge meter, bottom left.
  if (player.drifting || player.driftCharge > 0) {
    panel(ctx, 22, H - 108, 252, 76, 0.6);
    text(ctx, 'DRIFT', 42, H - 84, 21, '#ffb3ab', 'left');
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    rr(ctx, 42, H - 66, 212, 18, 9);
    ctx.fill();
    const f = Math.min(1, player.driftCharge / 1.2);
    const grad = ctx.createLinearGradient(42, 0, 254, 0);
    grad.addColorStop(0, '#ffb340');
    grad.addColorStop(1, '#ff5a4e');
    ctx.fillStyle = grad;
    if (f > 0.02) {
      rr(ctx, 42, H - 66, 212 * f, 18, 9);
      ctx.fill();
    }
    if (player.driftCharge > 0.55) text(ctx, 'RELEASE!', 254, H - 84, 20, '#ffd23e', 'right');
  } else {
    text(ctx, '←→ steer · ↑ gas · SHIFT drift · SPACE item · P pause',
      26, H - 30, 17, 'rgba(255,243,214,0.75)', 'left', 700);
  }

  // Active effect chips under the lap panel.
  let chipY = 162;
  const chips = [];
  if (player.boostT > 0) chips.push(['BOOST', '#ff8a5c']);
  if (player.shieldT > 0) chips.push([`SHIELD ${Math.ceil(player.shieldT)}s`, '#a8ecff']);
  if (player.magnetT > 0) chips.push([`MAGNET ${Math.ceil(player.magnetT)}s`, '#ffe066']);
  for (const [label, color] of chips) {
    panel(ctx, 22, chipY, 168, 38, 0.55);
    text(ctx, label, 106, chipY + 20, 20, color);
    chipY += 46;
  }

  // Centre message + popups.
  if (state.messageT > 0 && state.message) {
    const scale = 1 + Math.max(0, state.messageT - 1.2) * 0.25;
    text(ctx, state.message, W / 2, 168, 64 * scale, '#ffd23e');
  }
  state.popups.forEach((p, i) => {
    const alpha = p.t < 1.7 ? 1 : 1 - (p.t - 1.7) / 0.5;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    text(ctx, p.text, W / 2, 228 + i * 40 - p.t * 14, 32, p.color);
    ctx.restore();
  });
}

// ---------- screens --------------------------------------------------------
export function getButtons(phase) {
  if (phase === 'title') return [{ id: 'start', x: W / 2 - 170, y: 548, w: 340, h: 72, label: 'START RACE' }];
  if (phase === 'paused') return [
    { id: 'resume', x: W / 2 - 160, y: 380, w: 320, h: 64, label: 'RESUME' },
    { id: 'restart', x: W / 2 - 160, y: 462, w: 320, h: 64, label: 'RESTART' },
  ];
  if (phase === 'finished') return [{ id: 'again', x: W / 2 - 170, y: 606, w: 340, h: 68, label: 'RACE AGAIN' }];
  return [];
}

function drawButtons(ctx, phase, hoverId, t) {
  for (const b of getButtons(phase)) {
    const hover = hoverId === b.id;
    const pulse = hover ? 1.03 : 1 + Math.sin(t * 3.2) * 0.012;
    ctx.save();
    ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
    ctx.scale(pulse, pulse);
    drawGlow(ctx, GLOW_RED, 0, 0, b.w * 0.62, hover ? 0.85 : 0.55);
    const grad = ctx.createLinearGradient(0, -b.h / 2, 0, b.h / 2);
    grad.addColorStop(0, hover ? '#ff6a4e' : '#e63b2e');
    grad.addColorStop(1, '#a81f2b');
    ctx.fillStyle = grad;
    rr(ctx, -b.w / 2, -b.h / 2, b.w, b.h, 18);
    ctx.fill();
    ctx.strokeStyle = '#ffd23e';
    ctx.lineWidth = 3.5;
    rr(ctx, -b.w / 2, -b.h / 2, b.w, b.h, 18);
    ctx.stroke();
    text(ctx, b.label, 0, 2, 34, '#fff8e6');
    ctx.restore();
  }
}

function dim(ctx, alpha = 0.45) {
  ctx.fillStyle = `rgba(12,7,34,${alpha})`;
  ctx.fillRect(0, 0, W, H);
}

export function drawTitle(ctx, state, t, hoverId) {
  ensureGlows();
  dim(ctx, 0.34);
  // Lantern row across the top.
  for (let i = 0; i < 11; i++) {
    const x = 90 + i * 110;
    const y = 58 + Math.sin(i / 10 * Math.PI) * 26;
    drawLantern(ctx, x, y, 21, i % 2 ? '#ffb340' : '#e63b2e', t, i * 1.3);
  }
  text(ctx, 'LANTERN CUP', W / 2, 168, 96, '#ffd23e');
  text(ctx, '灯 会 杯 · NIGHT MARKET KART', W / 2, 232, 34, '#ffb3ab');
  text(ctx, '3 laps · 8 karts · one glowing night market', W / 2, 276, 25, '#ffffff', 'center', 700);

  panel(ctx, W / 2 - 430, 306, 860, 150, 0.66);
  text(ctx, 'HOW TO RACE', W / 2, 336, 24, '#a8ecff');
  text(ctx, '← → or A/D steer    ↑ / W gas    ↓ / S brake', W / 2, 372, 26, '#ffffff', 'center', 700);
  text(ctx, 'SHIFT drift to charge a boost    SPACE use item    P pause', W / 2, 408, 26, '#ffffff', 'center', 700);
  // Item legend.
  const items = [['chili', 'Chili boost'], ['shield', 'Pearl shield'], ['ink', 'Ink slick'], ['magnet', 'Coin magnet']];
  items.forEach(([item, label], i) => {
    const x = W / 2 - 315 + i * 210;
    drawItemIcon(ctx, item, x, 486, 54, t);
    text(ctx, label, x, 526, 19, '#ffe9a8', 'center', 700);
  });
  drawButtons(ctx, 'title', hoverId, t);
  text(ctx, 'Grab the glowing ? boxes — finish first to take the Lantern Cup!',
    W / 2, 660, 21, 'rgba(255,243,214,0.9)', 'center', 700);
}

export function drawCountdown(ctx, state, t) {
  const n = Math.max(0, Math.ceil(state.countdownT - 0.4));
  // Start lights.
  panel(ctx, W / 2 - 128, 96, 256, 76, 0.7);
  for (let i = 0; i < 3; i++) {
    const lit = state.phase === 'racing' || n <= 3 - i;
    const cx = W / 2 - 72 + i * 72;
    if (lit) drawGlow(ctx, state.phase === 'racing' ? GLOW_CYAN : GLOW_RED, cx, 134, 44, 0.9);
    ctx.fillStyle = lit ? (state.phase === 'racing' ? '#2ee66b' : '#ff3b30') : '#3a3350';
    ctx.beginPath();
    ctx.arc(cx, 134, 25, 0, 6.29);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.arc(cx - 8, 126, 7, 0, 6.29);
    ctx.fill();
  }
  if (state.phase === 'countdown' && n >= 1) {
    const frac = (state.countdownT - 0.4) - Math.floor(state.countdownT - 0.4);
    const scale = 1.25 - frac * 0.25;
    drawGlow(ctx, GLOW_RED, W / 2, 272, 136 * scale, 0.6);
    text(ctx, String(n), W / 2, 272, 142 * scale, '#ffffff');
    text(ctx, 'GET READY…', W / 2, 414, 32, '#ffd23e');
  }
}

export function drawPause(ctx, state, t, hoverId) {
  dim(ctx, 0.55);
  panel(ctx, W / 2 - 260, 196, 520, 368, 0.8);
  text(ctx, 'PAUSED', W / 2, 262, 58, '#ffd23e');
  text(ctx, `LAP ${state.player.lap}/3 · POS ${state.playerPos}/8 · ${formatTime(state.time)}`,
    W / 2, 322, 27, '#ffffff', 'center', 700);
  drawButtons(ctx, 'paused', hoverId, t);
}

export function drawFinish(ctx, state, t, dt, hoverId) {
  ensureGlows();
  updateConfetti(ctx, dt, true);
  const table = finalStandings(state);
  const myPlace = table.findIndex((r) => r.kart.isPlayer) + 1;
  // Banner.
  drawGlow(ctx, GLOW_GOLD, W / 2, 108, 340, 0.6);
  text(ctx, myPlace === 1 ? 'CHAMPION!' : 'FINISH!', W / 2, 84, 76, '#ffd23e');
  text(ctx, `POS ${myPlace}/8 · ${formatTime(state.player.finishTime ?? state.time)} · ${state.player.coins} coins`,
    W / 2, 146, 32, '#ffffff');
  // Standings table.
  panel(ctx, W / 2 - 330, 178, 660, 402, 0.78);
  table.forEach((row, i) => {
    const y = 212 + i * 46;
    if (row.kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,210,62,0.2)';
      rr(ctx, W / 2 - 310, y - 21, 620, 42, 10);
      ctx.fill();
    }
    text(ctx, `${i + 1}`, W / 2 - 272, y, 30, i === 0 ? '#ffd23e' : '#cbb8ff');
    ctx.fillStyle = row.kart.body;
    rr(ctx, W / 2 - 238, y - 14, 44, 28, 8);
    ctx.fill();
    ctx.fillStyle = row.kart.accent;
    ctx.fillRect(W / 2 - 238, y - 4, 44, 8);
    text(ctx, row.kart.name, W / 2 - 178, y, 27,
      row.kart.isPlayer ? '#ffd23e' : '#ffffff', 'left');
    text(ctx, formatTime(row.time) + (row.projected ? ' *' : ''), W / 2 + 292, y, 27, '#a8ecff', 'right');
  });
  drawButtons(ctx, 'finished', hoverId, t);
}
