/**
 * Cambiar de responsable en VARIAS CAPAs / 5W+2H a la vez (solo las abiertas), por número de empleado.
 *
 *   node server/cambiar-responsable-lote.js <responsable actual> <nuevo responsable> [dirección del sistema]
 *   ej.: node server/cambiar-responsable-lote.js 201647 204727
 *
 * Entra con tu usuario (administrador o quien emite CAPAs), muestra la lista de las que cambiarían y solo hace el
 * cambio si escribes SI. Cada CAPA queda con el cambio en su historial; al nuevo responsable le llega UN correo con
 * la lista, y al anterior otro avisándole que ya no las tiene. Usa la misma lógica que el botón «Cambiar».
 */
import readline from 'node:readline';

const [de, a, dirArg] = process.argv.slice(2);
if (!de || !a) {
  console.log('\n  Uso: node server/cambiar-responsable-lote.js <número del responsable actual> <número del nuevo responsable>');
  console.log('  Ej.: node server/cambiar-responsable-lote.js 201647 204727\n');
  process.exit(1);
}
const BASE = (dirArg || 'http://localhost/Acciones-Correctivas').replace(/\/$/, '');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const pregunta = (t) => new Promise((r) => rl.question(t, r));
// la contraseña no se muestra mientras se escribe
const secreta = (t) => new Promise((r) => {
  const escribir = rl._writeToOutput;
  rl._writeToOutput = (s) => { if (s.includes(t)) escribir.call(rl, t); };
  rl.question(t, (v) => { rl._writeToOutput = escribir; process.stdout.write('\n'); r(v); });
});

let token = '';
async function api(ruta, body) {
  const r = await fetch(`${BASE}/api${ruta}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Error ${r.status}`);
  return d;
}

try {
  console.log(`\n  Sistema: ${BASE}`);
  const usuario = (await pregunta('  Tu usuario (administrador o quien emite): ')).trim();
  const password = await secreta('  Tu contraseña: ');
  token = (await api('/login', { usuario, password })).token;

  const prev = await api('/responsables/cambio-lote', { de, a });
  console.log(`\n  De: ${prev.de}  →  A: ${prev.a}`);
  if (!prev.capas.length) {
    console.log(`  ${prev.de} no es responsable de ninguna CAPA / 5W+2H abierta. No hay nada que cambiar.\n`);
    process.exit(0);
  }
  console.log(`  Se cambiarían ${prev.capas.length} (solo las abiertas):\n`);
  for (const c of prev.capas) console.log(`   · ${c.folio}  ${c.descripcion.replace(/\s+/g, ' ').slice(0, 70)}`);
  let correo = '';
  if (!prev.aTieneCorreo) {
    console.log(`\n  ${prev.a} aún no registra su correo en el sistema.`);
    correo = (await pregunta(`  Escribe el correo de ${prev.a} para enviarle el aviso: `)).trim();
  }
  const ok = (await pregunta(`\n  ¿Hacer el cambio? Escribe SI para confirmar: `)).trim().toUpperCase();
  if (ok !== 'SI' && ok !== 'SÍ') {
    console.log('  No se cambió nada.\n');
    process.exit(0);
  }
  const res = await api('/responsables/cambio-lote', { de, a, correo, confirmar: true });
  console.log(`\n  ✓ Listo: ${res.cambiadas.length} cambiadas a ${res.a}.`);
  console.log(`  Se avisó por correo a ${res.a} (con la lista) y a ${res.de}.\n`);
  process.exit(0);
} catch (e) {
  console.log(`\n  ✗ ${e.message}\n`);
  process.exit(1);
} finally {
  rl.close();
}
