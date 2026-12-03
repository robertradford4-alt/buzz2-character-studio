/* AI background removal, loaded on demand from a CDN.
   The model runs in this tab (WASM / WebGPU) — the image never uploads anywhere. */

const LIB_URL = 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm';

let modPromise = null;

function loadLib() {
  if (!modPromise) {
    modPromise = import(/* @vite-ignore */ LIB_URL).catch(err => {
      modPromise = null;
      throw new Error(
        'Could not load the cutout model from the CDN. Check your internet connection, then try again. ' +
        '(' + (err && err.message ? err.message : 'network error') + ')'
      );
    });
  }
  return modPromise;
}

/** Share of visible pixels in a cutout. WebGPU can fail quietly and hand
    back a fully transparent image without throwing, so the result is checked
    before it is accepted. */
async function coverageOf(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    const scale = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(bmp, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let visible = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 24) visible++;
    return visible / (c.width * c.height);
  } catch {
    return 1; // cannot inspect it — do not block the result on that
  }
}

/**
 * @param {Blob} imageBlob
 * @param {(msg:string, pct:number)=>void} onProgress
 * @returns {Promise<Blob>} PNG with transparency
 */
export async function removeBackground(imageBlob, onProgress = () => {}) {
  onProgress('Loading cutout model…', 4);
  const mod = await loadLib();
  const removeBackgroundFn = mod.removeBackground || mod.default;
  if (typeof removeBackgroundFn !== 'function') {
    throw new Error('The cutout model loaded but did not expose a removeBackground function.');
  }

  const run = async (device) => removeBackgroundFn(imageBlob, {
    model: 'isnet_fp16',
    device,
    output: { format: 'image/png' },
    progress: (key, current, total) => {
      const pct = total ? Math.min(96, Math.round((current / total) * 92)) : 30;
      const label = String(key || '').includes('fetch')
        ? 'Downloading model data…'
        : 'Cutting out your character…';
      onProgress(label, Math.max(6, pct));
    }
  });

  let blob = null;
  try {
    blob = await run('gpu');
  } catch {
    blob = null;
  }
  // An empty matte from the GPU path is a failure even though nothing threw.
  if (!blob || (await coverageOf(blob)) < 0.002) {
    onProgress('Falling back to CPU inference…', 40);
    blob = await run('cpu');
  }
  if (!blob) throw new Error('The cutout model returned no image.');
  if ((await coverageOf(blob)) < 0.002) {
    throw new Error('The cutout came back empty — nothing was changed. Try again, or use Magic clean.');
  }
  onProgress('Finishing the matte…', 98);
  return blob;
}

export function blobToImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not decode the cutout image.')); };
    img.src = url;
  });
}
