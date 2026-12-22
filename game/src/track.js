// LANTERN CUP track definition: a closed loop of road segments through a
// lantern-lit night market. Pure data + geometry, no DOM, so Node tests can
// import it directly.
//
// Each segment is SEG_LEN world units long. `curve` bends the road sideways
// (positive = right), `y` is the road height at the segment start (hills).

export const SEG_LEN = 200;
export const ROAD_W = 2000; // half-width of the road in world units
export const RUMBLE = 3; // segments per red/white curb stripe
export const LAPS = 3;

// [enter, hold, leave, curve, hill] — eased in/out like a hand-laid course:
// a flat start straight under the lantern arch, sweepers past the food
// stalls, a hairpin around the ferris wheel, then a downhill run home.
const SECTIONS = [
  [30, 40, 30, 0, 0], // start straight (grid + paifang gate)
  [25, 25, 25, 2, 12], // gentle right, rising
  [20, 20, 20, 0, 26], // climb to the stall terraces
  [30, 30, 30, -3, -18], // left sweeper downhill
  [18, 18, 18, 0, -10],
  [28, 34, 28, 4, 8], // long right past the skewer row
  [16, 16, 16, -2, 20],
  [24, 24, 24, 0, 34], // steep climb, lantern strings overhead
  [26, 26, 26, -4, -6], // left over the crest
  [14, 14, 14, 2, -22],
  [20, 26, 20, 6, 0], // the ferris-wheel hairpin (right)
  [18, 18, 18, 0, 14],
  [30, 30, 30, -3, 10], // tea-house esses, part one
  [22, 22, 22, 3, -14], // esses, part two
  [16, 16, 16, 0, -26], // plunge toward the canal bridge
  [26, 32, 26, -5, 4], // fast left on the bridge
  [18, 18, 18, 1, 18],
  [24, 24, 24, 4, 22], // right, climbing past the dumpling stalls
  [20, 20, 20, 0, -8],
  [28, 28, 28, -4, -20], // downhill left
  [15, 15, 15, 0, -12],
  [22, 28, 22, 5, 6], // tight right by the pearl-tea sign
  [26, 26, 26, -2, 16],
  [34, 40, 34, 0, -30], // long downhill straight, finish in sight
  [20, 20, 20, 2, -6],
];

function easeIn(a, b, t) { return a + (b - a) * t * t; }
function easeInOut(a, b, t) { return a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5); }

function buildSegments() {
  const segments = [];
  let y = 0;
  const push = (curve, y1, y2) => {
    const n = segments.length;
    segments.push({
      index: n,
      curve,
      y1,
      y2,
      z1: n * SEG_LEN,
      z2: (n + 1) * SEG_LEN,
      stripe: Math.floor(n / RUMBLE) % 2,
    });
  };
  for (const [enter, hold, leave, curve, hill] of SECTIONS) {
    const total = enter + hold + leave;
    const startY = y;
    const endY = y + hill * SEG_LEN * 0.3;
    for (let n = 0; n < enter; n++) {
      push(easeIn(0, curve, n / enter),
        easeInOut(startY, endY, n / total),
        easeInOut(startY, endY, (n + 1) / total));
    }
    for (let n = 0; n < hold; n++) {
      const k = enter + n;
      push(curve,
        easeInOut(startY, endY, k / total),
        easeInOut(startY, endY, (k + 1) / total));
    }
    for (let n = 0; n < leave; n++) {
      const k = enter + hold + n;
      push(easeInOut(curve, 0, n / leave),
        easeInOut(startY, endY, k / total),
        easeInOut(startY, endY, (k + 1) / total));
    }
    y = endY;
  }
  // Close the loop vertically: ease the last stretch back to height 0 so
  // the start straight meets the final straight without a step.
  const tail = 90;
  const n = segments.length;
  for (let i = 0; i < tail; i++) {
    const seg = segments[n - tail + i];
    const t = i / tail;
    const drop = y * (t * t * (3 - 2 * t));
    seg.y1 -= drop;
    const t2 = (i + 1) / tail;
    seg.y2 -= y * (t2 * t2 * (3 - 2 * t2));
  }
  return segments;
}

export const SEGMENTS = buildSegments();
export const TRACK_LEN = SEGMENTS.length * SEG_LEN;

export function segmentAt(dist) {
  const n = SEGMENTS.length;
  const idx = ((Math.floor(dist / SEG_LEN) % n) + n) % n;
  return SEGMENTS[idx];
}

export function curveAhead(dist, lookahead = 2400) {
  // Weighted average curve a little way ahead, for AI braking / racing line.
  let sum = 0;
  let weight = 0;
  for (let d = 0; d <= lookahead; d += SEG_LEN * 2) {
    const w = 1 - d / (lookahead * 1.6);
    sum += segmentAt(dist + d).curve * w;
    weight += w;
  }
  return sum / weight;
}

// Top-down outline for the minimap: a hand-laid closed spline echoing the
// course shape (start straight, ferris hairpin, tea-house esses), sampled
// once per segment so a kart's segment index maps straight onto it.
const MAP_POINTS = [
  [0.70, 0.88], [0.79, 0.66], [0.70, 0.47], [0.83, 0.30], [0.68, 0.13],
  [0.46, 0.20], [0.33, 0.08], [0.15, 0.20], [0.24, 0.38], [0.10, 0.56],
  [0.22, 0.73], [0.42, 0.66], [0.50, 0.85],
];
export function minimapOutline() {
  const pts = [];
  const n = MAP_POINTS.length;
  const per = Math.ceil(SEGMENTS.length / n);
  for (let i = 0; i < n; i++) {
    const p0 = MAP_POINTS[(i - 1 + n) % n];
    const p1 = MAP_POINTS[i];
    const p2 = MAP_POINTS[(i + 1) % n];
    const p3 = MAP_POINTS[(i + 2) % n];
    for (let j = 0; j < per; j++) {
      const t = j / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const catmull = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t
        + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      pts.push({ x: catmull(p0[0], p1[0], p2[0], p3[0]), y: catmull(p0[1], p1[1], p2[1], p3[1]) });
    }
  }
  return pts.slice(0, SEGMENTS.length);
}

// Deterministic hash for roadside decoration placement (stalls, lanterns).
export function hash01(n) {
  let h = (n * 2654435761) >>> 0;
  h ^= h >> 13;
  h = (h * 1274126177) >>> 0;
  h ^= h >> 16;
  return (h >>> 0) / 4294967296;
}
