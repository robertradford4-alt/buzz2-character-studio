/* ============================================================
   Starter boards — what a brand-new project opens with.

   Each whole character board ships as one image and every panel is cut out of
   it in the browser the first time a project is opened, so the studio carries
   a single file per sheet rather than two dozen. The rectangles below are in
   the board's own pixels (1536 × 1024) and are measured against that exact
   image — re-cut the table if a board changes.

   Both boards have their black backdrop keyed out (sprite-test/
   cut_starter_board.py and sprite-test/cut_action_board.py), so the panels are
   cut onto transparent cells and the animations play over whatever is behind
   them instead of on a black rectangle.

   Cells keep the ground line: each panel is copied at full height into a
   cell that is as tall as its row, so feet stay on the same row across a
   walk and the animation does not bob. A pose that leaves the ground (the
   airborne jump frame) keeps its height inside the same row cell.
   ============================================================ */

export const STARTER_BOARD_URL = 'assets/starter-board.png';
export const STARTER_BOARD_NAME = 'character board';

export const ACTION_BOARD_URL = 'assets/starter-actions-board.png';
export const ACTION_BOARD_NAME = 'action board';

const VIEWS = { y: 12, h: 509 };
const WALK = { y: 104, h: 412, cell: 156 };
const IDLE = { y: 572, h: 366, cell: 176 };
const FACE = { y: 618, h: 272, cell: 176 };

export const STARTER_PANELS = [
  { name: STARTER_BOARD_NAME, kind: 'board', x: 0, y: 0, w: 1536, h: 1024, cellW: 1536, cellH: 1024 },

  { name: 'front view', kind: 'character', x: 13, y: VIEWS.y, w: 230, h: VIEWS.h, cellW: 230, cellH: VIEWS.h },
  { name: 'side view', kind: 'character', x: 258, y: VIEWS.y, w: 177, h: VIEWS.h, cellW: 177, cellH: VIEWS.h },
  { name: 'back view', kind: 'character', x: 436, y: VIEWS.y, w: 192, h: VIEWS.h, cellW: 192, cellH: VIEWS.h },

  { name: 'walk 1', kind: 'frame', x: 633, y: WALK.y, w: 147, h: WALK.h, cellW: WALK.cell, cellH: WALK.h },
  { name: 'walk 2', kind: 'frame', x: 778, y: WALK.y, w: 153, h: WALK.h, cellW: WALK.cell, cellH: WALK.h },
  { name: 'walk 3', kind: 'frame', x: 930, y: WALK.y, w: 152, h: WALK.h, cellW: WALK.cell, cellH: WALK.h },
  { name: 'walk 4', kind: 'frame', x: 1082, y: WALK.y, w: 151, h: WALK.h, cellW: WALK.cell, cellH: WALK.h },
  { name: 'walk 5', kind: 'frame', x: 1233, y: WALK.y, w: 151, h: WALK.h, cellW: WALK.cell, cellH: WALK.h },
  { name: 'walk 6', kind: 'frame', x: 1384, y: WALK.y, w: 146, h: WALK.h, cellW: WALK.cell, cellH: WALK.h },

  { name: 'idle 1', kind: 'frame', x: 50, y: IDLE.y, w: 130, h: IDLE.h, cellW: IDLE.cell, cellH: IDLE.h },
  { name: 'idle 2', kind: 'frame', x: 180, y: IDLE.y, w: 170, h: IDLE.h, cellW: IDLE.cell, cellH: IDLE.h },
  { name: 'idle 3', kind: 'frame', x: 350, y: IDLE.y, w: 170, h: IDLE.h, cellW: IDLE.cell, cellH: IDLE.h },
  { name: 'idle 4', kind: 'frame', x: 520, y: IDLE.y, w: 176, h: IDLE.h, cellW: IDLE.cell, cellH: IDLE.h },

  { name: 'face neutral', kind: 'frame', x: 725, y: FACE.y, w: 174, h: FACE.h, cellW: FACE.cell, cellH: FACE.h },
  { name: 'face angry', kind: 'frame', x: 914, y: FACE.y, w: 173, h: FACE.h, cellW: FACE.cell, cellH: FACE.h },
  { name: 'face happy', kind: 'frame', x: 1102, y: FACE.y, w: 173, h: FACE.h, cellW: FACE.cell, cellH: FACE.h },
  { name: 'face shocked', kind: 'frame', x: 1292, y: FACE.y, w: 172, h: FACE.h, cellW: FACE.cell, cellH: FACE.h }
];

export const STARTER_ANIMATIONS = [
  { name: 'walk', fps: 12, loop: true, frames: ['walk 1', 'walk 2', 'walk 3', 'walk 4', 'walk 5', 'walk 6'] },
  { name: 'idle', fps: 10, loop: true, frames: ['idle 1', 'idle 2', 'idle 3', 'idle 4'] }
];

/* ---------------------------------------------------- actions board --
   The second sheet: an eight-frame walk, a six-frame run, a four-pose jump,
   two crouches and nine fighting poses. Row bands are measured on the sheet;
   every panel in a row shares its row's y and height so the ground line does
   not move, and the rectangles stop at the gap between poses so a neighbour's
   foot does not tag along. */

const LONG_WALK = { y: 86, h: 305, cell: 128 };
const RUN = { y: 465, h: 191, cell: 128 };
const JUMP = { y: 458, h: 198, cell: 128 };
const CROUCH = { y: 490, h: 166, cell: 140 };
const FIGHT = { y: 722, h: 246, cell: 200 };

/* [x, w] per pose, measured on the sheet. The walk and run figures touch their
   neighbours, so those are uniform cells trimmed 6 px either side; the jump,
   crouch and fight poses have gaps, and their rectangles stop at the gap so a
   neighbouring foot or fist does not come along. */
function cells(row, rects, prefix) {
  return rects.map(([x, w], i) => ({
    name: `${prefix} ${i + 1}`,
    kind: 'frame',
    x, y: row.y, w, h: row.h,
    cellW: row.cell, cellH: row.h
  }));
}

export const ACTION_PANELS = [
  { name: ACTION_BOARD_NAME, kind: 'board', x: 0, y: 0, w: 1536, h: 1024, cellW: 1536, cellH: 1024 },
  ...cells(LONG_WALK, [
    [548, 104], [668, 105], [789, 105], [910, 105],
    [1031, 105], [1152, 105], [1273, 105], [1400, 98]
  ], 'walk long'),
  ...cells(RUN, [
    [32, 105], [153, 105], [274, 105], [395, 105], [516, 105], [637, 104]
  ], 'run'),
  ...cells(JUMP, [[783, 107], [901, 107], [1027, 95], [1127, 100]], 'jump'),
  ...cells(CROUCH, [[1253, 109], [1369, 132]], 'crouch'),

  ...[
    ['ready', 15, 158],
    ['punch', 173, 161],
    ['kick', 349, 172],
    ['block', 521, 140],
    ['low kick', 661, 180],
    ['jab cross', 841, 162],
    ['special', 1006, 195],
    ['hurt', 1204, 147],
    ['fall', 1351, 174]
  ].map(([name, x, w]) => ({
    name: `fight ${name}`, kind: 'frame',
    x, y: FIGHT.y, w, h: FIGHT.h,
    cellW: FIGHT.cell, cellH: FIGHT.h
  }))
];

export const ACTION_ANIMATIONS = [
  {
    name: 'walk long', fps: 12, loop: true,
    frames: ['walk long 1', 'walk long 2', 'walk long 3', 'walk long 4',
      'walk long 5', 'walk long 6', 'walk long 7', 'walk long 8']
  },
  {
    name: 'run', fps: 14, loop: true,
    frames: ['run 1', 'run 2', 'run 3', 'run 4', 'run 5', 'run 6']
  },
  { name: 'jump', fps: 10, loop: false, frames: ['jump 1', 'jump 2', 'jump 3', 'jump 4'] },
  { name: 'crouch', fps: 6, loop: false, frames: ['crouch 1', 'crouch 2'] },
  {
    name: 'fight', fps: 8, loop: false,
    frames: ['fight ready', 'fight punch', 'fight kick', 'fight block',
      'fight low kick', 'fight jab cross', 'fight special', 'fight hurt', 'fight fall']
  }
];

function cellBlob(cell) {
  return new Promise((resolve) => cell.toBlob(resolve, 'image/png'));
}

/**
 * Drops the bits of a neighbouring pose that touch the crop edge.
 *
 * On the dense sheets the poses overlap by a few pixels, so a rectangle that
 * stops at the gap can still carry a sliver of the next character's shoe or
 * hand. The figure itself is one big connected mass that also touches the
 * edge, so the rule is: keep the largest piece, and drop the small pieces
 * (under EDGE_ART px) that touch the border. Nothing in the middle of the
 * figure is touched, and a large separate element (the special attack's
 * energy, for instance) is left alone.
 */
const EDGE_ART = 1200;

function cleanPanel(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  const px = img.data;
  const total = w * h;
  const label = new Int32Array(total);
  const stack = new Int32Array(total);
  const parts = [];
  const solid = (i) => px[i * 4 + 3] > 0;

  for (let start = 0; start < total; start++) {
    if (label[start] || !solid(start)) continue;
    const id = parts.length + 1;
    let top = 0;
    stack[top++] = start;
    label[start] = id;
    const part = { area: 0, x0: w, y0: h, x1: -1, y1: -1 };
    while (top) {
      const p = stack[--top];
      const x = p % w;
      const y = (p - x) / w;
      part.area++;
      if (x < part.x0) part.x0 = x;
      if (x > part.x1) part.x1 = x;
      if (y < part.y0) part.y0 = y;
      if (y > part.y1) part.y1 = y;
      if (x > 0 && !label[p - 1] && solid(p - 1)) { label[p - 1] = id; stack[top++] = p - 1; }
      if (x + 1 < w && !label[p + 1] && solid(p + 1)) { label[p + 1] = id; stack[top++] = p + 1; }
      if (y > 0 && !label[p - w] && solid(p - w)) { label[p - w] = id; stack[top++] = p - w; }
      if (y + 1 < h && !label[p + w] && solid(p + w)) { label[p + w] = id; stack[top++] = p + w; }
    }
    parts.push(part);
  }

  if (parts.length < 2) return;
  let biggest = 0;
  for (let i = 1; i < parts.length; i++) if (parts[i].area > parts[biggest].area) biggest = i;
  const drop = new Set();
  parts.forEach((part, i) => {
    if (i === biggest || part.area >= EDGE_ART) return;
    if (part.x0 <= 1 || part.y0 <= 1 || part.x1 >= w - 2 || part.y1 >= h - 2) drop.add(i + 1);
  });
  if (!drop.size) return;

  for (let i = 0; i < total; i++) if (drop.has(label[i])) px[i * 4 + 3] = 0;
  ctx.putImageData(img, 0, 0);
}

/**
 * Cuts the shipped board into library files, in STARTER_PANELS order.
 * Returns { files, meta } shaped for store.upload().
 */
export async function cutStarterBoard(img) {
  return cutBoard(img, STARTER_PANELS);
}

/** The actions board, cut the same way. */
export async function cutActionBoard(img) {
  return cutBoard(img, ACTION_PANELS);
}

async function cutBoard(img, panels) {
  const files = [];
  const meta = [];
  for (const panel of panels) {
    const cell = document.createElement('canvas');
    cell.width = panel.cellW;
    cell.height = panel.cellH;
    const ctx = cell.getContext('2d');
    const dx = Math.round((panel.cellW - panel.w) / 2);
    const dy = panel.cellH - panel.h;

    /* Cut the panel on its own first, so the cleanup sees the crop edge and
       can tell the figure from a neighbour's shoe pressed against it. */
    const piece = document.createElement('canvas');
    piece.width = panel.w;
    piece.height = panel.h;
    const pctx = piece.getContext('2d');
    pctx.drawImage(img, panel.x, panel.y, panel.w, panel.h, 0, 0, panel.w, panel.h);
    if (panel.kind !== 'board') cleanPanel(pctx, panel.w, panel.h);
    ctx.drawImage(piece, dx, dy);
    const blob = await cellBlob(cell);
    if (!blob) continue;
    files.push(new File([blob], `${panel.name.replace(/\s+/g, '-')}.png`, { type: 'image/png' }));
    meta.push({
      name: panel.name,
      width: panel.cellW,
      height: panel.cellH,
      cutout: false,
      kind: panel.kind
    });
  }
  return { files, meta };
}
