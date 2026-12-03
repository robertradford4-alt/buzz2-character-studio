/* BMFont-style bitmap font atlas builder.
   Produces an atlas PNG plus .fnt JSON that Unity, Godot, Unreal and most
   text renderers can import directly. */

import { makeCanvas, ctx2d } from './imgedit.js';

const DEFAULT_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,:;!?'\"()-+/%&";

/* Glyph fill needs colour, not transparency: a cutout sprite has clear pixels
   that would punch holes straight through the letters. Scale the art into a
   texture where see-through pixels take the art's average colour and every
   pixel is fully opaque. */
function opaqueTexture(src) {
  const w = src.naturalWidth || src.width || 1;
  const h = src.naturalHeight || src.height || 1;
  const scale = Math.min(1, 1024 / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * scale));
  const th = Math.max(1, Math.round(h * scale));
  const base = makeCanvas(tw, th);
  const bx = ctx2d(base);
  bx.drawImage(src, 0, 0, tw, th);
  let data;
  try {
    data = bx.getImageData(0, 0, tw, th);
  } catch {
    return base;
  }
  const px = data.data;
  let minX = tw, minY = th, maxX = -1, maxY = -1;
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const i = (y * tw + x) * 4;
      const a = px[i + 3];
      if (a <= 32) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (a > 96) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; }
    }
  }
  if (maxX < 0) return base;
  if (!n) { r = g = b = 128; n = 1; }
  const avgR = r / n, avgG = g / n, avgB = b / n;

  // Crop to the figure, otherwise most of the tile is empty margin and every
  // letter comes out the same flat average colour instead of the painted art.
  const cw = Math.max(1, maxX - minX + 1);
  const ch = Math.max(1, maxY - minY + 1);
  const out = makeCanvas(cw, ch);
  const ox = ctx2d(out);
  ox.drawImage(base, minX, minY, cw, ch, 0, 0, cw, ch);
  const od = ox.getImageData(0, 0, cw, ch);
  const op = od.data;
  for (let i = 0; i < op.length; i += 4) {
    const a = op[i + 3] / 255;
    op[i] = Math.round(op[i] * a + avgR * (1 - a));
    op[i + 1] = Math.round(op[i + 1] * a + avgG * (1 - a));
    op[i + 2] = Math.round(op[i + 2] * a + avgB * (1 - a));
    op[i + 3] = 255;
  }
  ox.putImageData(od, 0, 0);
  return out;
}

function uniqChars(str) {
  const seen = new Set();
  let out = '';
  for (const ch of str) {
    if (ch === '\n' || ch === '\r') continue;
    if (!seen.has(ch)) { seen.add(ch); out += ch; }
  }
  return out || DEFAULT_CHARS;
}

/**
 * @param {object} opts
 * @param {string} opts.charset
 * @param {string} opts.family       CSS font-family string
 * @param {number} opts.size         px
 * @param {boolean} opts.bold
 * @param {boolean} opts.italic
 * @param {number} opts.padding
 * @param {number} opts.atlasWidth
 * @param {HTMLCanvasElement|null} opts.fillWith  art to fill glyphs with
 * @param {number} opts.fillOpacity 0..1
 */
export function buildBMFont(opts) {
  const {
    charset = DEFAULT_CHARS,
    family = 'Inter, sans-serif',
    size = 42,
    bold = false,
    italic = false,
    padding = 2,
    atlasWidth = 1024,
    fillWith = null,
    fillOpacity = 1
  } = opts || {};

  const chars = uniqChars(charset);
  const measure = makeCanvas(8, 8);
  const mctx = ctx2d(measure);
  const font = `${italic ? 'italic ' : ''}${bold ? '700' : '400'} ${size}px ${family}`;
  mctx.font = font;
  mctx.textBaseline = 'alphabetic';

  const asc = mctx.measureText('Hxg').actualBoundingBoxAscent || size * 0.78;
  const desc = Math.abs(mctx.measureText('yg').actualBoundingBoxDescent) || size * 0.22;
  const lineHeight = Math.ceil(asc + desc) + padding * 2;
  const base = Math.round(asc) + padding;

  const glyphs = [];
  for (const ch of chars) {
    const m = mctx.measureText(ch);
    const w = Math.max(padding * 2 + 1, Math.ceil(m.width) + padding * 2);
    glyphs.push({ ch, w, advance: Math.round(m.width) || Math.round(size * 0.3) });
  }

  // shelf packing
  const width = Math.max(64, Math.min(4096, atlasWidth));
  const rows = [];
  let cursorX = 0;
  let rowY = 0;
  let rowH = 0;

  for (const g of glyphs) {
    if (cursorX + g.w + 1 > width && cursorX > 0) {
      rows.push({ y: rowY, h: rowH });
      rowY += rowH;
      cursorX = 0;
      rowH = 0;
    }
    g.x = cursorX;
    g.y = rowY;
    cursorX += g.w + 1;
    rowH = Math.max(rowH, lineHeight);
  }
  rows.push({ y: rowY, h: rowH });

  const height = Math.max(lineHeight, rowY + rowH);
  const atlas = makeCanvas(width, height);
  const actx = ctx2d(atlas);
  actx.font = font;
  actx.textBaseline = 'alphabetic';
  actx.fillStyle = '#ffffff';
  actx.clearRect(0, 0, width, height);

  for (const g of glyphs) {
    actx.fillText(g.ch, g.x + padding, g.y + base);
  }

  // optional art fill: keeps glyph alpha, replaces colour
  if (fillWith && fillWith.width > 0) {
    const pattern = actx.createPattern(opaqueTexture(fillWith), 'repeat');
    if (pattern) {
      actx.globalCompositeOperation = 'source-in';
      actx.globalAlpha = Math.max(0.1, Math.min(1, fillOpacity));
      actx.fillStyle = pattern;
      actx.fillRect(0, 0, width, height);
      actx.globalAlpha = 1;
      actx.globalCompositeOperation = 'source-over';
    }
  }

  const fnt = {
    info: {
      face: family.split(',')[0].replace(/['"]/g, '').trim(),
      size,
      bold: bold ? 1 : 0,
      italic: italic ? 1 : 0,
      charset: '',
      unicode: 1,
      stretchH: 100,
      smooth: 1,
      aa: 1,
      padding: `${padding},${padding},${padding},${padding}`,
      spacing: '1,1'
    },
    common: {
      lineHeight,
      base,
      scaleW: width,
      scaleH: height,
      pages: 1,
      packed: 0,
      alphaChnl: 0,
      redChnl: 4,
      greenChnl: 4,
      blueChnl: 4
    },
    pages: ['buzz2-font.png'],
    chars: glyphs.map(g => ({
      id: g.ch.codePointAt(0),
      ch: g.ch,
      x: g.x,
      y: g.y,
      width: g.w,
      height: lineHeight,
      xoffset: 0,
      yoffset: 0,
      xadvance: g.advance + padding * 2,
      page: 0,
      chnl: 15
    })),
    kernings: []
  };

  return { canvas: atlas, fnt, width, height, lineHeight, glyphCount: glyphs.length };
}

/** A human-readable sample using the built atlas, for the preview panel. */
export function renderSample(atlas, fnt, text, scale = 1) {
  const pad = 4;
  const glyphs = [];
  let x = pad;
  let maxY = 0;
  let right = pad;

  const byId = new Map(fnt.chars.map(c => [c.id, c]));
  for (const ch of text) {
    if (ch === '\n') { x = pad; maxY += fnt.common.lineHeight * scale; continue; }
    const g = byId.get(ch.codePointAt(0));
    if (!g) { x += fnt.common.lineHeight * 0.3 * scale; continue; }
    glyphs.push({ g, x, y: maxY });
    // The drawn cell is wider than the advance, so measure the pixels that
    // actually land on the canvas or the last letter gets cut off.
    right = Math.max(right, x + g.width * scale);
    x += g.xadvance * scale;
  }

  const width = Math.max(64, Math.ceil(right + pad));
  const height = Math.max(32, Math.ceil(maxY + fnt.common.lineHeight * scale + pad));
  const out = makeCanvas(width, height);
  const c = ctx2d(out);
  for (const { g, x: gx, y: gy } of glyphs) {
    c.drawImage(
      atlas,
      g.x, g.y, g.width, g.height,
      gx, gy, g.width * scale, g.height * scale
    );
  }
  return out;
}
