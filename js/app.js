/* ============================================================
   Buzz 2 — Character & Dialogue Builder
   Shared team workspace: assets and the script live on the server.
   ============================================================ */

import * as IMG from './imgedit.js';
import * as AI from './ai.js';
import * as VEC from './vector.js';
import * as SAVE from './save.js';
import { makeZip, blobToBytes } from './zip.js';
import * as FONT from './fontkit.js';
import * as PROMPT from './promptlab.js';
import { WS } from './workspace.js';
import { createLocalStore } from './localstore.js';
import * as STARTER from './starter.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const MAX_SIDE = 3072;
let store = WS;
const HISTORY_LIMIT = 4;
const SAVE_DEBOUNCE = 1400;
const PROJECT_DEBOUNCE = 1800;

/* ------------------------------------------------------------------ state -- */

const state = {
  assets: [],
  activeId: null,
  selectionToken: 0,
  tool: 'none',
  brushSize: 40,
  pickedColor: null,
  characters: [],
  dialogue: [],
  activeLineId: null,
  animations: [],
  activeAnimId: null,
  playing: false,
  frameIndex: 0,
  onion: false,
  currentView: 'cutout',
  font: null,
  session: null,
  members: { active: [], pending: [] },
  projectRevision: 0,
  projectUpdatedAt: null,
  projectUpdatedBy: null,
  applyingRemote: false,
  stage: { bg: 'dusk' },
  checklist: SAVE.loadLocal('checklist', {})
};

let seq = 0;
const uid = (p) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`;
const activeAsset = () => state.assets.find(a => a.id === state.activeId) || null;
const activeAnim = () => state.animations.find(a => a.id === state.activeAnimId) || null;

/* ------------------------------------------------------------------ toast -- */

function toast(message, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.textContent = message;
  $('#toasts').appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .25s, transform .25s';
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 260);
  }, 3400);
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function mark(key) {
  if (state.checklist[key]) return;
  state.checklist[key] = true;
  SAVE.saveLocal('checklist', state.checklist);
  renderChecklist();
}

/* -------------------------------------------------------------- gate / me -- */

let approvalTimer = null;

function stopWatchingApproval() {
  if (approvalTimer) {
    clearInterval(approvalTimer);
    approvalTimer = null;
  }
}

/** While waiting for the owner, quietly re-check so approval lets you in on its own. */
function watchApproval() {
  stopWatchingApproval();
  approvalTimer = setInterval(async () => {
    try {
      const me = await WS.me();
      if (me && me.member && me.member.status === 'active') {
        stopWatchingApproval();
        window.location.reload();
      }
    } catch {
      /* stay quiet and keep waiting */
    }
  }, 8000);
}

function setGate(kind, payload) {
  stopWatchingApproval();
  const gate = $('#gate');
  const body = $('#gateBody');
  gate.hidden = false;

  if (kind === 'loading') {
    body.innerHTML = `
      <h2>Opening your workspace</h2>
      <div class="gate-spinner"></div>
      <p class="gate-note">Checking your session…</p>`;
    return;
  }

  if (kind === 'signedout') {
    body.innerHTML = `
      <h2>Sign in to your team studio</h2>
      <p>Buzz 2 keeps one shared library of character cutouts, sprite sheets and script — all behind your Freebuff account.</p>
      <a class="btn primary" id="gateSignIn" href="${WS.signInHref()}">Sign in with Freebuff</a>
      <p class="gate-note">Accounts are free. The first person to sign in owns this workspace and approves everyone else.</p>`;
    return;
  }

  if (kind === 'pending') {
    const owners = (payload && payload.workspace && payload.workspace.active)
      ? payload.workspace.active.filter(m => m.role === 'owner')
      : [];
    const who = owners.length
      ? owners.map(o => `<b>${escapeHtml(o.name || o.email || 'the workspace owner')}</b>`).join(' or ')
      : 'the workspace owner';
    body.innerHTML = `
      <h2>You're in the queue</h2>
      <p>Your account is created, but ${who} needs to approve you before you can see the team's artwork.</p>
      <p class="gate-note">Ask them to open the <b>Team</b> tab and approve you — it takes one click. This page checks every few seconds and lets you in automatically.</p>
      <form method="post" action="/auth/freebuff/signout">
        <button class="btn block" type="submit">Sign out</button>
      </form>`;
    watchApproval();
    return;
  }

  // error
  const message = payload && payload.message ? payload.message : 'Something went wrong.';
  body.innerHTML = `
    <h2>Couldn't open the workspace</h2>
    <p>${escapeHtml(message)}</p>
    <div class="gate-error">If this keeps happening, check your connection and reload the page.</div>
    <button class="btn primary" id="gateRetry" type="button">Try again</button>`;
  const retry = $('#gateRetry');
  if (retry) retry.addEventListener('click', () => window.location.reload());
}

function hideGate() {
  stopWatchingApproval();
  $('#gate').hidden = true;
}

function applySession(me) {
  state.session = me;
  const chip = $('#whoChip');
  const user = me.user || {};
  const label = user.name || user.email || 'Signed in';
  chip.hidden = false;
  chip.innerHTML = user.picture
    ? `<img src="${escapeHtml(user.picture)}" alt="" /><span class="nm">${escapeHtml(label)}</span>`
    : `<span class="nm">${escapeHtml(label)}</span>`;
  state.members = me.workspace ? { active: me.workspace.active || [], pending: me.workspace.pending || [] } : state.members;
}

function setSync(text, kind = '') {
  const chip = $('#syncChip');
  if (!chip) return;
  chip.textContent = text;
  chip.className = 'sync' + (kind ? ' ' + kind : '');
}

/* ------------------------------------------------------------- asset model -- */

function hydrateAsset(row, extra = {}) {
  return {
    id: row.id,
    name: row.name,
    w: row.width || 0,
    h: row.height || 0,
    url: store.assetUrl(row.id, row.updatedAt),
    image: null,
    _imgPromise: null,
    base: null,
    orig: null,
    ready: !!row.cutout,
    kind: row.kind || 'character',
    createdBy: row.createdBy || null,
    hasOriginal: !!row.hasOriginal,
    updatedAt: row.updatedAt,
    feather: 0,
    contract: 0,
    history: [],
    cache: null,
    cacheKey: '',
    thumb: null,
    thumbDirty: false,
    saving: false,
    saveTimer: null,
    ...extra
  };
}

function ensureImage(a) {
  if (a.image) return Promise.resolve(a.image);
  if (a._imgPromise) return a._imgPromise;
  a._imgPromise = new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      a.image = img;
      a.w = img.naturalWidth;
      a.h = img.naturalHeight;
      resolve(img);
    };
    img.onerror = () => {
      a._imgPromise = null;
      reject(new Error('That image could not be loaded from the workspace.'));
    };
    img.src = a.url;
  });
  return a._imgPromise;
}

async function ensureCanvas(a) {
  if (a.base) return a.base;
  const img = await ensureImage(a);
  a.base = IMG.canvasFromSource(img, MAX_SIDE);
  a.w = a.base.width;
  a.h = a.base.height;
  invalidate(a);
  return a.base;
}

async function ensureOriginal(a) {
  if (a.orig) return a.orig;
  if (!a.hasOriginal) {
    a.orig = a.base || null;
    return a.orig;
  }
  try {
    const img = await loadImageUrl(store.assetUrl(a.id, a.updatedAt, 'origin'));
    a.orig = IMG.canvasFromSource(img, MAX_SIDE);
  } catch {
    a.orig = a.base || null;
  }
  return a.orig;
}

function drawable(a) {
  if (!a) return null;
  if (a.base) return (a.feather || a.contract) ? viewOf(a) : a.base;
  return a.image || null;
}

function thumbOf(a) {
  if (!a.base) return a.url;
  if (a.thumb && !a.thumbDirty) return a.thumb;
  const s = Math.min(1, 96 / Math.max(a.w || 1, a.h || 1));
  const c = IMG.makeCanvas(Math.max(1, (a.w || 1) * s), Math.max(1, (a.h || 1) * s));
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(a.base, 0, 0, c.width, c.height);
  a.thumb = c.toDataURL('image/png');
  a.thumbDirty = false;
  return a.thumb;
}

function viewOf(a) {
  if (!a.base) return null;
  const key = `${a.feather}|${a.contract}`;
  if (a.cache && a.cacheKey === key) return a.cache;
  let out;
  if (!a.feather && !a.contract) {
    out = a.base;
  } else {
    out = IMG.cloneCanvas(a.base);
    if (a.contract) IMG.contractAlpha(out, a.contract);
    if (a.feather) IMG.featherAlpha(out, a.feather);
  }
  a.cache = out;
  a.cacheKey = key;
  return out;
}

function invalidate(a) {
  a.cache = null;
  a.cacheKey = '';
  a.thumbDirty = true;
}

function pushHistory(a) {
  if (!a.base) return;
  a.history.push({ base: IMG.cloneCanvas(a.base), orig: a.orig });
  if (a.history.length > HISTORY_LIMIT) a.history.shift();
}

/* --------------------------------------------------- pushing art to server -- */

function scheduleAssetSave(a) {
  clearTimeout(a.saveTimer);
  a.saveTimer = setTimeout(() => saveAssetImage(a), SAVE_DEBOUNCE);
}

async function saveAssetImage(a) {
  if (!a || !a.base) return;
  a.saving = true;
  setSync('Saving asset…', 'saving');
  try {
    const blob = await IMG.toBlob(a.base, 'image/png');
    const res = await store.updateImage(a.id, blob, a.base.width, a.base.height);
    const row = res.asset;
    a.updatedAt = row.updatedAt;
    a.url = store.assetUrl(a.id, row.updatedAt);
    a.ready = true;
    a.hasOriginal = !!row.hasOriginal;
    a.thumbDirty = true;
    renderLibrary();
    setSync(savedLabel('All changes shared'), 'saved');
    setTimeout(() => { if (!a.saving) setSync(''); }, 2500);
  } catch (err) {
    setSync('Save failed', 'error');
    toast('Could not save that cutout to the workspace: ' + err.message, 'err');
  } finally {
    a.saving = false;
  }
}

/* ------------------------------------------------------------ project sync -- */

function projectPayload() {
  // Feather and contract are matte settings applied to every export, so they
  // travel with the project instead of vanishing on the next reload.
  const assetSettings = {};
  for (const a of state.assets) {
    if (a.feather || a.contract) assetSettings[a.id] = { feather: a.feather, contract: a.contract };
  }
  return {
    characters: state.characters,
    dialogue: state.dialogue,
    animations: state.animations.map(an => ({
      id: an.id,
      name: an.name,
      fps: an.fps,
      loop: an.loop,
      frames: an.frames.map(f => (f && f.assetId ? { assetId: f.assetId } : null)).filter(Boolean)
    })),
    assetSettings
  };
}

let projectTimer = null;
let lastSavedPayload = '';

function markProjectDirty() {
  if (state.applyingRemote) return;
  clearTimeout(projectTimer);
  projectTimer = setTimeout(saveProjectNow, PROJECT_DEBOUNCE);
  setSync('Unsaved script…', 'saving');
}

async function saveProjectNow() {
  const payload = projectPayload();
  const serialized = JSON.stringify(payload);
  if (serialized === lastSavedPayload) {
    setSync('');
    return;
  }
  try {
    const res = await store.saveProject(payload, state.projectRevision);
    state.projectRevision = res.revision;
    state.projectUpdatedAt = res.updatedAt;
    state.projectUpdatedBy = res.updatedBy;
    lastSavedPayload = serialized;
    setSync(savedLabel('Script shared'), 'saved');
    renderTeamStats();
    setTimeout(() => { if (!projectTimer) setSync(''); }, 2500);
  } catch (err) {
    if (err.status === 409 && err.data) {
      state.projectRevision = err.data.revision;
      adoptProject(err.data.data || {});
      lastSavedPayload = JSON.stringify(projectPayload());
      setSync('Script updated by teammate', 'error');
      toast('Someone else saved the script, so their version is loaded here. Re-apply your edit.', 'err');
    } else {
      setSync('Script not saved', 'error');
      toast('Could not save the script: ' + err.message, 'err');
    }
  }
}

function adoptProject(data) {
  state.applyingRemote = true;
  try {
    state.characters = Array.isArray(data.characters) ? data.characters : [];
    state.dialogue = Array.isArray(data.dialogue) ? data.dialogue : [];
    state.animations = (Array.isArray(data.animations) ? data.animations : []).map(an => ({
      id: an.id || uid('an'),
      name: an.name || 'anim',
      fps: an.fps || 12,
      loop: an.loop !== false,
      frames: (an.frames || []).filter(f => f && f.assetId).map(f => ({ assetId: f.assetId }))
    }));
    state.activeAnimId = state.animations[0] ? state.animations[0].id : null;
    state.activeLineId = state.dialogue[0] ? state.dialogue[0].id : null;
    const settings = data.assetSettings && typeof data.assetSettings === 'object' ? data.assetSettings : {};
    for (const a of state.assets) {
      const s = settings[a.id] || null;
      const f = s ? Number(s.feather) : 0;
      const c = s ? Number(s.contract) : 0;
      a.feather = Number.isFinite(f) ? f : 0;
      a.contract = Number.isFinite(c) ? c : 0;
      invalidate(a);
    }
  } finally {
    state.applyingRemote = false;
  }
  renderCharacters();
  renderCharSelects();
  renderDialogue();
  renderAnimList();
  renderFrameStrip();
  drawSprite();
  renderStats();
}

/* ------------------------------------------------------------------- tabs -- */

$$('.tab').forEach(tab => {
  tab.addEventListener('click', () => setView(tab.dataset.view));
});

function setView(view) {
  state.currentView = view;
  $$('.tab').forEach(t => t.classList.toggle('on', t.dataset.view === view));
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'view-' + view));
  if (view === 'stage') drawStage();
  if (view === 'sprites') { renderAnimList(); renderFrameStrip(); drawSprite(); }
  if (view === 'dialogue') renderDialogue();
  if (view === 'ai') { renderStats(); renderChecklist(); }
  if (view === 'team') { renderTeam(); refreshMembers(); }
  if (view === 'fonts' && !state.font) buildFont();
}

/* ---------------------------------------------------------------- import -- */

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file could not be decoded as an image.')); };
    img.src = url;
  });
}

function loadImageUrl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image could not be loaded.'));
    img.src = url;
  });
}

const EXT_MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp'
};
const UPLOAD_LIMIT = 20 * 1024 * 1024;

function inferredType(file) {
  const declared = String(file.type || '').split(';')[0].toLowerCase();
  if (declared.startsWith('image/')) return declared;
  const name = String(file.name || '');
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  return EXT_MIME[ext] || '';
}

function uploadErrorMessage(err) {
  if (err.status === 401) return 'Your session expired. Reload the page and sign in again.';
  if (err.status === 403) return 'Your account is waiting for the owner to approve you, or the request was blocked.';
  if (err.status === 413) return err.message || 'That upload is too large.';
  if (err.status === 400) return err.message || 'Those files could not be stored.';
  return err.message || 'Upload failed.';
}

async function importFiles(fileList) {
  const candidates = Array.from(fileList || []);
  if (!candidates.length) return;

  const accepted = [];
  const rejected = [];

  for (const file of candidates) {
    const type = inferredType(file);
    const label = file.name || 'that file';

    if (!type) {
      const ext = String(label).includes('.') ? String(label).split('.').pop().toUpperCase() : '';
      rejected.push(ext ? `${label} — ${ext} files can't be read, save it as PNG or JPG first` : `${label} — not an image file`);
      continue;
    }
    if (file.size > UPLOAD_LIMIT) {
      rejected.push(`${label} — ${(file.size / 1048576).toFixed(1)} MB, over the 20 MB limit`);
      continue;
    }
    try {
      const img = await loadImageFile(file);
      accepted.push({ file, type, img, label });
    } catch {
      rejected.push(`${label} — the browser couldn't open it, convert it to PNG or JPG`);
    }
  }

  if (!accepted.length) {
    setSync('Nothing uploaded', 'error');
    toast('Couldn\'t upload. ' + (rejected[0] || 'No image files in that selection.'), 'err');
    if (rejected.length > 1) {
      setTimeout(() => toast(`All ${rejected.length} files were rejected.`, 'err'), 450);
    }
    return;
  }

  setSync(`Uploading ${accepted.length}…`, 'saving');

  const files = accepted.map(({ file, type }) => (
    file.type === type ? file : new File([file], file.name || 'image', { type })
  ));
  const meta = accepted.map(({ file, img }) => ({
    name: file.name,
    width: img.naturalWidth,
    height: img.naturalHeight,
    cutout: false,
    kind: 'character'
  }));

  try {
    const res = await store.upload(files, meta);
    const added = [];
    for (const row of res.assets || []) added.push(hydrateAsset(row));
    state.assets = added.concat(state.assets);
    renderLibrary();
    if (added[0]) selectAsset(added[0].id);
    mark('imported');
    setSync(savedLabel('All changes shared'), 'saved');
    toast(
      added.length === 1 ? `Image added to the ${libWord()}.` : `${added.length} images added to the ${libWord()}.`,
      'ok'
    );
    if (rejected.length) {
      setTimeout(() => toast(`Skipped: ${rejected[0]}`, 'err'), 500);
    }
  } catch (err) {
    setSync('Upload failed', 'error');
    toast('Upload failed: ' + uploadErrorMessage(err), 'err');
  }
}

$('#btnPickFiles').addEventListener('click', () => $('#fileInput').click());
$('#fileInput').addEventListener('change', (e) => {
  importFiles(e.target.files);
  e.target.value = '';
});

const dropZone = $('#dropZone');
['dragenter', 'dragover'].forEach(evt => {
  dropZone.addEventListener(evt, (e) => { e.preventDefault(); dropZone.classList.add('over'); });
});
['dragleave', 'drop'].forEach(evt => {
  dropZone.addEventListener(evt, (e) => { e.preventDefault(); dropZone.classList.remove('over'); });
});
dropZone.addEventListener('drop', (e) => {
  if (e.dataTransfer && e.dataTransfer.files) importFiles(e.dataTransfer.files);
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  if (e.target.closest && e.target.closest('#dropZone')) return;
  e.preventDefault();
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) importFiles(e.dataTransfer.files);
});
window.addEventListener('paste', (e) => {
  const items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  const files = [];
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) files.push(f);
    }
  }
  if (files.length) { e.preventDefault(); importFiles(files); }
});

/* --------------------------------------------------------------- library -- */

function renderLibrary() {
  const list = $('#assetList');
  const query = ($('#assetSearch').value || '').trim().toLowerCase();
  const assets = state.assets.filter(a => !query || a.name.toLowerCase().includes(query));
  $('#assetCount').textContent = String(state.assets.length);

  if (!state.assets.length) {
    list.innerHTML = `<div class="rail-empty">The ${libWord()} is empty.<br>Drop a photo above to add the first character.</div>`;
    return;
  }
  if (!assets.length) {
    list.innerHTML = '<div class="rail-empty">No assets match that filter.</div>';
    return;
  }

  list.innerHTML = assets.map(a => `
    <div class="asset${a.id === state.activeId ? ' on' : ''}" data-id="${a.id}">
      <div class="thumb"><img src="${escapeHtml(thumbOf(a))}" alt="" loading="lazy" /></div>
      <div class="meta">
        <span class="nm">${escapeHtml(a.name)}</span>
        <span class="sub">${a.w || '?'}×${a.h || '?'}${a.ready ? ' · <span class="badge">cut</span>' : ''}</span>
      </div>
      <button class="x" data-del="${a.id}" title="Remove from workspace">×</button>
    </div>
  `).join('');

  $$('.asset', list).forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-del]')) return;
      selectAsset(el.dataset.id);
    });
  });
  $$('[data-del]', list).forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeAsset(btn.dataset.del);
    });
  });
  renderStats();
}

async function removeAsset(id) {
  const asset = state.assets.find(a => a.id === id);
  if (!asset) return;
  const ok = window.confirm(`Remove "${asset.name}" from the shared workspace? Everyone loses it.`);
  if (!ok) return;
  try {
    await store.remove(id);
    state.assets = state.assets.filter(a => a.id !== id);
    state.animations.forEach(an => { an.frames = an.frames.filter(f => f.assetId !== id); });
    if (state.activeId === id) {
      state.activeId = state.assets[0] ? state.assets[0].id : null;
    }
    renderLibrary();
    selectAsset(state.activeId);
    markProjectDirty();
    toast('Removed from the workspace.');
  } catch (err) {
    toast('Could not remove that asset: ' + err.message, 'err');
  }
}

$('#assetSearch').addEventListener('input', renderLibrary);

/** Pull in whatever teammates have added since this page loaded. */
async function refreshLibrary({ silent = false } = {}) {
  try {
    const data = await store.assets();
    const rows = data.assets || [];
    const byId = new Map(state.assets.map(a => [a.id, a]));
    const next = [];
    let activeWasReset = false;

    for (const row of rows) {
      const existing = byId.get(row.id);
      if (!existing) {
        next.push(hydrateAsset(row));
        continue;
      }
      existing.name = row.name;
      existing.ready = !!row.cutout;
      existing.kind = row.kind;
      if (!existing.saving && row.updatedAt !== existing.updatedAt) {
        existing.updatedAt = row.updatedAt;
        existing.url = store.assetUrl(row.id, row.updatedAt);
        existing.image = null;
        existing._imgPromise = null;
        existing.base = null;
        existing.orig = null;
        existing.history = [];
        invalidate(existing);
        if (row.id === state.activeId) activeWasReset = true;
      }
      next.push(existing);
    }

    state.assets = next;
    if (state.activeId && !state.assets.some(a => a.id === state.activeId)) {
      state.activeId = state.assets[0] ? state.assets[0].id : null;
      activeWasReset = true;
    }
    renderLibrary();
    renderCharSelects();
    if (activeWasReset) selectAsset(state.activeId);
    if (!silent) {
      toast(`Library refreshed — ${rows.length} shared asset${rows.length === 1 ? '' : 's'}.`, 'ok');
    }
  } catch (err) {
    if (!silent) toast('Could not refresh the library: ' + err.message, 'err');
  }
}

$('#btnRefreshLibrary').addEventListener('click', () => refreshLibrary());
window.addEventListener('focus', () => { if (state.session) refreshLibrary({ silent: true }); });

async function selectAsset(id) {
  state.activeId = id;
  const asset = activeAsset();
  renderLibrary();
  renderCharSelects();

  const empty = $('#cutoutEmpty');
  if (!asset) {
    empty.classList.remove('hide');
    $('#workCanvas').width = 1;
    $('#workCanvas').height = 1;
    $('#canvasStatus').textContent = 'No image selected';
    return;
  }

  const token = ++state.selectionToken;
  empty.classList.add('hide');
  $('#canvasStatus').textContent = `${asset.name} · loading…`;

  try {
    await ensureCanvas(asset);
  } catch (err) {
    if (token === state.selectionToken) toast(err.message, 'err');
    return;
  }
  if (token !== state.selectionToken) return;

  syncAssetControls();
  drawCutout();
  drawStage();
  renderFrameStrip();
  drawSprite();
  updateStatus();
}

function syncAssetControls() {
  const a = activeAsset();
  if (!a) return;
  $('#featherRange').value = String(a.feather);
  $('#featherVal').textContent = `${a.feather} px`;
  $('#contractRange').value = String(a.contract);
  $('#contractVal').textContent = `${a.contract} px`;
  $('#btnUndo').disabled = a.history.length === 0;
}

function updateStatus() {
  const a = activeAsset();
  if (!a) { $('#canvasStatus').textContent = 'No image selected'; return; }
  let cov = null;
  try {
    if (a.base) cov = Math.round(IMG.alphaCoverage(viewOf(a)) * 100);
  } catch { cov = null; }
  $('#canvasStatus').textContent =
    `${a.name} · ${a.w}×${a.h}` +
    (cov != null ? ` · ${cov}% opaque` : '') +
    (a.feather || a.contract ? ` · feather ${a.feather}px / ${a.contract >= 0 ? '+' : ''}${a.contract}px` : '');
  $('#btnUndo').disabled = a.history.length === 0;
  if (state.currentView === 'sprites') drawSprite();
}

/* --------------------------------------------------------------- cutout UI -- */

const workCanvas = $('#workCanvas');

function paintCanvasTo(cv, src) {
  if (!src) return;
  const w = src.naturalWidth || src.width || 1;
  const h = src.naturalHeight || src.height || 1;
  if (cv.width !== w || cv.height !== h) {
    cv.width = w;
    cv.height = h;
  }
  const c = cv.getContext('2d');
  c.clearRect(0, 0, cv.width, cv.height);
  c.drawImage(src, 0, 0, cv.width, cv.height);
}

function drawCutout({ fromBase = false } = {}) {
  const a = activeAsset();
  if (!a) return;
  const src = fromBase ? a.base : drawable(a);
  if (src) paintCanvasTo(workCanvas, src);
}

function setTool(tool) {
  state.tool = tool;
  $$('.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === tool));
  const brushing = tool === 'erase' || tool === 'restore';
  $('#brushCard').hidden = !brushing;
  $('#brushStatus').classList.toggle('hide', !brushing);
  $('#brushStatus').textContent = brushing ? `${tool === 'erase' ? 'Erase' : 'Restore'} brush · ${state.brushSize}px` : '';
  workCanvas.style.cursor = tool === 'pick' ? 'crosshair' : brushing ? 'cell' : 'default';
  if (tool === 'restore') {
    const a = activeAsset();
    if (a) ensureOriginal(a);
  }
}

$$('.tool').forEach(btn => {
  btn.addEventListener('click', () => setTool(btn.dataset.tool));
});

$('#brushSize').addEventListener('input', (e) => {
  state.brushSize = Number(e.target.value);
  $('#brushSizeVal').textContent = `${state.brushSize} px`;
  if (state.tool === 'erase' || state.tool === 'restore') {
    $('#brushStatus').textContent = `${state.tool === 'erase' ? 'Erase' : 'Restore'} brush · ${state.brushSize}px`;
  }
});

function canvasPoint(evt) {
  const r = workCanvas.getBoundingClientRect();
  const x = (evt.clientX - r.left) / r.width * workCanvas.width;
  const y = (evt.clientY - r.top) / r.height * workCanvas.height;
  return { x: Math.max(0, Math.min(workCanvas.width - 1, x)), y: Math.max(0, Math.min(workCanvas.height - 1, y)) };
}

let painting = false;
let lastPoint = null;

workCanvas.addEventListener('pointerdown', (evt) => {
  const a = activeAsset();
  if (!a || !a.base) {
    if (a) toast('Still loading that image…', 'err');
    return;
  }

  if (state.tool === 'pick') {
    const p = canvasPoint(evt);
    const color = IMG.colorAt(a.base, Math.round(p.x), Math.round(p.y));
    state.pickedColor = color;
    const sw = $('#pickedSwatch');
    sw.style.background = IMG.hexOf(color);
    sw.title = IMG.hexOf(color);
    $('#btnRemoveColor').disabled = false;
    setTool('none');
    toast(`Picked ${IMG.hexOf(color)}`);
    return;
  }

  if (state.tool !== 'erase' && state.tool !== 'restore') return;

  pushHistory(a);
  painting = true;
  lastPoint = canvasPoint(evt);
  workCanvas.setPointerCapture(evt.pointerId);
  paintSegment(a, lastPoint, lastPoint);
});

workCanvas.addEventListener('pointermove', (evt) => {
  if (!painting) return;
  const a = activeAsset();
  if (!a) return;
  const p = canvasPoint(evt);
  paintSegment(a, lastPoint, p);
  lastPoint = p;
});

function endStroke() {
  if (!painting) return;
  painting = false;
  const a = activeAsset();
  if (!a) return;
  invalidate(a);
  drawCutout();
  updateStatus();
  renderLibrary();
  $('#btnUndo').disabled = a.history.length === 0;
  scheduleAssetSave(a);
}
workCanvas.addEventListener('pointerup', endStroke);
workCanvas.addEventListener('pointercancel', endStroke);

function paintSegment(a, p0, p1) {
  const radius = Math.max(2, state.brushSize / 2);
  if (state.tool === 'erase') {
    IMG.strokeErase(a.base, p0.x, p0.y, p1.x, p1.y, radius);
  } else {
    IMG.strokeRestore(a.base, a.orig || a.base, p0.x, p0.y, p1.x, p1.y, radius);
  }
  drawCutout({ fromBase: true });
}

$$('#bgSwatches .sw').forEach(btn => {
  btn.addEventListener('click', () => {
    $$('#bgSwatches .sw').forEach(b => b.classList.toggle('on', b === btn));
    const wrap = $('#canvasWrap');
    wrap.classList.remove('dark', 'light', 'green');
    const kind = btn.dataset.bg;
    if (kind !== 'checker') wrap.classList.add(kind);
  });
});

/* ------------------------------------------------------------ AI cutout --- */

function setAI(msg, pct) {
  $('#aiStatus').textContent = msg;
  $('#aiBar').style.width = `${Math.max(0, Math.min(100, pct))}%`;
}

$('#btnAI').addEventListener('click', async () => {
  const a = activeAsset();
  if (!a) { toast('Select an image first.', 'err'); return; }
  const btn = $('#btnAI');
  btn.disabled = true;
  setAI('Preparing…', 2);
  try {
    await ensureCanvas(a);
    const source = a.orig || a.base;
    const blob = await IMG.toBlob(source, 'image/png');
    const out = await AI.removeBackground(blob, (msg, pct) => setAI(msg, pct));
    const img = await AI.blobToImage(out);
    const cut = IMG.canvasFromSource(img, MAX_SIDE);
    // Never replace someone's artwork with a blank matte, whatever went wrong.
    if (!IMG.contentBounds(cut, 16)) {
      throw new Error('The cutout came back empty — nothing was changed. Try again, or use Magic clean.');
    }
    pushHistory(a);
    a.base = cut;
    a.w = cut.width;
    a.h = cut.height;
    a.ready = true;
    a.feather = 0;
    a.contract = 0;
    invalidate(a);
    drawCutout();
    syncAssetControls();
    updateStatus();
    drawStage();
    renderLibrary();
    mark('cut');
    setAI('Cutout ready.', 100);
    scheduleAssetSave(a);
    toast('Background removed — refining the edge will sharpen it further.', 'ok');
  } catch (err) {
    setAI('Failed.', 0);
    toast(err && err.message ? err.message : 'The cutout failed.', 'err');
  } finally {
    btn.disabled = false;
  }
});

$('#floodTol').addEventListener('input', (e) => {
  $('#floodTolVal').textContent = e.target.value;
});

$('#btnMagic').addEventListener('click', async () => {
  const a = activeAsset();
  if (!a) { toast('Select an image first.', 'err'); return; }
  try { await ensureCanvas(a); } catch (err) { return toast(err.message, 'err'); }
  pushHistory(a);
  const tol = Number($('#floodTol').value);
  const removed = IMG.floodBackground(a.base, { tolEdge: tol, tolSeed: 110 });
  a.ready = true;
  invalidate(a);
  drawCutout();
  renderLibrary();
  updateStatus();
  if (removed) {
    mark('cut');
    scheduleAssetSave(a);
    toast(`Cleared ${removed.toLocaleString()} background pixels.`, 'ok');
  } else {
    toast('Nothing matched — the edges may already be clear. Raise the edge tolerance, or use the AI cutout.', 'err');
  }
});

$('#tolRange').addEventListener('input', (e) => { $('#tolVal').textContent = e.target.value; });
$('#softRange').addEventListener('input', (e) => { $('#softVal').textContent = e.target.value; });

$('#btnRemoveColor').addEventListener('click', async () => {
  const a = activeAsset();
  if (!a) return toast('Select an image first.', 'err');
  if (!state.pickedColor) return toast('Pick a colour off the image first.', 'err');
  try { await ensureCanvas(a); } catch (err) { return toast(err.message, 'err'); }
  pushHistory(a);
  const tol = Number($('#tolRange').value);
  const soft = Number($('#softRange').value);
  const n = IMG.removeColor(a.base, state.pickedColor, tol, soft);
  a.ready = true;
  invalidate(a);
  drawCutout();
  renderLibrary();
  updateStatus();
  if (n) {
    mark('cut');
    scheduleAssetSave(a);
    toast(`Removed ${n.toLocaleString()} pixels of ${IMG.hexOf(state.pickedColor)}.`, 'ok');
  } else {
    toast('No pixels matched that range.', 'err');
  }
});

$('#featherRange').addEventListener('input', (e) => {
  const a = activeAsset();
  if (!a || !a.base) return;
  a.feather = Number(e.target.value);
  $('#featherVal').textContent = `${a.feather} px`;
  drawCutout();
  updateStatus();
  markProjectDirty();
});

$('#contractRange').addEventListener('input', (e) => {
  const a = activeAsset();
  if (!a || !a.base) return;
  a.contract = Number(e.target.value);
  $('#contractVal').textContent = `${a.contract} px`;
  drawCutout();
  updateStatus();
  markProjectDirty();
});

$('#btnDefringe').addEventListener('click', async () => {
  const a = activeAsset();
  if (!a) return toast('Select an image first.', 'err');
  try { await ensureCanvas(a); } catch (err) { return toast(err.message, 'err'); }
  pushHistory(a);
  IMG.defringe(a.base, 2);
  IMG.despeckle(a.base, 24);
  invalidate(a);
  drawCutout();
  renderLibrary();
  updateStatus();
  mark('edge');
  scheduleAssetSave(a);
  toast('Edges decontaminated and specks cleaned.', 'ok');
});

$('#btnDespeckle').addEventListener('click', async () => {
  const a = activeAsset();
  if (!a) return toast('Select an image first.', 'err');
  try { await ensureCanvas(a); } catch (err) { return toast(err.message, 'err'); }
  pushHistory(a);
  IMG.despeckle(a.base, 64);
  invalidate(a);
  drawCutout();
  renderLibrary();
  updateStatus();
  mark('edge');
  scheduleAssetSave(a);
  toast('Isolated specks removed.', 'ok');
});

$('#btnTrim').addEventListener('click', async () => {
  const a = activeAsset();
  if (!a) return toast('Select an image first.', 'err');
  try { await ensureCanvas(a); } catch (err) { return toast(err.message, 'err'); }
  const bounds = IMG.contentBounds(a.base);
  if (!bounds) return toast('There is nothing visible to trim to.', 'err');
  pushHistory(a);
  a.base = cropCanvas(a.base, bounds);
  if (a.orig && a.orig.width === a.w && a.orig.height === a.h) {
    a.orig = cropCanvas(a.orig, bounds);
  }
  a.w = a.base.width;
  a.h = a.base.height;
  invalidate(a);
  drawCutout();
  renderLibrary();
  updateStatus();
  mark('edge');
  scheduleAssetSave(a);
  toast(`Trimmed to ${a.w}×${a.h}.`, 'ok');
});

function cropCanvas(src, b) {
  const out = IMG.makeCanvas(b.w, b.h);
  IMG.ctx2d(out).drawImage(src, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  return out;
}

$('#btnUndo').addEventListener('click', () => {
  const a = activeAsset();
  if (!a || !a.history.length) return;
  const snap = a.history.pop();
  a.base = snap.base;
  if (snap.orig) a.orig = snap.orig;
  a.w = a.base.width;
  a.h = a.base.height;
  invalidate(a);
  drawCutout();
  renderLibrary();
  updateStatus();
  scheduleAssetSave(a);
});

/* ------------------------------------------------------------- exporting -- */

async function exportActive(kind) {
  const a = activeAsset();
  if (!a) return toast('Select an image first.', 'err');
  try { await ensureCanvas(a); } catch (err) { return toast(err.message, 'err'); }
  const view = viewOf(a);
  const name = SAVE.slug(a.name, 'asset');

  if (kind === 'svg') {
    const svg = VEC.buildSVG(view);
    SAVE.download(new Blob([svg], { type: 'image/svg+xml' }), `${name}.svg`);
    toast('SVG outline exported.', 'ok');
    return;
  }
  if (kind === 'copy') {
    try {
      const blob = await IMG.toBlob(view, 'image/png');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast('PNG copied to the clipboard.', 'ok');
    } catch {
      toast('Copying images needs permission — use the PNG button instead.', 'err');
    }
    return;
  }
  const type = kind === 'webp' ? 'image/webp' : 'image/png';
  const ext = kind === 'webp' ? 'webp' : 'png';
  const blob = await IMG.toBlob(view, type, 0.95);
  SAVE.download(blob, `${name}.${ext}`);
  toast(`${ext.toUpperCase()} exported.`, 'ok');
}

$('#btnExportPNG').addEventListener('click', () => exportActive('png'));
$('#btnExportWebP').addEventListener('click', () => exportActive('webp'));
$('#btnExportSVG').addEventListener('click', () => exportActive('svg'));
$('#btnCopyPNG').addEventListener('click', () => exportActive('copy'));

$('#btnSaveAsset').addEventListener('click', async () => {
  const a = activeAsset();
  if (!a) return toast('Select an image first.', 'err');
  try {
    if (!SAVE.currentFolder()) await SAVE.pickFolder();
    if (!await SAVE.ensurePermission()) return toast('Folder permission was declined.', 'err');
    await ensureCanvas(a);
    const blob = await IMG.toBlob(viewOf(a), 'image/png');
    const path = `characters/${SAVE.slug(a.name, 'asset')}.png`;
    await SAVE.writeToFolder(path, blob);
    updateFolderLabel();
    mark('saved');
    toast(`Saved a copy to ${path}`, 'ok');
  } catch (err) {
    toast(err.message || 'Could not write to the folder.', 'err');
  }
});

/* ---------------------------------------------------------------- 2.5D --- */

const BGS = {
  dusk: ['#3a2430', '#1b1220', '#08070b'],
  cave: ['#1b2c33', '#0f1a1f', '#04070a'],
  neon: ['#2a0f45', '#150826', '#05030a'],
  day: ['#d6e8f4', '#9dc0d8', '#5f7f96'],
  paper: ['#f4eee3', '#e3d8c7', '#c8b9a3'],
  void: null
};

function stageParams() {
  return {
    bg: state.stage.bg,
    shadow: Number($('#s25Shadow').value) / 100,
    depth: Number($('#s25Depth').value) / 100,
    rim: Number($('#s25Rim').value) / 100,
    rimColor: $('#rimColor').value,
    vig: Number($('#s25Vig').value) / 100,
    grain: Number($('#s25Grain').value) / 100,
    tilt: Number($('#s25Tilt').value),
    size: Number($('#stage25Size').value)
  };
}

function silhouetteOf(src, color) {
  const w = src.naturalWidth || src.width;
  const h = src.naturalHeight || src.height;
  const c = IMG.makeCanvas(w, h);
  const x = IMG.ctx2d(c);
  x.drawImage(src, 0, 0, w, h);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  return c;
}

/* One grain tile for the whole session, so the preview and the exported file
   carry exactly the same noise instead of a fresh random pattern each render. */
let grainTile = null;
function grainTexture() {
  if (grainTile) return grainTile;
  const tile = IMG.makeCanvas(128, 128);
  const tc = IMG.ctx2d(tile);
  const data = tc.createImageData(128, 128);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = 120 + Math.random() * 135;
    data.data[i] = v; data.data[i + 1] = v; data.data[i + 2] = v;
    data.data[i + 3] = Math.random() * 70;
  }
  tc.putImageData(data, 0, 0);
  grainTile = tile;
  return tile;
}

function renderStage(size) {
  const out = IMG.makeCanvas(size, size);
  const c = IMG.ctx2d(out);
  const p = stageParams();
  const a = activeAsset();

  const stops = BGS[p.bg];
  // Void has no backdrop, so every backdrop-only pass is skipped: otherwise the
  // shadow, depth blur, vignette and grain paint a haze over pixels that are
  // supposed to stay transparent for the engine import.
  const onBackdrop = !!stops;
  if (stops) {
    const g = c.createRadialGradient(size * 0.5, size * 0.18, size * 0.05, size * 0.5, size * 0.75, size * 0.95);
    g.addColorStop(0, stops[0]);
    g.addColorStop(0.55, stops[1]);
    g.addColorStop(1, stops[2]);
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
  }

  const sprite = drawable(a);
  if (!sprite) {
    c.fillStyle = stops ? 'rgba(0,0,0,.42)' : 'rgba(255,255,255,.32)';
    c.font = `${Math.round(size * 0.035)}px ui-sans-serif, sans-serif`;
    c.textAlign = 'center';
    c.fillText('Select an asset to stage it', size / 2, size / 2);
    return out;
  }

  const sw = sprite.naturalWidth || sprite.width;
  const sh = sprite.naturalHeight || sprite.height;
  const box = IMG.containRect(sw, sh, size, size, 0.84);

  if (onBackdrop && p.depth > 0.02) {
    c.save();
    c.globalAlpha = p.depth * 0.55;
    c.filter = `blur(${Math.round(size * 0.012)}px) brightness(${1 + p.depth * 0.18})`;
    const grow = 1 + p.depth * 0.05;
    const dw = box.w * grow, dh = box.h * grow;
    c.drawImage(sprite, box.x + (box.w - dw) / 2, box.y + (box.h - dh) / 2 - size * p.depth * 0.02, dw, dh);
    c.restore();
  }

  if (onBackdrop && p.shadow > 0.02) {
    const shadow = silhouetteOf(sprite, '#000000');
    c.save();
    c.globalAlpha = p.shadow * 0.65;
    c.filter = `blur(${Math.round(size * 0.02)}px)`;
    c.drawImage(shadow, box.x + size * 0.012, box.y + size * 0.022, box.w, box.h);
    c.restore();
  }

  if (p.rim > 0.02) {
    const rim = silhouetteOf(sprite, p.rimColor);
    c.save();
    c.globalAlpha = p.rim * 0.9;
    c.filter = `blur(${Math.max(1, Math.round(size * 0.003))}px)`;
    c.drawImage(rim, box.x - size * 0.006, box.y - size * 0.006, box.w, box.h);
    c.restore();
  }

  c.drawImage(sprite, box.x, box.y, box.w, box.h);

  if (onBackdrop && p.vig > 0.02) {
    const v = c.createRadialGradient(size / 2, size / 2, size * 0.3, size / 2, size / 2, size * 0.78);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, `rgba(0,0,0,${p.vig * 0.75})`);
    c.fillStyle = v;
    c.fillRect(0, 0, size, size);
  }

  if (onBackdrop && p.grain > 0.02) {
    const pattern = c.createPattern(grainTexture(), 'repeat');
    if (pattern) {
      c.save();
      c.globalAlpha = p.grain * 0.5;
      c.globalCompositeOperation = 'overlay';
      c.fillStyle = pattern;
      c.fillRect(0, 0, size, size);
      c.restore();
    }
  }

  return out;
}

function drawStage() {
  const wrap = $('#stage25Wrap');
  const cv = $('#stage25Canvas');
  // Fit inside the wrap in both directions — a width-only fit let a square
  // canvas run past the bottom edge and clip the character's feet.
  const room = Math.min(wrap.clientWidth - 32, wrap.clientHeight - 32);
  const target = Math.max(240, Math.min(900, Math.floor(room)));
  paintCanvasTo(cv, renderStage(target));
}

$$('#bgPresets .bgp').forEach(btn => {
  btn.addEventListener('click', () => {
    $$('#bgPresets .bgp').forEach(b => b.classList.toggle('on', b === btn));
    state.stage.bg = btn.dataset.bg;
    drawStage();
  });
});

['#s25Shadow', '#s25Depth', '#s25Rim', '#s25Vig', '#s25Grain', '#s25Tilt'].forEach(sel => {
  $(sel).addEventListener('input', () => { drawStage(); updateStageLabels(); });
});
$('#rimColor').addEventListener('input', (e) => {
  $('#rimSwatch').style.background = e.target.value;
  drawStage();
});
$('#stage25Size').addEventListener('change', drawStage);

function updateStageLabels() {
  $('#s25ShadowVal').textContent = $('#s25Shadow').value;
  $('#s25DepthVal').textContent = $('#s25Depth').value;
  $('#s25RimVal').textContent = $('#s25Rim').value;
  $('#s25VigVal').textContent = $('#s25Vig').value;
  $('#s25GrainVal').textContent = $('#s25Grain').value;
  $('#s25TiltVal').textContent = $('#s25Tilt').value;
}

$('#stage25Wrap').addEventListener('pointermove', (e) => {
  const wrap = $('#stage25Wrap');
  const r = wrap.getBoundingClientRect();
  const nx = ((e.clientX - r.left) / r.width - 0.5) * 2;
  const ny = ((e.clientY - r.top) / r.height - 0.5) * 2;
  const tilt = Number($('#s25Tilt').value);
  $('#stage25Canvas').style.transform =
    `rotateY(${(-nx * tilt).toFixed(2)}deg) rotateX(${(ny * tilt * 0.6).toFixed(2)}deg) scale(1.01)`;
});
$('#stage25Wrap').addEventListener('pointerleave', () => {
  $('#stage25Canvas').style.transform = 'none';
});

$('#btn25Save').addEventListener('click', async () => {
  const size = Number($('#stage25Size').value);
  const out = renderStage(size);
  const blob = await IMG.toBlob(out, 'image/png');
  const a = activeAsset();
  SAVE.download(blob, `${SAVE.slug(a ? a.name : 'stage', 'stage')}-25d.png`);
  mark('stage');
  toast('2.5D composite exported.', 'ok');
});

/* --------------------------------------------------------------- sprites -- */

function frameSource(f) {
  if (!f) return null;
  if (f.canvas) return f.canvas;
  const asset = state.assets.find(x => x.id === f.assetId);
  if (!asset) return null;
  return drawable(asset);
}

function frameThumb(f) {
  if (f._thumb) return f._thumb;
  const src = frameSource(f);
  if (!src) return null;
  const w = src.naturalWidth || src.width;
  const h = src.naturalHeight || src.height;
  if (!w || !h) return null;
  const s = Math.min(1, 110 / Math.max(w, h));
  const c = IMG.makeCanvas(Math.max(1, w * s), Math.max(1, h * s));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  f._thumb = c.toDataURL('image/png');
  return f._thumb;
}

function renderAnimList() {
  const list = $('#animList');
  if (!state.animations.length) {
    list.innerHTML = '<div class="rail-empty" style="padding:8px 2px">No animations yet.<br>Create one to start building.</div>';
    return;
  }
  list.innerHTML = state.animations.map(a => `
    <div class="anim-item${a.id === state.activeAnimId ? ' on' : ''}" data-id="${a.id}">
      <span>${escapeHtml(a.name)}</span>
      <small>${a.frames.length}f · ${a.fps}fps</small>
    </div>
  `).join('');
  $$('.anim-item', list).forEach(el => {
    el.addEventListener('click', () => {
      state.activeAnimId = el.dataset.id;
      state.frameIndex = 0;
      const anim = activeAnim();
      if (anim) {
        $('#animName').value = anim.name;
        $('#animFps').value = String(anim.fps);
        $('#animLoop').checked = anim.loop;
      }
      renderAnimList();
      renderFrameStrip();
      drawSprite();
      updateSpriteInfo();
    });
  });
}

function renderFrameStrip() {
  const strip = $('#frameStrip');
  const anim = activeAnim();
  if (!anim) { strip.innerHTML = '<div class="frame-empty">No animation selected.</div>'; return; }
  if (!anim.frames.length) {
    strip.innerHTML = '<div class="frame-empty">Empty animation — select an asset, then press <b>+ Add selected asset</b>.</div>';
    return;
  }
  strip.innerHTML = anim.frames.map((f, i) => {
    const src = frameThumb(f);
    return `<div class="frame${i === state.frameIndex ? ' on' : ''}" data-i="${i}">
      <span class="idx">${i + 1}</span>
      ${src ? `<img src="${src}" alt="" />` : ''}
      <button class="del" data-del="${i}" title="Remove frame">×</button>
    </div>`;
  }).join('');

  $$('.frame', strip).forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-del]')) return;
      state.frameIndex = Number(el.dataset.i);
      renderFrameStrip();
      drawSprite();
    });
  });
  $$('[data-del]', strip).forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      anim.frames.splice(Number(btn.dataset.del), 1);
      if (state.frameIndex >= anim.frames.length) state.frameIndex = Math.max(0, anim.frames.length - 1);
      renderFrameStrip();
      renderAnimList();
      drawSprite();
      updateSpriteInfo();
      markProjectDirty();
    });
  });

  fillFrameThumbs(anim);
}

/* Frame thumbnails can only be drawn once each frame's image has arrived, which
   is not true right after a page load. Load the missing ones, then redraw the
   strip once so a freshly opened studio does not sit on empty frame boxes. */
let stripFillToken = 0;
async function fillFrameThumbs(anim) {
  if (!anim || !anim.frames.length) return;
  const missingBefore = anim.frames.filter(f => !frameThumb(f)).length;
  if (!missingBefore) return;
  const token = ++stripFillToken;
  await ensureFrameAssets(anim);
  if (token !== stripFillToken || activeAnim() !== anim) return;
  const missingAfter = anim.frames.filter(f => !frameThumb(f)).length;
  if (missingAfter < missingBefore) renderFrameStrip();
}

function drawSprite() {
  const cv = $('#spriteCanvas');
  const size = 512;
  if (cv.width !== size) { cv.width = size; cv.height = size; }
  const c = cv.getContext('2d');
  c.clearRect(0, 0, size, size);

  const anim = activeAnim();
  if (!anim || !anim.frames.length) {
    c.fillStyle = 'rgba(255,255,255,.22)';
    c.font = '16px ui-sans-serif, sans-serif';
    c.textAlign = 'center';
    c.fillText('No frames yet', size / 2, size / 2);
    $('#spriteInfo').textContent = 'no animation';
    return;
  }

  const idx = Math.min(state.frameIndex, anim.frames.length - 1);
  const prev = anim.frames[(idx - 1 + anim.frames.length) % anim.frames.length];

  if (state.onion && prev && prev !== anim.frames[idx]) {
    const pSrc = frameSource(prev);
    if (pSrc) {
      const pw = pSrc.naturalWidth || pSrc.width;
      const ph = pSrc.naturalHeight || pSrc.height;
      const pb = IMG.containRect(pw, ph, size, size, 0.9);
      c.save();
      c.globalAlpha = 0.25;
      c.drawImage(pSrc, pb.x, pb.y, pb.w, pb.h);
      c.restore();
    }
  }

  const src = frameSource(anim.frames[idx]);
  if (src) {
    const sw = src.naturalWidth || src.width;
    const sh = src.naturalHeight || src.height;
    if (sw && sh) {
      const b = IMG.containRect(sw, sh, size, size, 0.9);
      c.drawImage(src, b.x, b.y, b.w, b.h);
    }
  }
  updateSpriteInfo();
}

function updateSpriteInfo() {
  const anim = activeAnim();
  if (!anim) { $('#spriteInfo').textContent = 'no animation'; return; }
  const total = anim.frames.length;
  $('#spriteInfo').textContent =
    `${anim.name} · frame ${total ? Math.min(state.frameIndex + 1, total) : 0}/${total} · ${anim.fps}fps${anim.loop ? ' · loop' : ''}`;
}

let rafId = null;
let lastT = 0;
let acc = 0;

function playLoop(t) {
  if (!state.playing) return;
  if (!lastT) lastT = t;
  const dt = t - lastT;
  lastT = t;
  const anim = activeAnim();
  if (anim && anim.frames.length) {
    acc += dt;
    const frameDur = 1000 / Math.max(1, anim.fps);
    let changed = false;
    while (acc >= frameDur) {
      acc -= frameDur;
      state.frameIndex++;
      changed = true;
      if (state.frameIndex >= anim.frames.length) {
        if (anim.loop) {
          state.frameIndex = 0;
        } else {
          state.frameIndex = anim.frames.length - 1;
          state.playing = false;
          updatePlayBtn();
          break;
        }
      }
    }
    if (changed) drawSprite();
  }
  rafId = requestAnimationFrame(playLoop);
}

function updatePlayBtn() {
  $('#btnPlay').textContent = state.playing ? '❚❚ Pause' : '▶ Play';
}

$('#btnPlay').addEventListener('click', () => {
  if (!state.playing) {
    const anim = activeAnim();
    if (!anim || !anim.frames.length) return toast('Add frames first.', 'err');
    if (!anim.loop && state.frameIndex >= anim.frames.length - 1) state.frameIndex = 0;
    state.playing = true;
    lastT = 0;
    acc = 0;
    rafId = requestAnimationFrame(playLoop);
  } else {
    state.playing = false;
    if (rafId) cancelAnimationFrame(rafId);
  }
  updatePlayBtn();
});

$('#onionChk').addEventListener('change', (e) => {
  state.onion = e.target.checked;
  drawSprite();
});

$('#btnNewAnim').addEventListener('click', () => {
  const anim = { id: uid('an'), name: `anim-${state.animations.length + 1}`, fps: 12, loop: true, frames: [] };
  state.animations.push(anim);
  state.activeAnimId = anim.id;
  $('#animName').value = anim.name;
  $('#animFps').value = '12';
  $('#animLoop').checked = true;
  renderAnimList();
  renderFrameStrip();
  drawSprite();
  renderStats();
  mark('sprite');
  markProjectDirty();
  toast('Animation created.', 'ok');
});

$('#btnAddFrame').addEventListener('click', () => {
  let anim = activeAnim();
  if (!anim) {
    anim = { id: uid('an'), name: 'walk', fps: 12, loop: true, frames: [] };
    state.animations.push(anim);
    state.activeAnimId = anim.id;
  }
  const a = activeAsset();
  if (!a) return toast('Select an asset in the library first.', 'err');
  anim.frames.push({ assetId: a.id });
  renderAnimList();
  renderFrameStrip();
  drawSprite();
  renderStats();
  mark('sprite');
  markProjectDirty();
  toast(`Frame ${anim.frames.length} added.`);
});

$('#animName').addEventListener('input', (e) => {
  const anim = activeAnim();
  if (!anim) return;
  anim.name = e.target.value || 'anim';
  renderAnimList();
  updateSpriteInfo();
  markProjectDirty();
});

$('#animFps').addEventListener('input', (e) => {
  const anim = activeAnim();
  if (!anim) return;
  anim.fps = Math.max(1, Math.min(60, Number(e.target.value) || 12));
  renderAnimList();
  updateSpriteInfo();
  markProjectDirty();
});

$('#animLoop').addEventListener('change', (e) => {
  const anim = activeAnim();
  if (!anim) return;
  anim.loop = e.target.checked;
  updateSpriteInfo();
  markProjectDirty();
});

$('#animPreset').addEventListener('change', (e) => {
  const anim = activeAnim();
  if (!anim) return;
  const map = {
    idle: { fps: 8, loop: true },
    walk: { fps: 12, loop: true },
    run: { fps: 18, loop: true },
    attack: { fps: 14, loop: false },
    hit: { fps: 20, loop: false },
    death: { fps: 10, loop: false }
  };
  const preset = map[e.target.value];
  if (!preset) return;
  anim.fps = preset.fps;
  anim.loop = preset.loop;
  $('#animFps').value = String(preset.fps);
  $('#animLoop').checked = preset.loop;
  renderAnimList();
  updateSpriteInfo();
  markProjectDirty();
});

$('#btnSlice').addEventListener('click', async () => {
  const a = activeAsset();
  if (!a) return toast('Select a sprite sheet in the library first.', 'err');
  try { await ensureCanvas(a); } catch (err) { return toast(err.message, 'err'); }

  const cols = Math.max(1, Math.min(32, Number($('#sliceCols').value) || 1));
  const rows = Math.max(1, Math.min(32, Number($('#sliceRows').value) || 1));
  const src = a.base;
  const cw = Math.floor(src.width / cols);
  const ch = Math.floor(src.height / rows);
  if (cw < 2 || ch < 2) return toast('Those columns and rows do not fit this image.', 'err');

  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const cell = IMG.makeCanvas(cw, ch);
      IMG.ctx2d(cell).drawImage(src, cIdx * cw, r * ch, cw, ch, 0, 0, cw, ch);
      cells.push(cell);
    }
  }

  setSync('Uploading frames…', 'saving');
  const files = [];
  const meta = [];
  for (let i = 0; i < cells.length; i++) {
    const blob = await IMG.toBlob(cells[i], 'image/png');
    const label = `${a.name}-f${String(i + 1).padStart(2, '0')}`;
    files.push(new File([blob], `${label}.png`, { type: 'image/png' }));
    meta.push({ name: label, width: cw, height: ch, kind: 'frame' });
  }

  try {
    const res = await store.upload(files, meta);
    const rowsOut = res.assets || [];
    for (const row of rowsOut) state.assets.unshift(hydrateAsset(row));
    const anim = {
      id: uid('an'),
      name: `${a.name}-sliced`,
      fps: 12,
      loop: true,
      frames: rowsOut.map(row => ({ assetId: row.id }))
    };
    state.animations.push(anim);
    state.activeAnimId = anim.id;
    state.frameIndex = 0;
    $('#animName').value = anim.name;
    $('#animFps').value = '12';
    $('#animLoop').checked = true;
    renderLibrary();
    renderAnimList();
    renderFrameStrip();
    drawSprite();
    renderStats();
    markProjectDirty();
    setSync(savedLabel('All changes shared'), 'saved');
    toast(`Sliced into ${anim.frames.length} frames and shared with the team.`, 'ok');
  } catch (err) {
    setSync('Slice failed', 'error');
    toast('Could not upload the frames: ' + err.message, 'err');
  }
});

/** Lowest row of visible pixels in a frame, so the ground line can be found. */
function frameGroundLine(src) {
  const w = src.naturalWidth || src.width;
  const h = src.naturalHeight || src.height;
  if (!w || !h) return 0;
  const probe = IMG.makeCanvas(w, h);
  IMG.ctx2d(probe).drawImage(src, 0, 0);
  const b = IMG.contentBounds(probe);
  return b ? b.y + b.h : 0;
}

/* Cells are cropped to the animation's lowest pixel and the art is bottom-aligned,
   so the pivot (bottom centre) lands on the feet instead of on empty canvas. */

/* A frame points at an asset whose image is only fetched when something asks for
   it. An export that ran before that happened drew whatever frames it happened to
   have and silently dropped the rest, so load every frame's image first. */
async function ensureFrameAssets(anim) {
  let missing = 0;
  for (const frame of anim.frames) {
    const asset = state.assets.find(x => x.id === frame.assetId);
    if (!asset) { missing++; continue; }
    try {
      await ensureCanvas(asset);
    } catch {
      missing++;
    }
  }
  return missing;
}
async function buildSheet(cols) {
  const anim = activeAnim();
  if (!anim || !anim.frames.length) return null;
  const missing = await ensureFrameAssets(anim);
  const sources = anim.frames.map(frameSource).filter(s => s && (s.naturalWidth || s.width));
  if (!sources.length) return null;

  const frames = sources.map(src => {
    const w = src.naturalWidth || src.width;
    const h = src.naturalHeight || src.height;
    return { src, w, h, ground: frameGroundLine(src) || h };
  });

  const sameSize = frames.every(f => f.w === frames[0].w && f.h === frames[0].h);
  const ground = Math.max(...frames.map(f => f.ground));
  const cw = sameSize ? frames[0].w : Math.max(...frames.map(f => f.w));
  const ch = Math.max(1, Math.min(ground, Math.max(...frames.map(f => f.h))));
  const columns = Math.max(1, Math.min(cols, sources.length));
  const rows = Math.ceil(sources.length / columns);
  const sheet = IMG.makeCanvas(cw * columns, ch * rows);
  const c = IMG.ctx2d(sheet);

  const cells = [];
  frames.forEach((f, i) => {
    const cx = (i % columns) * cw;
    const cy = Math.floor(i / columns) * ch;
    // equal-size frames share one crop window, so the gap between poses is kept
    const cropH = sameSize ? ch : Math.min(f.ground, f.h);
    const dy = sameSize ? 0 : ch - cropH;
    c.drawImage(f.src, 0, 0, f.w, cropH, cx + (cw - f.w) / 2, cy + dy, f.w, cropH);
    cells.push({ index: i, x: cx, y: cy, width: cw, height: ch, durationMs: Math.round(1000 / Math.max(1, anim.fps)) });
  });

  return { sheet, cells, cw, ch, columns, rows, anim, missing };
}

$('#btnExportSheet').addEventListener('click', async () => {
  const cols = Math.max(1, Math.min(16, Number($('#sheetCols').value) || 4));
  const built = await buildSheet(cols);
  if (!built) return toast('That animation has no frames yet.', 'err');
  if (built.missing) {
    toast(`${built.missing} frame${built.missing === 1 ? '' : 's'} could not be loaded, so the sheet has ${built.cells.length}.`, 'err');
  }
  const blob = await IMG.toBlob(built.sheet, 'image/png');
  SAVE.download(blob, `${SAVE.slug(built.anim.name, 'anim')}-sheet.png`);
  toast(`Sheet exported — ${built.cells.length} frames.`, 'ok');
});

$('#btnExportSheetJSON').addEventListener('click', async () => {
  const cols = Math.max(1, Math.min(16, Number($('#sheetCols').value) || 4));
  const built = await buildSheet(cols);
  if (!built) return toast('That animation has no frames yet.', 'err');
  if (built.missing) {
    toast(`${built.missing} frame${built.missing === 1 ? '' : 's'} could not be loaded, so the sheet has ${built.cells.length}.`, 'err');
  }
  const base = SAVE.slug(built.anim.name, 'anim');
  const blob = await IMG.toBlob(built.sheet, 'image/png');
  const meta = {
    tool: 'Buzz 2 Character & Dialogue Builder',
    version: '1.1',
    image: `${base}-sheet.png`,
    animation: { name: built.anim.name, fps: built.anim.fps, loop: built.anim.loop, frameCount: built.cells.length },
    sheet: { columns: built.columns, rows: built.rows, cellWidth: built.cw, cellHeight: built.ch },
    frames: built.cells,
    pivot: { x: 0.5, y: 1 }
  };
  SAVE.download(blob, `${base}-sheet.png`);
  SAVE.download(new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' }), `${base}-sheet.json`);
  toast('Sheet and JSON exported.', 'ok');
});

/* -------------------------------------------------------------- dialogue -- */

function addCharacter(name, color, assetId) {
  const character = {
    id: uid('c'),
    name: name || `Character ${state.characters.length + 1}`,
    color: color || '#ffc247',
    assetId: assetId || null,
    notes: ''
  };
  state.characters.push(character);
  renderCharSelects();
  renderCharacters();
  renderStats();
  markProjectDirty();
  return character;
}

function renderCharacters() {
  const list = $('#charList');
  if (!list) return;
  if (!state.characters.length) {
    list.innerHTML = '<div class="rail-empty" style="padding:6px 2px">No cast yet — add your first character.</div>';
    return;
  }
  list.innerHTML = state.characters.map(c => `
    <div class="char-item" data-id="${c.id}">
      <span class="swatch" style="background:${escapeHtml(c.color)}"></span>
      <span class="nm">${escapeHtml(c.name)}</span>
      <button class="rm" data-rm="${c.id}" title="Remove">×</button>
    </div>
  `).join('');
  $$('[data-rm]', list).forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.rm;
    state.characters = state.characters.filter(c => c.id !== id);
    state.dialogue = state.dialogue.filter(l => l.speakerId !== id);
    renderCharacters();
    renderCharSelects();
    renderDialogue();
    renderStats();
    markProjectDirty();
  }));
}

function renderCharSelects() {
  const speaker = $('#lineSpeaker');
  if (speaker) {
    const cur = speaker.value;
    speaker.innerHTML = state.characters.length
      ? state.characters.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')
      : '<option value="">No characters yet</option>';
    if (state.characters.some(c => c.id === cur)) speaker.value = cur;
  }
  const portrait = $('#charPortrait');
  if (portrait) {
    const cur = portrait.value;
    portrait.innerHTML = '<option value="">None</option>' + state.assets
      .map(a => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join('');
    if (state.assets.some(a => a.id === cur)) portrait.value = cur;
  }
}

function addLine() {
  const speaker = state.characters[0];
  const line = {
    id: uid('l'),
    speakerId: speaker ? speaker.id : null,
    text: 'New line…',
    emotion: 'neutral',
    anim: 'idle'
  };
  state.dialogue.push(line);
  state.activeLineId = line.id;
  renderDialogue();
  renderStats();
  mark('dialogue');
  markProjectDirty();
  $('#lineText').focus();
  $('#lineText').select();
}

function renderDialogue() {
  const list = $('#lineList');
  if (!list) return;
  if (!state.dialogue.length) {
    list.innerHTML = '<div class="rail-empty" style="padding:8px 2px">The script is empty. Add your first line.</div>';
  } else {
    list.innerHTML = state.dialogue.map((l, i) => {
      const who = state.characters.find(c => c.id === l.speakerId);
      return `<div class="line-item${l.id === state.activeLineId ? ' on' : ''}" data-id="${l.id}">
        <span class="who" style="color:${who ? escapeHtml(who.color) : '#8a8a9e'}">${who ? escapeHtml(who.name) : '—'}</span>
        <span class="what">${escapeHtml(l.text)}</span>
        <span class="meta">${i + 1} · ${escapeHtml(l.emotion)}</span>
      </div>`;
    }).join('');
  }
  $$('.line-item', list).forEach(el => {
    el.addEventListener('click', () => {
      state.activeLineId = el.dataset.id;
      loadLineIntoEditor();
      renderDialogue();
    });
  });

  if (state.activeLineId) loadLineIntoEditor();
  renderPreviewLine();
  renderCharacters();
  renderStats();
}

function loadLineIntoEditor() {
  const line = state.dialogue.find(l => l.id === state.activeLineId);
  if (!line) return;
  renderCharSelects();
  $('#lineSpeaker').value = line.speakerId || '';
  $('#lineText').value = line.text;
  $('#lineEmotion').value = line.emotion;
  $('#lineAnim').value = line.anim;
  const speaker = state.characters.find(c => c.id === line.speakerId);
  $('#charPortrait').value = speaker && speaker.assetId ? speaker.assetId : '';
}

function renderPreviewLine() {
  const line = state.dialogue.find(l => l.id === state.activeLineId) || state.dialogue[0];
  if (!line) {
    $('#dlgName').textContent = '—';
    $('#dlgText').textContent = 'Add a line to begin your scene.';
    $('#dlgPortrait').innerHTML = '';
    return;
  }
  const who = state.characters.find(c => c.id === line.speakerId);
  $('#dlgName').textContent = who ? who.name.toUpperCase() : 'NARRATOR';
  $('#dlgName').style.color = who ? who.color : 'var(--muted)';
  $('#dlgText').dataset.emotion = line.emotion || 'neutral';
  $('#dlgText').textContent = line.text;
  const portrait = who && who.assetId ? state.assets.find(a => a.id === who.assetId) : null;
  $('#dlgPortrait').innerHTML = portrait ? `<img src="${escapeHtml(thumbOf(portrait))}" alt="" />` : '';
}

$('#btnAddChar').addEventListener('click', () => {
  const input = $('#charName');
  addCharacter((input.value || '').trim() || null, $('#charColor').value, state.activeId);
  input.value = '';
  toast('Character added.', 'ok');
});

$('#btnAddLine').addEventListener('click', addLine);

$('#btnUpdateLine').addEventListener('click', () => {
  let line = state.dialogue.find(l => l.id === state.activeLineId);
  if (!line) {
    if (!state.characters.length) return toast('Add a character first.', 'err');
    addLine();
    line = state.dialogue.find(l => l.id === state.activeLineId);
    if (!line) return;
  }
  line.speakerId = $('#lineSpeaker').value || null;
  line.text = $('#lineText').value;
  line.emotion = $('#lineEmotion').value;
  line.anim = $('#lineAnim').value;
  const who = state.characters.find(c => c.id === line.speakerId);
  if (who) who.assetId = $('#charPortrait').value || null;
  renderDialogue();
  mark('dialogue');
  markProjectDirty();
  toast('Line saved for the team.', 'ok');
});

$('#btnDeleteLine').addEventListener('click', () => {
  if (!state.activeLineId) return;
  state.dialogue = state.dialogue.filter(l => l.id !== state.activeLineId);
  state.activeLineId = state.dialogue.length ? state.dialogue[0].id : null;
  renderDialogue();
  markProjectDirty();
  toast('Line deleted.');
});

$('#dlgPlay').addEventListener('click', () => {
  if (!state.dialogue.length) return;
  const i = state.dialogue.findIndex(l => l.id === state.activeLineId);
  const next = state.dialogue[(i + 1) % state.dialogue.length];
  state.activeLineId = next.id;
  renderDialogue();
});

function dialogueExport() {
  return {
    tool: 'Buzz 2 Character & Dialogue Builder',
    version: '1.1',
    exported: new Date().toISOString(),
    characters: state.characters.map(c => ({
      id: c.id,
      name: c.name,
      color: c.color,
      portrait: c.assetId ? (state.assets.find(a => a.id === c.assetId) || {}).name || null : null
    })),
    lines: state.dialogue.map((l, i) => {
      const who = state.characters.find(c => c.id === l.speakerId);
      return {
        index: i + 1,
        speakerId: l.speakerId,
        speaker: who ? who.name : 'Narrator',
        text: l.text,
        emotion: l.emotion,
        animation: l.anim
      };
    })
  };
}

$('#btnExportDlgJSON').addEventListener('click', () => {
  if (!state.dialogue.length) return toast('Write a line first.', 'err');
  SAVE.download(
    new Blob([JSON.stringify(dialogueExport(), null, 2)], { type: 'application/json' }),
    'dialogue.json'
  );
  toast('dialogue.json exported.', 'ok');
});

$('#btnExportDlgCSV').addEventListener('click', () => {
  if (!state.dialogue.length) return toast('Write a line first.', 'err');
  SAVE.download(new Blob([csvOfDialogue()], { type: 'text/csv' }), 'dialogue.csv');
  toast('dialogue.csv exported.', 'ok');
});

$('#btnCopyDlgPrompt').addEventListener('click', () => {
  copyText(PROMPT.buildHandoff(snapshotState(), 'claude'), 'Script brief copied — paste it into Claude or ChatGPT.');
});

/* -------------------------------------------------------------- font kit -- */

/* The preview shows the atlas itself (that is what gets exported) above a
   rendered sample, both drawn on the panel's own dark background. */
function fontPreview(result, filled) {
  const pad = 18;
  const gap = 26;
  const labelH = 14;
  const maxAtlasW = 900;
  const scale = Math.min(1, maxAtlasW / result.width);
  const atlasW = Math.max(1, Math.round(result.width * scale));
  const atlasH = Math.max(1, Math.round(result.height * scale));
  const sample = FONT.renderSample(result.canvas, result.fnt, 'Buzz 2 - Character Studio\nHandgloves 0123456789', 1.1);
  const width = Math.max(atlasW, sample.width) + pad * 2;
  const height = pad + labelH + atlasH + gap + labelH + sample.height + pad;
  const out = IMG.makeCanvas(width, height);
  const c = IMG.ctx2d(out);
  // Textured glyphs are usually mid or dark, so they get a light plate to sit
  // on; plain white glyphs keep the dark plate they were designed for.
  c.fillStyle = filled ? '#e8e8ef' : '#0f0f16';
  c.fillRect(0, 0, width, height);
  c.fillStyle = filled ? '#5a5a68' : '#8a8a9e';
  c.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  c.textBaseline = 'top';
  c.fillText(`ATLAS  ${result.width} x ${result.height}`, pad, pad);
  c.imageSmoothingEnabled = false;
  c.drawImage(result.canvas, pad, pad + labelH, atlasW, atlasH);
  const sampleTop = pad + labelH + atlasH + gap;
  c.fillText('SAMPLE', pad, sampleTop);
  c.drawImage(sample, pad, sampleTop + labelH);
  return out;
}

function buildFont() {
  const fillAsset = $('#fontUseArt').checked ? activeAsset() : null;
  const fillWith = fillAsset ? drawable(fillAsset) : null;
  const result = FONT.buildBMFont({
    charset: $('#fontChars').value,
    family: $('#fontFamily').value || 'Inter, sans-serif',
    size: Number($('#fontSize').value) || 42,
    bold: $('#fontBold').checked,
    italic: $('#fontItalic').checked,
    padding: Number($('#fontPadding').value) || 0,
    atlasWidth: Number($('#fontAtlasW').value) || 1024,
    fillWith,
    fillOpacity: Number($('#fontFillOpacity').value) / 100
  });
  state.font = result;

  paintCanvasTo($('#fontPreview'), fontPreview(result, !!fillWith));

  $('#fontStatus').textContent =
    `${result.glyphCount} glyphs · atlas ${result.width}×${result.height} · line height ${result.lineHeight}px`;
  toast('Font atlas built.', 'ok');
}

$('#btnBuildFont').addEventListener('click', buildFont);
$('#fontFillOpacity').addEventListener('input', (e) => {
  $('#fontFillVal').textContent = `${e.target.value}%`;
});

$('#btnFontPNG').addEventListener('click', async () => {
  if (!state.font) return toast('Build the atlas first.', 'err');
  const blob = await IMG.toBlob(state.font.canvas, 'image/png');
  SAVE.download(blob, 'buzz2-font.png');
  toast('Atlas PNG exported.', 'ok');
});

$('#btnFontFNT').addEventListener('click', () => {
  if (!state.font) return toast('Build the atlas first.', 'err');
  SAVE.download(
    new Blob([JSON.stringify(state.font.fnt, null, 2)], { type: 'application/json' }),
    'buzz2-font.fnt'
  );
  toast('BMFont JSON exported.', 'ok');
});

/* ---------------------------------------------------------- AI & plugins -- */

function buildPrompt() {
  const text = PROMPT.buildPrompt($('#promptPreset').value, {
    subject: $('#pSubject').value,
    style: $('#pStyle').value,
    palette: $('#pPalette').value,
    light: $('#pLight').value,
    camera: $('#pCamera').value,
    extra: $('#pExtra').value
  });
  const full = `${text}\n\n---\n${PROMPT.negativePrompt()}`;
  const out = $('#promptOut');
  out.textContent = full;
  out.dataset.built = '1';
  return full;
}

$('#btnGenPrompt').addEventListener('click', () => { buildPrompt(); });

$('#btnCopyPrompt').addEventListener('click', () => {
  const out = $('#promptOut').dataset.built ? $('#promptOut').textContent : buildPrompt();
  copyText(out, 'Prompt copied.');
});

$('#btnPromptTxt').addEventListener('click', () => {
  const out = buildPrompt();
  SAVE.download(new Blob([out], { type: 'text/plain' }), 'buzz2-prompt.txt');
  toast('Prompt downloaded.', 'ok');
});

$('#btnHandoff').addEventListener('click', () => {
  copyText(PROMPT.buildHandoff(snapshotState(), 'claude'), 'Project handoff copied.');
});
$('#btnCopyClaude').addEventListener('click', () => {
  copyText(PROMPT.buildHandoff(snapshotState(), 'claude'), 'Claude handoff copied.');
});
$('#btnCopyGPT').addEventListener('click', () => {
  copyText(PROMPT.buildHandoff(snapshotState(), 'gpt'), 'ChatGPT brief copied.');
});
$('#btnUEDocs').addEventListener('click', () => {
  copyText(PROMPT.buildUnrealNotes(), 'Import notes copied.');
});
$('#btnDropbox').addEventListener('click', async () => {
  try {
    await SAVE.pickFolder();
    updateFolderLabel();
    toast('Project folder linked — exports write straight into it.', 'ok');
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    toast(err.message || 'Could not open the folder picker.', 'err');
  }
});

async function copyText(text, okMessage) {
  try {
    await navigator.clipboard.writeText(text);
    toast(okMessage || 'Copied.', 'ok');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast(okMessage || 'Copied.', 'ok');
    } catch {
      toast('Copying is blocked — select the text and copy manually.', 'err');
    }
    ta.remove();
  }
}

function snapshotState() {
  return {
    assets: state.assets.map(a => ({ name: a.name, w: a.w, h: a.h, ready: a.ready })),
    characters: state.characters,
    dialogue: state.dialogue,
    animations: state.animations.map(a => ({ name: a.name, frames: a.frames.length, fps: a.fps }))
  };
}

function renderChecklist() {
  $$('#checklist li').forEach(li => {
    li.classList.toggle('done', !!state.checklist[li.dataset.k]);
  });
}

function renderStats() {
  const set = (id, value) => { const el = $(id); if (el) el.textContent = String(value); };
  set('#statAssets', state.assets.length);
  set('#statCuts', state.assets.filter(a => a.ready).length);
  set('#statAnims', state.animations.length);
  set('#statLines', state.dialogue.length);
  set('#statChars', state.characters.length);
  set('#teamAssets', state.assets.length);
  renderTeamStats();
}

function timeAgo(iso) {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff) || diff < 0) return 'just now';
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/* ------------------------------------------------------------------ team -- */

function memberRow(m, opts = {}) {
  const label = m.name || m.email || 'Member';
  const initial = label.trim().charAt(0).toUpperCase() || '?';
  const avatar = m.picture
    ? `<img src="${escapeHtml(m.picture)}" alt="" />`
    : `<span class="avatar">${escapeHtml(initial)}</span>`;
  const roleClass = m.role === 'owner' ? 'role' : 'role member';
  const actions = opts.actions || '';
  return `<div class="member">
    ${avatar}
    <span class="nm">${escapeHtml(label)}<small>${escapeHtml(m.email || '')}</small></span>
    <span class="${roleClass}">${m.role === 'owner' ? 'Owner' : 'Member'}</span>
    ${actions}
  </div>`;
}

function renderTeam() {
  const me = state.session;
  if (!me) return;

  const invite = $('#inviteLink');
  if (invite && !invite.value) invite.value = location.origin + '/';

  const user = me.user || {};
  const you = state.members.active.find(m => m.sub === user.sub);
  const accountBox = $('#accountBox');
  if (accountBox) {
    const label = user.name || user.email || 'Signed in';
    const initial = label.trim().charAt(0).toUpperCase() || '?';
    accountBox.innerHTML = `
      ${user.picture ? `<img src="${escapeHtml(user.picture)}" alt="" />` : `<span class="avatar">${escapeHtml(initial)}</span>`}
      <span class="meta">
        <b>${escapeHtml(label)}</b>
        <span>${escapeHtml(user.email || '')}</span>
      </span>`;
  }

  const list = $('#memberList');
  if (list) {
    if (!state.members.active.length) {
      list.innerHTML = '<div class="rail-empty" style="padding:6px 2px">No one yet.</div>';
    } else {
      list.innerHTML = state.members.active.map(m => {
        const isOwnerViewer = you && you.role === 'owner';
        const canRemove = isOwnerViewer && m.sub !== user.sub && m.role !== 'owner';
        const actions = canRemove
          ? `<span class="actions"><button class="btn xs danger" data-remove="${escapeHtml(m.sub)}">Remove</button></span>`
          : '';
        return memberRow(m, { actions });
      }).join('');
      $$('[data-remove]', list).forEach(btn => {
        btn.addEventListener('click', async () => {
          const sub = btn.dataset.remove;
          if (!window.confirm('Remove this person from the workspace?')) return;
          try {
            const res = await WS.removeMember(sub);
            state.members = { active: res.active, pending: res.pending };
            renderTeam();
            toast('Removed from the workspace.', 'ok');
          } catch (err) {
            toast(err.message, 'err');
          }
        });
      });
    }
  }

  const count = $('#teamCount');
  if (count) count.textContent = `${state.members.active.length} in workspace`;

  const pendingPanel = $('#pendingPanel');
  const pendingList = $('#pendingList');
  const pending = state.members.pending || [];
  const isOwner = you && you.role === 'owner';
  if (pendingPanel && pendingList) {
    pendingPanel.hidden = !(isOwner && pending.length);
    if (isOwner && pending.length) {
      pendingList.innerHTML = pending.map(m => memberRow(m, {
        actions: `<span class="actions">
          <button class="btn xs primary" data-approve="${escapeHtml(m.sub)}">Approve</button>
          <button class="btn xs danger" data-deny="${escapeHtml(m.sub)}">Deny</button>
        </span>`
      })).join('');
      $$('[data-approve]', pendingList).forEach(btn => {
        btn.addEventListener('click', () => decideMember(btn.dataset.approve, true));
      });
      $$('[data-deny]', pendingList).forEach(btn => {
        btn.addEventListener('click', () => decideMember(btn.dataset.deny, false));
      });
    }
  }

  renderTeamStats();
}

/* The Team tab shows a cached member list, so a new request would otherwise
   stay invisible until a page reload. Ask the server each time it opens. */
async function refreshMembers() {
  if (!state.session || state.session.local) return;
  try {
    const data = await WS.members();
    if (data && Array.isArray(data.active)) {
      state.members = { active: data.active, pending: data.pending || [] };
      renderTeam();
    }
  } catch {
    /* keep the list we already have; the tab still works offline-ish */
  }
}

$('#btnCopyInvite').addEventListener('click', () => {
  copyText(location.origin + '/', 'Invite link copied — send it to your team.');
});

async function decideMember(sub, approve) {
  try {
    const res = approve ? await WS.approve(sub) : await WS.removeMember(sub);
    state.members = { active: res.active, pending: res.pending };
    renderTeam();
    toast(approve ? 'Approved — they can see the workspace now.' : 'Request denied.', 'ok');
  } catch (err) {
    toast(err.message, 'err');
  }
}

function renderTeamStats() {
  const rev = $('#teamRevision');
  if (rev) rev.textContent = String(state.projectRevision);
  const saved = $('#teamSaved');
  if (saved) {
    if (!state.projectUpdatedAt) saved.textContent = '—';
    else {
      const who = state.members.active.find(m => m.sub === state.projectUpdatedBy);
      saved.textContent = `${timeAgo(state.projectUpdatedAt)}${who ? ' · ' + (who.name || who.email || 'teammate') : ''}`;
    }
  }
}

/* ------------------------------------------------------------ project I/O -- */

function updateFolderLabel() {
  const handle = SAVE.currentFolder();
  const el = $('#folderStatus');
  if (!el) return;
  if (handle) {
    el.textContent = handle.name;
    el.classList.add('linked');
  } else {
    el.textContent = SAVE.supportsFolders() ? 'No folder linked' : 'Folder saving needs Chrome or Edge';
    el.classList.remove('linked');
  }
}

$('#btnPickFolder').addEventListener('click', async () => {
  try {
    await SAVE.pickFolder();
    updateFolderLabel();
    toast('Export folder linked.', 'ok');
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    toast(err.message || 'Could not open the folder picker.', 'err');
  }
});

function csvOfDialogue() {
  const data = dialogueExport();
  const esc = v => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['Index', 'Speaker', 'Text', 'Emotion', 'Animation'].join(',')];
  data.lines.forEach(l => {
    rows.push([l.index, esc(l.speaker), esc(l.text), esc(l.emotion), esc(l.animation)].join(','));
  });
  return rows.join('\n');
}

async function projectFiles() {
  const files = [];
  for (const a of state.assets) {
    try {
      await ensureCanvas(a);
    } catch {
      continue;
    }
    const blob = await IMG.toBlob(viewOf(a), 'image/png');
    files.push({ path: `characters/${SAVE.slug(a.name, 'asset')}.png`, blob });
  }
  for (const anim of state.animations) {
    const saved = state.activeAnimId;
    let built = null;
    state.activeAnimId = anim.id;
    try {
      built = await buildSheet(4);
    } finally {
      state.activeAnimId = saved;
    }
    if (!built) continue;
    const base = SAVE.slug(anim.name, 'anim');
    files.push({ path: `sprites/${base}-sheet.png`, blob: await IMG.toBlob(built.sheet, 'image/png') });
    files.push({
      path: `sprites/${base}-sheet.json`,
      blob: new Blob([JSON.stringify({
        image: `${base}-sheet.png`,
        animation: { name: anim.name, fps: anim.fps, loop: anim.loop, frameCount: built.cells.length },
        sheet: { columns: built.columns, rows: built.rows, cellWidth: built.cw, cellHeight: built.ch },
        frames: built.cells,
        pivot: { x: 0.5, y: 1 }
      }, null, 2)], { type: 'application/json' })
    });
  }
  if (state.font) {
    files.push({ path: 'fonts/buzz2-font.png', blob: await IMG.toBlob(state.font.canvas, 'image/png') });
    files.push({
      path: 'fonts/buzz2-font.fnt',
      blob: new Blob([JSON.stringify(state.font.fnt, null, 2)], { type: 'application/json' })
    });
  }
  if (state.dialogue.length) {
    files.push({
      path: 'data/dialogue.json',
      blob: new Blob([JSON.stringify(dialogueExport(), null, 2)], { type: 'application/json' })
    });
    files.push({ path: 'data/dialogue.csv', blob: new Blob([csvOfDialogue()], { type: 'text/csv' }) });
  }
  files.push({
    path: 'manifest.json',
    blob: new Blob([JSON.stringify({
      tool: 'Buzz 2 Character & Dialogue Builder',
      version: '1.1',
      exported: new Date().toISOString(),
      assets: state.assets.map(a => ({
        name: a.name,
        file: `characters/${SAVE.slug(a.name, 'asset')}.png`,
        width: a.w,
        height: a.h,
        cutout: a.ready
      })),
      animations: state.animations.map(a => ({ name: a.name, frames: a.frames.length, fps: a.fps, loop: a.loop })),
      characters: state.characters.map(c => ({ name: c.name, color: c.color })),
      dialogueLines: state.dialogue.length,
      font: state.font ? { glyphs: state.font.glyphCount, atlas: 'fonts/buzz2-font.png' } : null
    }, null, 2)], { type: 'application/json' })
  });
  return files;
}

$('#btnSaveAll').addEventListener('click', async () => {
  const btn = $('#btnSaveAll');
  try {
    if (!SAVE.currentFolder()) await SAVE.pickFolder();
    if (!await SAVE.ensurePermission()) return toast('Folder permission was declined.', 'err');
    btn.disabled = true;
    btn.textContent = 'Exporting…';
    const files = await projectFiles();
    for (const f of files) await SAVE.writeToFolder(f.path, f.blob);
    mark('saved');
    toast(`Exported ${files.length} files to your folder.`, 'ok');
  } catch (err) {
    if (err && err.name === 'AbortError') { /* cancelled */ }
    else toast(err.message || 'Export failed.', 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Export to folder';
    updateFolderLabel();
  }
});

$('#btnZipAll').addEventListener('click', async () => {
  const btn = $('#btnZipAll');
  btn.disabled = true;
  try {
    const files = await projectFiles();
    const entries = [];
    for (const f of files) entries.push({ name: f.path, data: await blobToBytes(f.blob) });
    SAVE.download(makeZip(entries), 'buzz2-project.zip');
    mark('saved');
    toast(`Project zipped — ${files.length} files.`, 'ok');
  } catch (err) {
    toast('Could not build the zip: ' + (err && err.message ? err.message : 'unknown error'), 'err');
  } finally {
    btn.disabled = false;
  }
});

/* ------------------------------------------------------------------ boot -- */

$('#btnSaveAll').textContent = 'Export to folder';

function bindStatic() {
  updateStageLabels();
  updateFolderLabel();
  renderChecklist();
  renderStats();
  updatePlayBtn();
  renderFrameStrip();

  const resizeObserver = new ResizeObserver(() => {
    if (state.currentView === 'stage') drawStage();
  });
  const wrap = $('#stage25Wrap');
  if (wrap) resizeObserver.observe(wrap);
}

async function loadWorkspaceData() {
  const [assetData, project] = await Promise.all([store.assets(), store.project()]);
  state.assets = (assetData.assets || []).map(row => hydrateAsset(row));

  state.projectRevision = project.revision || 0;
  state.projectUpdatedAt = project.updatedAt || null;
  state.projectUpdatedBy = project.updatedBy || null;
  adoptProject(project.data || {});
  lastSavedPayload = JSON.stringify(projectPayload());

  if (state.assets.length) {
    state.activeId = state.assets[0].id;
    renderLibrary();
    selectAsset(state.activeId);
  } else {
    renderLibrary();
  }
  renderCharSelects();
  renderStats();
}

function libWord() {
  return store && store.mode === 'local' ? 'library' : 'shared library';
}

/** The PC build has no server, so "shared" would be a lie there. */
function savedLabel(serverText) {
  return store && store.mode === 'local' ? 'Saved on this PC' : serverText;
}

/* The PC build ships a starter library (walk + idle frames) inside starter.js.
   It is opened once, on a first run with an empty library, and never again —
   deleting the frames on purpose must not bring them back. */
async function maybeSeedStarter() {
  const bundle = window.__BUZZ2_STARTER;
  if (!bundle || !Array.isArray(bundle.assets) || !bundle.assets.length) return false;
  if (!store || store.mode !== 'local') return false;
  if (SAVE.loadLocal('starterSeeded', false)) return false;
  try {
    const existing = await store.assets();
    if ((existing.assets || []).length) {
      SAVE.saveLocal('starterSeeded', true);
      return false;
    }
    await store.restore(bundle);
    SAVE.saveLocal('starterSeeded', true);
    setTimeout(() => toast(`Starter library loaded — ${bundle.assets.length} frames, three animations.`, 'ok'), 700);
    return true;
  } catch {
    return false;
  }
}

/** Turns STARTER/ACTION_ANIMATIONS specs into animations over the new assets. */
function seedAnimations(specs, added) {
  const byName = new Map(added.map(a => [a.name, a]));
  const seeded = [];
  for (const spec of specs) {
    const frames = spec.frames
      .map(name => byName.get(name))
      .filter(Boolean)
      .map(a => ({ assetId: a.id }));
    if (!frames.length) continue;
    /* The PC edition already ships its own walk and idle, so the boards' pair
       gets a suffix there instead of two animations with the same name. */
    const taken = state.animations.concat(seeded).some(an => an.name === spec.name);
    seeded.push({
      id: uid('an'),
      name: taken ? `${spec.name} (starter)` : spec.name,
      fps: spec.fps,
      loop: spec.loop,
      frames
    });
  }
  return seeded;
}

/* A brand-new project opens with the character board: turnaround views, a
   six-pose walk, four idle stands and four faces, cut from the board image
   that ships with the studio. Only on an empty library, and only once —
   deleting the boards on purpose must not bring them back. */
async function maybeSeedBoards(afterStarter = false) {
  if (!store) return false;
  if (SAVE.loadLocal('starterBoardsSeeded', false)) return false;
  if (state.assets.length && !afterStarter) return false;
  if (state.assets.some(a => a.name === STARTER.STARTER_BOARD_NAME)) {
    SAVE.saveLocal('starterBoardsSeeded', true);
    return false;
  }
  try {
    const img = await loadImageUrl(STARTER.STARTER_BOARD_URL);
    const cut = await STARTER.cutStarterBoard(img);
    if (!cut.files.length) return false;
    const res = await store.upload(cut.files, cut.meta);
    const added = (res.assets || []).map(row => hydrateAsset(row));
    if (!added.length) return false;
    state.assets = added.concat(state.assets);

    const seeded = seedAnimations(STARTER.STARTER_ANIMATIONS, added);
    state.animations = seeded.concat(state.animations);
    if (seeded[0]) state.activeAnimId = seeded[0].id;
    state.activeId = added[0].id;

    renderLibrary();
    renderAnimList();
    renderCharSelects();
    renderStats();
    selectAsset(state.activeId);
    markProjectDirty();
    SAVE.saveLocal('starterBoardsSeeded', true);
    setTimeout(() => toast('Starter boards loaded — turnaround views, a walk, an idle and the faces.', 'ok'), 700);
    return true;
  } catch (err) {
    /* no board shipped, or the store refused it: an empty project still works */
    console.warn('Starter boards could not be loaded:', err);
    return false;
  }
}

/* The actions board is a newer sheet — a long walk, a run, a jump, a crouch and
   the fighting poses. Unlike the first board it is offered to every project
   once, including one that already has the first board, because it is new
   material rather than a restore; the flag keeps a deliberate deletion from
   coming back. */
async function maybeSeedActionBoard() {
  if (!store) return false;
  if (SAVE.loadLocal('actionBoardSeeded', false)) return false;
  if (state.assets.some(a => a.name === STARTER.ACTION_BOARD_NAME)) {
    SAVE.saveLocal('actionBoardSeeded', true);
    return false;
  }
  try {
    const img = await loadImageUrl(STARTER.ACTION_BOARD_URL);
    const cut = await STARTER.cutActionBoard(img);
    if (!cut.files.length) return false;
    const res = await store.upload(cut.files, cut.meta);
    const added = (res.assets || []).map(row => hydrateAsset(row));
    if (!added.length) return false;
    state.assets = added.concat(state.assets);

    const seeded = seedAnimations(STARTER.ACTION_ANIMATIONS, added);
    state.animations = seeded.concat(state.animations);

    renderLibrary();
    renderAnimList();
    renderCharSelects();
    renderStats();
    markProjectDirty();
    SAVE.saveLocal('actionBoardSeeded', true);
    SAVE.saveLocal('actionBoardCut', ACTION_BOARD_CUT);
    setTimeout(() => toast('Actions added — a long walk, a run, a jump, a crouch and the fight poses.', 'ok'), 700);
    return true;
  } catch (err) {
    console.warn('The actions board could not be loaded:', err);
    return false;
  }
}

/* The first cut of the actions board kept a sliver of the neighbouring pose at
   the edge of a few cells. The cut was fixed, so projects that opened the older
   version get their frames re-cut once: the images are replaced in place, on the
   same assets, so ids, names, animations and anything pointing at them stay as
   they are and nothing is duplicated. A frame the user deleted stays deleted. */
const ACTION_BOARD_CUT = 2;

async function maybeRefreshActionBoard() {
  const version = Number(SAVE.loadLocal('actionBoardCut', 0)) || 0;
  if (version >= ACTION_BOARD_CUT) return false;
  if (!store || !state.assets.some(a => a.name === STARTER.ACTION_BOARD_NAME)) {
    SAVE.saveLocal('actionBoardCut', ACTION_BOARD_CUT);
    return false;
  }
  try {
    const img = await loadImageUrl(STARTER.ACTION_BOARD_URL);
    const cut = await STARTER.cutActionBoard(img);
    const framed = state.assets.filter(a => a.kind === 'frame');
    let replaced = 0;
    for (let i = 0; i < cut.files.length; i++) {
      const meta = cut.meta[i];
      if (meta.kind === 'board') continue;
      /* Only the seeded panel of that name: same size, same kind, not being
         edited right now. A user's own asset is never touched. */
      const a = framed.find(x => x.name === meta.name && x.w === meta.width && x.h === meta.height && !x.saving);
      if (!a) continue;
      const res = await store.updateImage(a.id, cut.files[i], meta.width, meta.height);
      const row = res.asset || {};
      a.updatedAt = row.updatedAt || new Date().toISOString();
      a.url = store.assetUrl(a.id, a.updatedAt);
      a.hasOriginal = !!row.hasOriginal;
      a.image = null;
      a._imgPromise = null;
      a.base = null;
      a.orig = null;
      a.ready = true;
      invalidate(a);
      if (a.id === state.activeId) a.thumb = null;
      replaced++;
    }
    SAVE.saveLocal('actionBoardCut', ACTION_BOARD_CUT);
    if (!replaced) return false;

    renderLibrary();
    renderAnimList();
    renderCharSelects();
    renderStats();
    renderFrameStrip();
    if (state.currentView === 'stage') drawStage();
    setTimeout(() => toast(`Actions re-cut — ${replaced} frames cleaned up.`, 'ok'), 700);
    return true;
  } catch (err) {
    console.warn('The actions board could not be re-cut:', err);
    return false;
  }
}

function applyLocalModeUI() {
  const teamTab = document.querySelector('[data-view="team"]');
  if (teamTab) teamTab.hidden = true;
  const panel = $('#localPanel');
  if (panel) panel.hidden = false;
  const note = document.querySelector('#localPanel .local-note');
  if (note) {
    note.textContent = store.persistent
      ? 'Local mode — saved in this browser. Nothing is uploaded anywhere.'
      : 'Local mode — nothing leaves this PC. Use “Save project file” to keep your work.';
  }
  const chip = $('#whoChip');
  if (chip) {
    chip.hidden = false;
    chip.innerHTML = '<span class="nm">Local mode</span>';
  }
  setSync('On this PC', '');
}

(async function boot() {
  bindStatic();
  setGate('loading');

  let me = null;
  let localMode = false;
  try {
    me = await WS.me();
  } catch (err) {
    // No server behind this copy: opened straight from a folder, or served as
    // plain static files. Run fully locally instead of dead-ending on sign-in.
    if (!err || !err.status || err.status === 404) {
      localMode = true;
    } else {
      setGate('error', err);
      return;
    }
  }

  if (localMode) {
    store = createLocalStore();
    state.session = { local: true };
    try {
      await store.init();
    } catch {
      /* no image store available — session only */
    }
    const pcSeeded = await maybeSeedStarter();
    applyLocalModeUI();
    hideGate();
    try {
      await loadWorkspaceData();
    } catch (err) {
      setGate('error', err);
      return;
    }
    await maybeSeedBoards(pcSeeded);
    await maybeSeedActionBoard();
    await maybeRefreshActionBoard();
    if (!state.assets.length) $('#cutoutEmpty').classList.remove('hide');
    setView('cutout');
    return;
  }

  if (!me) {
    setGate('signedout');
    return;
  }
  applySession(me);
  if (me.member.status !== 'active') {
    setGate('pending', me);
    return;
  }
  hideGate();
  try {
    await loadWorkspaceData();
  } catch (err) {
    setGate('error', err);
    return;
  }
  renderTeam();
  await maybeSeedBoards();
  await maybeSeedActionBoard();
  await maybeRefreshActionBoard();
  if (!state.assets.length) $('#cutoutEmpty').classList.remove('hide');
  setView('cutout');
})();

/* Local mode: one file you can carry between machines. */
(function bindProjectFileIO() {
  const saveBtn = $('#btnSaveProjectFile');
  const openBtn = $('#btnOpenProjectFile');
  const input = $('#projectFileInput');
  if (!saveBtn || !openBtn || !input) return;

  saveBtn.addEventListener('click', async () => {
    if (store.mode !== 'local') return;
    saveBtn.disabled = true;
    try {
      const snapshot = await store.snapshot();
      snapshot.project = { ...snapshot.project, data: projectPayload() };
      const base = SAVE.slug((state.assets[0] && state.assets[0].name) || 'buzz2-project', 'buzz2-project');
      SAVE.download(new Blob([JSON.stringify(snapshot)], { type: 'application/json' }), `${base}.buzz2`);
      toast('Project file saved. Keep it anywhere — open it here to pick up where you left off.', 'ok');
    } catch (err) {
      toast('Could not save the project file: ' + (err && err.message ? err.message : 'unknown error'), 'err');
    } finally {
      saveBtn.disabled = false;
    }
  });

  openBtn.addEventListener('click', () => input.click());

  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || parsed.kind !== 'buzz2-project-file') throw new Error('that is not a Buzz 2 project file');
      await store.restore(parsed);
      await loadWorkspaceData();
      if (!state.assets.length) $('#cutoutEmpty').classList.remove('hide');
      const n = state.assets.length;
      toast(`Opened the project — ${n} asset${n === 1 ? '' : 's'}.`, 'ok');
    } catch (err) {
      toast('Could not open that file: ' + (err && err.message ? err.message : 'unknown error'), 'err');
    }
  });
})();

document.addEventListener('keydown', (e) => {
  const tag = document.activeElement && document.activeElement.tagName;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    const a = activeAsset();
    if (a && a.history.length) {
      e.preventDefault();
      $('#btnUndo').click();
    }
  }
  if (e.key === '[' || e.key === ']') {
    const slider = $('#brushSize');
    const v = Number(slider.value) + (e.key === ']' ? 8 : -8);
    slider.value = String(Math.max(4, Math.min(300, v)));
    slider.dispatchEvent(new Event('input'));
  }
  if (e.key === ' ') {
    if (state.currentView === 'sprites') { e.preventDefault(); $('#btnPlay').click(); }
  }
});
