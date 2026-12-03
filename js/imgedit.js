/* Canvas helpers + matte operations.
   Every function takes a canvas and mutates it in place unless stated otherwise. */

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function ctx2d(c) {
  return c.getContext('2d', { willReadFrequently: true });
}

export function cloneCanvas(src) {
  const c = makeCanvas(src.width, src.height);
  ctx2d(c).drawImage(src, 0, 0);
  return c;
}

/** Draw an image (or canvas) into a new canvas, capped at maxSide. */
export function canvasFromSource(src, maxSide = 4096) {
  const sw = src.naturalWidth || src.width;
  const sh = src.naturalHeight || src.height;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const c = makeCanvas(sw * scale, sh * scale);
  const x = ctx2d(c);
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

function clamp(n, a, b) { return n < a ? a : n > b ? b : n; }

/* ---------------------------------------------------------------- colour --- */

export function colorAt(canvas, x, y) {
  const d = ctx2d(canvas).getImageData(x, y, 1, 1).data;
  return { r: d[0], g: d[1], b: d[2], a: d[3] };
}

export function hexOf({ r, g, b }) {
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}

/** Average colour of the four corners — a good guess for a photo backdrop. */
export function cornerColor(canvas) {
  const w = canvas.width, h = canvas.height;
  const pts = [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]];
  let r = 0, g = 0, b = 0;
  for (const [x, y] of pts) { const c = colorAt(canvas, x, y); r += c.r; g += c.g; b += c.b; }
  return { r: Math.round(r / 4), g: Math.round(g / 4), b: Math.round(b / 4), a: 255 };
}

/* --------------------------------------------------------------- removal --- */

/** Global colour removal with soft falloff — for green screens. */
export function removeColor(canvas, color, tolerance = 48, softness = 24) {
  const { width: w, height: h } = canvas;
  const cx = ctx2d(canvas);
  const img = cx.getImageData(0, 0, w, h);
  const d = img.data;
  const { r, g, b } = color;
  const maxD = 441.673;
  const hard = tolerance / 255 * maxD;
  const soft = softness / 255 * maxD;
  let removed = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const dist = Math.hypot(d[i] - r, d[i + 1] - g, d[i + 2] - b);
    if (dist <= hard) { d[i + 3] = 0; removed++; }
    else if (soft > 0 && dist <= hard + soft) {
      const k = (dist - hard) / soft;
      d[i + 3] = Math.round(d[i + 3] * k);
      removed++;
    }
  }
  cx.putImageData(img, 0, 0);
  return removed;
}

/**
 * Flood the background inward from all four borders.
 * Region-grows through smooth gradients, stops at the subject edge.
 * seed: optional colour to anchor the growth (from a click). If omitted the
 * border colours themselves seed it.
 */
export function floodBackground(canvas, { tolEdge = 26, tolSeed = 96, seed = null } = {}) {
  const { width: w, height: h } = canvas;
  const cx = ctx2d(canvas);
  const img = cx.getImageData(0, 0, w, h);
  const d = img.data;
  const n = w * h;
  const visited = new Uint8Array(n);
  const stack = new Int32Array(n);
  let sp = 0;
  const seedR = seed ? seed.r : 0, seedG = seed ? seed.g : 0, seedB = seed ? seed.b : 0;
  const tol2 = tolEdge * tolEdge;
  const seedTol2 = tolSeed * tolSeed;

  const matchesSeed = (i) => {
    if (!seed) return true;
    const p = i * 4;
    if (d[p + 3] < 8) return true;
    const dr = d[p] - seedR, dg = d[p + 1] - seedG, db = d[p + 2] - seedB;
    return dr * dr + dg * dg + db * db <= seedTol2;
  };

  const push = (i) => {
    if (i < 0 || i >= n || visited[i]) return;
    if (d[i * 4 + 3] < 8) { visited[i] = 1; stack[sp++] = i; return; }
    if (!matchesSeed(i)) return;
    visited[i] = 1;
    stack[sp++] = i;
  };

  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }

  let removed = 0;
  while (sp > 0) {
    const i = stack[--sp];
    const p = i * 4;
    // Only count pixels that were still visible: an already-cut image would
    // otherwise report clearing thousands of pixels and change nothing.
    if (d[p + 3] >= 8) removed++;
    d[p + 3] = 0;
    const x = i % w, y = (i - x) / w;
    const neighbours = [];
    if (x > 0) neighbours.push(i - 1);
    if (x < w - 1) neighbours.push(i + 1);
    if (y > 0) neighbours.push(i - w);
    if (y < h - 1) neighbours.push(i + w);
    for (const j of neighbours) {
      if (visited[j]) continue;
      const q = j * 4;
      if (d[q + 3] < 8) { visited[j] = 1; stack[sp++] = j; continue; }
      const dr = d[q] - d[p], dg = d[q + 1] - d[p + 1], db = d[q + 2] - d[p + 2];
      if (dr * dr + dg * dg + db * db > tol2) continue;
      if (!matchesSeed(j)) continue;
      visited[j] = 1;
      stack[sp++] = j;
    }
  }
  cx.putImageData(img, 0, 0);
  return removed;
}

/* ----------------------------------------------------------------- edges --- */

/** Box-blur only the alpha channel. */
export function featherAlpha(canvas, radius) {
  if (radius <= 0) return;
  const { width: w, height: h } = canvas;
  const cx = ctx2d(canvas);
  const img = cx.getImageData(0, 0, w, h);
  const src = new Uint8ClampedArray(w * h);
  for (let i = 0, p = 3; i < w * h; i++, p += 4) src[i] = img.data[p];

  const r = Math.max(1, Math.round(radius));
  const pass = (input) => {
    const out = new Uint8ClampedArray(w * h);
    const win = r * 2 + 1;
    // horizontal
    const tmp = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) {
      let sum = 0;
      const row = y * w;
      for (let x = -r; x <= r; x++) sum += input[row + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        tmp[row + x] = sum / win;
        sum -= input[row + clamp(x - r, 0, w - 1)];
        sum += input[row + clamp(x + r + 1, 0, w - 1)];
      }
    }
    // vertical
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) sum += tmp[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = sum / win;
        sum -= tmp[clamp(y - r, 0, h - 1) * w + x];
        sum += tmp[clamp(y + r + 1, 0, h - 1) * w + x];
      }
    }
    return out;
  };

  const blurred = pass(pass(src));
  for (let i = 0, p = 3; i < w * h; i++, p += 4) img.data[p] = blurred[i];
  cx.putImageData(img, 0, 0);
}

/** Erode (negative) or dilate (positive) the alpha channel by px. */
export function contractAlpha(canvas, px) {
  if (!px) return;
  const { width: w, height: h } = canvas;
  const cx = ctx2d(canvas);
  const img = cx.getImageData(0, 0, w, h);
  const src = new Uint8ClampedArray(w * h);
  for (let i = 0, p = 3; i < w * h; i++, p += 4) src[i] = img.data[p];
  const r = Math.abs(Math.round(px));
  const dilate = px > 0;
  const pick = dilate ? Math.max : Math.min;
  const neutral = dilate ? 0 : 255;

  const pass = (input) => {
    const out = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let v = neutral;
        for (let d = -r; d <= r; d++) {
          const s = input[row + clamp(x + d, 0, w - 1)];
          v = pick(v, s);
        }
        out[row + x] = v;
      }
    }
    return out;
  };

  const horizontal = pass(src);
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = neutral;
      for (let d = -r; d <= r; d++) {
        v = pick(v, horizontal[clamp(y + d, 0, h - 1) * w + x]);
      }
      out[y * w + x] = v;
    }
  }
  for (let i = 0, p = 3; i < w * h; i++, p += 4) img.data[p] = out[i];
  cx.putImageData(img, 0, 0);
}

/**
 * Edge decontamination: semi-transparent pixels take their colour from the
 * nearest fully opaque pixel, killing white/dark halos around the cut.
 */
export function defringe(canvas, radius = 2) {
  const { width: w, height: h } = canvas;
  const cx = ctx2d(canvas);
  const img = cx.getImageData(0, 0, w, h);
  const d = img.data;
  const copy = new Uint8ClampedArray(d);
  const r = Math.max(1, Math.round(radius));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const a = copy[p + 3];
      if (a === 0 || a === 255) continue;
      let bestA = a, br = copy[p], bg = copy[p + 1], bb = copy[p + 2];
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = (yy * w + xx) * 4;
          if (copy[q + 3] > bestA) { bestA = copy[q + 3]; br = copy[q]; bg = copy[q + 1]; bb = copy[q + 2]; }
        }
      }
      if (bestA > a) { d[p] = br; d[p + 1] = bg; d[p + 2] = bb; }
    }
  }
  cx.putImageData(img, 0, 0);
}

/** Remove isolated alpha islands smaller than minArea px. */
export function despeckle(canvas, minArea = 48) {
  const { width: w, height: h } = canvas;
  const cx = ctx2d(canvas);
  const img = cx.getImageData(0, 0, w, h);
  const d = img.data;
  const n = w * h;
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const visited = [];

  for (let start = 0; start < n; start++) {
    if (seen[start]) continue;
    if (d[start * 4 + 3] === 0) { seen[start] = 1; continue; }
    let sp = 0;
    stack[sp++] = start;
    seen[start] = 1;
    visited.length = 0;
    while (sp > 0) {
      const i = stack[--sp];
      visited.push(i);
      const x = i % w, y = (i - x) / w;
      if (x > 0) { const j = i - 1; if (!seen[j] && d[j * 4 + 3] > 0) { seen[j] = 1; stack[sp++] = j; } }
      if (x < w - 1) { const j = i + 1; if (!seen[j] && d[j * 4 + 3] > 0) { seen[j] = 1; stack[sp++] = j; } }
      if (y > 0) { const j = i - w; if (!seen[j] && d[j * 4 + 3] > 0) { seen[j] = 1; stack[sp++] = j; } }
      if (y < h - 1) { const j = i + w; if (!seen[j] && d[j * 4 + 3] > 0) { seen[j] = 1; stack[sp++] = j; } }
    }
    if (visited.length < minArea) {
      for (const i of visited) d[i * 4 + 3] = 0;
    }
  }
  cx.putImageData(img, 0, 0);
}

/* ------------------------------------------------------------------ crop --- */

export function contentBounds(canvas, threshold = 6) {
  const { width: w, height: h } = canvas;
  const d = ctx2d(canvas).getImageData(0, 0, w, h).data;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

export function trimToContent(canvas) {
  const b = contentBounds(canvas);
  if (!b) return canvas;
  if (b.x === 0 && b.y === 0 && b.w === canvas.width && b.h === canvas.height) return canvas;
  const out = makeCanvas(b.w, b.h);
  ctx2d(out).drawImage(canvas, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  return out;
}

export function alphaCoverage(canvas) {
  const { width: w, height: h } = canvas;
  const d = ctx2d(canvas).getImageData(0, 0, w, h).data;
  let solid = 0;
  for (let p = 3; p < d.length; p += 4) if (d[p] > 200) solid++;
  return solid / (w * h);
}

/* --------------------------------------------------------------- brushes --- */

/** Erase a soft-edged circle at (x,y). */
export function brushErase(canvas, x, y, radius) {
  const c = ctx2d(canvas);
  c.save();
  c.beginPath();
  c.arc(x, y, Math.max(1, radius), 0, Math.PI * 2);
  c.clip();
  c.clearRect(x - radius - 1, y - radius - 1, radius * 2 + 2, radius * 2 + 2);
  c.restore();
}

/** Paint the original back in through a soft-edged circle. */
export function brushRestore(canvas, original, x, y, radius) {
  const c = ctx2d(canvas);
  c.save();
  c.beginPath();
  c.arc(x, y, Math.max(1, radius), 0, Math.PI * 2);
  c.clip();
  c.drawImage(original, 0, 0, canvas.width, canvas.height);
  c.restore();
}

export function strokeErase(canvas, x0, y0, x1, y1, radius) {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist / Math.max(1, radius * 0.35)));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    brushErase(canvas, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radius);
  }
}

export function strokeRestore(canvas, original, x0, y0, x1, y1, radius) {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist / Math.max(1, radius * 0.35)));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    brushRestore(canvas, original, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radius);
  }
}

/* --------------------------------------------------------------- resizing --- */

export function containRect(srcW, srcH, boxW, boxH, inset = 1) {
  const s = Math.min(boxW / srcW, boxH / srcH) * inset;
  const w = srcW * s, h = srcH * s;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

export function toBlob(canvas, type = 'image/png', quality = 0.92) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Canvas export failed'))), type, quality);
  });
}
