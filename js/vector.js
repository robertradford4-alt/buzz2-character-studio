/* Alpha mask -> clean SVG silhouette.
   Marching squares builds edge segments, segments are chained into rings,
   simplified with Douglas-Peucker, then emitted as an even-odd path. */

import { ctx2d } from './imgedit.js';

const CASE_EDGES = [
  [],            // 0000
  [[3, 0]],      // 0001 TL
  [[0, 1]],      // 0010 TR
  [[3, 1]],      // 0011 TL TR
  [[1, 2]],      // 0100 BR
  [[3, 2], [0, 1]], // 0101 TL BR (saddle)
  [[0, 2]],      // 0110 TR BR
  [[3, 2]],      // 0111 TL TR BR
  [[2, 3]],      // 1000 BL
  [[0, 2]],      // 1001 TL BL
  [[0, 3], [1, 2]], // 1010 TR BL (saddle)
  [[1, 2]],      // 1011 TL TR BL
  [[1, 3]],      // 1100 BR BL
  [[0, 1]],      // 1101 TL BR BL
  [[0, 3]],      // 1110 TR BR BL
  []             // 1111
];

function maskFromCanvas(canvas, threshold = 128, maxSide = 900) {
  const scale = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
  const w = Math.max(2, Math.round(canvas.width * scale));
  const h = Math.max(2, Math.round(canvas.height * scale));
  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  const c = ctx2d(tmp);
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  c.drawImage(canvas, 0, 0, w, h);
  const d = c.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0, p = 3; i < w * h; i++, p += 4) mask[i] = d[p] >= threshold ? 1 : 0;
  return { mask, w, h, scale };
}

function dp(points, eps) {
  if (points.length < 3) return points;
  let maxD = 0, idx = 0;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const dist = Math.abs(dy * (px - ax) - dx * (py - ay)) / len;
    if (dist > maxD) { maxD = dist; idx = i; }
  }
  if (maxD <= eps) return [points[0], points[points.length - 1]];
  const left = dp(points.slice(0, idx + 1), eps);
  const right = dp(points.slice(idx), eps);
  return left.slice(0, -1).concat(right);
}

/** Returns an array of point rings in image pixel space. */
export function traceContours(canvas, { threshold = 128, maxSide = 900 } = {}) {
  const { mask, w, h, scale } = maskFromCanvas(canvas, threshold, maxSide);
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x]);

  const segments = [];
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const tl = at(x, y), tr = at(x + 1, y), br = at(x + 1, y + 1), bl = at(x, y + 1);
      const code = tl | (tr << 1) | (br << 2) | (bl << 3);
      const pairs = CASE_EDGES[code];
      if (!pairs.length) continue;
      // Edge midpoints shared with the neighbouring cells, so segments chain:
      // 0 top, 1 right, 2 bottom, 3 left.
      const ex = [x + 1.5, x + 2, x + 1.5, x + 1];
      const ey = [y + 1, y + 1.5, y + 2, y + 1.5];
      for (const [e1, e2] of pairs) {
        segments.push([ex[e1], ey[e1], ex[e2], ey[e2]]);
      }
    }
  }

  // chain segments into rings
  const key = (x, y) => `${Math.round(x * 100)},${Math.round(y * 100)}`;
  const buckets = new Map();
  segments.forEach((s, i) => {
    push(buckets, key(s[0], s[1]), i);
    push(buckets, key(s[2], s[3]), i);
  });
  const used = new Uint8Array(segments.length);
  const rings = [];

  const startKey = (r) => key(r[0][0], r[0][1]);
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const ring = [[segments[i][0], segments[i][1]], [segments[i][2], segments[i][3]]];
    let guard = 0;
    while (guard++ < segments.length + 4) {
      const last = ring[ring.length - 1];
      if (ring.length > 2 && key(last[0], last[1]) === startKey(ring)) break;
      const k = key(last[0], last[1]);
      const list = buckets.get(k) || [];
      let next = -1;
      for (const j of list) { if (!used[j]) { next = j; break; } }
      if (next < 0) break;
      used[next] = 1;
      const s = segments[next];
      const startsHere = key(s[0], s[1]) === k;
      ring.push(startsHere ? [s[2], s[3]] : [s[0], s[1]]);
    }
    // Only keep rings that actually come back to where they started — an open
    // chain is a tracing failure and would export as a stray sliver.
    if (ring.length >= 4 && key(ring[ring.length - 1][0], ring[ring.length - 1][1]) === startKey(ring)) {
      ring.pop();
      rings.push(ring);
    }
  }

  const inv = 1 / scale;
  return rings.map(r => {
    const simplified = dp(r, 0.9);
    return simplified.map(([x, y]) => [x * inv, y * inv]);
  });
}

function push(map, k, v) {
  const a = map.get(k);
  if (a) a.push(v); else map.set(k, [v]);
}

export function contoursToPath(rings) {
  return rings
    .map(ring => 'M' + ring.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L') + 'Z')
    .join('');
}

export function buildSVG(canvas, { fill = '#000000', threshold = 128 } = {}) {
  const rings = traceContours(canvas, { threshold });
  const d = contoursToPath(rings);
  const naturalW = canvas.width;
  const naturalH = canvas.height;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${naturalW} ${naturalH}" width="${naturalW}" height="${naturalH}">
  <path fill="${fill}" fill-rule="evenodd" d="${d}"/>
</svg>`;
}

/** Handy for engines: outline point count + path, as JSON. */
export function buildOutlineJSON(canvas, { threshold = 128 } = {}) {
  const rings = traceContours(canvas, { threshold });
  return {
    width: canvas.width,
    height: canvas.height,
    unit: 'pixels, origin top-left',
    rings: rings.map(r => r.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]))
  };
}
