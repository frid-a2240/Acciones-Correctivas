const KEY = 'isp_capa_token';

/** Dirección completa de un archivo o ruta del sistema (en el servidor vive en /Acciones-Correctivas/) */
export const ruta = (u) => (u && u.startsWith('/') ? import.meta.env.BASE_URL + u.slice(1) : u);

export function getToken() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
export function setToken(t) {
  try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch { /* sin almacenamiento */ }
}

export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = {};
  const t = getToken();
  if (t) headers.Authorization = `Bearer ${t}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch(ruta(`/api${path}`), { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  } catch {
    throw new Error('No hay conexión con el servidor.');
  }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) {
    setToken(null);
    window.dispatchEvent(new Event('capa:logout'));
  }
  if (!r.ok) throw new Error(data.error || 'Ocurrió un error.');
  return data;
}

export function subirArchivo(file) {
  const f = new FormData();
  f.append('file', file);
  return api('/upload', { method: 'POST', form: f });
}

export function store(key, value) {
  try {
    if (value === undefined) return JSON.parse(sessionStorage.getItem(key) || 'null');
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch { return null; }
  return value;
}
