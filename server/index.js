import './env.js';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  q, one, initDb, UPLOADS_DIR, FIRMAS_DIR, asignarFirmasIniciales, renombrarUsuarios, hashPass, checkPass, getCapa, allCapas, insertCapa, saveCapa, nextFolio, seed,
  normalizarDocs,
} from './db.js';
import { enviarCorreo, plantilla, tablaAcciones, esc, smtpActivo } from './mail.js';
import {
  FLOWS, ROLES, HEADER_FIELDS, hoy, diffDays, fmtFecha, nuevoDoc, recalc, flowOf, pasosVencidos, correosCapa, puedeEditar, puedeVer, CREAN_CAPAS, puedeEliminar, editaFechas, problemaAnalizar,
  clasificacionesDe, fuentesDe, esRespAccion, esResponsable, responsablesDe, cambiaResponsable, pasoActual, accionAjena, completaAccion, accionesPorCumplir, respModificaAccion, correosResponsables, nombresResponsables, MAX_RESPONSABLES, subeEvidencia, huellaFila, filaCorregida, enviaCorreccion, VERIF_OPCIONES, nuevoIdFila, filasDe, faltaParaCompletar, verificable, verifResultado, verifInfo, limiteVerificacion, porVerificar, todoVerificado, decisionVerificacion,
} from '../shared/flows.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
// Prefijo de la sub-aplicación en IIS (ej. /Acciones-Correctivas). En la laptop va vacío.
const BASE = (process.env.BASE_PATH || '').replace(/\/+$/, '');
const RECORDATORIO_CADA = Number(process.env.RECORDATORIO_CADA_DIAS || 1);

const app = express();
// En el servidor IIS reenvía las peticiones desde la misma máquina: así req.ip es la IP real del usuario
app.set('trust proxy', 'loopback');
// IIS manda la dirección completa (/Acciones-Correctivas/api/…): se quita el prefijo para que las rutas sean las mismas en todos lados
if (BASE) {
  app.use((req, res, next) => {
    const ruta = req.url.slice(0, BASE.length).toLowerCase() === BASE.toLowerCase() ? req.url.slice(BASE.length) : null;
    if (ruta === null || (ruta && !/^[/?]/.test(ruta))) return next();
    if (!ruta.startsWith('/')) return res.redirect(`${BASE}/${ruta}`);
    req.url = ruta;
    next();
  });
}
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use(express.json({ limit: '5mb' }));

// ---------- utilidades ----------
const DEFAULT_PASS = process.env.DEFAULT_PASSWORD || 'isp2026';
const correoValido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
/** Lo que le falta al usuario en su primer ingreso: cambiar la contraseña inicial y/o registrar su correo (null si nada) */
const pendienteDe = (u) => (u.primera_vez || !u.email ? { password: !!u.primera_vez, correo: !u.email } : null);
const pub = (u) => u && {
  id: u.id, nombre: u.nombre, usuario: u.usuario || null, numeroEmpleado: u.numero_empleado || null, email: u.email || '',
  departamento: u.departamento || '', puesto: u.puesto || '', rol: u.rol, activo: !!u.activo, firma: u.firma || null, pendiente: pendienteDe(u),
};
/** Para el administrador: además, el último acceso */
const pubAdmin = (u) => u && { ...pub(u), ultimoAcceso: u.ultimo_acceso || null };
const fail = (res, code, error) => res.status(code).json({ error });
const linkCapa = (doc) => `${APP_URL}/capa/${doc.id}`;
const correosRol = async (...roles) => (await q('SELECT email FROM users WHERE activo AND rol = ANY($1)', [roles])).map((r) => r.email);
const userByEmail = (email) => one('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [String(email || '').trim()]);
/**
 * Cuentas que corresponden a lo que escribe en «Usuario»: su usuario / número de control (una sola),
 * o su correo (pueden ser dos si una es de administrador y comparte el correo con la cuenta personal).
 */
async function cuentasDe(ident) {
  const v = String(ident || '').trim();
  if (!v) return [];
  const porUsuario = await one('SELECT * FROM users WHERE LOWER(usuario) = LOWER($1)', [v]);
  if (porUsuario) return [porUsuario];
  return q('SELECT * FROM users WHERE LOWER(email) = LOWER($1) ORDER BY id', [v]);
}
const CORREO_COMPARTIDO = 'Ese correo es de más de una cuenta: escribe tu usuario (número de control o usuario de administrador).';
/** ¿Ese correo ya lo usa otra cuenta? Entre cuentas personales no se repite; una de administrador sí puede compartirlo. */
const correoOcupado = (email, id, rol) => one(
  "SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2 AND (rol = 'admin') = ($3 = 'admin')",
  [email, id, rol],
);

function log(doc, user, accion, comentario) {
  doc.historial = doc.historial || [];
  doc.historial.push({ fecha: new Date().toISOString(), usuario: user?.nombre || 'Sistema', accion, comentario: comentario || undefined });
}

/** Notificación en la app + correo (el correo sale en segundo plano) */
async function avisar({ para, titulo, mensaje, doc, extra = '' }) {
  const lista = [...new Set((para || []).filter(Boolean).map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
  for (const e of lista) {
    await q('INSERT INTO notifications (email, titulo, mensaje, capa_id) VALUES ($1, $2, $3, $4)', [e, titulo, mensaje, doc?.id ?? null]);
  }
  enviarCorreo({
    to: lista,
    subject: titulo,
    html: plantilla({ titulo, mensaje: esc(mensaje), extra, url: doc ? linkCapa(doc) : APP_URL, boton: doc ? `Abrir ${doc.folio}` : 'Abrir sistema' }),
  });
}

const comentarioHtml = (c) => (c ? `<blockquote style="margin:8px 0;padding:10px 14px;background:#f4f6f9;border-left:4px solid #00afaa;border-radius:6px">${esc(c)}</blockquote>` : '');

// ---------- middlewares ----------
// La sesión se cierra sola si pasa este tiempo sin usar el sistema
const SESION_INACTIVA_MIN = 60;
async function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const u = token && await one(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1 AND u.activo AND s.ultimo_uso > NOW() - make_interval(mins => $2)',
    [token, SESION_INACTIVA_MIN],
  );
  if (!u) {
    if (token) await q('DELETE FROM sessions WHERE token = $1', [token]);
    return fail(res, 401, 'Tu sesión se cerró por seguridad. Vuelve a entrar.');
  }
  // La campanita y las pantallas se actualizan solas cada pocos segundos: eso no cuenta como actividad
  // (si no, la sesión nunca vencería con la pestaña abierta)
  const automatica = req.method === 'GET' && (req.path === '/api/notifications' || req.get('x-actualizacion') === 'auto');
  if (!automatica) {
    await q("UPDATE sessions SET ultimo_uso = NOW() WHERE token = $1 AND ultimo_uso < NOW() - interval '1 minute'", [token]);
  }
  req.user = pub(u);
  req.token = token;
  // Mientras no cambie la contraseña inicial y registre su correo, no puede usar nada más del sistema
  if (req.user.pendiente && !LIBRES_PENDIENTE.has(req.path)) return fail(res, 403, 'Primero completa tu registro: cambia tu contraseña y registra tu correo.');
  next();
}
const LIBRES_PENDIENTE = new Set(['/api/me', '/api/me/primer-ingreso', '/api/logout']);

const roles = (...rs) => (req, res, next) => (rs.includes(req.user.rol) ? next() : fail(res, 403, 'No tienes permiso para esta acción.'));

// ---------- un cambio a la vez por CAPA ----------
// Cada cambio lee la CAPA completa, la modifica y la guarda entera. Si llegan dos al mismo tiempo (dos personas,
// o dos guardados automáticos de la misma pantalla), se atienden en fila: así ninguno borra lo que guardó el otro.
const colas = new Map();
function turno(clave) {
  const antes = colas.get(clave) || Promise.resolve();
  let soltar;
  const mio = new Promise((r) => { soltar = r; });
  const cola = antes.then(() => mio);
  colas.set(clave, cola);
  return antes.then(() => () => { soltar(); if (colas.get(clave) === cola) colas.delete(clave); });
}
async function enTurno(clave, fn) {
  const soltar = await turno(clave);
  try { return await fn(); } finally { soltar(); }
}
const claveCapa = (id) => `capa:${Number(id) || 0}`;

async function withCapa(req, res, next) {
  if (req.method !== 'GET') {
    // espera su turno; lo suelta cuando ya respondió
    const soltar = await turno(claveCapa(req.params.id));
    let suelto = false;
    const fin = () => { if (!suelto) { suelto = true; soltar(); } };
    res.on('finish', fin);
    res.on('close', fin);
  }
  const doc = await getCapa(req.params.id);
  if (!doc) return fail(res, 404, 'No se encontró la CAPA.');
  if (!puedeVer(req.user, doc)) return fail(res, 403, 'Esta CAPA no está a tu cargo.');
  req.doc = doc;
  next();
}
function withStep(req, res, next) {
  const def = flowOf(req.doc).steps.find((s) => s.key === req.params.key);
  if (!def) return fail(res, 404, 'Paso no válido.');
  req.def = def;
  req.st = req.doc.steps[def.key];
  next();
}
const SOLO_LECTURA = 'Solo puedes ver el avance de esta CAPA; no puedes editar CAPAs de otras personas.';
/** Verificador y aprobadores no editan CAPAs ajenas (ver puedeEditar en shared/flows.js) */
const CERRADA = 'Esta CAPA ya está cerrada; ya no se puede modificar.';
/** Una CAPA cerrada no admite cambios ni decisiones de nadie */
function noCerrada(req, res, next) {
  if (req.doc.cerrada) return fail(res, 403, CERRADA);
  next();
}
const COMPLETADO = 'Este paso ya se completó y no se puede modificar. Solo el administrador del SGI puede reabrirlo.';
const REGISTRO_FIJO = 'El registro ya no se puede modificar después de crearlo. Si hay un error, pídele al administrador del SGI que lo corrija.';
function editaPaso(req, res, next) {
  if (req.doc.cerrada) return fail(res, 403, CERRADA);
  if (req.st.done) return fail(res, 403, COMPLETADO);
  if (!puedeEditar(req.user, req.doc, req.def)) {
    if (req.def.kind === 'verificacion') return fail(res, 403, 'La verificación solo la llena el verificador.');
    if (req.def.kind === 'aprobacion') return fail(res, 403, 'Este paso solo se aprueba o rechaza.');
    return fail(res, 403, SOLO_LECTURA);
  }
  next();
}
function editaRegistro(req, res, next) {
  if (req.doc.cerrada) return fail(res, 403, CERRADA);
  if (req.user.rol !== 'admin') return fail(res, 403, REGISTRO_FIJO);
  next();
}

/** Valida clasificación (según el tipo) y que la emisión no sea una fecha futura */
function validaHeader(tipo, b) {
  if ('fuente' in b && b.fuente && !fuentesDe(tipo).includes(b.fuente)) {
    return `Fuente no válida para ${FLOWS[tipo].label}: solo ${fuentesDe(tipo).join(' o ')}.`;
  }
  if ('clasificacion' in b && b.clasificacion && !clasificacionesDe(tipo).includes(b.clasificacion)) {
    return `Clasificación no válida para ${FLOWS[tipo].label}. Opciones: ${clasificacionesDe(tipo).join(', ')}.`;
  }
  if ('fechaEmision' in b && b.fechaEmision) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.fechaEmision)) return 'Fecha de emisión no válida.';
    if (b.fechaEmision > hoy()) return 'La fecha de emisión no puede ser una fecha futura.';
  }
  return null;
}

// ---------- límite de intentos (contra fuerza bruta) ----------
// Se cuenta por IP y por cuenta: los intentos de una persona no bloquean a las demás.
const intentos = new Map();
function limitar(nombre, max, minutos) {
  return (req, res, next) => {
    const cuenta = String(req.body?.usuario || req.body?.email || '').trim().toLowerCase();
    const clave = `${nombre}|${req.ip}|${cuenta}`;
    const ahora = Date.now();
    const lista = (intentos.get(clave) || []).filter((t) => ahora - t < minutos * 60_000);
    if (lista.length >= max) return fail(res, 429, 'Demasiados intentos. Espera unos minutos y vuelve a intentar.');
    lista.push(ahora);
    intentos.set(clave, lista);
    req.claveIntentos = clave;
    next();
  };
}
/** Entró bien: sus intentos no cuentan (solo los fallidos bloquean) */
const olvidarIntentos = (req) => { if (req.claveIntentos) intentos.delete(req.claveIntentos); };
setInterval(() => {
  const limite = Date.now() - 60 * 60_000;
  for (const [k, l] of intentos) if (!l.some((t) => t > limite)) intentos.delete(k);
}, 30 * 60_000).unref();

const PASS_MIN = 8;
const nuevaSesion = async (u) => {
  const token = crypto.randomBytes(24).toString('hex');
  await q('INSERT INTO sessions (token, user_id) VALUES ($1, $2)', [token, u.id]);
  return token;
};

// ---------- sesión ----------
app.post('/api/login', limitar('login', 10, 15), async (req, res) => {
  const { usuario, email, password } = req.body || {};
  // con correo compartido entra a la cuenta cuya contraseña coincide
  const u = (await cuentasDe(usuario ?? email)).find((x) => x.activo && checkPass(password || '', x.pass));
  if (!u) return fail(res, 400, 'Usuario o contraseña incorrectos.');
  olvidarIntentos(req);
  await q('UPDATE users SET ultimo_acceso = NOW() WHERE id = $1', [u.id]);
  res.json({ token: await nuevaSesion(u), user: pub(u) });
});

// ---------- ¿Olvidaste tu contraseña? Código de 6 dígitos por correo ----------
const CODIGO_MIN = 15; // vigencia del código
const CODIGO_INTENTOS = 5; // intentos fallidos antes de anular el código
const cajaCodigo = (codigo) => `<div style="margin:14px 0;padding:16px;text-align:center;background:#f4f6f9;border-radius:10px;font-size:30px;font-weight:700;letter-spacing:8px;color:#24334a">${esc(codigo)}</div>
  <p style="margin:0;color:#6b778a;font-size:13px">Vence en ${CODIGO_MIN} minutos. Si tú no lo pediste, ignora este correo: tu contraseña no cambia.</p>`;

app.post('/api/recuperar/solicitar', limitar('recuperar', 5, 15), async (req, res) => {
  const ident = String(req.body?.usuario ?? req.body?.email ?? '').trim();
  if (!ident) return fail(res, 400, 'Escribe tu usuario (número de control) o tu correo.');
  if (!smtpActivo()) return fail(res, 503, 'El envío de correos no está configurado. Pide al administrador que te restablezca la contraseña.');
  const cuentas = await cuentasDe(ident);
  if (cuentas.length > 1) return fail(res, 400, CORREO_COMPARTIDO);
  const u = cuentas[0];
  if (u?.activo && u.email) {
    const codigo = String(crypto.randomInt(100000, 1000000));
    await q('UPDATE users SET reset_hash = $1, reset_expira = NOW() + make_interval(mins => $2), reset_intentos = 0 WHERE id = $3', [hashPass(codigo), CODIGO_MIN, u.id]);
    const correo = (c) => plantilla({ titulo: 'Código para recuperar tu contraseña', mensaje: `Hola ${esc(u.nombre)}, este es tu código para crear una contraseña nueva:`, extra: cajaCodigo(c) });
    // en «Correos enviados» el código no queda visible
    enviarCorreo({ to: [u.email], subject: 'Código para recuperar tu contraseña · CAPA ISP', html: correo(codigo), htmlBitacora: correo('••••••') });
  }
  // La misma respuesta exista o no la cuenta: así no se puede averiguar qué usuarios están registrados
  res.json({ ok: true });
});

app.post('/api/recuperar/confirmar', limitar('confirmar', 10, 15), async (req, res) => {
  const { usuario, email, codigo, nueva } = req.body || {};
  const cod = String(codigo || '').trim();
  if (!/^\d{6}$/.test(cod)) return fail(res, 400, 'Escribe el código de 6 dígitos que te llegó por correo.');
  if (String(nueva || '').length < PASS_MIN) return fail(res, 400, `La nueva contraseña debe tener al menos ${PASS_MIN} caracteres.`);
  const cuentas = await cuentasDe(usuario ?? email);
  if (cuentas.length > 1) return fail(res, 400, CORREO_COMPARTIDO);
  const u = cuentas[0];
  if (!u?.activo || !u.reset_hash || !u.reset_expira || new Date(u.reset_expira) < new Date()) {
    return fail(res, 400, 'El código ya no es válido. Solicita uno nuevo.');
  }
  if (!checkPass(cod, u.reset_hash)) {
    const r = await one('UPDATE users SET reset_intentos = reset_intentos + 1 WHERE id = $1 RETURNING reset_intentos', [u.id]);
    if (r.reset_intentos >= CODIGO_INTENTOS) {
      await q('UPDATE users SET reset_hash = NULL, reset_expira = NULL WHERE id = $1', [u.id]);
      return fail(res, 400, 'Demasiados intentos con ese código. Solicita uno nuevo.');
    }
    return fail(res, 400, 'Código incorrecto.');
  }
  await q('UPDATE users SET pass = $1, reset_hash = NULL, reset_expira = NULL, reset_intentos = 0, primera_vez = FALSE, ultimo_acceso = NOW() WHERE id = $2', [hashPass(nueva), u.id]);
  await q('DELETE FROM sessions WHERE user_id = $1', [u.id]); // se cierran las sesiones abiertas en otros equipos
  olvidarIntentos(req);
  enviarCorreo({
    to: [u.email],
    subject: 'Tu contraseña se cambió · CAPA ISP',
    html: plantilla({ titulo: 'Tu contraseña se cambió', mensaje: `Hola ${esc(u.nombre)}, la contraseña de tu cuenta del Sistema de Acciones Correctivas se cambió con un código enviado a tu correo. Si no fuiste tú, avisa de inmediato al administrador.`, url: APP_URL, boton: 'Abrir sistema' }),
  });
  res.json({ token: await nuevaSesion(u), user: pub({ ...u, primera_vez: false }) });
});
app.post('/api/logout', auth, async (req, res) => {
  await q('DELETE FROM sessions WHERE token = $1', [req.token]);
  res.json({ ok: true });
});
app.get('/api/me', auth, (req, res) => res.json(req.user));
app.put('/api/me/password', auth, async (req, res) => {
  const { actual, nueva } = req.body || {};
  const u = await one('SELECT * FROM users WHERE id = $1', [req.user.id]);
  if (!checkPass(actual || '', u.pass)) return fail(res, 400, 'La contraseña actual no es correcta.');
  if (String(nueva || '').length < PASS_MIN) return fail(res, 400, `La nueva contraseña debe tener al menos ${PASS_MIN} caracteres.`);
  if (nueva === DEFAULT_PASS) return fail(res, 400, 'Elige una contraseña diferente a la contraseña inicial.');
  await q('UPDATE users SET pass = $1 WHERE id = $2', [hashPass(nueva), u.id]);
  res.json({ ok: true });
});

/** Primer ingreso: obligatorio cambiar la contraseña inicial y registrar el correo (ahí le llegan los avisos) */
app.post('/api/me/primer-ingreso', auth, async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = $1', [req.user.id]);
  const falta = pendienteDe(u);
  if (!falta) return res.json(pub(u));
  const b = req.body || {};
  let email = null;
  let pass = null;
  if (falta.correo) {
    email = String(b.email || '').trim().toLowerCase();
    if (!correoValido(email)) return fail(res, 400, 'Escribe un correo válido: ahí te llegarán los avisos del sistema.');
    if (await correoOcupado(email, u.id, u.rol)) return fail(res, 400, 'Ese correo ya lo registró otra persona.');
  }
  if (falta.password) {
    const nueva = String(b.nueva || '');
    if (nueva.length < PASS_MIN) return fail(res, 400, `La nueva contraseña debe tener al menos ${PASS_MIN} caracteres.`);
    if (nueva === DEFAULT_PASS || checkPass(nueva, u.pass)) return fail(res, 400, 'Elige una contraseña diferente a la contraseña inicial.');
    pass = hashPass(nueva);
  }
  const upd = await one('UPDATE users SET email = COALESCE($1, email), pass = COALESCE($2, pass), primera_vez = FALSE WHERE id = $3 RETURNING *', [email, pass, u.id]);
  if (email) {
    await correoEnCapas(upd, email);
    enviarCorreo({
      to: [email],
      subject: 'Bienvenido al Sistema de Acciones Correctivas · ISP',
      html: plantilla({ titulo: `Bienvenido, ${upd.nombre}`, mensaje: 'Tu correo quedó registrado. Aquí te llegarán los avisos del Sistema de Acciones Correctivas y, si algún día olvidas tu contraseña, el código para recuperarla.', url: APP_URL, boton: 'Abrir sistema' }),
    });
  }
  res.json(pub(upd));
});

/**
 * La persona ya tiene correo (lo registró en su primer ingreso o lo puso / corrigió el administrador):
 * en las CAPAs abiertas donde es responsable, o tiene actividades a su cargo, se pone ese correo.
 * Si se le eligió de la lista (por su usuario), el de su cuenta reemplaza al que haya escrito quien emitió;
 * en las CAPAs anteriores (solo por nombre), únicamente si no tenían o tenían el anterior.
 */
async function correoEnCapas(u, email, anterior = null) {
  const porUsuario = !!u.usuario;
  const toca = (actual) => porUsuario || !actual || (!!anterior && String(actual).trim().toLowerCase() === String(anterior).trim().toLowerCase());
  for (const { id } of await allCapas()) {
    await enTurno(claveCapa(id), async () => {
      const doc = await getCapa(id);
      if (!doc || doc.cerrada) return;
      let cambio = false;
      const suya = u.usuario ? doc.header.responsableUsuario === u.usuario : doc.header.responsable === u.nombre;
      if (suya && toca(doc.header.responsableCorreo) && doc.header.responsableCorreo !== email) { doc.header.responsableCorreo = email; cambio = true; }
      for (const r of doc.header.otrosResponsables || []) {
        if (u.usuario && r.responsableUsuario === u.usuario && toca(r.responsableCorreo) && r.responsableCorreo !== email) { r.responsableCorreo = email; cambio = true; }
      }
      for (const def of flowOf(doc).steps) {
        for (const a of filasDe(def, doc.steps[def.key])) {
          if (u.usuario && a.usuario === u.usuario && toca(a.correo) && a.correo !== email) { a.correo = email; cambio = true; }
        }
      }
      if (cambio) await saveCapa(doc);
    });
  }
}

// ---------- usuarios ----------
app.get('/api/users', auth, async (req, res) => res.json((await q('SELECT * FROM users ORDER BY nombre')).map(pub)));
/** Monitoreo (administrador): incluye último acceso y quién no ha completado su primer ingreso */
app.get('/api/admin/usuarios', auth, roles('admin'), async (req, res) => res.json((await q('SELECT * FROM users ORDER BY nombre')).map(pubAdmin)));

const USUARIO_RE = /^[a-z0-9][a-z0-9._-]{2,39}$/i;
/** Valida usuario y correo (únicos). Regresa el texto del error o null. */
async function validaUsuario({ usuario, email, rol }, id = 0) {
  if (!USUARIO_RE.test(usuario)) return 'El usuario debe tener de 3 a 40 letras, números, puntos o guiones (ej. 204563 o admin.isp).';
  if (await one('SELECT id FROM users WHERE LOWER(usuario) = LOWER($1) AND id <> $2', [usuario, id])) return 'Ya existe otra persona con ese usuario.';
  if (email && !correoValido(email)) return 'El correo no es válido.';
  if (email && await correoOcupado(email, id, rol)) return 'Ya existe otra persona con ese correo.';
  return null;
}

app.post('/api/users', auth, roles('admin'), async (req, res) => {
  const b = req.body || {};
  const nombre = String(b.nombre || '').trim();
  const usuario = String(b.usuario || '').trim();
  const email = String(b.email || '').trim().toLowerCase() || null;
  const rol = b.rol || 'participante';
  if (!nombre || !usuario) return fail(res, 400, 'Nombre y usuario son obligatorios.');
  if (!ROLES[rol]) return fail(res, 400, 'Rol no válido.');
  const err = await validaUsuario({ usuario, email, rol });
  if (err) return fail(res, 400, err);
  // Siempre entra con contraseña temporal: en su primer ingreso la cambia y registra su correo
  const u = await one(
    'INSERT INTO users (nombre, usuario, numero_empleado, email, departamento, puesto, rol, pass, primera_vez) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE) RETURNING *',
    [nombre, usuario, String(b.numeroEmpleado || '').trim() || null, email, String(b.departamento || '').trim(), String(b.puesto || '').trim(), rol, hashPass(b.password || DEFAULT_PASS)],
  );
  res.json(pubAdmin(u));
});

app.put('/api/users/:id', auth, roles('admin'), async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = $1', [Number(req.params.id) || 0]);
  if (!u) return fail(res, 404, 'Usuario no encontrado.');
  const b = req.body || {};
  if (b.rol && !ROLES[b.rol]) return fail(res, 400, 'Rol no válido.');
  const usuario = b.usuario !== undefined ? String(b.usuario).trim() : (u.usuario || '');
  const email = b.email !== undefined ? (String(b.email).trim().toLowerCase() || null) : u.email;
  if (usuario || u.usuario) {
    const err = await validaUsuario({ usuario, email, rol: b.rol || u.rol }, u.id);
    if (err) return fail(res, 400, err);
  }
  const activo = b.activo === undefined ? u.activo : !!b.activo;
  const rol = b.rol || u.rol;
  // El administrador no se puede quitar a sí mismo el acceso (para no quedarse fuera)
  if (u.id === req.user.id && (!activo || rol !== 'admin')) return fail(res, 400, 'No puedes desactivarte ni quitarte el rol de administrador.');
  const upd = await one(
    'UPDATE users SET nombre = $1, usuario = $2, numero_empleado = $3, email = $4, departamento = $5, puesto = $6, rol = $7, activo = $8 WHERE id = $9 RETURNING *',
    [String(b.nombre ?? u.nombre).trim() || u.nombre, usuario || null, b.numeroEmpleado !== undefined ? (String(b.numeroEmpleado).trim() || null) : u.numero_empleado,
      email, b.departamento ?? u.departamento, b.puesto ?? u.puesto, rol, activo, u.id],
  );
  if (!activo) await q('DELETE FROM sessions WHERE user_id = $1', [u.id]);
  // el administrador le puso o corrigió el correo: también en sus CAPAs abiertas
  if (upd.email && upd.email !== u.email) await correoEnCapas(upd, upd.email, u.email);
  res.json(pubAdmin(upd));
});

/** Restablecer contraseña (administrador): vuelve a la contraseña inicial y al entrar la debe cambiar */
app.post('/api/users/:id/restablecer', auth, roles('admin'), async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = $1', [Number(req.params.id) || 0]);
  if (!u) return fail(res, 404, 'Usuario no encontrado.');
  if (u.id === req.user.id) return fail(res, 400, 'Tu propia contraseña cámbiala desde tu menú (Cambiar contraseña).');
  const upd = await one('UPDATE users SET pass = $1, primera_vez = TRUE, reset_hash = NULL, reset_expira = NULL, reset_intentos = 0 WHERE id = $2 RETURNING *', [hashPass(DEFAULT_PASS), u.id]);
  await q('DELETE FROM sessions WHERE user_id = $1', [u.id]); // se cierran sus sesiones abiertas
  res.json(pubAdmin(upd));
});

// ---------- archivos ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS_DIR,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
});
app.post('/api/upload', auth, upload.single('file'), (req, res) => {
  if (!req.file) return fail(res, 400, 'No se recibió el archivo.');
  const nombre = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  res.json({ nombre, url: `/uploads/${req.file.filename}`, tam: req.file.size, tipo: req.file.mimetype, subidoPor: req.user.nombre, fecha: hoy() });
});
// Solo imágenes, PDF, texto y video se abren en el navegador; lo demás (incluido un HTML o SVG) se descarga.
// Así un archivo subido nunca puede ejecutar código dentro del sistema.
const SE_ABREN = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.pdf', '.txt', '.mp4', '.webm']);
app.use('/uploads', express.static(UPLOADS_DIR, {
  setHeaders: (res, archivo) => {
    res.set('X-Content-Type-Options', 'nosniff');
    if (!SE_ABREN.has(path.extname(archivo).toLowerCase())) res.set('Content-Disposition', 'attachment');
  },
}));

// ---------- firmas ----------
app.use('/firmas', express.static(FIRMAS_DIR));
const subirFirma = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, ['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)),
});
app.post('/api/users/:id/firma', auth, roles('admin'), subirFirma.single('file'), async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = $1', [Number(req.params.id) || 0]);
  if (!u) return fail(res, 404, 'Usuario no encontrado.');
  if (!req.file) return fail(res, 400, 'Sube la firma como imagen PNG o JPG (máx. 2 MB).');
  const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' }[req.file.mimetype];
  const nombre = `u${u.id}-${Date.now()}${ext}`;
  fs.writeFileSync(path.join(FIRMAS_DIR, nombre), req.file.buffer);
  const upd = await one('UPDATE users SET firma = $1 WHERE id = $2 RETURNING *', [`/firmas/${nombre}`, u.id]);
  res.json(pub(upd));
});
app.delete('/api/users/:id/firma', auth, roles('admin'), async (req, res) => {
  const upd = await one('UPDATE users SET firma = NULL WHERE id = $1 RETURNING *', [Number(req.params.id) || 0]);
  if (!upd) return fail(res, 404, 'Usuario no encontrado.');
  res.json(pub(upd));
});

// ---------- CAPAs ----------
// Cada participante recibe solo las suyas; los demás roles, todas
app.get('/api/capas', auth, async (req, res) => res.json((await allCapas()).filter((d) => puedeVer(req.user, d))));
app.get('/api/folio', auth, async (req, res) => res.json({ folio: await nextFolio(req.query.tipo, req.query.fecha || hoy()) }));
app.get('/api/capas/:id', auth, withCapa, (req, res) => res.json(req.doc));

/**
 * Correo del responsable: el de su cuenta; si aún no lo registra, el que escribe quien emite
 * (no puede ser el de otra persona ya registrada). Regresa el texto del error o null.
 */
async function correoResponsable(resp, escrito) {
  if (resp.responsableCorreo) return null;
  const correo = String(escrito || '').trim().toLowerCase();
  if (!correoValido(correo)) return `${resp.responsable} aún no registra su correo en el sistema: escribe su correo para enviarle el aviso.`;
  const otro = await one('SELECT nombre FROM users WHERE LOWER(email) = $1 AND LOWER(usuario) <> LOWER($2)', [correo, resp.responsableUsuario]);
  if (otro) return `Ese correo es de otra persona registrada (${otro.nombre}).`;
  resp.responsableCorreo = correo;
  return null;
}
/** Si aún no entra al sistema: en el aviso se le invita a registrarse */
async function invitacion(usuario) {
  const u = await one('SELECT usuario, email, primera_vez FROM users WHERE LOWER(usuario) = LOWER($1)', [usuario]);
  if (!u || (u.email && !u.primera_vez)) return '';
  return ` Aún no te has registrado en el Sistema de Acciones Correctivas: entra en ${APP_URL} con tu usuario (tu número de control ${u.usuario}) y la contraseña genérica que aparece en la pantalla de inicio. Al entrar crearás tu propia contraseña y registrarás tu correo para dar seguimiento a tu CAPA.`;
}
/**
 * Los demás responsables (opcionales): cada uno elegido de la lista, con su correo (el de su cuenta o, si aún
 * no se registra, el que escribe quien emite). Sin repetir al principal ni a otro. Regresa [lista, error].
 */
async function armaOtros(lista, principal) {
  if (!Array.isArray(lista)) return [[], null];
  const out = [];
  const vistos = new Set([String(principal.responsableUsuario).toLowerCase()]);
  const correos = new Set([String(principal.responsableCorreo).toLowerCase()]);
  for (const r of lista) {
    if (!r || !String(r.responsableUsuario || '').trim()) continue; // renglón vacío o sin elegir: no cuenta
    const resp = await datosResponsable(r.responsableUsuario);
    if (!resp) return [null, `Elige de la lista a «${r.responsable || r.responsableUsuario}».`];
    if (vistos.has(resp.responsableUsuario.toLowerCase())) continue;
    const sinCorreo = await correoResponsable(resp, r.responsableCorreo);
    if (sinCorreo) return [null, sinCorreo];
    if (correos.has(resp.responsableCorreo.toLowerCase())) return [null, `El correo de ${resp.responsable} ya lo tiene otro responsable de esta CAPA.`];
    vistos.add(resp.responsableUsuario.toLowerCase());
    correos.add(resp.responsableCorreo.toLowerCase());
    out.push(resp);
  }
  if (out.length + 1 > MAX_RESPONSABLES) return [null, `Máximo ${MAX_RESPONSABLES} responsables por CAPA.`];
  return [out, null];
}
/** Aviso de asignación a cada responsable (si aún no se registra, con la invitación a hacerlo) */
async function avisarAsignados(doc, quien, lista, mensaje) {
  const otros = responsablesDe(doc).length > 1 ? ` Responsables: ${nombresResponsables(doc)}; cualquiera de ustedes puede llenar las fases.` : '';
  for (const r of lista) {
    if (!r.responsableCorreo) continue;
    await avisar({ para: [r.responsableCorreo], titulo: `${doc.folio} · Se te asignó como responsable`, mensaje: `${mensaje}${otros}${await invitacion(r.responsableUsuario)}`, doc, extra: comentarioHtml(doc.header.descripcion) });
  }
}
/** Datos del responsable desde su cuenta (nombre completo, correo registrado, departamento y puesto) */
async function datosResponsable(usuario) {
  const u = usuario && await one('SELECT * FROM users WHERE LOWER(usuario) = LOWER($1) AND activo', [String(usuario).trim()]);
  return u && { responsable: u.nombre, responsableUsuario: u.usuario, responsableCorreo: u.email || '', departamento: u.departamento || '', puesto: u.puesto || '' };
}

// Solo el verificador y los aprobadores finales emiten CAPAs y 5W+2H; a los demás les llegan ya generadas
app.post('/api/capas', auth, roles(...CREAN_CAPAS), async (req, res) => {
  const { tipo, header: recibido = {} } = req.body || {};
  if (!FLOWS[tipo]) return fail(res, 400, 'Tipo no válido.');
  if (!String(recibido.descripcion || '').trim()) return fail(res, 400, 'Describe la no conformidad.');
  const invalido = validaHeader(tipo, recibido);
  if (invalido) return fail(res, 400, invalido);
  const resp = await datosResponsable(recibido.responsableUsuario);
  if (!resp) return fail(res, 400, 'Elige al responsable de la lista de usuarios.');
  const sinCorreo = await correoResponsable(resp, recibido.responsableCorreo);
  if (sinCorreo) return fail(res, 400, sinCorreo);
  const [otrosResponsables, errOtros] = await armaOtros(recibido.otrosResponsables, resp);
  if (errOtros) return fail(res, 400, errOtros);
  const header = { ...recibido, ...resp, otrosResponsables };
  const doc = nuevoDoc(tipo, header, req.user.nombre);
  doc.creadoPorEmail = req.user.email;
  log(doc, req.user, `Registró la ${FLOWS[tipo].label}`);
  // el folio se calcula y se guarda en turno: dos registros al mismo tiempo no toman el mismo número
  doc.id = await enTurno('folio', async () => {
    doc.folio = await nextFolio(tipo, doc.header.fechaEmision);
    return insertCapa(doc);
  });
  const primera = FLOWS[tipo].steps.find((s) => s.kind !== 'registro');
  await avisarAsignados(doc, req.user, responsablesDe(doc),
    `${req.user.nombre} registró la ${FLOWS[tipo].label} ${doc.folio} y te asignó como responsable. Tu primera fase (${primera.short} · ${primera.title}) vence el ${fmtFecha(doc.steps[primera.key].fechaCompromiso)}; cada fase tiene su propia fecha límite.`);
  res.json(await getCapa(doc.id));
});

app.patch('/api/capas/:id/header', auth, withCapa, editaRegistro, async (req, res) => {
  const doc = req.doc;
  const b = req.body || {};
  const antes = new Set(responsablesDe(doc).map((r) => String(r.responsableCorreo).toLowerCase()));
  const invalido = validaHeader(doc.tipo, b);
  if (invalido) return fail(res, 400, invalido);
  for (const k of HEADER_FIELDS) if (k in b) doc.header[k] = b[k];
  if ('responsableUsuario' in b) {
    const resp = await datosResponsable(b.responsableUsuario);
    if (!resp) return fail(res, 400, 'Elige al responsable de la lista de usuarios.');
    const sinCorreo = await correoResponsable(resp, b.responsableCorreo);
    if (sinCorreo) return fail(res, 400, sinCorreo);
    Object.assign(doc.header, resp);
  }
  if ('otrosResponsables' in b || 'responsableUsuario' in b) {
    const [otros, errOtros] = await armaOtros('otrosResponsables' in b ? b.otrosResponsables : doc.header.otrosResponsables, doc.header);
    if (errOtros) return fail(res, 400, errOtros);
    doc.header.otrosResponsables = otros;
  }
  if (!doc.header.fechaEmision) doc.header.fechaEmision = hoy();
  const reg = doc.steps[flowOf(doc).steps[0].key];
  if ('fechaEmision' in b && reg.done) reg.fechaContestacion = doc.header.fechaEmision;
  recalc(doc);
  await saveCapa(doc);
  // solo a quien se agregó (o cambió de correo)
  const nuevos = responsablesDe(doc).filter((r) => r.responsableCorreo && !antes.has(r.responsableCorreo.toLowerCase()));
  if (nuevos.length) await avisarAsignados(doc, req.user, nuevos, `${req.user.nombre} te asignó como responsable de la ${doc.folio}.`);
  res.json(doc);
});

/**
 * Cambiar al responsable (o a los responsables) de una CAPA ya emitida. Al que entra le llega el aviso de asignación
 * (con la invitación a registrarse si aún no lo hace); al que sale, que ya no es responsable.
 */
app.patch('/api/capas/:id/responsables', auth, withCapa, noCerrada, async (req, res) => {
  const doc = req.doc;
  const b = req.body || {};
  if (!cambiaResponsable(req.user, doc)) return fail(res, 403, 'Solo quien emite las CAPAs (o el administrador) puede cambiar al responsable.');
  const resp = await datosResponsable(b.responsableUsuario);
  if (!resp) return fail(res, 400, 'Elige al responsable de la lista de usuarios.');
  const sinCorreo = await correoResponsable(resp, b.responsableCorreo);
  if (sinCorreo) return fail(res, 400, sinCorreo);
  const [otros, errOtros] = await armaOtros(b.otrosResponsables, resp);
  if (errOtros) return fail(res, 400, errOtros);
  const clave = (r) => String(r.responsableUsuario || r.responsable || '').toLowerCase();
  const antes = responsablesDe(doc);
  const nombresAntes = nombresResponsables(doc);
  Object.assign(doc.header, resp, { otrosResponsables: otros });
  const ahora = responsablesDe(doc);
  const entran = ahora.filter((r) => !antes.some((a) => clave(a) === clave(r)));
  const salen = antes.filter((a) => !ahora.some((r) => clave(r) === clave(a)));
  if (nombresAntes !== nombresResponsables(doc)) log(doc, req.user, `Cambió ${ahora.length > 1 ? 'a los responsables' : 'al responsable'}: ${nombresAntes || 'sin asignar'} → ${nombresResponsables(doc)}`);
  await saveCapa(doc);
  const label = flowOf(doc).label;
  const fase = pasoActual(doc);
  const vence = fase && !['verificacion', 'aprobacion'].includes(fase.kind) && doc.steps[fase.key]?.fechaCompromiso
    ? ` La fase en curso es ${fase.short} · ${fase.title} y vence el ${fmtFecha(doc.steps[fase.key].fechaCompromiso)}.` : '';
  if (entran.length) await avisarAsignados(doc, req.user, entran, `${req.user.nombre} te asignó como responsable de la ${label} ${doc.folio}.${vence}`);
  for (const r of salen) {
    if (!r.responsableCorreo || ahora.some((x) => String(x.responsableCorreo).toLowerCase() === String(r.responsableCorreo).toLowerCase())) continue;
    await avisar({ para: [r.responsableCorreo], titulo: `${doc.folio} · Ya no eres responsable`, mensaje: `${req.user.nombre} cambió al responsable de la ${label} ${doc.folio}: ahora ${ahora.length > 1 ? 'son' : 'es'} ${nombresResponsables(doc)}. Ya no necesitas llenarla.`, doc });
  }
  res.json(doc);
});

/**
 * Cambiar de responsable en VARIAS CAPAs a la vez (de un usuario a otro, por número de empleado). Solo las abiertas.
 * Sin confirmar: solo regresa la lista de las que cambiarían. Confirmado: hace el mismo cambio que «Cambiar» en cada una
 * (queda en su historial) y manda UN solo correo al que entra (con la lista) y UNO al que sale.
 * Lo usa server/cambiar-responsable-lote.js (comando para correr en el servidor).
 */
app.post('/api/responsables/cambio-lote', auth, async (req, res) => {
  if (req.user.rol !== 'admin' && !CREAN_CAPAS.includes(req.user.rol)) return fail(res, 403, 'Solo quien emite las CAPAs (o el administrador) puede cambiar al responsable.');
  const b = req.body || {};
  const de = await datosResponsable(b.de);
  const nuevo = await datosResponsable(b.a);
  if (!de) return fail(res, 400, `No se encontró al usuario ${b.de || ''} (el responsable actual).`);
  if (!nuevo) return fail(res, 400, `No se encontró al usuario ${b.a || ''} (el nuevo responsable).`);
  if (de.responsableUsuario.toLowerCase() === nuevo.responsableUsuario.toLowerCase()) return fail(res, 400, 'Es la misma persona.');
  const mismo = (r, u) => String(r.responsableUsuario || '').toLowerCase() === u.responsableUsuario.toLowerCase();
  const ids = (await allCapas()).filter((d) => !d.cerrada && responsablesDe(d).some((r) => mismo(r, de))).map((d) => d.id).reverse();
  const resumen = (d) => ({ id: d.id, folio: d.folio, descripcion: d.header.descripcion || '' });
  if (!b.confirmar) {
    const lista = [];
    for (const id of ids) lista.push(resumen(await getCapa(id)));
    return res.json({ de: de.responsable, a: nuevo.responsable, aTieneCorreo: !!nuevo.responsableCorreo, capas: lista });
  }
  const sinCorreo = await correoResponsable(nuevo, b.correo);
  if (sinCorreo) return fail(res, 400, sinCorreo);
  const hechas = [];
  for (const id of ids) {
    await enTurno(claveCapa(id), async () => {
      const doc = await getCapa(id);
      if (!doc || doc.cerrada || !responsablesDe(doc).some((r) => mismo(r, de))) return;
      const nombresAntes = nombresResponsables(doc);
      const h = doc.header;
      const otros = (Array.isArray(h.otrosResponsables) ? h.otrosResponsables : []).filter((r) => !mismo(r, nuevo));
      if (mismo(h, de)) {
        Object.assign(h, nuevo, { otrosResponsables: otros });
      } else {
        const yaEsPrincipal = mismo(h, nuevo);
        h.otrosResponsables = otros.flatMap((r) => (mismo(r, de) ? (yaEsPrincipal ? [] : [{ ...nuevo }]) : [r]));
      }
      log(doc, req.user, `Cambió al responsable: ${nombresAntes} → ${nombresResponsables(doc)}`);
      await saveCapa(doc);
      const fase = pasoActual(doc);
      const vence = fase && !['verificacion', 'aprobacion'].includes(fase.kind) && doc.steps[fase.key]?.fechaCompromiso
        ? `fase en curso ${fase.short} · ${fase.title}, vence el ${fmtFecha(doc.steps[fase.key].fechaCompromiso)}` : '';
      hechas.push({ ...resumen(doc), label: flowOf(doc).label, vence, doc });
    });
  }
  if (hechas.length) {
    const lista = (conFecha) => `<ul style="margin:8px 0;padding-left:20px">${hechas.map((x) => `<li style="margin:4px 0"><a href="${esc(linkCapa(x.doc))}"><b>${esc(x.folio)}</b></a> · ${esc(x.descripcion.length > 110 ? `${x.descripcion.slice(0, 110)}…` : x.descripcion)}${conFecha && x.vence ? `<br><span style="color:#666">${esc(x.vence)}</span>` : ''}</li>`).join('')}</ul>`;
    const n = hechas.length === 1 ? 'la siguiente CAPA / 5W+2H' : `las siguientes ${hechas.length} CAPAs / 5W+2H`;
    // notificación en la campanita por cada una; correo, uno solo con la lista
    const cuantas = hechas.length === 1 ? '1 CAPA / 5W+2H' : `${hechas.length} CAPAs / 5W+2H`;
    const titEntra = `Se te asignó como responsable de ${cuantas}`;
    for (const x of hechas) await q('INSERT INTO notifications (email, titulo, mensaje, capa_id) VALUES ($1, $2, $3, $4)', [nuevo.responsableCorreo.toLowerCase(), `${x.folio} · Se te asignó como responsable`, `${req.user.nombre} te asignó como responsable de la ${x.label} ${x.folio} (antes: ${de.responsable}).`, x.id]);
    enviarCorreo({
      to: [nuevo.responsableCorreo],
      subject: titEntra,
      html: plantilla({ titulo: titEntra, mensaje: esc(`${req.user.nombre} te asignó como responsable de ${n} (antes estaban a cargo de ${de.responsable}).${await invitacion(nuevo.responsableUsuario)}`), extra: lista(true), url: APP_URL, boton: 'Abrir sistema' }),
    });
    if (de.responsableCorreo) {
      const titSale = `Ya no eres responsable de ${cuantas}`;
      for (const x of hechas) await q('INSERT INTO notifications (email, titulo, mensaje, capa_id) VALUES ($1, $2, $3, $4)', [de.responsableCorreo.toLowerCase(), `${x.folio} · Ya no eres responsable`, `${req.user.nombre} cambió al responsable de la ${x.label} ${x.folio}: ahora es ${nuevo.responsable}.`, x.id]);
      enviarCorreo({
        to: [de.responsableCorreo],
        subject: titSale,
        html: plantilla({ titulo: titSale, mensaje: esc(`${req.user.nombre} cambió al responsable de ${n}: ahora ${hechas.length === 1 ? 'está' : 'están'} a cargo de ${nuevo.responsable}. Ya no necesitas llenarlas.`), extra: lista(false), url: APP_URL, boton: 'Abrir sistema' }),
      });
    }
  }
  return res.json({ de: de.responsable, a: nuevo.responsable, cambiadas: hechas.map(({ doc, ...x }) => x) });
});

app.patch('/api/capas/:id/steps/:key', auth, withCapa, withStep, editaPaso, async (req, res) => {
  const { st, doc, def } = req;
  const b = req.body || {};
  if (b.data && typeof b.data === 'object') {
    const data = { ...b.data };
    // La verificación de cada actividad solo la cambia el verificador (rutas de abajo):
    // aquí se conserva lo que ya estaba guardado, aunque el responsable edite la tabla.
    const asignadas = [];
    for (const t of def.tablas || []) {
      if (!(t in data)) continue;
      const previas = Array.isArray(st.data?.[t]) ? st.data[t] : [];
      data[t] = conservarVerificacion(Array.isArray(data[t]) ? data[t] : [], previas, req.user);
      // eliminar acciones: únicamente Nadia (las vacías, agregadas por error, cualquiera que edite)
      if (!puedeEliminar(req.user)) {
        const siguen = new Set(data[t].map((a) => a.id));
        for (const a of previas) if (a?.id && !siguen.has(a.id) && filaConDatos(a)) data[t].push(a);
      }
      const quedan = new Set(data[t].map((a) => a.id));
      for (const a of previas) {
        if (a?.verificacion === 'Rechazado' && !quedan.has(a.id)) log(doc, req.user, `Eliminó la actividad rechazada «${a.actividad || 'sin nombre'}» (${def.short})`, a.verifComentario);
      }
      // actividades que ahora quedan a cargo de otra persona: se le avisa (una sola vez, al elegirla de la lista)
      const antes = new Map(previas.filter((a) => a?.id).map((a) => [a.id, a.usuario]));
      for (const a of data[t]) if (a.usuario && a.usuario !== antes.get(a.id) && a.usuario !== req.user.usuario) asignadas.push(a);
    }
    st.data = { ...st.data, ...data };
    for (const a of asignadas) await avisarAsignacion(req, a);
  }
  // Las fechas límite y de contestación NO se aceptan del usuario: las calcula / registra el servidor.
  await saveCapa(doc);
  res.json(doc);
});

const CAMPOS_VERIF = ['verificacion', 'verifComentario', 'verificadoPor', 'verificadoFecha', 'rechazoPrevio', 'huellaRechazo', 'corregidaFecha', 'corregidaPor', 'cumplidaFecha', 'cumplidaPor'];
/** ¿La fila ya tiene algo? (las vacías, agregadas por error, sí se pueden quitar) */
const filaConDatos = (a) => !!(String(a?.actividad || '').trim() || String(a?.responsable || '').trim() || soloArchivos(a?.evidencias).length);
/** Conserva la verificación de cada fila. Una Verificada no se puede cambiar ni quitar; una Rechazada se puede corregir o eliminar. */
function conservarVerificacion(nuevas, previas, user) {
  const prev = (Array.isArray(previas) ? previas : []).filter((a) => a?.id);
  const porId = new Map(prev.map((a) => [a.id, a]));
  const vistos = new Set();
  const out = [];
  for (const n of nuevas) {
    if (!n || typeof n !== 'object') continue;
    const a = { ...n, id: n.id && !vistos.has(n.id) ? n.id : nuevoIdFila() };
    vistos.add(a.id);
    const p = porId.get(a.id);
    if (p?.verificacion === 'Verificado') { out.push(p); continue; }
    for (const k of CAMPOS_VERIF) { if (p && p[k] !== undefined) a[k] = p[k]; else delete a[k]; }
    if (p) a.evidencias = mezclarEvidencias(p.evidencias, a.evidencias, user);
    if (!a.verificacion) a.verificacion = 'Pendiente';
    out.push(a);
  }
  for (const p of prev) if (p.verificacion === 'Verificado' && !vistos.has(p.id)) out.push(p);
  return out;
}

// ---------- verificación por paso (CAPA): únicamente el verificador ----------
/** Deja el paso con el resultado indicado: si se rechaza se reabre al responsable; si se corrige la marca, vuelve a quedar completado */
function ponerVerificacion(req, resultado, comentario = '') {
  const { doc, st } = req;
  if (resultado === 'Rechazado') {
    if (st.done) {
      st.antesRechazo = { fechaContestacion: st.fechaContestacion, completadoPor: st.completadoPor };
      st.done = false;
      st.fechaContestacion = null;
      st.completadoPor = null;
    }
  } else if (st.antesRechazo) {
    Object.assign(st, { done: true, ...st.antesRechazo });
    delete st.antesRechazo;
  }
  st.verificacion = resultado === 'Pendiente' ? null : { resultado, comentario, por: req.user.nombre, fecha: hoy() };
  // Una CAPA verificada con el paso D6 (anterior): si se toca una marca, se verifica con las reglas nuevas
  if (!todoVerificado(doc)) doc.verificacion = null;
}

/** Quién verificó por última vez alguna de estas actividades (con su firma, si la tiene) */
async function ultimoVerificador(filas) {
  const ultima = [...filas].filter((a) => a.verificadoPor).sort((a, b) => String(a.verificadoFecha).localeCompare(String(b.verificadoFecha))).pop();
  const u = ultima && await one('SELECT * FROM users WHERE nombre = $1 AND rol = $2', [ultima.verificadoPor, 'verificador']);
  return u || { nombre: ultima?.verificadoPor || 'Verificador', firma: null };
}
/**
 * Resultado de la verificación de un paso con actividades. El paso NO se reabre al rechazar una actividad:
 * sigue completado y la actividad la corrige su responsable, que la vuelve a enviar a verificación.
 */
async function resultadoFilas(req, verificador) {
  const { doc, def, st } = req;
  const filas = filasDe(def, st);
  // pasos que se reabrieron con la regla anterior: vuelven a quedar completados
  if (st.antesRechazo) { Object.assign(st, { done: true, ...st.antesRechazo }); delete st.antesRechazo; }
  const rech = filas.filter((a) => a.verificacion === 'Rechazado');
  const res = rech.length ? 'Rechazado' : filas.length && filas.every((a) => a.verificacion === 'Verificado') ? 'Verificado' : 'Pendiente';
  const quien = verificador || await ultimoVerificador(filas);
  st.verificacion = res === 'Pendiente' ? null : { resultado: res, comentario: rech.map((a) => `${a.actividad || 'Actividad'}: ${a.verifComentario}`).join(' · '), por: quien.nombre, fecha: hoy() };
  if (!todoVerificado(doc)) doc.verificacion = null;
  if (res === 'Verificado') await revisarTodoVerificado(req, quien);
}

/** Cuando ya quedó todo verificado: firma del verificador y del responsable, y aviso a los aprobadores */
async function revisarTodoVerificado(req, verificador = req.user) {
  const { doc } = req;
  if (doc.verificacion || !todoVerificado(doc)) return;
  const flow = flowOf(doc);
  doc.verificacion = { resultado: 'aprobado', comentario: '', por: verificador.nombre, fecha: hoy(), firma: verificador.firma || null, responsable: nombresResponsables(doc) };
  log(doc, verificador, `Verificó todos los pasos de la ${flow.label}`);
  await avisar({
    para: await correosRol('aprobador_final'),
    titulo: `${doc.folio} · Verificada, pendiente de tu aprobación`,
    mensaje: `${verificador.nombre} verificó todos los pasos de la ${doc.folio}. Ya puedes aprobar o rechazar la ${flow.label}.`,
    doc,
  });
  await avisar({ para: correosResponsables(doc), titulo: `${doc.folio} · Verificada`, mensaje: `${verificador.nombre} verificó todos los pasos. Ahora está en aprobación final.`, doc });
}

async function avisarRechazo(req, que, comentario, correos = [], siguiente = '') {
  const { doc, def } = req;
  await avisar({
    para: [...correosResponsables(doc), ...correos],
    titulo: `${doc.folio} · ${def.short} rechazado en verificación`,
    mensaje: `${req.user.nombre} rechazó ${que} de la ${doc.folio}. ${siguiente || `Corrige y vuelve a completar el paso ${def.short}.`}`,
    doc,
    extra: comentarioHtml(comentario),
  });
}

/** Al responsable de la actividad rechazada (si no es el mismo de la CAPA): su propio aviso, con lo que le toca hacer */
async function avisarRechazoAccion(req, acc, comentario) {
  const { doc, def } = req;
  const u = acc.usuario && await one('SELECT * FROM users WHERE LOWER(usuario) = LOWER($1) AND activo', [acc.usuario]);
  const correo = u?.email || acc.correo;
  if (!correo || correosResponsables(doc).some((c) => c.trim().toLowerCase() === String(correo).trim().toLowerCase())) return;
  await avisar({
    para: [correo],
    titulo: `${doc.folio} · Se rechazó tu actividad`,
    mensaje: `${req.user.nombre} rechazó tu actividad «${acc.actividad || 'sin nombre'}» de la ${doc.folio} (${def.short} · ${def.title}). Revisa el motivo, sube la evidencia corregida y presiona «Enviar corrección» en tu actividad para que se verifique de nuevo.`,
    doc,
    extra: comentarioHtml(comentario),
  });
}

function puedeVerificarPaso(req, res, next) {
  const { doc, def } = req;
  if (!def.verifica) return fail(res, 400, 'Este paso no lleva verificación.');
  if (!verificable(doc, def)) return fail(res, 400, 'Este paso se verifica hasta que el responsable lo complete.');
  next();
}
function leerVerif(req, res) {
  const resultado = req.body?.resultado;
  const comentario = String(req.body?.comentario || '').trim();
  if (!VERIF_OPCIONES.includes(resultado)) { fail(res, 400, 'Valor de verificación no válido.'); return null; }
  if (resultado === 'Rechazado' && !comentario) { fail(res, 400, 'Escribe el motivo del rechazo.'); return null; }
  return { resultado, comentario };
}

/** Verificación de un paso completo (D1-D2, D4, o D3/D5 si no tienen actividades) */
app.patch('/api/capas/:id/steps/:key/verificacion', auth, roles('verificador'), withCapa, noCerrada, withStep, puedeVerificarPaso, async (req, res) => {
  const { def, st, doc } = req;
  const v = leerVerif(req, res);
  if (!v) return undefined;
  if (filasDe(def, st).length) return fail(res, 400, 'Aquí se verifica cada actividad por separado.');
  ponerVerificacion(req, v.resultado, v.comentario);
  log(doc, req.user, `${v.resultado === 'Rechazado' ? 'Rechazó' : v.resultado === 'Verificado' ? 'Verificó' : 'Quitó la verificación de'} ${def.short} · ${def.title}`, v.comentario);
  if (v.resultado === 'Rechazado') await avisarRechazo(req, `el paso ${def.short} · ${def.title}`, v.comentario);
  await revisarTodoVerificado(req);
  await saveCapa(doc);
  return res.json(doc);
});

/** Verificación de UNA actividad (D3 y D5). El resultado del paso sale de sus actividades. */
app.patch('/api/capas/:id/steps/:key/acciones/:accId/verificacion', auth, roles('verificador'), withCapa, noCerrada, withStep, puedeVerificarPaso, async (req, res) => {
  const { def, st, doc } = req;
  if (!def.tablas) return fail(res, 400, 'Este paso no tiene actividades.');
  const v = leerVerif(req, res);
  if (!v) return undefined;
  const filas = filasDe(def, st);
  const acc = filas.find((a) => a.id === req.params.accId);
  if (!acc) return fail(res, 404, 'No se encontró la actividad.');
  if (v.resultado !== 'Pendiente' && !acc.cumplidaFecha && acc.verificacion === 'Pendiente') {
    return fail(res, 400, `Aún falta que ${acc.responsable || 'su responsable'} suba la evidencia y complete la acción.`);
  }
  acc.verificacion = v.resultado;
  acc.verifComentario = v.resultado === 'Rechazado' ? v.comentario : '';
  acc.verificadoPor = v.resultado === 'Pendiente' ? null : req.user.nombre;
  acc.verificadoFecha = v.resultado === 'Pendiente' ? null : hoy();
  if (v.resultado === 'Rechazado') acc.huellaRechazo = huellaFila(acc);
  else delete acc.huellaRechazo;
  const nombre = `la actividad «${acc.actividad || 'sin nombre'}»`;
  log(doc, req.user, `${v.resultado === 'Rechazado' ? 'Rechazó' : v.resultado === 'Verificado' ? 'Verificó' : 'Quitó la verificación de'} ${nombre} (${def.short})`, v.comentario);
  await resultadoFilas(req, req.user);
  if (v.resultado === 'Rechazado') {
    const otro = !responsablesDe(doc).some((r) => esRespAccion({ usuario: r.responsableUsuario, email: r.responsableCorreo, nombre: r.responsable }, acc)) && acc.responsable;
    await avisarRechazo(req, `${nombre} (${def.short})`, v.comentario, [], otro
      ? `Queda como acción pendiente por resolver de ${acc.responsable}: sube la evidencia corregida y la envía de nuevo a verificación. Tú no necesitas hacer nada.`
      : `Sube la evidencia corregida (o modifica la actividad) y presiona «Enviar corrección» en la actividad. No necesitas volver a completar el paso ${def.short}.`);
    await avisarRechazoAccion(req, acc, v.comentario);
  }
  if (v.resultado === 'Verificado' && accionAjena(doc, acc)) {
    const u = acc.usuario && await one('SELECT * FROM users WHERE LOWER(usuario) = LOWER($1) AND activo', [acc.usuario]);
    await avisar({
      para: [...correosResponsables(doc), u?.email || acc.correo].filter(Boolean),
      titulo: `${doc.folio} · Acción verificada`,
      mensaje: `${req.user.nombre} verificó ${nombre} de ${acc.responsable || 'su responsable'} (${def.short} · ${def.title}).`,
      doc,
    });
  }
  await revisarTodoVerificado(req);
  await saveCapa(doc);
  return res.json(doc);
});

/** Archivos válidos (subidos al sistema) */
const soloArchivos = (lista) => (Array.isArray(lista) ? lista : []).filter((f) => f && typeof f.url === 'string' && /^\/uploads\/[\w.-]+$/.test(f.url));
/**
 * Evidencias de una actividad: cada quien solo quita los archivos que subió (el administrador, cualquiera).
 * Así, si el responsable de la CAPA guarda con la pantalla desactualizada, no se pierde lo que subió el de la actividad.
 */
function mezclarEvidencias(previas, nuevas, user) {
  const lista = soloArchivos(nuevas);
  if (user?.rol === 'admin') return lista;
  const urls = new Set(lista.map((f) => f.url));
  const ajenas = soloArchivos(previas).filter((f) => !urls.has(f.url) && f.subidoPor && f.subidoPor !== user?.nombre);
  return [...lista, ...ajenas];
}

/** Una acción completada a la que le quitaron toda la evidencia (y aún sin verificar) vuelve a quedar pendiente */
function sinEvidenciaPendiente(a) {
  if (a.cumplidaFecha && !soloArchivos(a.evidencias).length && (a.verificacion || 'Pendiente') === 'Pendiente') {
    delete a.cumplidaFecha;
    delete a.cumplidaPor;
  }
}

/** Aviso a la persona que quedó a cargo de una actividad */
async function avisarAsignacion(req, a) {
  const { doc, def } = req;
  const u = await one('SELECT * FROM users WHERE LOWER(usuario) = LOWER($1) AND activo', [a.usuario]);
  const correo = u?.email || a.correo;
  if (!correo) return;
  const flow = flowOf(doc);
  await avisar({
    para: [correo],
    titulo: `${doc.folio} · Se te asignó una actividad`,
    mensaje: `${req.user.nombre} te asignó una actividad en la ${doc.folio} (${def.short} · ${def.title})${a.actividad ? `: «${a.actividad}»` : ''}${a.fecha ? `, con fecha ${fmtFecha(a.fecha)}` : ''}. Puedes ver toda la ${flow.label} y subir ahí la evidencia de tu actividad.`,
    doc,
  });
}

/** Evidencia de UNA actividad: la sube su responsable (aunque no sea el responsable de la CAPA) */
app.patch('/api/capas/:id/steps/:key/acciones/:accId/evidencias', auth, withCapa, noCerrada, withStep, async (req, res) => {
  const { def, st, doc } = req;
  if (!def.tablas) return fail(res, 400, 'Este paso no tiene actividades.');
  const acc = filasDe(def, st).find((a) => a.id === req.params.accId);
  if (!acc) return fail(res, 404, 'No se encontró la actividad.');
  if (acc.verificacion === 'Verificado') return fail(res, 400, 'La actividad ya está verificada: su evidencia ya no se modifica.');
  const delCapa = !st.done && puedeEditar(req.user, doc, def);
  if (!subeEvidencia(req.user, doc, acc) && !delCapa) return fail(res, 403, 'Solo el responsable de esta actividad puede subir su evidencia.');
  if (!Array.isArray(req.body?.evidencias)) return fail(res, 400, 'Evidencia no válida.');
  const antes = new Set(soloArchivos(acc.evidencias).map((f) => f.url));
  acc.evidencias = mezclarEvidencias(acc.evidencias, req.body.evidencias, req.user);
  sinEvidenciaPendiente(acc);
  const nuevas = acc.evidencias.filter((f) => !antes.has(f.url)).length;
  if (nuevas) log(doc, req.user, `Subió evidencia${acc.verificacion === 'Rechazado' ? ' corregida' : ''} de la actividad «${acc.actividad || 'sin nombre'}» (${def.short})`);
  // Aviso (notificación y correo) al responsable de la CAPA cada vez que el de la actividad sube evidencia
  if (nuevas && !esResponsable(req.user, doc)) {
    const rechazada = acc.verificacion === 'Rechazado';
    const archivos = acc.evidencias.filter((f) => !antes.has(f.url)).map((f) => f.nombre).filter(Boolean);
    const que = `${archivos.length ? ` (${archivos.join(', ')})` : ''}`;
    await avisar({
      para: correosResponsables(doc),
      titulo: `${doc.folio} · ${rechazada ? 'Evidencia corregida' : 'Se subió evidencia'}`,
      mensaje: `${req.user.nombre} subió ${rechazada ? 'la evidencia corregida' : 'evidencia'}${que} de la actividad «${acc.actividad || 'sin nombre'}» (${def.short} · ${def.title}). ${rechazada ? 'Cuando la envíe como corregida, pasa de nuevo a verificación.' : `Puedes revisarla en la ${doc.folio}.`}`,
      doc,
    });
  }
  await saveCapa(doc);
  return res.json(doc);
});

const CAMPOS_FILA = ['actividad', 'responsable', 'usuario', 'correo', 'fecha'];
/**
 * Paso completado con actividades rechazadas: el responsable de la CAPA (o el administrador), sin reabrir el paso,
 * modifica SUS acciones (rechazadas o sin cumplir) y puede agregar acciones nuevas. Las de otras personas solo las ve:
 * las corrige quien las tiene. Eliminar acciones: únicamente Nadia (ruta DELETE de abajo); aquí solo se quitan renglones vacíos.
 */
app.patch('/api/capas/:id/steps/:key/rechazadas', auth, withCapa, noCerrada, withStep, async (req, res) => {
  const { def, st, doc } = req;
  if (!def.tablas || !st.done) return fail(res, 400, 'Este paso no tiene actividades rechazadas que corregir.');
  // ya verificado por Nadia (todas las acciones del paso): no se agrega ni modifica nada hasta que ella rechace alguna
  if (doc.verificacion || verifResultado(doc, def) === 'Verificado') return fail(res, 400, 'Nadia ya verificó todas las acciones de este paso: ya no se agregan ni modifican, salvo que ella rechace alguna.');
  if (req.user.rol !== 'admin' && !esResponsable(req.user, doc)) return fail(res, 403, SOLO_LECTURA);
  const data = req.body?.data || {};
  let cambios = 0;
  const asignadas = [];
  for (const t of def.tablas) {
    if (!Array.isArray(data[t])) continue;
    const nuevas = new Map(data[t].filter((n) => n?.id).map((n) => [n.id, n]));
    const previas = Array.isArray(st.data?.[t]) ? st.data[t] : [];
    const ids = new Set(previas.map((p) => p?.id));
    const out = [];
    for (const p of previas) {
      const n = nuevas.get(p.id);
      if (!n) {
        if (filaConDatos(p)) { out.push(p); continue; } // eliminar acciones: únicamente Nadia
        cambios += 1;
        if (filaConDatos(p)) log(doc, req.user, `Eliminó la actividad «${p.actividad || 'sin nombre'}» (${def.short})`, p.verifComentario);
        continue;
      }
      if (!respModificaAccion(doc, p)) { out.push(p); continue; }
      const a = { ...p };
      for (const k of CAMPOS_FILA) if (k in n) a[k] = typeof n[k] === 'string' ? n[k] : '';
      a.evidencias = mezclarEvidencias(p.evidencias, n.evidencias, req.user);
      sinEvidenciaPendiente(a);
      if (a.usuario && a.usuario !== p.usuario && a.usuario !== req.user.usuario) asignadas.push(a);
      out.push(a);
    }
    // acciones nuevas (por ejemplo, para atender el rechazo): quedan pendientes hasta que su responsable las cumple
    for (const n of data[t]) {
      if (!n || typeof n !== 'object' || (n.id && ids.has(n.id))) continue;
      const a = { id: typeof n.id === 'string' && /^[\w-]{4,40}$/.test(n.id) ? n.id : nuevoIdFila(), verificacion: 'Pendiente', agregadaTrasCompletar: true };
      for (const k of CAMPOS_FILA) a[k] = typeof n[k] === 'string' ? n[k] : '';
      a.evidencias = mezclarEvidencias([], n.evidencias, req.user);
      if (a.usuario && a.usuario !== req.user.usuario) asignadas.push(a);
      out.push(a);
      cambios += 1;
    }
    st.data = { ...st.data, [t]: out };
  }
  if (cambios) await resultadoFilas(req);
  for (const a of asignadas) await avisarAsignacion(req, a);
  await saveCapa(doc);
  return res.json(doc);
});

/** El responsable de una actividad rechazada la envía corregida: vuelve a verificación (el paso sigue completado) */
app.post('/api/capas/:id/steps/:key/acciones/:accId/corregir', auth, withCapa, noCerrada, withStep, async (req, res) => {
  const { def, st, doc } = req;
  const acc = filasDe(def, st).find((a) => a.id === req.params.accId);
  if (!acc) return fail(res, 404, 'No se encontró la actividad.');
  if (acc.verificacion !== 'Rechazado') return fail(res, 400, 'Esta actividad no está rechazada.');
  if (!enviaCorreccion(req.user, doc, def, acc)) return fail(res, 403, 'Solo el responsable de esta actividad la envía corregida.');
  if (!filaCorregida(acc)) return fail(res, 400, 'Primero sube la evidencia corregida (o que el responsable de la CAPA modifique la actividad).');
  acc.rechazoPrevio = { comentario: acc.verifComentario, por: acc.verificadoPor, fecha: acc.verificadoFecha };
  Object.assign(acc, { verificacion: 'Pendiente', verifComentario: '', verificadoPor: null, verificadoFecha: null, corregidaFecha: hoy(), corregidaPor: req.user.nombre });
  if (!acc.cumplidaFecha) Object.assign(acc, { cumplidaFecha: hoy(), cumplidaPor: req.user.nombre });
  delete acc.huellaRechazo;
  log(doc, req.user, `Corrigió la actividad «${acc.actividad || 'sin nombre'}» y la envió a verificación (${def.short})`);
  await resultadoFilas(req);
  const nombre = `la actividad «${acc.actividad || 'sin nombre'}» (${def.short} · ${def.title})`;
  await avisar({
    para: await correosRol('verificador'),
    titulo: `${doc.folio} · Actividad corregida, por verificar`,
    mensaje: `${req.user.nombre} corrigió ${nombre} de la ${doc.folio}. Está pendiente de tu verificación; tu fecha límite es ${fmtFecha(limiteVerificacion(doc, def))}.`,
    doc,
    extra: acc.rechazoPrevio.comentario ? comentarioHtml(`Motivo del rechazo anterior: ${acc.rechazoPrevio.comentario}`) : '',
  });
  if (!esResponsable(req.user, doc)) {
    await avisar({ para: correosResponsables(doc), titulo: `${doc.folio} · Actividad corregida`, mensaje: `${req.user.nombre} corrigió ${nombre} y la envió de nuevo a verificación.`, doc });
  }
  await saveCapa(doc);
  return res.json(doc);
});

/** El responsable de una acción, ya con su evidencia, la completa: pasa a verificación */
app.post('/api/capas/:id/steps/:key/acciones/:accId/completar', auth, withCapa, noCerrada, withStep, async (req, res) => {
  const { def, st, doc } = req;
  const acc = filasDe(def, st).find((a) => a.id === req.params.accId);
  if (!acc) return fail(res, 404, 'No se encontró la actividad.');
  if (acc.cumplidaFecha || acc.verificacion === 'Verificado') return fail(res, 400, 'Esta acción ya está completada.');
  if (!completaAccion(req.user, doc, def, acc)) return fail(res, 403, 'Solo el responsable de esta acción la completa.');
  if (!soloArchivos(acc.evidencias).length) return fail(res, 400, 'Primero sube la evidencia de la acción.');
  Object.assign(acc, { cumplidaFecha: hoy(), cumplidaPor: req.user.nombre });
  const nombre = `la acción «${acc.actividad || 'sin nombre'}» (${def.short} · ${def.title})`;
  log(doc, req.user, `Completó la acción «${acc.actividad || 'sin nombre'}» (${def.short})`);
  if (st.done && def.verifica) {
    await avisar({ para: await correosRol('verificador'), titulo: `${doc.folio} · Acción completada, por verificar`, mensaje: `${req.user.nombre} subió la evidencia y completó ${nombre} de la ${doc.folio}. Ya puedes verificarla.`, doc });
  }
  if (!esResponsable(req.user, doc)) {
    await avisar({ para: correosResponsables(doc), titulo: `${doc.folio} · Acción completada`, mensaje: `${req.user.nombre} subió la evidencia y completó ${nombre}.${st.done ? ' Pasa a verificación.' : ''}`, doc });
  }
  await saveCapa(doc);
  return res.json(doc);
});

/** Eliminar una acción (contención, plan de acción, tratamiento): únicamente Nadia (puedeEliminar) */
app.delete('/api/capas/:id/steps/:key/acciones/:accId', auth, withCapa, noCerrada, withStep, async (req, res) => {
  const { def, st, doc } = req;
  if (!puedeEliminar(req.user)) return fail(res, 403, 'Solo Nadia puede eliminar acciones.');
  const t = (def.tablas || []).find((x) => (Array.isArray(st.data?.[x]) ? st.data[x] : []).some((a) => a?.id === req.params.accId));
  if (!t) return fail(res, 404, 'No se encontró la actividad.');
  const acc = st.data[t].find((a) => a?.id === req.params.accId);
  st.data = { ...st.data, [t]: st.data[t].filter((a) => a?.id !== acc.id) };
  log(doc, req.user, `Eliminó la acción «${acc.actividad || 'sin nombre'}» (${def.short})`);
  if (st.done && def.verifica) await resultadoFilas(req, req.user.rol === 'verificador' ? req.user : undefined);
  await saveCapa(doc);
  return res.json(doc);
});

/** Evidencia de la verificación de un paso: la sube el verificador */
app.patch('/api/capas/:id/steps/:key/evidencia-verificacion', auth, roles('verificador'), withCapa, noCerrada, withStep, puedeVerificarPaso, async (req, res) => {
  const { st, doc, def } = req;
  // Solo el plan de acción (acciones correctivas y preventivas) lleva evidencia de la verificación
  if (def.key !== flowOf(doc).planKey) return fail(res, 400, 'Este paso solo se marca como verificado, sin evidencia.');
  const lista = req.body?.evidencias;
  if (!Array.isArray(lista)) return fail(res, 400, 'Evidencia no válida.');
  st.evidVerif = lista.filter((f) => f && /^\/uploads\/[\w.-]+$/.test(f.url || ''));
  await saveCapa(doc);
  return res.json(doc);
});

app.post('/api/capas/:id/steps/:key/complete', auth, withCapa, withStep, editaPaso, async (req, res) => {
  const { def, st, doc } = req;
  const flow = flowOf(doc);
  if (def.kind === 'verificacion' || def.kind === 'aprobacion') return fail(res, 400, 'Este paso se cierra aprobando o rechazando.');
  const falta = faltaParaCompletar(def, st);
  if (falta) return fail(res, 400, falta);
  st.done = true;
  st.fechaContestacion = hoy(); // siempre la fecha del servidor, no se puede manipular
  st.completadoPor = req.user.nombre;
  log(doc, req.user, `Completó ${def.short} · ${def.title}`);
  for (const a of filasDe(def, st)) {
    if (!a.cumplidaFecha && !accionAjena(doc, a) && soloArchivos(a.evidencias).length) Object.assign(a, { cumplidaFecha: hoy(), cumplidaPor: req.user.nombre });
  }
  const porCumplir = accionesPorCumplir(def, st);
  const esperan = porCumplir.length
    ? ` ${porCumplir.length === 1 ? 'Hay 1 acción' : `Hay ${porCumplir.length} acciones`} (${[...new Set(porCumplir.map((a) => a.responsable).filter(Boolean))].join(', ') || 'sin responsable'}) que aún no se cumple: la verificas cuando su responsable suba la evidencia y presione «Completar acción».` : '';
  if (def.verifica) {
    // Lo rechazado vuelve a quedar por verificar (se guarda el motivo anterior); lo Verificado se conserva
    const corregido = st.verificacion?.resultado === 'Rechazado' || !!doc.rechazo;
    delete st.antesRechazo;
    for (const a of filasDe(def, st)) {
      if (a.verificacion !== 'Rechazado') continue;
      a.rechazoPrevio = { comentario: a.verifComentario, por: a.verificadoPor, fecha: a.verificadoFecha };
      Object.assign(a, { verificacion: 'Pendiente', verifComentario: '', verificadoPor: null, verificadoFecha: null });
      delete a.huellaRechazo;
    }
    if (st.verificacion?.resultado === 'Rechazado') st.rechazoPrevio = st.verificacion;
    st.verificacion = null;
    if (def.key === flow.planKey) doc.rechazo = null;
    const filas = filasDe(def, st);
    const yaVerificado = filas.length > 0 && filas.every((a) => a.verificacion === 'Verificado');
    if (yaVerificado) {
      // Se eliminó la actividad rechazada y las que quedan ya estaban verificadas: no hay nada más que revisar
      const ultima = [...filas].sort((a, b) => String(a.verificadoFecha).localeCompare(String(b.verificadoFecha))).pop();
      const verificador = (ultima.verificadoPor && await one('SELECT * FROM users WHERE nombre = $1 AND rol = $2', [ultima.verificadoPor, 'verificador'])) || { nombre: ultima.verificadoPor || 'Verificador', firma: null };
      st.verificacion = { resultado: 'Verificado', comentario: '', por: verificador.nombre, fecha: hoy() };
      log(doc, { nombre: 'Sistema' }, `${def.short} quedó verificado: las actividades que quedan ya estaban verificadas`);
      await revisarTodoVerificado(req, verificador);
    }
    if (!yaVerificado) await avisar({
      para: await correosRol('verificador'),
      titulo: `${doc.folio} · ${def.short} por verificar`,
      mensaje: `${req.user.nombre} ${corregido ? 'corrigió y volvió a completar' : 'completó'} ${def.short} · ${def.title} de la ${doc.folio}. Tu fecha límite para verificarlo es ${fmtFecha(limiteVerificacion(doc, def))}.${esperan}`,
      doc,
    });
  }

  // El «Problema a analizar» (CAPA F4 / 5W+2H F3) queda fijo al completar el paso (ya no cambia aunque cambie el 5W+2H)
  if (def.problema) st.data = { ...st.data, problema: problemaAnalizar(doc), problemaAuto: false };

  if (def.kind === 'contencion' || def.kind === 'tratamiento') {
    const acciones = st.data?.acciones || [];
    const nombre = def.kind === 'contencion' ? 'acciones de contención' : 'acciones de tratamiento';
    await avisar({
      para: [...acciones.map((a) => a.correo), ...correosResponsables(doc)],
      titulo: `${doc.folio} · Se completaron las ${nombre}`,
      mensaje: `${req.user.nombre} completó las ${nombre} de la ${doc.folio} el ${fmtFecha(st.fechaContestacion)}. Estas son las acciones y sus responsables:`,
      doc,
      extra: tablaAcciones(acciones.map((a) => ({ ...a, fecha: fmtFecha(a.fecha), estatus: !a.cumplidaFecha && a.verificacion !== 'Verificado' ? 'Pendiente: subir evidencia y completar' : a.verificacion === 'Pendiente' || !a.verificacion ? 'Por verificar' : a.verificacion })), 'Estatus'),
    });
  }
  if (def.key === flow.planKey && flow.verifKey) {
    const corrigio = !!doc.rechazo;
    doc.rechazo = null;
    await avisar({
      para: await correosRol('verificador'),
      titulo: `${doc.folio} · Lista para verificación`,
      mensaje: `${req.user.nombre} ${corrigio ? 'corrigió y volvió a enviar' : 'completó'} el ${def.title.toLowerCase()} de la ${doc.folio}. Está pendiente de tu verificación.`,
      doc,
    });
  }
  await saveCapa(doc);
  res.json(doc);
});

/** Al reabrir un paso se vuelve a verificar desde cero */
function reiniciarVerificacion(doc, def) {
  const st = doc.steps[def.key];
  delete st.antesRechazo;
  st.verificacion = null;
  for (const a of filasDe(def, st)) { Object.assign(a, { verificacion: 'Pendiente', verifComentario: '', verificadoPor: null, verificadoFecha: null }); delete a.huellaRechazo; }
  doc.verificacion = null;
}

app.post('/api/capas/:id/steps/:key/reopen', auth, withCapa, withStep, async (req, res) => {
  const { def, st, doc } = req;
  if (def.kind === 'registro') return fail(res, 400, 'El registro no se puede reabrir.');
  // Un paso completado ya no lo modifica nadie: SOLO el administrador puede reabrirlo (queda en el historial)
  if (req.user.rol !== 'admin') return fail(res, 403, COMPLETADO);
  // CAPA cerrada: únicamente desde el paso de aprobación (cierre)
  if (doc.cerrada && def.kind !== 'aprobacion') return fail(res, 403, CERRADA);
  if (!st.done) return fail(res, 400, 'Este paso no está completado.');
  const eraCerrada = !!doc.cerrada;
  st.done = false;
  st.completadoPor = null;
  st.fechaContestacion = null; // se vuelve a registrar sola al completar de nuevo
  if (def.kind === 'aprobacion') { doc.cerrada = false; doc.fechaCierreReal = null; }
  if (def.verifica) reiniciarVerificacion(doc, def);
  log(doc, req.user, eraCerrada ? 'Reabrió la CAPA cerrada (administrador)' : `Reabrió ${def.short} · ${def.title}`);
  await saveCapa(doc);
  res.json(doc);
});

app.post('/api/capas/:id/aprobar', auth, roles('aprobador_final', 'admin'), withCapa, noCerrada, async (req, res) => {
  const doc = req.doc;
  const flow = flowOf(doc);
  const decision = req.body?.decision;
  const comentario = String(req.body?.comentario ?? '');
  if (!['aprobada', 'rechazada'].includes(decision)) return fail(res, 400, 'Decisión no válida.');
  if (decision === 'rechazada' && !comentario.trim()) return fail(res, 400, 'Escribe el motivo del rechazo.');
  if (!decisionVerificacion(doc)) return fail(res, 400, 'Primero debe quedar todo verificado por el verificador.');
  const st = doc.steps[flow.aprobKey];
  st.decision = { resultado: decision, comentario: comentario.trim(), por: req.user.nombre, fecha: hoy(), firma: decision === 'aprobada' ? req.user.firma : null };
  const involucrados = [...correosCapa(doc), ...await correosRol('verificador')];
  if (decision === 'aprobada') {
    st.done = true;
    st.fechaContestacion = st.decision.fecha;
    st.completadoPor = req.user.nombre;
    doc.cerrada = true;
    doc.fechaCierreReal = st.decision.fecha;
    doc.rechazo = null;
    log(doc, req.user, `Aprobó y cerró la ${flow.label}`, comentario);
    await avisar({ para: involucrados, titulo: `${doc.folio} · Aprobada y cerrada`, mensaje: `${req.user.nombre} aprobó la ${doc.folio}. La ${flow.label} queda cerrada.`, doc, extra: comentarioHtml(comentario) });
  } else {
    st.done = false;
    doc.cerrada = false;
    if (flow.verifKey) doc.steps[flow.verifKey].done = false;
    else reiniciarVerificacion(doc, flow.steps.find((x) => x.key === flow.planKey));
    doc.steps[flow.planKey].done = false;
    doc.rechazo = { etapa: 'Aprobación final', por: req.user.nombre, comentario: comentario.trim(), fecha: st.decision.fecha };
    log(doc, req.user, `Rechazó la ${flow.label}`, comentario);
    await avisar({ para: involucrados, titulo: `${doc.folio} · Rechazada en aprobación final`, mensaje: `${req.user.nombre} rechazó la ${doc.folio}. Se debe corregir el plan de acción y volver a verificar.`, doc, extra: comentarioHtml(comentario) });
  }
  await saveCapa(doc);
  res.json(doc);
});

/**
 * Ajuste de fechas (solo EDITAN_FECHAS: Nadia), para pasar al sistema las CAPAs que se llevaban a mano.
 * Emisión, contestación de los pasos completados y fecha de las acciones de pasos completados.
 * No manda correos ni avisos; queda en el historial. Las fechas límite se recalculan solas.
 */
app.patch('/api/capas/:id/fechas', auth, withCapa, async (req, res) => {
  if (!editaFechas(req.user)) return fail(res, 403, 'No tienes permiso para modificar las fechas.');
  const { doc } = req;
  const flow = flowOf(doc);
  const b = req.body || {};
  const t = hoy();
  const esFecha = (f) => typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) && fmtFecha(f) !== '—';
  const cambios = [];
  let em = doc.header.fechaEmision;
  if (b.fechaEmision !== undefined && b.fechaEmision !== em) {
    if (!esFecha(b.fechaEmision)) return fail(res, 400, 'La fecha de emisión no es válida.');
    if (b.fechaEmision > t) return fail(res, 400, 'La fecha de emisión no puede ser una fecha futura.');
    cambios.push(`emisión ${fmtFecha(em)} → ${fmtFecha(b.fechaEmision)}`);
    em = b.fechaEmision;
  }
  const cont = {};
  for (const [k, f] of Object.entries(b.contestacion || {})) {
    const def = flow.steps.find((s) => s.key === k);
    const st = doc.steps[k];
    if (!def || def.kind === 'registro' || !st?.done) return fail(res, 400, 'Solo se cambia la fecha de contestación de los pasos completados.');
    if (f === st.fechaContestacion) continue;
    if (!esFecha(f)) return fail(res, 400, `La fecha de contestación de ${def.short} no es válida.`);
    if (f > t) return fail(res, 400, `La fecha de contestación de ${def.short} no puede ser una fecha futura.`);
    cont[k] = f;
  }
  // ninguna contestación antes de la emisión
  for (const def of flow.steps) {
    const st = doc.steps[def.key];
    const f = cont[def.key] ?? st.fechaContestacion;
    if (def.kind !== 'registro' && st.done && f && f < em) return fail(res, 400, `La contestación de ${def.short} (${fmtFecha(f)}) quedaría antes de la emisión (${fmtFecha(em)}).`);
  }
  const acc = [];
  for (const a of Array.isArray(b.acciones) ? b.acciones : []) {
    const def = flow.steps.find((s) => s.key === a?.paso);
    if (!def?.tablas?.includes(a.tabla) || !doc.steps[def.key].done) return fail(res, 400, 'Solo se cambia la fecha de las acciones de pasos completados.');
    const row = (doc.steps[def.key].data?.[a.tabla] || []).find((r) => r?.id === a.id);
    if (!row) return fail(res, 404, 'No se encontró la acción.');
    if (a.fecha === (row.fecha || '')) continue;
    if (!esFecha(a.fecha)) return fail(res, 400, `La fecha de la acción «${row.actividad || 'sin nombre'}» no es válida.`);
    acc.push([def, row, a.fecha]);
  }
  for (const [k, f] of Object.entries(cont)) {
    const def = flow.steps.find((s) => s.key === k);
    const st = doc.steps[k];
    cambios.push(`contestación de ${def.short} ${fmtFecha(st.fechaContestacion)} → ${fmtFecha(f)}`);
    st.fechaContestacion = f;
    if (def.kind === 'aprobacion') {
      if (doc.cerrada) doc.fechaCierreReal = f;
      if (st.decision) st.decision.fecha = f;
    }
  }
  for (const [def, row, f] of acc) {
    cambios.push(`acción «${row.actividad || 'sin nombre'}» (${def.short}) ${fmtFecha(row.fecha)} → ${fmtFecha(f)}`);
    row.fecha = f;
  }
  if (!cambios.length) return res.json(doc);
  doc.header.fechaEmision = em;
  doc.steps[flow.steps[0].key].fechaContestacion = em;
  // silencioso: no aparece como aviso a quien tenga la CAPA abierta
  doc.historial = doc.historial || [];
  doc.historial.push({ fecha: new Date().toISOString(), usuario: req.user.nombre, accion: `Ajustó fechas: ${cambios.join('; ')}`, silencioso: true });
  await saveCapa(doc);
  return res.json(doc);
});

app.delete('/api/capas/:id', auth, withCapa, async (req, res) => {
  if (!puedeEliminar(req.user)) return fail(res, 403, 'No tienes permiso para eliminar CAPAs.');
  await q('DELETE FROM capas WHERE id = $1', [req.doc.id]);
  console.log(`[eliminada] ${req.doc.folio} por ${req.user.nombre} (${req.user.usuario})`);
  res.json({ ok: true });
});

// ---------- notificaciones y correos ----------
app.get('/api/notifications', auth, async (req, res) => {
  res.json(await q('SELECT * FROM notifications WHERE LOWER(email) = LOWER($1) ORDER BY id DESC LIMIT 40', [req.user.email]));
});
app.post('/api/notifications/read', auth, async (req, res) => {
  const { id } = req.body || {};
  if (id) await q('UPDATE notifications SET leida = TRUE WHERE id = $1 AND LOWER(email) = LOWER($2)', [Number(id) || 0, req.user.email]);
  else await q('UPDATE notifications SET leida = TRUE WHERE LOWER(email) = LOWER($1)', [req.user.email]);
  res.json({ ok: true });
});
app.get('/api/emails', auth, roles('admin'), async (req, res) => {
  res.json({ smtp: smtpActivo(), emails: await q('SELECT * FROM emails ORDER BY id DESC LIMIT 150') });
});

// ---------- recordatorios de pasos vencidos ----------
/** Recordatorio al verificador (solo a él) de los pasos cuya fecha límite de verificación ya pasó */
async function recordarVerificador(doc, t) {
  if (doc.ultimoRecVerif && diffDays(doc.ultimoRecVerif, t) < RECORDATORIO_CADA) return;
  const venc = porVerificar(doc).map((def) => [def, verifInfo(doc, def, t)]).filter(([, i]) => i.code === 'overdue');
  if (!venc.length) return;
  await avisar({
    para: await correosRol('verificador'),
    titulo: `${doc.folio} · Verificación vencida`,
    mensaje: `Sigue pendiente tu verificación en la ${doc.folio}: ${venc.map(([def, i]) => `${def.short} ${def.title} (vencía ${fmtFecha(i.limite)})`).join(', ')}.`,
    doc,
  });
  doc.ultimoRecVerif = t;
  await saveCapa(doc);
}

async function revisarVencidos() {
  const t = hoy();
  for (const { id } of await allCapas()) await enTurno(claveCapa(id), () => recordarCapa(id, t));
}
async function recordarCapa(id, t) {
  const doc = await getCapa(id);
  if (!doc || doc.cerrada || doc.demo) return;
  await recordarVerificador(doc, t);
  const venc = pasosVencidos(doc, t);
  if (!venc.length) return;
  if (doc.ultimoRecordatorio && diffDays(doc.ultimoRecordatorio, t) < RECORDATORIO_CADA) return;
  const dias = diffDays(doc.header.fechaEmision, t);
  const kinds = new Set(venc.map((s) => s.kind));
  const para = correosResponsables(doc);
  if (kinds.has('verificacion')) para.push(...await correosRol('verificador'));
  if (kinds.has('aprobacion')) para.push(...await correosRol('aprobador_final'));
  await avisar({
    para,
    titulo: `${doc.folio} · Han pasado ${dias} días y hay pasos sin llenar`,
    mensaje: `Han pasado ${dias} días desde la emisión de la ${doc.folio} y no se ha llenado: ${venc.map((s) => `${s.short} ${s.title} (vencía ${fmtFecha(doc.steps[s.key].fechaCompromiso)})`).join(', ')}.`,
    doc,
  });
  doc.ultimoRecordatorio = t;
  await saveCapa(doc);
}
const revisarSeguro = () => revisarVencidos().catch((e) => console.error('[recordatorios]', e.message));

// ---------- cliente compilado (npm run build) ----------
const DIST = path.join(__dirname, '..', 'dist');
if (fs.existsSync(DIST)) {
  // index.html sin caché: al actualizar el sistema, el navegador toma la versión nueva
  app.use('/assets', express.static(path.join(DIST, 'assets'), { maxAge: '1y', immutable: true }));
  app.use(express.static(DIST, { index: false }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || /^\/(api|assets|uploads|firmas)(\/|$)/.test(req.path)) return next();
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(DIST, 'index.html'));
  });
}
app.use('/api', (req, res) => fail(res, 404, 'Ruta no encontrada.'));
app.use((err, req, res, next) => {
  console.error(err);
  fail(res, 500, err.code === 'LIMIT_FILE_SIZE' ? 'El archivo supera 25 MB.' : 'Error interno del servidor.');
});

// ---------- arranque ----------
try {
  await initDb();
  await seed();
  await renombrarUsuarios();
  await asignarFirmasIniciales();
  await normalizarDocs();
} catch (e) {
  console.error(`\n  No se pudo conectar a PostgreSQL: ${e.message}\n  Revisa DATABASE_URL en .env y que el servicio de PostgreSQL esté encendido.\n`);
  process.exit(1);
}
setTimeout(revisarSeguro, 15_000);
setInterval(revisarSeguro, 60 * 60 * 1000);
// Limpieza de sesiones vencidas
setInterval(() => q('DELETE FROM sessions WHERE ultimo_uso < NOW() - make_interval(mins => $1)', [SESION_INACTIVA_MIN]).catch(() => {}), 30 * 60 * 1000);

app.listen(PORT, () => {
  console.log(`\n  ISP · CAPA  →  API en http://localhost:${PORT}`);
  console.log('  Base de datos: PostgreSQL');
  console.log(`  Correos: ${smtpActivo() ? 'SMTP activo' : 'modo simulado (configura SMTP en .env)'}\n`);
});
