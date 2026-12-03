/* Local, serverless store for the PC build.
   Images are kept in IndexedDB so the library survives a reload (when the
   browser allows it), the script lives in localStorage, and the whole project
   can be written to a single .buzz2 file you keep anywhere. */

const PROJECT_KEY = 'buzz2-local-project';
const DB_NAME = 'buzz2-local';
const DB_STORE = 'assets';

let counter = 0;
function newId() {
  counter += 1;
  return `local_${Date.now().toString(36)}${counter}${Math.random().toString(36).slice(2, 7)}`;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read that image.'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl) {
  const [head, body] = String(dataUrl).split(',');
  const mime = (head.match(/data:([^;]+)/) || [])[1] || 'image/png';
  const binary = atob(body || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined' || !indexedDB) {
      reject(new Error('no indexeddb'));
      return;
    }
    let request;
    try {
      request = indexedDB.open(DB_NAME, 1);
    } catch (err) {
      reject(err);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('indexeddb unavailable'));
    request.onblocked = () => reject(new Error('indexeddb blocked'));
  });
}

function writeRow(db, row) {
  if (!db) return;
  try {
    db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).put(row);
  } catch {
    /* quota or closed db — the session still works */
  }
}

function dropRow(db, id) {
  if (!db) return;
  try {
    db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).delete(id);
  } catch {
    /* ignore */
  }
}

function clearRows(db) {
  if (!db) return;
  try {
    db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).clear();
  } catch {
    /* ignore */
  }
}

export function createLocalStore() {
  const records = new Map();
  let db = null;
  let persistent = false;
  let revision = 0;
  let data = {};
  let updatedAt = null;

  try {
    const raw = localStorage.getItem(PROJECT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      revision = Number(parsed.revision) || 0;
      data = parsed.data || {};
      updatedAt = parsed.updatedAt || null;
    }
  } catch {
    /* storage disabled — the session still works, it just won't persist */
  }

  function persistProject() {
    try {
      localStorage.setItem(PROJECT_KEY, JSON.stringify({ revision, data, updatedAt }));
    } catch {
      /* quota or private mode — ignore */
    }
  }

  function metaOf(rec) {
    return {
      id: rec.meta.id,
      name: rec.meta.name,
      mime: rec.meta.mime,
      width: rec.meta.width,
      height: rec.meta.height,
      bytes: rec.blob ? rec.blob.size : 0,
      cutout: !!rec.meta.cutout,
      kind: rec.meta.kind || 'character',
      createdBy: 'local',
      createdAt: rec.meta.createdAt,
      updatedAt: rec.meta.updatedAt,
      hasOriginal: !!rec.originBlob
    };
  }

  function release(rec) {
    if (rec.url) URL.revokeObjectURL(rec.url);
    if (rec.originUrl) URL.revokeObjectURL(rec.originUrl);
  }

  function storeRow(rec) {
    writeRow(db, { id: rec.meta.id, meta: rec.meta, current: rec.blob, origin: rec.originBlob || null });
  }

  return {
    mode: 'local',
    get persistent() {
      return persistent;
    },

    /** Opens the image store and pulls back anything saved last time. */
    async init() {
      try {
        db = await openDb();
        persistent = true;
      } catch {
        db = null;
        persistent = false;
        return { persistent: false, restored: 0 };
      }
      const rows = await new Promise((resolve) => {
        try {
          const request = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => resolve([]);
        } catch {
          resolve([]);
        }
      });
      for (const row of rows) {
        if (!row || !row.current) continue;
        const rec = {
          meta: row.meta || {},
          blob: row.current,
          originBlob: row.origin || null,
          url: URL.createObjectURL(row.current),
          originUrl: null
        };
        rec.originUrl = rec.originBlob ? URL.createObjectURL(rec.originBlob) : null;
        records.set(rec.meta.id, rec);
      }
      return { persistent: true, restored: records.size };
    },

    async assets() {
      return { assets: Array.from(records.values()).map(metaOf) };
    },

    async upload(files, meta) {
      const created = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const info = (meta && meta[i]) || {};
        const id = newId();
        const now = new Date().toISOString();
        const rec = {
          meta: {
            id,
            name: String(info.name || file.name || 'image').replace(/\.[a-z0-9]+$/i, ''),
            mime: file.type || 'image/png',
            width: info.width || 0,
            height: info.height || 0,
            cutout: !!info.cutout,
            kind: info.kind || 'character',
            createdAt: now,
            updatedAt: now
          },
          blob: file,
          originBlob: null,
          url: URL.createObjectURL(file),
          originUrl: null
        };
        records.set(id, rec);
        storeRow(rec);
        created.push(metaOf(rec));
      }
      return { assets: created, skipped: 0 };
    },

    async updateImage(id, blob, width, height) {
      const rec = records.get(id);
      if (!rec) throw new Error('That asset is no longer open.');
      if (!rec.originBlob) {
        rec.originBlob = rec.blob;
        rec.originUrl = URL.createObjectURL(rec.originBlob);
      }
      if (rec.url) URL.revokeObjectURL(rec.url);
      rec.blob = blob;
      rec.url = URL.createObjectURL(blob);
      rec.meta.cutout = true;
      if (width) rec.meta.width = width;
      if (height) rec.meta.height = height;
      rec.meta.updatedAt = new Date().toISOString();
      storeRow(rec);
      return { asset: metaOf(rec) };
    },

    async remove(id) {
      const rec = records.get(id);
      if (rec) {
        release(rec);
        records.delete(id);
      }
      dropRow(db, id);
      return { ok: true, id };
    },

    async project() {
      return { revision, data, updatedBy: 'local', updatedAt, signedOut: false };
    },

    async saveProject(next, baseRevision) {
      data = next || {};
      revision = (Number(baseRevision) || revision) + 1;
      updatedAt = new Date().toISOString();
      persistProject();
      return { revision, updatedBy: 'local', updatedAt };
    },

    assetUrl(id, stamp, which) {
      const rec = records.get(id);
      if (!rec) return '';
      return which === 'origin' ? (rec.originUrl || rec.url) : rec.url;
    },

    /** Everything needed to rebuild this project on another machine. */
    async snapshot() {
      const assets = [];
      for (const rec of records.values()) {
        assets.push({
          meta: { ...rec.meta },
          current: await blobToDataUrl(rec.blob),
          origin: rec.originBlob ? await blobToDataUrl(rec.originBlob) : null
        });
      }
      return {
        tool: 'Buzz 2 Character & Dialogue Builder',
        version: '1.1',
        kind: 'buzz2-project-file',
        savedAt: new Date().toISOString(),
        project: { revision, data, updatedAt },
        assets
      };
    },

    async restore(bundle) {
      for (const rec of records.values()) release(rec);
      records.clear();
      clearRows(db);

      for (const item of bundle.assets || []) {
        if (!item || !item.current) continue;
        const blob = dataUrlToBlob(item.current);
        const meta = { ...(item.meta || {}) };
        meta.id = meta.id || newId();
        meta.createdAt = meta.createdAt || new Date().toISOString();
        meta.updatedAt = meta.updatedAt || meta.createdAt;
        const originBlob = item.origin ? dataUrlToBlob(item.origin) : null;
        const rec = {
          meta,
          blob,
          originBlob,
          url: URL.createObjectURL(blob),
          originUrl: originBlob ? URL.createObjectURL(originBlob) : null
        };
        records.set(meta.id, rec);
        storeRow(rec);
      }

      const p = bundle.project || {};
      revision = Number(p.revision) || 0;
      data = p.data || {};
      updatedAt = p.updatedAt || null;
      persistProject();
      return { ok: true };
    }
  };
}
