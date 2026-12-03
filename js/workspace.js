/* Thin client for the shared workspace API.
   All requests are same-origin so the session cookie travels with them. */

async function request(path, options = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...options });
  const type = res.headers.get('content-type') || '';
  let data = null;
  if (type.includes('application/json')) {
    data = await res.json().catch(() => null);
  }
  if (!res.ok) {
    const err = new Error(
      (data && (data.message || data.error)) || `Request failed (${res.status})`
    );
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const WS = {
  /** null when signed out. */
  me() {
    return request('/api/me')
      .then(res => (res && res.user ? res : null))
      .catch(err => {
        if (err.status === 401) return null;
        throw err;
      });
  },

  members() {
    return request('/api/members');
  },

  assets() {
    return request('/api/assets');
  },

  /** files: File[] (or Blob[] wrapped as File), meta: [{name,width,height,kind}] */
  upload(files, meta) {
    const form = new FormData();
    files.forEach((file, i) => {
      const name = file.name || `image-${i + 1}.png`;
      form.append('files', file, name);
    });
    form.append('meta', JSON.stringify(meta || []));
    return request('/api/assets', { method: 'POST', body: form });
  },

  updateImage(id, blob, width, height) {
    const query = new URLSearchParams();
    if (width) query.set('width', String(width));
    if (height) query.set('height', String(height));
    const qs = query.toString();
    return request(`/api/assets/${encodeURIComponent(id)}/image${qs ? '?' + qs : ''}`, {
      method: 'PUT',
      headers: { 'content-type': blob.type || 'image/png' },
      body: blob
    });
  },

  rename(id, patch) {
    return request(`/api/assets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(patch)
    });
  },

  remove(id) {
    return request(`/api/assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  project() {
    return request('/api/project');
  },

  saveProject(data, baseRevision) {
    return request('/api/project', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data, baseRevision })
    });
  },

  approve(sub) {
    return request(`/api/members/${encodeURIComponent(sub)}/approve`, { method: 'POST' });
  },

  removeMember(sub) {
    return request(`/api/members/${encodeURIComponent(sub)}/remove`, { method: 'POST' });
  },

  assetUrl(id, stamp, which) {
    const query = new URLSearchParams();
    if (which) query.set('which', which);
    if (stamp) query.set('v', String(stamp));
    const qs = query.toString();
    return `/api/assets/${encodeURIComponent(id)}/file${qs ? '?' + qs : ''}`;
  },

  signInHref(returnTo = window.location.pathname + window.location.search) {
    return '/auth/freebuff/signin?returnTo=' + encodeURIComponent(returnTo);
  }
};
