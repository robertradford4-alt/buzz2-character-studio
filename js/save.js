/* Saving to a real folder on disk (File System Access API) plus downloads.
   The chosen folder handle is remembered between visits in IndexedDB. */

const DB_NAME = 'buzz2-studio';
const STORE = 'kv';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGet(key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dirHandle = null;

export function supportsFolders() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export async function pickFolder() {
  if (!supportsFolders()) {
    throw new Error('This browser cannot write to folders. Use Chrome or Edge for folder saving — downloads still work everywhere.');
  }
  dirHandle = await window.showDirectoryPicker({ id: 'buzz2-project', mode: 'readwrite', startIn: 'documents' });
  try { await idbSet('projectDir', dirHandle); } catch { /* remembering is best effort */ }
  return dirHandle;
}

export async function restoreFolder() {
  if (!supportsFolders()) return null;
  try {
    const h = await idbGet('projectDir');
    if (!h) return null;
    dirHandle = h;
    return h;
  } catch {
    return null;
  }
}

export function currentFolder() {
  return dirHandle;
}

/** Re-ask for permission (browsers drop it between sessions). */
export async function ensurePermission() {
  if (!dirHandle) return false;
  try {
    const state = await dirHandle.queryPermission({ mode: 'readwrite' });
    if (state === 'granted') return true;
    const res = await dirHandle.requestPermission({ mode: 'readwrite' });
    return res === 'granted';
  } catch {
    return false;
  }
}

/** Write "characters/hero.png" style paths into the linked folder. */
export async function writeToFolder(path, data) {
  if (!dirHandle) throw new Error('No project folder linked yet.');
  const parts = path.split('/').filter(Boolean);
  const filename = parts.pop();
  let dir = dirHandle;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
  const fileHandle = await dir.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(data);
  await writable.close();
  return path;
}

export function download(data, filename) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function slug(text, fallback = 'asset') {
  const s = String(text || '')
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || fallback;
}

/* ---- tiny text-state persistence so writing isn't lost on reload ---- */

export function saveLocal(key, value) {
  try { localStorage.setItem('buzz2:' + key, JSON.stringify(value)); } catch { /* quota */ }
}

export function loadLocal(key, fallback) {
  try {
    const raw = localStorage.getItem('buzz2:' + key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
