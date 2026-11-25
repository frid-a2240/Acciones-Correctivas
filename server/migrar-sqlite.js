// Migración única: copia los datos de data/capa.db (SQLite) a PostgreSQL.
// Uso: node server/migrar-sqlite.js
// Solo corre si PostgreSQL está vacío. Al terminar renombra el archivo SQLite como respaldo.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pool, q, one, initDb, DATA_DIR } from './db.js';

const archivo = path.join(DATA_DIR, 'capa.db');
if (!fs.existsSync(archivo)) {
  console.log('No hay base SQLite que migrar.');
  process.exit(0);
}

await initDb();
const yaHay = (await one('SELECT (SELECT COUNT(*) FROM users) + (SELECT COUNT(*) FROM capas) AS n')).n;
if (Number(yaHay) > 0) {
  console.log('PostgreSQL ya tiene datos; no se migra nada para no duplicar.');
  await pool.end();
  process.exit(0);
}

const lite = new DatabaseSync(archivo, { readOnly: true });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const users = lite.prepare('SELECT * FROM users').all();
  for (const u of users) {
    await client.query(
      'INSERT INTO users (id, nombre, email, departamento, puesto, rol, pass, activo) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [u.id, u.nombre, u.email, u.departamento || '', u.puesto || '', u.rol, u.pass, !!u.activo],
    );
  }
  const sesiones = lite.prepare('SELECT * FROM sessions').all();
  for (const s of sesiones) {
    await client.query('INSERT INTO sessions (token, user_id, creado) VALUES ($1, $2, $3)', [s.token, s.user_id, s.creado]);
  }
  const capas = lite.prepare('SELECT * FROM capas').all();
  for (const c of capas) {
    await client.query('INSERT INTO capas (id, folio, tipo, doc, actualizado) VALUES ($1, $2, $3, $4, $5)', [c.id, c.folio, c.tipo, JSON.parse(c.doc), c.actualizado]);
  }
  const ids = new Set(capas.map((c) => c.id));
  const notifs = lite.prepare('SELECT * FROM notifications').all();
  for (const n of notifs) {
    await client.query(
      'INSERT INTO notifications (id, email, titulo, mensaje, capa_id, leida, fecha) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [n.id, n.email, n.titulo, n.mensaje, ids.has(n.capa_id) ? n.capa_id : null, !!n.leida, n.fecha],
    );
  }
  const emails = lite.prepare('SELECT * FROM emails').all();
  for (const e of emails) {
    await client.query('INSERT INTO emails (id, para, asunto, html, estado, error, fecha) VALUES ($1, $2, $3, $4, $5, $6, $7)', [e.id, e.para, e.asunto, e.html, e.estado, e.error, e.fecha]);
  }
  // Ajustar los contadores para que los nuevos registros sigan después de los migrados
  for (const t of ['users', 'capas', 'notifications', 'emails']) {
    await client.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM ${t}), 1), (SELECT COUNT(*) > 0 FROM ${t}))`);
  }
  await client.query('COMMIT');
  console.log(`Migrado: ${users.length} usuarios, ${capas.length} CAPAs (${capas.map((c) => c.folio).join(', ')}), ${notifs.length} notificaciones, ${emails.length} correos, ${sesiones.length} sesiones.`);
} catch (e) {
  await client.query('ROLLBACK');
  console.error('Error en la migración, no se guardó nada:', e.message);
  process.exitCode = 1;
} finally {
  client.release();
  lite.close();
  await pool.end();
}

if (!process.exitCode) {
  for (const ext of ['', '-wal', '-shm']) {
    if (fs.existsSync(archivo + ext)) fs.renameSync(archivo + ext, path.join(DATA_DIR, `capa-sqlite-respaldo.db${ext}`));
  }
  console.log('El archivo SQLite quedó como respaldo en data/capa-sqlite-respaldo.db');
}
