/* ============================================================
   Starter boards — what a brand-new project opens with.

   The whole character board ships as one image (assets/starter-board.png).
   Every panel is cut out of it in the browser the first time a project is
   opened, so the studio carries a single file rather than eighteen. The
   rectangles below are in the board's own pixels (1536 × 1024) and are
   measured against that exact image — re-cut the table if the board changes.

   The board has its black backdrop keyed out (sprite-test/cut_starter_board.py),
   so the panels are cut onto transparent cells and walk / idle play over
   whatever is behind them instead of on a black rectangle.

   Cells keep the ground line: each panel is copied at full height into a
   cell that is as tall as its row, so feet stay on the same row across a
   walk and the animation does not bob.
   ============================================================ */

export const STARTER_BOARD_URL = 'assets/starter-board.png';
export const STARTER_BOARD_NAME = 'character board';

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

function cellBlob(cell) {
  return new Promise((resolve) => cell.toBlob(resolve, 'image/png'));
}

/**
 * Cuts the shipped board into library files, in STARTER_PANELS order.
 * Returns { files, meta } shaped for store.upload().
 */
export async function cutStarterBoard(img) {
  const files = [];
  const meta = [];
  for (const panel of STARTER_PANELS) {
    const cell = document.createElement('canvas');
    cell.width = panel.cellW;
    cell.height = panel.cellH;
    const ctx = cell.getContext('2d');
    const dx = Math.round((panel.cellW - panel.w) / 2);
    const dy = panel.cellH - panel.h;
    ctx.drawImage(img, panel.x, panel.y, panel.w, panel.h, dx, dy, panel.w, panel.h);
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
