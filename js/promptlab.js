/* Prompt Lab + AI handoff packs.
   Everything here produces text you paste into your own AI tools. */

const RECIPES = {
  turnaround: {
    label: 'Character turnaround sheet',
    build: f => [
      `Reference sheet of ${f.subject}.`,
      ``,
      `Sheet layout: the same character repeated in four consistent views — front, three-quarter, side profile and back — standing at the same scale, same costume, same proportions, arranged left to right on a plain neutral grey background.`,
      `Include a small head-only close-up in the corner to lock the face design.`,
      `Full body with feet visible, arms relaxed at the sides, no props in hand, no text or labels.`,
      ``,
      `Style: ${f.style}. Palette: ${f.palette}. Lighting: ${f.light}, even and readable.`,
      `Camera: ${f.camera}.`,
      `Extra direction: ${f.extra}.`,
      ``,
      `Quality bar: clean silhouette that reads at thumbnail size, crisp edges with no background texture bleeding into the outline, so the figure can be cut out cleanly for a game sprite.`
    ].join('\n')
  },
  hero25: {
    label: '2.5D hero portrait',
    build: f => [
      `A single hero portrait of ${f.subject}.`,
      ``,
      `Framed from mid-thigh up, centred, looking toward camera, shoulders angled three-quarter.`,
      `Depth of field with the face razor sharp and the background falling softly out of focus — the "2.5D" painterly look: flat illustrative shapes with sculpted lighting and gentle specular highlights.`,
      ``,
      `Style: ${f.style}. Palette: ${f.palette}.`,
      `Lighting: ${f.light}, with a warm rim separating the shoulders from the background.`,
      `Camera: ${f.camera}.`,
      `Extra direction: ${f.extra}.`,
      ``,
      `Background: simple graduated colour, no clutter, so the portrait can be cut out and dropped straight into a dialogue box.`
    ].join('\n')
  },
  spritesheet: {
    label: 'Sprite sheet',
    build: f => [
      `A game sprite sheet of ${f.subject}.`,
      ``,
      `Arrange it as a clean grid: one row of eight frames for a walk cycle, one row of six frames for an attack, one row of four idle frames.`,
      `Identical costume, proportions and lighting in every frame, character centred in each cell with consistent ground line and identical scale.`,
      `Plain flat single-colour background (pure magenta #FF00FF) with no shadow, so the frames can be keyed out automatically.`,
      ``,
      `Style: ${f.style}. Palette: ${f.palette}. Lighting: ${f.light}. Camera: ${f.camera}, locked and identical across frames.`,
      `Extra direction: ${f.extra}.`,
      ``,
      `Do not add grid lines, numbers, labels or watermarks — keep every cell clean edge to edge.`
    ].join('\n')
  },
  portraits: {
    label: 'Expression portraits',
    build: f => [
      `A set of six dialogue portraits of ${f.subject}, head and shoulders only.`,
      ``,
      `The same face in six expressions: neutral, happy, angry, sad, afraid, smug. Identical framing, identical lighting, identical costume detail in all six — only the expression changes.`,
      `Arrange them in a single row of six equal cells on a plain background.`,
      ``,
      `Style: ${f.style}. Palette: ${f.palette}. Lighting: ${f.light}. Camera: ${f.camera}.`,
      `Extra direction: ${f.extra}.`,
      ``,
      `These are cut out for a dialogue UI, so leave clear space around the head and keep edges crisp against the backdrop.`
    ].join('\n')
  },
  prop: {
    label: 'Prop & weapon sheet',
    build: f => [
      `An asset sheet of props belonging to ${f.subject}: a primary weapon, a sidearm or tool, a pouch, a trinket, and a piece of worn cloth.`,
      ``,
      `Each object drawn alone, centred in its own cell, same three-quarter lighting direction, same level of wear and grime across the set.`,
      `Neutral grey background, no cast shadows on the background, no labels.`,
      ``,
      `Style: ${f.style}. Palette: ${f.palette}. Lighting: ${f.light}.`,
      `Extra direction: ${f.extra}.`,
      ``,
      `Each prop must read clearly as a silhouette so it can be cut out and used as an inventory icon.`
    ].join('\n')
  },
  env: {
    label: 'Environment plate',
    build: f => [
      `A game environment plate for a scene featuring ${f.subject}.`,
      ``,
      `Wide establishing shot, clear foreground, midground and background bands so it can be parallaxed in 2.5D.`,
      `Leave the lower centre relatively unobstructed — characters will stand there.`,
      ``,
      `Style: ${f.style}. Palette: ${f.palette}. Lighting: ${f.light}. Camera: ${f.camera}.`,
      `Extra direction: ${f.extra}.`,
      ``,
      `No characters in the shot, no text, no watermark.`
    ].join('\n')
  }
};

export const RECIPE_KEYS = Object.keys(RECIPES);

export function recipeLabel(key) {
  return (RECIPES[key] || RECIPES.turnaround).label;
}

export function buildPrompt(presetKey, fields) {
  const recipe = RECIPES[presetKey] || RECIPES.turnaround;
  const f = {
    subject: fields.subject || 'a character',
    style: fields.style || '2.5D painterly',
    palette: fields.palette || 'muted earth tones',
    light: fields.light || 'soft key light',
    camera: fields.camera || 'three-quarter view',
    extra: fields.extra || 'none'
  };
  return recipe.build(f);
}

export function negativePrompt() {
  return [
    'Avoid: extra fingers, extra limbs, warped faces, text, watermarks, signatures, logos,',
    'busy backgrounds, drop shadows on the background, inconsistent costume between frames,',
    'motion blur, low resolution, jpeg artifacts, duplicate characters inside one cell,',
    'grid lines, frame numbers, captions.'
  ].join(' ');
}

/* ------------------------------------------------------------------ packs --- */

function castList(state) {
  if (!state.characters.length) return '_(no characters defined yet)_';
  return state.characters
    .map(c => `- **${c.name}**${c.notes ? ` — ${c.notes}` : ''}`)
    .join('\n');
}

function assetList(state) {
  if (!state.assets.length) return '_(no assets imported yet)_';
  return state.assets
    .map(a => `- ${a.name} — ${a.w}×${a.h}px${a.ready ? ' — cutout ready' : ' — original only'}`)
    .join('\n');
}

function scriptList(state) {
  if (!state.dialogue.length) return '_(no lines written yet)_';
  return state.dialogue
    .map((l, i) => {
      const who = state.characters.find(c => c.id === l.speakerId);
      return `${i + 1}. ${who ? who.name : 'Narrator'} (${l.emotion || 'neutral'}): ${l.text}`;
    })
    .join('\n');
}

export function buildHandoff(state, flavour = 'claude') {
  const head = flavour === 'gpt'
    ? '# Buzz 2 — art generation brief'
    : '# Buzz 2 — project handoff';

  const body = [
    head,
    '',
    `Studio: Buzz 2 Character & Dialogue Builder. Project assembled ${new Date().toLocaleString()}.`,
    '',
    '## Cast',
    castList(state),
    '',
    '## Script so far',
    scriptList(state),
    '',
    '## Asset inventory',
    assetList(state),
    '',
    '## Art direction',
    '- Target look: 2.5D painterly — flat readable shapes with sculpted light, soft specular highlights, painterly brush texture.',
    '- Pipeline: every character must read as a clean silhouette so it can be cut out with no background fringe.',
    '- Delivery: transparent PNG for portraits, sprite sheets on a flat keyed background, bitmap font atlases for UI.',
    '',
    '## What I need from you',
    flavour === 'gpt'
      ? [
        '1. A numbered shot list for the next five assets, each with one complete image-generation prompt.',
        '2. Every prompt must specify: subject, framing, palette, lighting, background treatment, and the exact aspect ratio.',
        '3. Keep costume and proportions identical for repeat views of the same character.',
        '4. Put plain flat background colour in every prompt so the result can be keyed out.',
        '5. Do not invent new characters — work only from the cast above.'
      ].join('\n')
      : [
        '1. Continue the script in the same voice, eight to twelve more lines, keeping each character\'s diction distinct.',
        '2. Flag any line that needs a new animation or expression we do not have yet.',
        '3. Write a one-paragraph world note that explains the scene\'s stakes.',
        '4. List the three art assets that would most improve this scene, and why.'
      ].join('\n'),
    '',
    '## Rules',
    '- Keep established names, spelling and tone.',
    '- Ask before introducing new characters.',
    '- Output plain markdown so it can be pasted straight back into the studio.'
  ].join('\n');

  return body;
}

export function buildUnrealNotes() {
  return [
    'Buzz 2 → Unreal / Fable import notes',
    '',
    'FOLDER LAYOUT (Export .zip and Save project to folder write exactly this)',
    '  characters/   transparent PNGs, trimmed, power-of-two not required',
    '  sprites/      <anim>-sheet.png sheets + <anim>-sheet.json cell data',
    '  fonts/        buzz2-font.png atlas + buzz2-font.fnt JSON (BMFont)',
    '  data/         dialogue.json, dialogue.csv',
    '  manifest.json at the root lists every file plus the project counts',
    '',
    'Copy those four folders into your project, for example Content/Buzz2/, keeping',
    'the names as they are so the JSON references still resolve.',
    '',
    'SPRITE SHEETS',
    '  Import the PNG with Texture Group = UI or 2D Pixels, Compression = UserInterface2D.',
    '  Turn off Mip Gen, set Filter = Nearest for pixel-crisp frames.',
    '  The JSON gives columns, frame size and per-frame duration — use it to build a flipbook or a Paper2D flipbook asset.',
    '',
    'CUTOUTS',
    '  PNGs carry straight (non-premultiplied) alpha.',
    '  Unreal: enable "Alpha Game" / use an Unlit or Masked material so the cut edge stays clean.',
    '  Fable-style engines: import as a sprite with alpha test threshold 0.5.',
    '',
    'FONTS',
    '  The .fnt JSON is BMFont format. Unity: TextMesh Pro Font Asset Creator can rebuild from the atlas PNG.',
    '  Godot: import the PNG + .fnt directly. Unreal: Slate font or a UMG bitmap text component.',
    '',
    'DIALOGUE',
    '  dialogue.csv is a flat table (Index, Speaker, Text, Emotion, Animation) — import as a DataTable.',
    '  dialogue.json keeps portrait asset names so you can wire portraits automatically.'
  ].join('\n');
}
