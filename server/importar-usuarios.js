// Carga / actualiza los usuarios desde data/usuarios-iniciales.json (ese archivo NO va a git: trae datos personales).
//
//   node server/importar-usuarios.js                 (usa data/usuarios-iniciales.json)
//   node server/importar-usuarios.js otra-ruta.json
//
// - Empleados: entran con su número de control y la contraseña inicial (DEFAULT_PASSWORD, isp2026).
//   En su primer ingreso deben cambiarla y registrar su correo. Si ya existen, solo se actualizan
//   nombre, departamento y puesto (no se toca su contraseña, correo ni rol).
// - Especiales (administrador, verificador, aprobadores): con su usuario, rol y contraseña ya cifrada.
//   Si eran los usuarios de prueba (@isp.local) se convierten conservando su firma.
// - Los usuarios de prueba que ya no se usan (eliminarDemo) se borran.
// Se puede correr varias veces sin duplicar a nadie.
import './env.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { q, one, initDb, hashPass, pool, USUARIOS_RENOMBRADOS } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const archivo = process.argv[2] || path.join(__dirname, '..', 'data', 'usuarios-iniciales.json');
if (!fs.existsSync(archivo)) {
  console.error(`\n  No se encontró ${archivo}\n`);
  process.exit(1);
}
const datos = JSON.parse(fs.readFileSync(archivo, 'utf8'));
const DEFAULT_PASS = process.env.DEFAULT_PASSWORD || 'isp2026';

await initDb();
const cuenta = { nuevos: 0, actualizados: 0, convertidos: 0, especiales: 0, borrados: 0 };
const porUsuario = (u) => one('SELECT * FROM users WHERE LOWER(usuario) = LOWER($1)', [u]);

for (const e of datos.especiales || []) {
  // verificador y aprobadores ahora entran con su número de control, aunque el archivo traiga el usuario anterior
  if (USUARIOS_RENOMBRADOS[e.usuario.toLowerCase()]) e.usuario = USUARIOS_RENOMBRADOS[e.usuario.toLowerCase()];
  let u = await porUsuario(e.usuario);
  if (!u && e.legacyEmail) u = await one('SELECT * FROM users WHERE LOWER(email) = LOWER($1) AND usuario IS NULL', [e.legacyEmail]);
  const comunes = [e.nombre, e.usuario, e.numeroEmpleado || null, e.departamento || '', e.puesto || '', e.rol];
  if (!u) {
    await q('INSERT INTO users (nombre, usuario, numero_empleado, departamento, puesto, rol, pass, primera_vez) VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE)', [...comunes, e.passHash]);
    cuenta.especiales++;
  } else if (u.usuario && u.primera_vez && !u.ultimo_acceso) {
    // ya existía pero nunca ha entrado (ej. el administrador que crea el sistema en una base nueva): toma su contraseña
    await q('UPDATE users SET nombre = $1, usuario = $2, numero_empleado = $3, departamento = $4, puesto = $5, rol = $6, pass = $7, primera_vez = FALSE WHERE id = $8', [...comunes, e.passHash, u.id]);
    cuenta.actualizados++;
  } else if (!u.usuario) {
    // usuario de prueba convertido: contraseña nueva y sin el correo inventado (registra el suyo al entrar); conserva su firma
    await q('UPDATE users SET nombre = $1, usuario = $2, numero_empleado = $3, departamento = $4, puesto = $5, rol = $6, pass = $7, email = NULL, primera_vez = FALSE, activo = TRUE WHERE id = $8', [...comunes, e.passHash, u.id]);
    await q('DELETE FROM sessions WHERE user_id = $1', [u.id]);
    cuenta.convertidos++;
  } else {
    await q('UPDATE users SET nombre = $1, usuario = $2, numero_empleado = $3, departamento = $4, puesto = $5, rol = $6 WHERE id = $7', [...comunes, u.id]);
    cuenta.actualizados++;
  }
}

for (const e of datos.empleados || []) {
  const u = await porUsuario(e.usuario);
  if (u) {
    await q('UPDATE users SET nombre = $1, numero_empleado = $2, departamento = $3, puesto = $4 WHERE id = $5', [e.nombre, e.numeroEmpleado || e.usuario, e.departamento || '', e.puesto || '', u.id]);
    cuenta.actualizados++;
  } else {
    await q(
      "INSERT INTO users (nombre, usuario, numero_empleado, departamento, puesto, rol, pass, primera_vez) VALUES ($1, $2, $3, $4, $5, 'participante', $6, TRUE)",
      [e.nombre, e.usuario, e.numeroEmpleado || e.usuario, e.departamento || '', e.puesto || '', hashPass(DEFAULT_PASS)],
    );
    cuenta.nuevos++;
  }
}

if (datos.eliminarDemo?.length) {
  const r = await q('DELETE FROM users WHERE usuario IS NULL AND LOWER(email) = ANY($1) RETURNING id', [datos.eliminarDemo.map((x) => x.toLowerCase())]);
  cuenta.borrados = r.length;
}

const total = await one("SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE activo)::int AS activos, COUNT(*) FILTER (WHERE primera_vez OR email IS NULL)::int AS pendientes FROM users");
console.log(`\n  Usuarios cargados desde ${path.basename(archivo)}`);
console.log(`  Nuevos: ${cuenta.nuevos} · Actualizados: ${cuenta.actualizados} · Especiales nuevos: ${cuenta.especiales} · Convertidos de prueba: ${cuenta.convertidos} · Borrados de prueba: ${cuenta.borrados}`);
console.log(`  Total: ${total.n} (${total.activos} activos, ${total.pendientes} con primer ingreso pendiente)\n`);
await pool.end();
