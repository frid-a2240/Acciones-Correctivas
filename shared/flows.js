// Configuración compartida (servidor y cliente) de los flujos CAPA y 5W+2H.
// Si cambian los días de algún paso, solo se edita aquí.

export const ROLES = {
  participante: 'Participante',
  verificador: 'Aprobador (Verificador)',
  aprobador_final: 'Aprobador final',
  admin: 'Administrador SGI',
};

// offset = días desde la fecha de emisión en que vence el paso (acumulado)
export const FLOWS = {
  CAPA: {
    key: 'CAPA',
    label: 'CAPA',
    nombre: 'Acción Correctiva / Acción Preventiva',
    descripcion: 'Análisis completo 8D: contención, causa raíz y plan de acción. Cada paso se verifica al completarse; al final se aprueba y cierra.',
    prefijo: 'CAPA',
    totalDias: 38,
    planKey: 'D5',
    verifKey: null, // la CAPA no tiene paso de verificación: cada paso con verifica:true se verifica al completarse
    aprobKey: 'D8',
    steps: [
      { key: 'D0', short: 'Emisión', title: 'Registro de la no conformidad', kind: 'registro', offset: 0 },
      { key: 'D1', short: 'F1-F2', title: 'Equipo y descripción del problema', kind: 'equipo', offset: 3, dias: 3, verifica: true },
      // verifDias: el verificador tiene solo 3 días para revisar la contención (en los demás pasos, VERIF_DIAS)
      { key: 'D3', short: 'F3', title: 'Acciones de contención', kind: 'contencion', offset: 3, dias: 3, verifica: true, verifDias: 3, tablas: ['acciones'] },
      // problema: de qué paso sale el resumen 5W+2H del «Problema a analizar»
      { key: 'D4', short: 'F4', title: 'Causa raíz', kind: 'causa', offset: 10, dias: 7, verifica: true, problema: 'D1' },
      { key: 'D5', short: 'F5', title: 'Plan de acción', kind: 'plan', offset: 24, dias: 14, verifica: true, tablas: ['correctivas', 'preventivas'], obligatorias: { correctivas: 'acción correctiva', preventivas: 'acción preventiva' } },
      // La fecha límite de la aprobación NO sale de la emisión: son APROB_DIAS después de que queda todo verificado
      { key: 'D8', short: 'Cierre', title: 'Aprobación y cierre', kind: 'aprobacion', offset: 38, dias: 2 },
    ],
  },


  W5H2: {
    key: 'W5H2',
    label: '5W+2H',
    nombre: 'Reporte de No Conformidad / Observación / Oportunidad de Mejora',
    descripcion: 'Análisis rápido 5W+2H con 5 porqués y acciones de tratamiento. Cada paso se verifica al completarse; al final se aprueba y cierra.',
    prefijo: '5W2H',
    // 28 días en total: F4 vence a los 14, el verificador tiene VERIF_DIAS (12) y la aprobación APROB_DIAS (2)
    totalDias: 28,
    planKey: 'F4',
    verifKey: null, // igual que la CAPA: cada paso se verifica al completarse (ya no hay paso F5 · Verificación)
    aprobKey: 'CIERRE',
    // Las claves internas (F1…F4) no cambian (están en los datos guardados); lo que se MUESTRA es `short`:
    // Emisión, F1 (5W+2H), F2 (5 porqués), F3 (tratamiento), Cierre
    steps: [
      { key: 'F1', short: 'Emisión', title: 'Registro', kind: 'registro', offset: 0 },
      { key: 'F2', short: 'F1', title: 'Análisis 5W+2H', kind: 'w5h2', offset: 7, dias: 7, verifica: true },
      { key: 'F3', short: 'F2', title: '5 porqués y causa raíz', kind: 'porques', offset: 14, dias: 7, verifica: true, problema: 'F2' },
      { key: 'F4', short: 'F3', title: 'Acciones de tratamiento', kind: 'tratamiento', offset: 14, dias: 7, verifica: true, tablas: ['acciones'], obligatorias: { acciones: 'acción de tratamiento' } },
      { key: 'CIERRE', short: 'Cierre', title: 'Aprobación y cierre', kind: 'aprobacion', offset: 28, dias: 2 },
    ],
  },
};

export const FUENTES = ['Interna', 'Externa'];
/** Fuentes permitidas por tipo: el 5W+2H solo es interno */
export const fuentesDe = (tipo) => (tipo === 'W5H2' ? ['Interna'] : FUENTES);
// Clasificaciones permitidas según el tipo. Un grupo se muestra como subtítulo en la lista.
export const AUDITORIA = 'Hallazgo de auditoría';
export const CLASIFICACIONES = {
  CAPA: [
    'Queja de cliente',
    { grupo: AUDITORIA, opciones: [`${AUDITORIA} · No conformidad mayor`, `${AUDITORIA} · No conformidad menor`] },
    'Inspección de calidad',
    'Incumplimiento de indicadores de desempeño',
  ],
  W5H2: ['Oportunidad de mejora', 'Observación'],
};

/** Lista plana de clasificaciones válidas para un tipo */
export const clasificacionesDe = (tipo) => (CLASIFICACIONES[tipo] || []).flatMap((c) => (typeof c === 'string' ? [c] : c.opciones));
/** ¿La clasificación es un hallazgo de auditoría (No conformidad mayor / menor)? */
export const esAuditoria = (clasificacion) => String(clasificacion || '').startsWith(AUDITORIA);
/** Fuente para mostrar: en hallazgos de auditoría dice "Auditoría interna / externa" */
export const fuenteTexto = (h = {}) => {
  if (!h.fuente) return '—';
  return esAuditoria(h.clasificacion) ? `Auditoría ${h.fuente.toLowerCase()}` : h.fuente;
};
export const ESTATUS_ACCION = ['Pendiente', 'En proceso', 'Completada'];
// Verificación de cada paso / actividad (D1 a D5): solo la marca el verificador. Rechazado lleva motivo.
export const VERIF_OPCIONES = ['Pendiente', 'Verificado', 'Rechazado'];
// Días que tiene el verificador para verificar cada paso (CAPA). Se cuentan desde la fecha límite del paso;
// si el paso se completó después, o alguna de sus acciones tiene fecha posterior (ej. espera de material),
// desde la fecha más tardía. Ver baseVerificacion().
export const VERIF_DIAS = 12;
// Días que tienen los aprobadores finales para aprobar y cerrar, desde que queda todo verificado (CAPA)
export const APROB_DIAS = 2;
/** Identificador corto para cada fila de una tabla de acciones */
export const nuevoIdFila = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const SEIS_M = [
  ['maquinaria', 'Maquinaria'],
  ['metodo', 'Método'],
  ['manoObra', 'Mano de obra'],
  ['materiales', 'Materiales'],
  ['medioAmbiente', 'Medio ambiente'],
  ['mediciones', 'Mediciones'],
];

// Causas por espina del diagrama de pescado (D4)
export const MAX_CAUSAS = 3;
/** Causas de una M como lista (al menos un espacio). Antes se guardaba un solo texto. */
export const causasDe = (ish, k) => {
  const v = ish?.[k];
  const lista = (Array.isArray(v) ? v : [v]).map((x) => (typeof x === 'string' ? x : '')).slice(0, MAX_CAUSAS);
  return lista.length ? lista : [''];
};
export const hayCausas = (ish) => SEIS_M.some(([k]) => causasDe(ish, k).some((c) => c.trim()));

// [clave, pregunta, ejemplo (placeholder), qué se escribe ahí]
export const PREGUNTAS_5W2H = [
  ['que', '¿Qué?', 'Ej. Falta el registro de inspección de la grúa', 'Qué pasó exactamente: el problema, defecto o falla que se encontró'],
  ['porque', '¿Por qué?', 'Ej. Incumple el procedimiento de inspección diaria', 'Por qué es un problema: qué requisito, norma o especificación no se cumple; no es causa raíz'],
  ['donde', '¿Dónde?', 'Ej. Muelle 2, área de maniobras', 'Dónde se detectó: área, proceso, equipo o lugar'],
  ['cuando', '¿Cuándo?', 'Ej. 12-nov-2026, turno nocturno', 'Cuándo ocurrió o se detectó: fecha, turno u hora'],
  ['quien', '¿Quién?', 'Ej. Auditor del cliente; afecta a Operaciones', 'Quién lo detectó y a quién afecta: persona, área o cliente'],
  ['como', '¿Cómo?', 'Ej. Durante la auditoría del cliente', 'Cómo se detectó o cómo ocurrió: inspección, auditoría, queja, recorrido…'],
  ['cuanto', '¿Cuánto?', 'Ej. 3 registros faltantes en una semana', 'Cuánto: cantidad, magnitud, frecuencia o costo del problema'],
];

// ---------- Problema a analizar: resumen automático de las respuestas 5W+2H ----------
// CAPA: F1-F2 (D1) → F4 · Causa raíz (D4).  5W+2H: F2 → F3 · 5 porqués y causa raíz.
/** Resumen de las respuestas 5W+2H: una línea por pregunta contestada ("Qué: …") */
export function resumen5W2H(data = {}) {
  return PREGUNTAS_5W2H
    .map(([k, l]) => [l.replace(/[¿?]/g, ''), String(data?.[k] || '').trim()])
    .filter(([, v]) => v)
    .map(([l, v]) => `${l}: ${v}`)
    .join('\n');
}
/** Paso que lleva el «Problema a analizar» (CAPA: D4 · 5W+2H: F3) */
export const pasoProblema = (doc) => FLOWS[doc?.tipo]?.steps.find((s) => s.problema) || null;
/** Paso de donde sale el resumen 5W+2H (CAPA: D1 · 5W+2H: F2) */
export const pasoFuenteProblema = (doc) => FLOWS[doc?.tipo]?.steps.find((s) => s.key === pasoProblema(doc)?.problema) || null;
/** ¿El problema lo ajustaron a mano? (entonces ya no se toma del resumen 5W+2H) */
export const problemaManual = (data = {}) => data.problemaAuto === false || (data.problemaAuto === undefined && !!data.problema);
/** Texto automático: el resumen 5W+2H (o la descripción detallada de las CAPAs anteriores a este cambio) */
export const problemaAuto = (doc) => {
  const src = doc?.steps?.[pasoProblema(doc)?.problema]?.data;
  return resumen5W2H(src) || src?.descripcionDetallada || '';
};
/** Texto del «Problema a analizar» */
export function problemaAnalizar(doc) {
  const data = doc?.steps?.[pasoProblema(doc)?.key]?.data || {};
  if (problemaManual(data)) return data.problema;
  return problemaAuto(doc) || data.problema || '';
}

export const HEADER_FIELDS = [
  'fuente', 'clasificacion', 'responsable', 'responsableUsuario', 'responsableCorreo', 'departamento', 'puesto', 'otrosResponsables',
  'emisor', 'referencia', 'fechaEmision', 'descripcion', 'evidencias',
];
// La fecha límite de cierre (header.fechaCierre) NO está aquí: siempre la calcula el sistema.

// ---------- Fechas (siempre 'YYYY-MM-DD', hora local) ----------
const pad = (n) => String(n).padStart(2, '0');
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const hoy = () => toISO(new Date());
const parse = (iso) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
export function addDays(iso, n) {
  const d = parse(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
/** días de a → b (positivo si b es posterior) */
export function diffDays(a, b) {
  return Math.round((parse(b) - parse(a)) / 86400000);
}
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** 'YYYY-MM-DD' → '11-sep-2026' (el mes siempre con nombre) */
export function fmtFecha(iso, conAnio = true) {
  if (!iso) return '—';
  const d = parse(iso);
  if (isNaN(d)) return '—';
  return `${pad(d.getDate())}-${MESES[d.getMonth()]}${conAnio ? '-' + d.getFullYear() : ''}`;
}
/** Fecha y hora (timestamp) → '11-sep-2026 14:05' */
export function fmtFechaHora(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d)) return '—';
  return `${pad(d.getDate())}-${MESES[d.getMonth()]}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------- Documento CAPA ----------
export const flowOf = (doc) => FLOWS[doc.tipo];

export function nuevoDoc(tipo, header = {}, creadoPor = '') {
  const flow = FLOWS[tipo];
  const h = {
    fuente: 'Interna', clasificacion: '', responsable: '', responsableCorreo: '', departamento: '',
    puesto: '', emisor: creadoPor, referencia: '', fechaEmision: hoy(), fechaCierre: null,
    descripcion: '', evidencias: [],
  };
  for (const k of HEADER_FIELDS) if (header[k] !== undefined && header[k] !== null && header[k] !== '') h[k] = header[k];
  if (!fuentesDe(tipo).includes(h.fuente)) h.fuente = 'Interna';
  const steps = {};
  for (const s of flow.steps) {
    steps[s.key] = { done: false, fechaCompromiso: null, fechaContestacion: null, completadoPor: null, manual: false, data: {} };
  }
  const reg = steps[flow.steps[0].key];
  reg.done = true;
  reg.fechaContestacion = h.fechaEmision;
  reg.completadoPor = creadoPor;
  const doc = { tipo, folio: null, header: h, steps, rechazo: null, cerrada: false, historial: [], creadoPor, creado: new Date().toISOString(), cumplidasMigradas: true };
  recalc(doc);
  return doc;
}

/**
 * Calcula las fechas límite (campo fechaCompromiso) de cada paso y la de cierre.
 * Son SIEMPRE automáticas: nadie las puede cambiar a mano.
 * - Pasos: emisión + días acumulados del paso.
 * - CAPA · Aprobación y cierre: APROB_DIAS después de quedar todo verificado (mientras tanto, la fecha estimada).
 * Se vuelve a calcular cada vez que se guarda la CAPA.
 */
export function recalc(doc) {
  const flow = flowOf(doc);
  const em = doc.header.fechaEmision || hoy();
  for (const s of flow.steps) {
    const st = doc.steps[s.key];
    st.fechaCompromiso = addDays(em, s.offset);
    // Plan de acción (CAPA F5 / 5W+2H F4): si el colaborador pone una acción con fecha posterior (ej. espera de material),
    // la fecha límite del paso se recorre a esa fecha y no sale vencido
    if (!flow.verifKey && s.key === flow.planKey) st.fechaCompromiso = masTardia([st.fechaCompromiso, ...filasDe(s, st).map((r) => r?.fecha)]);
    st.manual = false;
  }
  if (flow.verifKey) {
    doc.header.fechaCierre = addDays(em, flow.totalDias);
  } else {
    // Aprobación y cierre: APROB_DIAS después de que se verifica todo
    const aprob = limiteAprobacion(doc);
    doc.steps[flow.aprobKey].fechaCompromiso = aprob;
    // Límite de cierre de la CAPA: fijo en emisión + totalDias (38, ya con los días de aprobación).
    // Solo se recorre si el plan de acción se recorrió (una acción con fecha posterior) y ya no alcanza.
    doc.header.fechaCierre = [addDays(em, flow.totalDias), aprob].sort().pop();
  }
  doc.header.fechaCierreManual = false;
  return doc;
}

const fechaValida = (f) => (typeof f === 'string' && /^\d{4}-\d{2}-\d{2}/.test(f) ? f.slice(0, 10) : null);
const masTardia = (fechas) => fechas.map(fechaValida).filter(Boolean).sort().pop() || null;

/**
 * Desde qué fecha corren los días del verificador en un paso (CAPA):
 * la fecha límite del paso; o, si es posterior, la fecha en que se completó o la fecha de la acción más tardía.
 * Ej. F5 vence el 21-nov pero una acción se hará hasta el 2-ene (llega un material): cuenta desde el 2-ene.
 */
export function baseVerificacion(doc, def) {
  const st = doc.steps[def.key];
  // …o desde que se envió la corrección de una actividad rechazada (r.corregidaFecha)
  return masTardia([st?.fechaCompromiso, st?.fechaContestacion, ...filasDe(def, st).flatMap((r) => [r?.fecha, r?.corregidaFecha])]) || hoy();
}
/** Fecha límite del verificador para un paso */
/** Días que tiene el verificador en este paso (contención: 3; los demás: VERIF_DIAS) */
export const diasVerificacion = (def) => def?.verifDias ?? VERIF_DIAS;
export const limiteVerificacion = (doc, def) => addDays(baseVerificacion(doc, def), diasVerificacion(def));

/** Fecha en que quedó verificado un paso (null si no lo está) */
function fechaVerificado(doc, def) {
  const st = doc.steps[def.key];
  if (verifResultado(doc, def) !== 'Verificado') return null;
  return fechaValida(st?.verificacion?.fecha) || fechaValida(doc.verificacion?.fecha);
}
/**
 * Fecha límite de aprobación y cierre (CAPA): APROB_DIAS después de que quedó todo verificado.
 * Mientras falte verificar, es la estimada: la última fecha límite de verificación pendiente + APROB_DIAS.
 */
export function limiteAprobacion(doc) {
  const hechas = fechaValida(doc.verificacion?.fecha);
  if (hechas && todoVerificado(doc)) return addDays(hechas, APROB_DIAS);
  const fechas = pasosVerificables(doc).map((d) => fechaVerificado(doc, d) || limiteVerificacion(doc, d));
  return addDays(masTardia(fechas) || doc.header.fechaEmision || hoy(), APROB_DIAS);
}

const hace = (n) => `hace ${n} día${n === 1 ? '' : 's'}`;
export function stepInfo(def, st, today = hoy(), cerrada = false) {
  if (!st) return { code: 'pending', label: 'Pendiente' };
  if (st.done) {
    const faltan = cerrada ? [] : accionesPorCumplir(def, st);
    if (!faltan.length) return { code: 'done', label: 'Completado' };
    const n = faltan.length === 1 ? '1 acción' : `${faltan.length} acciones`;
    const primera = faltan.map((r) => r.fecha).filter(Boolean).sort()[0];
    const d = primera ? diffDays(today, primera) : null;
    if (d !== null && d < 0) return { code: 'overdue', label: `Pendiente · ${n} vencida${faltan.length > 1 ? 's' : ''}`, dias: -d, faltan };
    return { code: d !== null && d <= 2 ? 'soon' : 'pending', label: `Pendiente · ${n}`, faltan };
  }
  if (cerrada) return { code: 'pending', label: 'Sin llenar' };
  if (!st.fechaCompromiso) return { code: 'pending', label: 'Pendiente' };
  const d = diffDays(today, st.fechaCompromiso);
  const rech = st.verificacion?.resultado === 'Rechazado';
  if (d < 0) return { code: 'overdue', label: rech ? `Rechazado · vencido ${hace(-d)}` : `Vencido ${hace(-d)}`, dias: -d };
  if (rech) return { code: 'soon', label: 'Rechazado · corregir' };
  if (d === 0) return { code: 'soon', label: 'Vence hoy' };
  if (d <= 2) return { code: 'soon', label: `Vence en ${d} d` };
  return { code: 'pending', label: `Faltan ${d} d` };
}

/** ¿El paso se contestó dentro de su fecha límite? (para indicadores) */
export const pasoATiempo = (st) => !!st?.done && !(st.fechaCompromiso && st.fechaContestacion && st.fechaContestacion > st.fechaCompromiso);

// ---------- Verificación por paso (CAPA, D1 a D5) ----------
export const pasosVerificables = (doc) => flowOf(doc).steps.filter((s) => s.verifica);
/** Todas las actividades (filas) de un paso con tablas (D3, D5) */
export const filasDe = (def, st) => (def?.tablas || []).flatMap((t) => (Array.isArray(st?.data?.[t]) ? st.data[t] : [])).filter(Boolean);
/** «Huella» de una actividad: lo que puede cambiar al corregirla (texto, responsable, fecha y archivos de evidencia) */
export const huellaFila = (r = {}) => JSON.stringify([
  String(r.actividad || '').trim(), r.usuario || r.responsable || '', r.fecha || '', (Array.isArray(r.evidencias) ? r.evidencias : []).map((f) => f?.url).sort(),
]);
/**
 * ¿La actividad rechazada ya tiene algo corregido? Desde el rechazo debe cambiar algo: su responsable sube evidencia nueva,
 * o el responsable de la CAPA la modifica. Hasta entonces no se puede «Enviar corrección».
 */
export const filaCorregida = (r) => r?.verificacion !== 'Rechazado' || r.huellaRechazo == null || huellaFila(r) !== r.huellaRechazo;
/**
 * Actividad rechazada: el paso NO se reabre (sigue completado). La corrige el responsable de la actividad
 * (y el de la CAPA puede modificarla o eliminarla); su responsable la envía de nuevo a verificación.
 */
export const enviaCorreccion = (user, doc, def, row) => !!doc && !doc.cerrada && !!doc.steps[def.key]?.done && row?.verificacion === 'Rechazado'
  && (esRespAccion(user, row) || user?.rol === 'admin' || (!row.usuario && esResponsable(user, doc)));
/**
 * Cada acción se cumple cuando su responsable sube la evidencia y presiona «Completar acción».
 * Las del responsable de la CAPA que ya tienen evidencia se cumplen al completar el paso; las demás, con su botón.
 * Hasta entonces el paso se ve «Pendiente».
 */
export const accionesPorCumplir = (def, st) => (st?.done ? filasDe(def, st).filter((r) => String(r.actividad || '').trim() && !r.cumplidaFecha && r.verificacion !== 'Verificado') : []);
/** ¿La acción es de otra persona (no de los responsables de la CAPA)? */
// (por usuario, o por correo en las anteriores; si solo se escribió un nombre, cuenta como del responsable de la CAPA)
export const accionAjena = (doc, row) => !!(row?.usuario || row?.correo)
  && !responsablesDe(doc).some((r) => esRespAccion({ usuario: r.responsableUsuario, email: r.responsableCorreo, nombre: r.responsable }, row));
/** ¿Puede presionar «Completar acción»? Su responsable; si es del responsable de la CAPA, cuando el paso ya se completó (acciones agregadas después). */
export const completaAccion = (user, doc, def, row) => !!doc && !doc.cerrada && !!row?.id && !row.cumplidaFecha
  && !['Verificado', 'Rechazado'].includes(row.verificacion) && !!String(row.actividad || '').trim()
  && (accionAjena(doc, row) ? (esRespAccion(user, row) || (!row.usuario && esResponsable(user, doc))) : (!!doc.steps[def.key]?.done && (esRespAccion(user, row) || esResponsable(user, doc))));
/**
 * Paso ya completado: ¿el responsable de la CAPA puede modificar esta acción? Las suyas (rechazadas o sin cumplir), sí.
 * Las de otra persona solo las ve (las corrige quien la tiene), salvo las que él agregó después de completar el paso
 * mientras su responsable aún no sube evidencia (por si se equivocó al escribirla).
 */
export const respModificaAccion = (doc, r) => !!r && r.verificacion !== 'Verificado' && (accionAjena(doc, r)
  ? (!!r.agregadaTrasCompletar && !r.cumplidaFecha && (r.verificacion || 'Pendiente') === 'Pendiente' && !(r.evidencias || []).length)
  : (r.verificacion === 'Rechazado' || !r.cumplidaFecha));
/** Paso ya completado: ¿el responsable de la CAPA puede eliminar esta acción? La rechazada, o una que agregó después y que aún no tiene evidencia */
export const respEliminaAccion = (doc, r) => !!r && (r.verificacion === 'Rechazado'
  || (!!r.agregadaTrasCompletar && !r.cumplidaFecha && (r.verificacion || 'Pendiente') === 'Pendiente' && !(r.evidencias || []).length));
/** Qué falta para poder completar el paso (texto), o null si ya se puede */
export function faltaParaCompletar(def, st) {
  const faltan = Object.entries(def?.obligatorias || {})
    .filter(([tabla]) => !(Array.isArray(st?.data?.[tabla]) ? st.data[tabla] : []).some((r) => String(r?.actividad || '').trim()))
    .map(([, nombre]) => `una ${nombre}`);
  return faltan.length ? `Para completar ${def.short} agrega al menos ${faltan.join(' y ')}.` : null;
}
/** Resultado de la verificación del paso: 'Pendiente' | 'Verificado' | 'Rechazado' */
export function verifResultado(doc, def) {
  const st = doc.steps[def.key];
  if (st?.verificacion) return st.verificacion.resultado;
  // CAPA anterior: con el paso D6 solo se verificaba el plan de acción
  if (doc.verificacion?.legado && st?.done && def.key === flowOf(doc).planKey) return 'Verificado';
  return 'Pendiente';
}
/** ¿Se puede marcar ya la verificación? Al completar el paso, o mientras está rechazado (para corregir la marca) */
export const verificable = (doc, def) => {
  const st = doc.steps[def.key];
  return !!def.verifica && !doc.cerrada && !!st && (st.done || st.verificacion?.resultado === 'Rechazado');
};
/** Estado y fecha límite (del verificador) de la verificación de un paso */
export function verifInfo(doc, def, today = hoy()) {
  const st = doc.steps[def.key];
  const res = verifResultado(doc, def);
  if (res === 'Verificado') return { code: 'done', label: 'Verificado', resultado: res, limite: null };
  if (res === 'Rechazado') return { code: 'overdue', label: 'Rechazado', resultado: res, limite: null };
  if (!st?.done || doc.cerrada) return { code: 'pending', label: 'Sin verificar', resultado: res, limite: null };
  if (accionesPorCumplir(def, st).length && !pendienteVerificar(doc, def)) return { code: 'pending', label: 'Esperando acciones', resultado: res, limite: null };
  const limite = limiteVerificacion(doc, def);
  const d = diffDays(today, limite);
  const code = d < 0 ? 'overdue' : d <= 2 ? 'soon' : 'pending';
  const plazo = d < 0 ? `Vencida ${hace(-d)}` : d === 0 ? 'Vence hoy' : `Faltan ${d} d`;
  return { code, label: 'Por verificar', resultado: res, limite, plazo };
}
/** Pasos completados que el verificador aún no marca */
/** ¿El paso tiene algo por verificar? (completado y sin marca, o con alguna actividad corregida esperando verificación) */
export const pendienteVerificar = (doc, def) => {
  const st = doc.steps[def.key];
  if (!st?.done) return false;
  const filas = filasDe(def, st);
  if (!filas.length) return verifResultado(doc, def) === 'Pendiente';
  // acciones: solo las que su responsable ya completó (las demás esperan su evidencia)
  return filas.some((r) => (r.verificacion || 'Pendiente') === 'Pendiente' && (!!r.cumplidaFecha || !String(r.actividad || '').trim()));
};
export const porVerificar = (doc) => (doc.cerrada ? [] : pasosVerificables(doc).filter((d) => pendienteVerificar(doc, d)));
export const pasosRechazados = (doc) => (doc.cerrada ? [] : pasosVerificables(doc).filter((d) => verifResultado(doc, d) === 'Rechazado'));
export const todoVerificado = (doc) => pasosVerificables(doc).every((d) => doc.steps[d.key].done && verifResultado(doc, d) === 'Verificado');

/** Decisión de verificación completa: la del paso F5 (5W+2H) o la de todos los pasos (CAPA). null si falta. */
export function decisionVerificacion(doc) {
  const flow = flowOf(doc);
  if (flow.verifKey) { const st = doc.steps[flow.verifKey]; return st?.done ? st.decision : null; }
  return doc.verificacion || null;
}
/** Firma digital del responsable (su nombre): sale sola cuando ya se verificó todo */
export function firmaResponsable(doc) {
  const dec = decisionVerificacion(doc);
  if (!dec || !/^aprobad/.test(dec.resultado)) return null;
  const nombre = dec.responsable || nombresResponsables(doc);
  return nombre ? { nombre, fecha: dec.fecha } : null;
}

export function pasoActual(doc) {
  return flowOf(doc).steps.find((s) => !doc.steps[s.key]?.done) || null;
}

export function pasosVencidos(doc, today = hoy()) {
  if (doc.cerrada) return [];
  return flowOf(doc).steps.filter((s) => {
    // La aprobación solo se puede atrasar cuando ya está todo verificado (antes, nadie puede aprobar)
    if (s.kind === 'aprobacion' && !decisionVerificacion(doc)) return false;
    return stepInfo(s, doc.steps[s.key], today).code === 'overdue';
  });
}

export function capaEstado(doc, today = hoy()) {
  const flow = flowOf(doc);
  if (doc.cerrada) return { code: 'cerrada', label: 'Cerrada', vencida: false, vencidos: [] };
  const vencidos = pasosVencidos(doc, today);
  const s = doc.steps;
  let code = 'proceso';
  let label = `En proceso · ${pasoActual(doc)?.short || ''}`;
  if (doc.rechazo) { code = 'rechazada'; label = 'Rechazada · en corrección'; }
  else if (pasosRechazados(doc).length) { code = 'rechazada'; label = `Rechazada · ${pasosRechazados(doc).map((d) => d.short).join(', ')}`; }
  else if (decisionVerificacion(doc) && !s[flow.aprobKey].done) { code = 'aprobacion'; label = 'Por aprobar'; }
  else if (flow.verifKey ? s[flow.planKey].done : pasosVerificables(doc).every((d) => s[d.key].done)) { code = 'verificacion'; label = 'En verificación'; }
  return { code, label, vencida: vencidos.length > 0, vencidos };
}

export function progreso(doc) {
  const steps = flowOf(doc).steps;
  return Math.round((steps.filter((s) => doc.steps[s.key]?.done).length / steps.length) * 100);
}

/**
 * Responsables de la CAPA: el principal (header.responsable…) y, si se agregaron, los demás
 * (header.otrosResponsables, con los mismos campos). Todos llenan las fases y reciben los mismos avisos.
 */
export const MAX_RESPONSABLES = 5;
export function responsablesDe(doc) {
  const h = doc?.header || {};
  const principal = h.responsable || h.responsableUsuario
    ? { responsable: h.responsable || '', responsableUsuario: h.responsableUsuario || '', responsableCorreo: h.responsableCorreo || '', departamento: h.departamento || '', puesto: h.puesto || '' }
    : null;
  return [principal, ...(Array.isArray(h.otrosResponsables) ? h.otrosResponsables : [])].filter((r) => r && (r.responsable || r.responsableUsuario));
}
/** «Ana», «Ana y Luis», «Ana, Luis y Eva» */
export const nombresResponsables = (doc) => {
  const n = responsablesDe(doc).map((r) => r.responsable).filter(Boolean);
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}` : (n[0] || '');
};
export const correosResponsables = (doc) => responsablesDe(doc).map((r) => r.responsableCorreo).filter(Boolean);

/** Todos los correos ligados a la CAPA (responsables, equipo y responsables de acciones) */
export function correosCapa(doc) {
  const out = new Set();
  for (const c of correosResponsables(doc)) out.add(c);
  for (const st of Object.values(doc.steps)) {
    for (const v of Object.values(st.data || {})) {
      if (Array.isArray(v)) v.forEach((r) => r && r.correo && out.add(r.correo));
    }
  }
  return [...out];
}

export function textoBusqueda(doc) {
  const parts = [doc.folio, doc.tipo === 'W5H2' ? '5w+2h 5w2h' : 'capa'];
  for (const k of HEADER_FIELDS) if (typeof doc.header[k] === 'string') parts.push(doc.header[k]);
  for (const r of responsablesDe(doc).slice(1)) parts.push(r.responsable || '', r.departamento || '');
  for (const st of Object.values(doc.steps)) {
    for (const v of Object.values(st.data || {})) {
      if (typeof v === 'string') parts.push(v);
      else if (Array.isArray(v)) v.forEach((r) => r && typeof r === 'object' && parts.push(...Object.values(r).filter((x) => typeof x === 'string')));
    }
  }
  return parts.join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// ---------- Permisos de edición ----------
const mismo = (a, b) => !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

// Quién puede emitir CAPAs y 5W+2H: el verificador (Nadia) y los aprobadores finales (Jesús e Israel)
export const CREAN_CAPAS = ['verificador', 'aprobador_final'];
export const puedeCrear = (user) => CREAN_CAPAS.includes(user?.rol);
// Cambiar al responsable después de emitir (ej. se eligió por error): quienes emiten y el administrador, mientras siga abierta
export const cambiaResponsable = (user, doc) => !!user && !!doc && !doc.cerrada && (user.rol === 'admin' || puedeCrear(user));
// Quién puede eliminar CAPAs y 5W+2H: el administrador y estos usuarios (por su número de control). 204851: Nadia
export const ELIMINAN_CAPAS = ['204851'];
// Quién puede modificar las fechas (emisión, contestación de pasos completados y fechas de las acciones ya hechas),
// sin avisos a nadie: para pasar al sistema las CAPAs que se llevaban a mano. 204851: Nadia
export const EDITAN_FECHAS = ['204851'];
export const editaFechas = (user) => !!user && EDITAN_FECHAS.includes(String(user.usuario || '').toLowerCase());
// Únicamente ellos (ni el administrador): eliminan CAPAs y acciones
export const puedeEliminar = (user) => !!user && ELIMINAN_CAPAS.includes(String(user.usuario || '').toLowerCase());
// El límite de cierre de la CAPA solo lo ven verificador, aprobadores y administrador: a los participantes
// los confunde (cada fase tiene su propia fecha límite)
export const verCierre = (user) => !!user && user.rol !== 'participante';
// El módulo de Indicadores no es para participantes
export const veIndicadores = (user) => !!user && user.rol !== 'participante';

/** ¿Este usuario es uno de los responsables de la CAPA? (por su usuario o, en las anteriores, por su correo) */
export function esResponsable(user, doc) {
  if (!user || !doc) return false;
  return responsablesDe(doc).some((r) => mismo(r.responsableUsuario, user.usuario) || mismo(r.responsableCorreo, user.email));
}

/**
 * ¿Este usuario es el responsable de esta actividad (contención, plan de acción, tratamiento)?
 * Por su usuario (se guarda al elegirlo de la lista); en las anteriores, por su correo o, si no hay ninguno, por su nombre.
 */
export function esRespAccion(user, row) {
  if (!user || !row) return false;
  if (row.usuario) return mismo(row.usuario, user.usuario);
  if (row.correo) return mismo(row.correo, user.email);
  return mismo(row.responsable, user.nombre);
}
/** Actividades de la CAPA a cargo de este usuario: [{ def, row }] */
export function accionesDe(user, doc) {
  if (!user || !doc) return [];
  return flowOf(doc).steps.flatMap((def) => filasDe(def, doc.steps[def.key]).filter((row) => esRespAccion(user, row)).map((row) => ({ def, row })));
}
/** ¿Puede subir la evidencia de esta actividad? Su responsable, mientras no esté verificada y la CAPA siga abierta. */
// (las que no son de otra persona, p. ej. escritas solo con nombre, también las sube el responsable de la CAPA)
export const subeEvidencia = (user, doc, row) => !!doc && !doc.cerrada && row?.verificacion !== 'Verificado'
  && (esRespAccion(user, row) || (!accionAjena(doc, row) && esResponsable(user, doc)));

/**
 * ¿Puede ver esta CAPA? Verificador, aprobadores y administrador ven todas.
 * Un participante solo ve las suyas: donde es el responsable, donde tiene alguna actividad a su cargo
 * (ve todo el flujo y sube la evidencia de su actividad) o donde aparece en el equipo (consulta).
 */
export function puedeVer(user, doc) {
  if (!user || !doc) return false;
  if (user.rol !== 'participante') return true;
  if (esResponsable(user, doc)) return true;
  if (accionesDe(user, doc).length) return true;
  return !!user.email && correosCapa(doc).some((c) => mismo(c, user.email));
}

/** La CAPA es "suya" si la creó o si es el responsable */
export function esPropia(user, doc) {
  if (!user || !doc) return false;
  if (esResponsable(user, doc)) return true;
  if (doc.creadoPorEmail) return mismo(doc.creadoPorEmail, user.email);
  return mismo(doc.creadoPor, user.nombre);
}

/** ¿El paso ya se completó? (el registro cuenta como completado desde que se crea la CAPA) */
export const pasoCompletado = (doc, def) => !!(def && doc?.steps?.[def.key]?.done);

/**
 * ¿Puede este usuario editar los datos de este paso?
 * - CAPA cerrada: nadie.
 * - Paso ya completado: nadie lo modifica, ni su propio responsable. Solo el administrador
 *   puede reabrirlo (queda en el historial) o corregir el registro.
 * - Aprobación final: nadie edita datos (solo se aprueba / rechaza).
 * - Verificación: SOLO el verificador la llena (en cualquier CAPA); los demás solo la ven.
 * - Las fases las llena SOLO el responsable de la CAPA (aunque otro la haya emitido); para los demás es de solo lectura.
 */
export function puedeEditar(user, doc, def) {
  if (!user || !doc) return false;
  if (doc.cerrada) return false; // CAPA cerrada: solo lectura para TODOS (el admin solo puede reabrirla)
  if (user.rol === 'admin') return def?.kind === 'registro' || !pasoCompletado(doc, def);
  if (pasoCompletado(doc, def)) return false;
  if (def?.kind === 'aprobacion') return false;
  if (def?.kind === 'verificacion') return user.rol === 'verificador';
  return esResponsable(user, doc);
}

export const normalizar = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
