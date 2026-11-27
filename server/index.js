import './env.js';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  q, one, initDb, UPLOADS_DIR, FIRMAS_DIR, asignarFirmasIniciales, hashPass, checkPass, getCapa, allCapas, insertCapa, saveCapa, nextFolio, seed,
  normalizarDocs,
} from './db.js';
import { enviarCorreo, plantilla, tablaAcciones, esc, smtpActivo } from './mail.js';
import {
  FLOWS, ROLES, HEADER_FIELDS, hoy, diffDays, fmtFecha, nuevoDoc, recalc, flowOf, pasosVencidos, correosCapa, puedeEditar,
  clasificacionesDe, VERIF_OPCIONES, VERIF_DIAS, addDays, nuevoIdFila, filasDe, faltaParaCompletar, verificable, verifInfo, porVerificar, todoVerificado, decisionVerificacion,
} from '../shared/flows.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
// Prefijo de la sub-aplicación en IIS (ej. /Acciones-Correctivas). En la laptop va vacío.
const BASE = (process.env.BASE_PATH || '').replace(/\/+$/, '');
const RECORDATORIO_CADA = Number(process.env.RECORDATORIO_CADA_DIAS || 1);

const app = express();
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
const pub = (u) => u && {
  id: u.id, nombre: u.nombre, email: u.email, departamento: u.departamento || '', puesto: u.puesto || '', rol: u.rol, activo: !!u.activo, firma: u.firma || null,
};
const fail = (res, code, error) => res.status(code).json({ error });
const linkCapa = (doc) => `${APP_URL}/capa/${doc.id}`;
const correosRol = async (...roles) => (await q('SELECT email FROM users WHERE activo AND rol = ANY($1)', [roles])).map((r) => r.email);
const userByEmail = (email) => one('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [String(email || '').trim()]);

function log(doc, user, accion, comentario) {
  doc.historial = doc.historial || [];
  doc.historial.push({ fecha: new Date().toISOString(), usuario: user?.nombre || 'Sistema', accion, comentario: comentario || undefined });
}

/** Notificación en la app + correo (el correo sale en segundo plano) */
async function avisar({ para, titulo, mensaje, doc, extra = '' }) {
  const lista = [...new Set((para || []).filter(Boolean).map((e) => e.trim().toLowerCase()))];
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
async function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const u = token && await one('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1 AND u.activo', [token]);
  if (!u) return fail(res, 401, 'Tu sesión expiró, vuelve a entrar.');
  req.user = pub(u);
  req.token = token;
  next();
}

const roles = (...rs) => (req, res, next) => (rs.includes(req.user.rol) ? next() : fail(res, 403, 'No tienes permiso para esta acción.'));
async function withCapa(req, res, next) {
  const doc = await getCapa(req.params.id);
  if (!doc) return fail(res, 404, 'No se encontró la CAPA.');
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
  if ('clasificacion' in b && b.clasificacion && !clasificacionesDe(tipo).includes(b.clasificacion)) {
    return `Clasificación no válida para ${FLOWS[tipo].label}. Opciones: ${clasificacionesDe(tipo).join(', ')}.`;
  }
  if ('fechaEmision' in b && b.fechaEmision) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.fechaEmision)) return 'Fecha de emisión no válida.';
    if (b.fechaEmision > hoy()) return 'La fecha de emisión no puede ser una fecha futura.';
  }
  return null;
}

// ---------- sesión ----------
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body || {};
  const u = await userByEmail(email);
  if (!u || !u.activo || !checkPass(password || '', u.pass)) return fail(res, 400, 'Correo o contraseña incorrectos.');
  const token = crypto.randomBytes(24).toString('hex');
  await q('INSERT INTO sessions (token, user_id) VALUES ($1, $2)', [token, u.id]);
  res.json({ token, user: pub(u) });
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
  if (String(nueva || '').length < 6) return fail(res, 400, 'La nueva contraseña debe tener al menos 6 caracteres.');
  await q('UPDATE users SET pass = $1 WHERE id = $2', [hashPass(nueva), u.id]);
  res.json({ ok: true });
});

// ---------- usuarios ----------
app.get('/api/users', auth, async (req, res) => res.json((await q('SELECT * FROM users ORDER BY nombre')).map(pub)));
app.post('/api/users', auth, roles('admin'), async (req, res) => {
  const { nombre, email, departamento = '', puesto = '', rol = 'participante', password } = req.body || {};
  if (!nombre?.trim() || !email?.trim()) return fail(res, 400, 'Nombre y correo son obligatorios.');
  if (!ROLES[rol]) return fail(res, 400, 'Rol no válido.');
  if (await userByEmail(email)) return fail(res, 400, 'Ya existe un usuario con ese correo.');
  const u = await one(
    'INSERT INTO users (nombre, email, departamento, puesto, rol, pass) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
    [nombre.trim(), email.trim(), departamento, puesto, rol, hashPass(password || process.env.DEFAULT_PASSWORD || 'isp2026')],
  );
  res.json(pub(u));
});
app.put('/api/users/:id', auth, roles('admin'), async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = $1', [Number(req.params.id) || 0]);
  if (!u) return fail(res, 404, 'Usuario no encontrado.');
  const b = req.body || {};
  if (b.rol && !ROLES[b.rol]) return fail(res, 400, 'Rol no válido.');
  if (b.email && b.email.trim().toLowerCase() !== u.email.toLowerCase() && await userByEmail(b.email)) {
    return fail(res, 400, 'Ya existe un usuario con ese correo.');
  }
  const activo = b.activo === undefined ? u.activo : !!b.activo;
  const upd = await one(
    'UPDATE users SET nombre = $1, email = $2, departamento = $3, puesto = $4, rol = $5, activo = $6 WHERE id = $7 RETURNING *',
    [b.nombre?.trim() || u.nombre, b.email?.trim() || u.email, b.departamento ?? u.departamento, b.puesto ?? u.puesto, b.rol || u.rol, activo, u.id],
  );
  if (b.password) await q('UPDATE users SET pass = $1 WHERE id = $2', [hashPass(b.password), u.id]);
  if (!activo) await q('DELETE FROM sessions WHERE user_id = $1', [u.id]);
  res.json(pub(upd));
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
app.use('/uploads', express.static(UPLOADS_DIR));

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
app.get('/api/capas', auth, async (req, res) => res.json(await allCapas()));
app.get('/api/folio', auth, async (req, res) => res.json({ folio: await nextFolio(req.query.tipo, req.query.fecha || hoy()) }));
app.get('/api/capas/:id', auth, withCapa, (req, res) => res.json(req.doc));

app.post('/api/capas', auth, async (req, res) => {
  const { tipo, header = {} } = req.body || {};
  if (!FLOWS[tipo]) return fail(res, 400, 'Tipo no válido.');
  if (!String(header.descripcion || '').trim()) return fail(res, 400, 'Describe la no conformidad.');
  const invalido = validaHeader(tipo, header);
  if (invalido) return fail(res, 400, invalido);
  const doc = nuevoDoc(tipo, header, req.user.nombre);
  doc.creadoPorEmail = req.user.email;
  doc.folio = await nextFolio(tipo, doc.header.fechaEmision);
  log(doc, req.user, `Registró la ${FLOWS[tipo].label}`);
  doc.id = await insertCapa(doc);
  const h = doc.header;
  await avisar({
    para: [h.responsableCorreo],
    titulo: `${doc.folio} · Se te asignó como responsable`,
    mensaje: `${req.user.nombre} registró la ${FLOWS[tipo].label} ${doc.folio} y te asignó como responsable. Fecha límite de cierre: ${fmtFecha(h.fechaCierre)}.`,
    doc,
    extra: comentarioHtml(h.descripcion),
  });
  res.json(await getCapa(doc.id));
});

app.patch('/api/capas/:id/header', auth, withCapa, editaRegistro, async (req, res) => {
  const doc = req.doc;
  const b = req.body || {};
  const antes = doc.header.responsableCorreo;
  const invalido = validaHeader(doc.tipo, b);
  if (invalido) return fail(res, 400, invalido);
  for (const k of HEADER_FIELDS) if (k in b) doc.header[k] = b[k];
  if (!doc.header.fechaEmision) doc.header.fechaEmision = hoy();
  const reg = doc.steps[flowOf(doc).steps[0].key];
  if ('fechaEmision' in b && reg.done) reg.fechaContestacion = doc.header.fechaEmision;
  recalc(doc);
  await saveCapa(doc);
  if ('responsableCorreo' in b && doc.header.responsableCorreo && doc.header.responsableCorreo !== antes) {
    await avisar({ para: [doc.header.responsableCorreo], titulo: `${doc.folio} · Se te asignó como responsable`, mensaje: `${req.user.nombre} te asignó como responsable de la ${doc.folio}.`, doc });
  }
  res.json(doc);
});

app.patch('/api/capas/:id/steps/:key', auth, withCapa, withStep, editaPaso, async (req, res) => {
  const { st, doc, def } = req;
  const b = req.body || {};
  if (b.data && typeof b.data === 'object') {
    const data = { ...b.data };
    // La verificación de cada actividad solo la cambia el verificador (rutas de abajo):
    // aquí se conserva lo que ya estaba guardado, aunque el responsable edite la tabla.
    for (const t of def.tablas || []) if (t in data) data[t] = conservarVerificacion(Array.isArray(data[t]) ? data[t] : [], st.data?.[t]);
    st.data = { ...st.data, ...data };
  }
  // Las fechas límite y de contestación NO se aceptan del usuario: las calcula / registra el servidor.
  await saveCapa(doc);
  res.json(doc);
});

const CAMPOS_VERIF = ['verificacion', 'verifComentario', 'verificadoPor', 'verificadoFecha', 'rechazoPrevio'];
/** Conserva la verificación de cada fila. Una Verificada no se puede cambiar ni quitar; una Rechazada se corrige, pero no se quita. */
function conservarVerificacion(nuevas, previas) {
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
    if (!a.verificacion) a.verificacion = 'Pendiente';
    out.push(a);
  }
  for (const p of prev) if (['Verificado', 'Rechazado'].includes(p.verificacion) && !vistos.has(p.id)) out.push(p);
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

/** Cuando ya quedó todo verificado: firma del verificador y del responsable, y aviso a los aprobadores */
async function revisarTodoVerificado(req) {
  const { doc } = req;
  if (doc.verificacion || !todoVerificado(doc)) return;
  doc.verificacion = { resultado: 'aprobado', comentario: '', por: req.user.nombre, fecha: hoy(), firma: req.user.firma || null, responsable: doc.header.responsable || '' };
  log(doc, req.user, 'Verificó todos los pasos de la CAPA');
  await avisar({
    para: await correosRol('aprobador_final'),
    titulo: `${doc.folio} · Verificada, pendiente de tu aprobación`,
    mensaje: `${req.user.nombre} verificó todos los pasos de la ${doc.folio}. Ya puedes aprobar o rechazar la CAPA.`,
    doc,
  });
  await avisar({ para: [doc.header.responsableCorreo], titulo: `${doc.folio} · Verificada`, mensaje: `${req.user.nombre} verificó todos los pasos. Ahora está en aprobación final.`, doc });
}

async function avisarRechazo(req, que, comentario, correos = []) {
  const { doc, def } = req;
  await avisar({
    para: [doc.header.responsableCorreo, ...correos],
    titulo: `${doc.folio} · ${def.short} rechazado en verificación`,
    mensaje: `${req.user.nombre} rechazó ${que} de la ${doc.folio}. Corrige y vuelve a completar el paso ${def.short}.`,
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
  acc.verificacion = v.resultado;
  acc.verifComentario = v.resultado === 'Rechazado' ? v.comentario : '';
  acc.verificadoPor = v.resultado === 'Pendiente' ? null : req.user.nombre;
  acc.verificadoFecha = v.resultado === 'Pendiente' ? null : hoy();
  const nombre = `la actividad «${acc.actividad || 'sin nombre'}»`;
  log(doc, req.user, `${v.resultado === 'Rechazado' ? 'Rechazó' : v.resultado === 'Verificado' ? 'Verificó' : 'Quitó la verificación de'} ${nombre} (${def.short})`, v.comentario);
  const rech = filas.filter((a) => a.verificacion === 'Rechazado');
  ponerVerificacion(
    req,
    rech.length ? 'Rechazado' : filas.every((a) => a.verificacion === 'Verificado') ? 'Verificado' : 'Pendiente',
    rech.map((a) => `${a.actividad || 'Actividad'}: ${a.verifComentario}`).join(' · '),
  );
  if (v.resultado === 'Rechazado') await avisarRechazo(req, `${nombre} (${def.short})`, v.comentario, [acc.correo]);
  await revisarTodoVerificado(req);
  await saveCapa(doc);
  return res.json(doc);
});

/** Evidencia de la verificación de un paso: la sube el verificador */
app.patch('/api/capas/:id/steps/:key/evidencia-verificacion', auth, roles('verificador'), withCapa, noCerrada, withStep, puedeVerificarPaso, async (req, res) => {
  const { st, doc } = req;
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
  if (def.verifica) {
    // Lo rechazado vuelve a quedar por verificar (se guarda el motivo anterior); lo Verificado se conserva
    const corregido = st.verificacion?.resultado === 'Rechazado' || !!doc.rechazo;
    delete st.antesRechazo;
    for (const a of filasDe(def, st)) {
      if (a.verificacion !== 'Rechazado') continue;
      a.rechazoPrevio = { comentario: a.verifComentario, por: a.verificadoPor, fecha: a.verificadoFecha };
      Object.assign(a, { verificacion: 'Pendiente', verifComentario: '', verificadoPor: null, verificadoFecha: null });
    }
    if (st.verificacion?.resultado === 'Rechazado') st.rechazoPrevio = st.verificacion;
    st.verificacion = null;
    if (def.key === flow.planKey) doc.rechazo = null;
    await avisar({
      para: await correosRol('verificador'),
      titulo: `${doc.folio} · ${def.short} por verificar`,
      mensaje: `${req.user.nombre} ${corregido ? 'corrigió y volvió a completar' : 'completó'} ${def.short} · ${def.title} de la ${doc.folio}. Tu fecha límite para verificarlo es ${fmtFecha(addDays(st.fechaContestacion, VERIF_DIAS))}.`,
      doc,
    });
  }

  if (def.kind === 'contencion' || def.kind === 'tratamiento') {
    const acciones = st.data?.acciones || [];
    const nombre = def.kind === 'contencion' ? 'acciones de contención' : 'acciones de tratamiento';
    await avisar({
      para: [...acciones.map((a) => a.correo), doc.header.responsableCorreo],
      titulo: `${doc.folio} · Se completaron las ${nombre}`,
      mensaje: `${req.user.nombre} completó las ${nombre} de la ${doc.folio} el ${fmtFecha(st.fechaContestacion)}. Estas son las acciones y sus responsables:`,
      doc,
      extra: def.kind === 'contencion'
        ? tablaAcciones(acciones.map((a) => ({ ...a, fecha: fmtFecha(a.fecha), estatus: a.verificacion || 'Pendiente' })), 'Verificación')
        : tablaAcciones(acciones.map((a) => ({ ...a, fecha: fmtFecha(a.fecha) }))),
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
  for (const a of filasDe(def, st)) Object.assign(a, { verificacion: 'Pendiente', verifComentario: '', verificadoPor: null, verificadoFecha: null });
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

app.post('/api/capas/:id/verificar', auth, roles('verificador', 'admin'), withCapa, noCerrada, async (req, res) => {
  const doc = req.doc;
  const flow = flowOf(doc);
  if (!flow.verifKey) return fail(res, 400, 'En la CAPA cada paso se verifica por separado.');
  const { resultado, comentario = '' } = req.body || {};
  if (!['aprobado', 'rechazado'].includes(resultado)) return fail(res, 400, 'Resultado no válido.');
  if (resultado === 'rechazado' && !comentario.trim()) return fail(res, 400, 'Escribe el motivo del rechazo.');
  const st = doc.steps[flow.verifKey];
  st.decision = { resultado, comentario: comentario.trim(), por: req.user.nombre, fecha: hoy(), firma: resultado === 'aprobado' ? req.user.firma : null, responsable: doc.header.responsable || '' };
  if (resultado === 'aprobado') {
    st.done = true;
    st.fechaContestacion = st.decision.fecha;
    st.completadoPor = req.user.nombre;
    doc.rechazo = null;
    log(doc, req.user, 'Verificó y aprobó el plan de acción', comentario);
    await avisar({
      para: await correosRol('aprobador_final'),
      titulo: `${doc.folio} · Verificada, pendiente de tu aprobación`,
      mensaje: `${req.user.nombre} verificó el plan de acción de la ${doc.folio}. Ya puedes aprobar o rechazar la ${flow.label}.`,
      doc,
      extra: comentarioHtml(comentario),
    });
    await avisar({ para: [doc.header.responsableCorreo], titulo: `${doc.folio} · Plan de acción verificado`, mensaje: `${req.user.nombre} verificó el plan de acción. Ahora está en aprobación final.`, doc, extra: comentarioHtml(comentario) });
  } else {
    st.done = false;
    doc.steps[flow.planKey].done = false;
    doc.rechazo = { etapa: 'Verificación', por: req.user.nombre, comentario: comentario.trim(), fecha: st.decision.fecha };
    log(doc, req.user, 'Rechazó el plan de acción en verificación', comentario);
    await avisar({
      para: [doc.header.responsableCorreo, ...correosCapa(doc)],
      titulo: `${doc.folio} · Plan de acción rechazado en verificación`,
      mensaje: `${req.user.nombre} rechazó el plan de acción de la ${doc.folio}. Corrige y vuelve a completar el paso.`,
      doc,
      extra: comentarioHtml(comentario),
    });
  }
  await saveCapa(doc);
  res.json(doc);
});

app.post('/api/capas/:id/aprobar', auth, roles('aprobador_final', 'admin'), withCapa, noCerrada, async (req, res) => {
  const doc = req.doc;
  const flow = flowOf(doc);
  const { decision, comentario = '' } = req.body || {};
  if (!['aprobada', 'rechazada'].includes(decision)) return fail(res, 400, 'Decisión no válida.');
  if (decision === 'rechazada' && !comentario.trim()) return fail(res, 400, 'Escribe el motivo del rechazo.');
  if (!decisionVerificacion(doc)) return fail(res, 400, 'Primero debe quedar todo verificado por el verificador.');
  const st = doc.steps[flow.aprobKey];
  st.decision = { resultado: decision, comentario: comentario.trim(), por: req.user.nombre, fecha: hoy(), firma: decision === 'aprobada' ? req.user.firma : null };
  const involucrados = [doc.header.responsableCorreo, ...correosCapa(doc), ...await correosRol('verificador')];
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

app.delete('/api/capas/:id', auth, roles('admin'), withCapa, async (req, res) => {
  await q('DELETE FROM capas WHERE id = $1', [req.doc.id]);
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
  for (const doc of await allCapas()) {
    if (doc.cerrada || doc.demo) continue;
    await recordarVerificador(doc, t);
    const venc = pasosVencidos(doc, t);
    if (!venc.length) continue;
    if (doc.ultimoRecordatorio && diffDays(doc.ultimoRecordatorio, t) < RECORDATORIO_CADA) continue;
    const dias = diffDays(doc.header.fechaEmision, t);
    const kinds = new Set(venc.map((s) => s.kind));
    const para = [doc.header.responsableCorreo];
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
  await asignarFirmasIniciales();
  await normalizarDocs();
} catch (e) {
  console.error(`\n  No se pudo conectar a PostgreSQL: ${e.message}\n  Revisa DATABASE_URL en .env y que el servicio de PostgreSQL esté encendido.\n`);
  process.exit(1);
}
setTimeout(revisarSeguro, 15_000);
setInterval(revisarSeguro, 60 * 60 * 1000);

app.listen(PORT, () => {
  console.log(`\n  ISP · CAPA  →  API en http://localhost:${PORT}`);
  console.log('  Base de datos: PostgreSQL');
  console.log(`  Correos: ${smtpActivo() ? 'SMTP activo' : 'modo simulado (configura SMTP en .env)'}\n`);
});
