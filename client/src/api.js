const KEY = 'isp_capa_token';
const SALIO = 'capa_salio';
// La sesión vive solo en esta pestaña (sessionStorage): al cerrar la pestaña o el navegador se pierde.
// Antes se guardaba en localStorage y no vencía nunca: se borra la que hubiera quedado.
try { localStorage.removeItem(KEY); } catch { /* sin almacenamiento */ }

/** Dirección completa de un archivo o ruta del sistema (en el servidor vive en /Acciones-Correctivas/) */
export const ruta = (u) => (u && u.startsWith('/') ? import.meta.env.BASE_URL + u.slice(1) : u);

export function getToken() {
  try { return sessionStorage.getItem(KEY); } catch { return null; }
}
export function setToken(t) {
  try { if (t) sessionStorage.setItem(KEY, t); else sessionStorage.removeItem(KEY); } catch { /* sin almacenamiento */ }
}

/** auto: consulta automática (la pantalla se actualiza sola); no cuenta como actividad para el cierre de sesión */
export async function api(path, { method = 'GET', body, form, auto } = {}) {
  const headers = {};
  if (auto) headers['X-Actualizacion'] = 'auto';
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

/** Cierra la sesión aquí y en el servidor, sin esperar respuesta (funciona aunque la página se esté yendo) */
export function cerrarSesion() {
  const t = getToken();
  setToken(null);
  if (t) fetch(ruta('/api/logout'), { method: 'POST', headers: { Authorization: `Bearer ${t}` }, keepalive: true }).catch(() => {});
}

/**
 * Seguridad: si la persona sale de la página sin cerrar sesión y regresa (flecha atrás / adelante,
 * o vuelve a escribir la dirección en la misma pestaña), la sesión se cierra y pide entrar otra vez.
 * Recargar la página (F5) no la cierra.
 */
export function vigilarSalidas(alCerrar) {
  let tipo = 'navigate';
  try { tipo = performance.getEntriesByType('navigation')[0]?.type || 'navigate'; } catch { /* navegador viejo */ }
  let salio = false;
  try { salio = sessionStorage.getItem(SALIO) === '1'; sessionStorage.removeItem(SALIO); } catch { /* sin almacenamiento */ }
  if (tipo === 'back_forward' || (salio && tipo !== 'reload')) cerrarSesion();
  window.addEventListener('pagehide', () => { try { sessionStorage.setItem(SALIO, '1'); } catch { /* */ } });
  // regresó con la flecha y el navegador mostró la página guardada en memoria
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    try { sessionStorage.removeItem(SALIO); } catch { /* */ }
    cerrarSesion();
    alCerrar();
  });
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
