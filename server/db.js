import pg from 'pg';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { FLOWS, AUDITORIA, nuevoDoc, addDays, hoy, recalc, nuevoIdFila, filasDe, huellaFila, problemaAnalizar } from '../shared/flows.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, '..', 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const FIRMAS_DIR = path.join(DATA_DIR, 'firmas');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(FIRMAS_DIR, { recursive: true });

if (!process.env.DATABASE_URL) {
  console.error('\n  Falta DATABASE_URL en el archivo .env (ver .env.example)\n');
  process.exit(1);
}

// Las fechas tipo DATE se devuelven como texto 'YYYY-MM-DD' (sin zona horaria)
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

/** Ejecuta una consulta y regresa las filas */
export async function q(sql, params = []) {
  const r = await pool.query(sql, params);
  return r.rows;
}
/** Regresa solo la primera fila (o undefined) */
export async function one(sql, params = []) {
  return (await q(sql, params))[0];
}

export async function initDb() {
  await q(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      nombre TEXT NOT NULL,
      email TEXT NOT NULL,
      departamento TEXT NOT NULL DEFAULT '',
      puesto TEXT NOT NULL DEFAULT '',
      rol TEXT NOT NULL DEFAULT 'participante',
      pass TEXT NOT NULL,
      activo BOOLEAN NOT NULL DEFAULT TRUE
    );
    -- Un correo por persona. Excepción: una cuenta de administrador puede compartir correo con la cuenta
    -- personal de esa misma persona (ej. admin.isp y su número de control). Entre administradores tampoco se repite.
    DROP INDEX IF EXISTS users_email_uq;
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_personal_uq ON users (LOWER(email)) WHERE rol <> 'admin';
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_admin_uq ON users (LOWER(email)) WHERE rol = 'admin';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS firma TEXT;
    -- Recuperar contraseña: código de 6 dígitos (se guarda cifrado), vigencia e intentos fallidos
    ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_hash TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_expira TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_intentos INTEGER NOT NULL DEFAULT 0;
    -- Entrada con usuario (número de control o usuario como n.valdez). El correo lo registra cada quien en su primer ingreso.
    ALTER TABLE users ADD COLUMN IF NOT EXISTS usuario TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS numero_empleado TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS primera_vez BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS ultimo_acceso TIMESTAMPTZ;
    ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS users_usuario_uq ON users (LOWER(usuario));

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      creado TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    -- última vez que se usó: la sesión se cierra sola tras un tiempo sin actividad
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS ultimo_uso TIMESTAMPTZ NOT NULL DEFAULT NOW();

    CREATE TABLE IF NOT EXISTS capas (
      id SERIAL PRIMARY KEY,
      folio TEXT NOT NULL UNIQUE,
      tipo TEXT NOT NULL,
      doc JSONB NOT NULL,
      actualizado TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL,
      titulo TEXT NOT NULL,
      mensaje TEXT,
      capa_id INTEGER REFERENCES capas(id) ON DELETE CASCADE,
      leida BOOLEAN NOT NULL DEFAULT FALSE,
      fecha TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS notifications_email_idx ON notifications (LOWER(email));

    CREATE TABLE IF NOT EXISTS emails (
      id SERIAL PRIMARY KEY,
      para TEXT NOT NULL,
      asunto TEXT NOT NULL,
      html TEXT,
      estado TEXT NOT NULL,
      error TEXT,
      fecha TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

/**
 * Asigna las firmas iniciales (data/firmas) a los usuarios que aún no tienen una.
 * Solo se usa la primera vez; después cada firma se administra desde Usuarios.
 */
export async function asignarFirmasIniciales() {
  const mapa = [
    ['204726', 'jesus.png'],
    ['202326', 'israel.png'],
    ['204851', 'nadia.png'],
  ];
  for (const [usuario, archivo] of mapa) {
    if (!fs.existsSync(path.join(FIRMAS_DIR, archivo))) continue;
    await q('UPDATE users SET firma = $1 WHERE LOWER(usuario) = $2 AND firma IS NULL', [`/firmas/${archivo}`, usuario]);
  }
}

/** Verificador y aprobadores: antes entraban con un usuario (n.valdez…); ahora con su número de control. */
export const USUARIOS_RENOMBRADOS = { 'n.valdez': '204851', 'j.samaniego': '204726', 'i.mojica': '202326' };

/** Cambia su usuario de entrada (si el número de control no lo tiene ya otra cuenta). Se corre en cada arranque. */
export async function renombrarUsuarios() {
  for (const [viejo, nuevo] of Object.entries(USUARIOS_RENOMBRADOS)) {
    const u = await one('SELECT id FROM users WHERE LOWER(usuario) = $1', [viejo]);
    if (!u) continue;
    if (await one('SELECT id FROM users WHERE LOWER(usuario) = $1', [nuevo])) {
      console.warn(`  Aviso: no se cambió el usuario ${viejo} a ${nuevo} porque ya existe otra cuenta con ${nuevo}.`);
      continue;
    }
    await q('UPDATE users SET usuario = $1, numero_empleado = COALESCE(numero_empleado, $1) WHERE id = $2', [nuevo, u.id]);
    console.log(`  Usuario ${viejo} ahora entra como ${nuevo}`);
  }
}

/** En las CAPAs, el responsable o el de una actividad guardado con el usuario anterior pasa al nuevo. */
function renombrarEnDoc(x) {
  if (Array.isArray(x)) { x.forEach(renombrarEnDoc); return; }
  if (!x || typeof x !== 'object') return;
  for (const [k, v] of Object.entries(x)) {
    if (typeof v === 'string' && /(^u|U)suario$/.test(k) && USUARIOS_RENOMBRADOS[v.toLowerCase()]) x[k] = USUARIOS_RENOMBRADOS[v.toLowerCase()];
    else if (v && typeof v === 'object') renombrarEnDoc(v);
  }
}

/**
 * Ajusta CAPAs guardadas con reglas anteriores (se corre en cada arranque; solo guarda si algo cambia):
 * - "No conformidad mayor/menor" en una CAPA ahora es "Hallazgo de auditoría · No conformidad …".
 * - Las fechas límite ya no se cambian a mano: se recalculan desde la emisión.
 */
export async function normalizarDocs() {
  for (const doc of await allCapas()) {
    const antes = JSON.stringify(doc);
    renombrarEnDoc(doc.header);
    renombrarEnDoc(doc.steps);
    const h = doc.header;
    if (doc.tipo === 'CAPA' && /^No conformidad (mayor|menor)$/i.test(h.clasificacion || '')) {
      h.clasificacion = `${AUDITORIA} · No conformidad ${h.clasificacion.split(' ').pop().toLowerCase()}`;
    }
    // 5W+2H: ya no existe F5 · Verificación; ahora cada paso (F2 a F4) se verifica al completarse, como en la CAPA.
    // Lo que tenía F5 se guarda aparte (legadoF5). Si ya estaba verificado, se conserva esa verificación.
    if (doc.tipo === 'W5H2' && doc.steps?.F5) {
      const f5 = doc.steps.F5;
      doc.legadoF5 = f5;
      delete doc.steps.F5;
      const dec = f5.done && f5.decision?.resultado === 'aprobado' ? f5.decision : null;
      if (dec && !doc.verificacion) doc.verificacion = { ...dec, responsable: dec.responsable || h.responsable || '', legado: true };
      for (const a of Array.isArray(doc.steps.F4?.data?.acciones) ? doc.steps.F4.data.acciones : []) {
        if (!a || typeof a !== 'object' || a.verificacion) continue;
        Object.assign(a, dec ? { verificacion: 'Verificado', verificadoPor: dec.por, verificadoFecha: dec.fecha } : { verificacion: 'Pendiente' });
      }
      // Ya verificado con F5: sus pasos quedan verificados con esa misma decisión
      if (dec) {
        for (const k of ['F2', 'F3', 'F4']) {
          const st = doc.steps[k];
          if (st?.done && !st.verificacion) st.verificacion = { resultado: 'Verificado', comentario: 'Verificado con el paso F5 anterior', por: dec.por, fecha: dec.fecha };
        }
      }
    }
    // Cada actividad lleva su id; en D3 y D5 también su verificación (la marca el verificador)
    for (const st of Object.values(doc.steps || {})) {
      for (const t of ['acciones', 'correctivas', 'preventivas']) {
        for (const a of Array.isArray(st?.data?.[t]) ? st.data[t] : []) if (a && typeof a === 'object' && !a.id) a.id = nuevoIdFila();
      }
    }
    // Actividad rechazada: el paso ya no se reabre. Los que se reabrieron con la regla anterior vuelven a quedar
    // completados; la actividad rechazada la corrige su responsable y la envía de nuevo a verificación.
    for (const def of (FLOWS[doc.tipo]?.steps || []).filter((x) => x.tablas)) {
      const st = doc.steps?.[def.key];
      const rech = filasDe(def, st).filter((a) => a.verificacion === 'Rechazado');
      if (!rech.length) continue;
      for (const a of rech) if (a.huellaRechazo == null) a.huellaRechazo = huellaFila(a);
      if (!st.done && st.antesRechazo) { Object.assign(st, { done: true, ...st.antesRechazo }); delete st.antesRechazo; }
    }
    if (doc.tipo === 'CAPA') {
      for (const def of FLOWS.CAPA.steps.filter((x) => x.tablas)) {
        for (const a of filasDe(def, doc.steps[def.key])) {
          if (a.verificacion === 'Verificada') a.verificacion = 'Verificado';
          if (a.verificacion === 'No efectiva') {
            a.verificacion = 'Pendiente';
            a.rechazoPrevio = { comentario: 'Marcada «No efectiva»', por: a.verificadoPor, fecha: a.verificadoFecha };
            a.verificadoPor = null; a.verificadoFecha = null;
          }
          if (!a.verificacion) a.verificacion = 'Pendiente';
        }
      }
      // CAPAs que ya se habían verificado con el paso D6 (que ya no existe): se conserva esa verificación.
      // Los datos de D6 se quedan guardados en el documento.
      const d6 = doc.steps.D6;
      if (!doc.verificacion && !doc.verifMigrada && d6?.done && d6.decision?.resultado === 'aprobado') {
        doc.verificacion = { ...d6.decision, responsable: h.responsable || '', legado: true };
        doc.verifMigrada = true;
      }
    }
    // Cada acción se cumple cuando su responsable sube la evidencia y presiona «Completar acción» (antes no existía).
    // Una sola vez, en pasos ya completados: cuentan como cumplidas las ya verificadas o rechazadas y las que ya tienen
    // evidencia. Las que no tienen evidencia quedan pendientes (también las del responsable de la CAPA).
    if (!doc.cumplidasMigradas) {
      for (const def of (FLOWS[doc.tipo]?.steps || []).filter((x) => x.tablas)) {
        const st = doc.steps?.[def.key];
        if (!st?.done) continue;
        for (const a of filasDe(def, st)) {
          if (a.cumplidaFecha) continue;
          const evid = (Array.isArray(a.evidencias) ? a.evidencias : []).filter((f) => f?.url);
          if (['Verificado', 'Rechazado'].includes(a.verificacion) || evid.length) {
            a.cumplidaFecha = evid.map((f) => f.fecha).filter(Boolean).sort().pop() || st.fechaContestacion || hoy();
            a.cumplidaPor = a.responsable || st.completadoPor || '';
          }
        }
      }
      doc.cumplidasMigradas = true;
    }
    // Antes, las acciones del responsable de la CAPA se daban por completadas al completar el paso aunque no tuvieran
    // evidencia. Una sola vez: las que siguen por verificar y no tienen evidencia vuelven a quedar pendientes, con su
    // botón «Completar acción» (las ya verificadas o rechazadas no se tocan).
    if (!doc.cumplidasConEvidencia) {
      for (const def of (FLOWS[doc.tipo]?.steps || []).filter((x) => x.tablas)) {
        for (const a of filasDe(def, doc.steps?.[def.key] || {})) {
          const evid = (Array.isArray(a.evidencias) ? a.evidencias : []).filter((f) => f?.url);
          if (a.cumplidaFecha && !evid.length && !['Verificado', 'Rechazado'].includes(a.verificacion)) {
            delete a.cumplidaFecha;
            delete a.cumplidaPor;
          }
        }
      }
      doc.cumplidasConEvidencia = true;
    }
    // Paso del problema a analizar ya completado (CAPA F4 / 5W+2H F3): queda fijo (ya no se toma en vivo del 5W+2H)
    const defProb = FLOWS[doc.tipo]?.steps.find((s) => s.problema);
    const sp = defProb && doc.steps[defProb.key];
    if (sp?.done && sp.data?.problemaAuto !== false) {
      sp.data = { ...sp.data, problema: problemaAnalizar(doc), problemaAuto: false };
    }
    recalc(doc);
    if (JSON.stringify(doc) !== antes) await saveCapa(doc);
  }
}

// ---------- Contraseñas ----------
export function hashPass(p) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(String(p), salt, 64).toString('hex')}`;
}
export function checkPass(p, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(String(p), salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- CAPAs ----------
const row2doc = (r) => r && { ...r.doc, id: r.id, folio: r.folio, tipo: r.tipo };
const sinId = ({ id, ...rest }) => rest;

export const getCapa = async (id) => {
  const n = Number(id);
  if (!Number.isInteger(n)) return undefined;
  return row2doc(await one('SELECT * FROM capas WHERE id = $1', [n]));
};
export const allCapas = async () => (await q('SELECT * FROM capas ORDER BY id DESC')).map(row2doc);

export async function insertCapa(doc) {
  const r = await one('INSERT INTO capas (folio, tipo, doc) VALUES ($1, $2, $3) RETURNING id', [doc.folio, doc.tipo, sinId(doc)]);
  return r.id;
}
export async function saveCapa(doc) {
  recalc(doc); // las fechas límite dependen del avance (verificación y aprobación): siempre al día
  await q('UPDATE capas SET doc = $1, folio = $2, actualizado = NOW() WHERE id = $3', [sinId(doc), doc.folio, doc.id]);
}

// Folios que NO se usan (al migrar, ese número no existe en físico): el sistema se los salta.
// Ej.: después de 5W2H-26-004 sigue 5W2H-26-006.
export const FOLIOS_OMITIDOS = ['5W2H-26-005'];

export async function nextFolio(tipo, fecha = hoy()) {
  const flow = FLOWS[tipo] || FLOWS.CAPA;
  const pre = `${flow.prefijo}-${String(fecha).slice(2, 4)}-`;
  const rows = await q('SELECT folio FROM capas WHERE folio LIKE $1', [`${pre}%`]);
  let n = rows.reduce((m, r) => Math.max(m, parseInt(r.folio.slice(pre.length), 10) || 0), 0) + 1;
  while (FOLIOS_OMITIDOS.includes(pre + String(n).padStart(3, '0'))) n += 1;
  return pre + String(n).padStart(3, '0');
}

// ---------- Datos iniciales (solo si la base está vacía) ----------
export async function seed() {
  if ((await one('SELECT COUNT(*)::int AS n FROM users')).n > 0) return;
  // Base nueva: solo un administrador con la contraseña inicial, que debe cambiar al entrar.
  // Los demás usuarios se cargan con: node server/importar-usuarios.js
  await q(
    "INSERT INTO users (nombre, usuario, departamento, puesto, rol, pass, primera_vez) VALUES ('Administrador ISP', 'admin.isp', 'Sistemas', 'Administrador del sistema', 'admin', $1, TRUE)",
    [hashPass(process.env.DEFAULT_PASSWORD || 'isp2026')],
  );

  if (process.env.SEED_DEMO === 'false') return;
  const t = hoy();
  // Demo 1: CAPA con contención vencida
  const a = nuevoDoc('CAPA', {
    fuente: 'Externa', clasificacion: `${AUDITORIA} · No conformidad mayor`,
    responsable: 'Participante Demo', responsableCorreo: 'participante@isp.local',
    departamento: 'Operaciones', puesto: 'Supervisor', emisor: 'Administrador SGI',
    referencia: 'Auditoría cliente', fechaEmision: addDays(t, -9),
    descripcion: '(DEMO) Durante la auditoría del cliente se detectó que no se cuenta con el registro de inspección de grúa del turno nocturno.',
  }, 'Administrador SGI');
  a.demo = true;
  a.folio = await nextFolio('CAPA', a.header.fechaEmision);
  a.steps.D1.done = true; a.steps.D1.fechaContestacion = addDays(t, -8); a.steps.D1.completadoPor = 'Participante Demo';
  a.steps.D1.data = {
    equipo: [
      { nombre: 'Participante Demo', departamento: 'Operaciones', puesto: 'Supervisor', correo: 'participante@isp.local' },
      { nombre: 'N. Valdez', departamento: 'Calidad', puesto: 'Verificador', correo: 'nvaldez@isp.local' },
    ],
    que: 'Falta registro de inspección de grúa', donde: 'Muelle 2', cuando: 'Turno nocturno',
  };
  a.historial.push({ fecha: new Date().toISOString(), usuario: 'Sistema', accion: 'CAPA de demostración creada' });
  await insertCapa(a);

  // Demo 2: 5W+2H esperando verificación
  const b = nuevoDoc('W5H2', {
    fuente: 'Interna', clasificacion: 'Observación',
    responsable: 'Participante Demo', responsableCorreo: 'participante@isp.local',
    departamento: 'Operaciones', puesto: 'Supervisor', emisor: 'N. Valdez',
    referencia: 'Recorrido 5S', fechaEmision: addDays(t, -16),
    descripcion: '(DEMO) Área de herramientas sin identificación ni orden según 5S.',
  }, 'N. Valdez');
  b.demo = true;
  b.folio = await nextFolio('W5H2', b.header.fechaEmision);
  b.steps.F2.done = true; b.steps.F2.fechaContestacion = addDays(t, -12); b.steps.F2.completadoPor = 'Participante Demo';
  b.steps.F2.data = { que: 'Herramientas sin identificar', donde: 'Taller de mantenimiento', cuanto: '12 herramientas' };
  b.steps.F3.done = true; b.steps.F3.fechaContestacion = addDays(t, -5); b.steps.F3.completadoPor = 'Participante Demo';
  b.steps.F3.data = { porques: ['Las herramientas no están identificadas.', 'No hay un lugar asignado para cada una.', '', '', ''] };
  b.steps.F4.done = true; b.steps.F4.fechaContestacion = addDays(t, -3); b.steps.F4.completadoPor = 'Participante Demo';
  b.steps.F4.data = { acciones: [{ actividad: 'Etiquetar y ordenar herramientas', responsable: 'Participante Demo', puesto: 'Supervisor', correo: 'participante@isp.local', fecha: addDays(t, -4), estatus: 'Completada' }] };
  b.historial.push({ fecha: new Date().toISOString(), usuario: 'Sistema', accion: '5W+2H de demostración creada' });
  await insertCapa(b);
}


