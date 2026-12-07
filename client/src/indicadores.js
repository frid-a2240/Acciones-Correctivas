// Cálculo de indicadores clave del sistema CAPA (funciones puras, sin React)
import { FLOWS, capaEstado, decisionVerificacion, diffDays, hoy, pasoATiempo, stepInfo } from '../../shared/flows.js';

export const SERIES = [
  { key: 'CAPA', label: 'CAPA', color: '#2f5fbf' },
  { key: 'W5H2', label: '5W+2H', color: '#009c97' },
];

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const mesKey = (iso) => String(iso).slice(0, 7);
export const mesLabel = (key, conAnio) => {
  const [y, m] = key.split('-').map(Number);
  return `${MESES[m - 1]}${conAnio ? ` ${y}` : ''}`;
};

export const PERIODOS = [
  ['6', 'Últimos 6 meses'],
  ['12', 'Últimos 12 meses'],
  ['anio', 'Este año'],
  ['todo', 'Todo'],
];

/** Lista de meses (YYYY-MM) del periodo, del más antiguo al más reciente */
function mesesDelPeriodo(periodo, capas, today) {
  const fin = mesKey(today);
  let inicio;
  if (periodo === 'anio') inicio = `${today.slice(0, 4)}-01`;
  else if (periodo === 'todo') {
    const min = capas.reduce((m, c) => (c.header.fechaEmision < m ? c.header.fechaEmision : m), today);
    inicio = mesKey(min);
  } else {
    const d = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - (Number(periodo) - 1), 1);
    inicio = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  const out = [];
  let [y, m] = inicio.split('-').map(Number);
  while (`${y}-${String(m).padStart(2, '0')}` <= fin) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const rechazos = (c) => (c.historial || []).filter((h) => /^Rechazó/.test(h.accion)).length;

export function calcular(capasTodas, { periodo = '12', tipo = 'todas' } = {}) {
  const today = hoy();
  const base = capasTodas.filter((c) => !c.demo || capasTodas.every((x) => x.demo)); // las DEMO no cuentan si ya hay reales
  const porTipo = tipo === 'todas' ? base : base.filter((c) => c.tipo === tipo);
  const meses = mesesDelPeriodo(periodo, porTipo, today);
  const desde = `${meses[0]}-01`;
  const capas = porTipo.filter((c) => c.header.fechaEmision >= desde);

  const cerradas = capas.filter((c) => c.cerrada && c.fechaCierreReal);
  const aTiempo = cerradas.filter((c) => c.fechaCierreReal <= c.header.fechaCierre);
  const dias = cerradas.map((c) => Math.max(0, diffDays(c.header.fechaEmision, c.fechaCierreReal)));
  const sinRechazo = cerradas.filter((c) => rechazos(c) === 0);
  const vencidas = capas.filter((c) => !c.cerrada && capaEstado(c, today).vencida);

  const abiertasCerradas = SERIES.map((s) => {
    const de = capas.filter((c) => c.tipo === s.key);
    return { ...s, total: de.length, cerradas: de.filter((c) => c.cerrada).length, abiertas: de.filter((c) => !c.cerrada).length };
  });

  // Tendencia: no conformidades emitidas por mes y tipo
  const tendencia = meses.map((m) => {
    const values = {};
    for (const s of SERIES) values[s.key] = capas.filter((c) => c.tipo === s.key && mesKey(c.header.fechaEmision) === m).length;
    return { key: m, label: mesLabel(m, meses.length > 12 || m.endsWith('-01')), values };
  });

  // Por departamento (top 7 + Otros)
  const agrupa = (campo, vacio) => {
    const mapa = new Map();
    for (const c of capas) {
      const k = (c.header[campo] || '').trim() || vacio;
      if (!mapa.has(k)) mapa.set(k, { label: k, values: { CAPA: 0, W5H2: 0 } });
      mapa.get(k).values[c.tipo] += 1;
    }
    return [...mapa.values()].sort((a, b) => (b.values.CAPA + b.values.W5H2) - (a.values.CAPA + a.values.W5H2));
  };
  let departamentos = agrupa('departamento', 'Sin departamento');
  if (departamentos.length > 8) {
    const otros = { label: 'Otros', values: { CAPA: 0, W5H2: 0 } };
    departamentos.slice(7).forEach((d) => { otros.values.CAPA += d.values.CAPA; otros.values.W5H2 += d.values.W5H2; });
    departamentos = [...departamentos.slice(0, 7), otros];
  }
  const clasificaciones = agrupa('clasificacion', 'Sin clasificar');
  const fuentes = agrupa('fuente', 'Sin fuente');

  // Cumplimiento por paso: de los pasos que ya vencieron o se contestaron, ¿cuántos a tiempo?
  const cumplimiento = SERIES.filter((s) => tipo === 'todas' || tipo === s.key).map((s) => ({
    ...s,
    pasos: FLOWS[s.key].steps.slice(1).map((def) => {
      let evaluados = 0;
      let ok = 0;
      for (const c of capas.filter((x) => x.tipo === s.key)) {
        const st = c.steps[def.key];
        // la aprobación solo puede atrasarse cuando ya está todo verificado (antes nadie puede aprobar)
        if (def.kind === 'aprobacion' && !st?.done && !decisionVerificacion(c)) continue;
        if (st?.done) { evaluados += 1; if (pasoATiempo(st)) ok += 1; } else if (stepInfo(def, st, today, c.cerrada).code === 'overdue') evaluados += 1;
      }
      return { key: def.key, label: `${def.short} · ${def.title}`, short: def.short, evaluados, ok, pct: pct(ok, evaluados) };
    }),
  }));

  return {
    hayDemo: base.some((c) => c.demo),
    total: capas.length,
    desde,
    meses,
    kpi: {
      aTiempo: { pct: pct(aTiempo.length, cerradas.length), n: aTiempo.length, de: cerradas.length },
      promedio: { dias: dias.length ? Math.round((dias.reduce((a, b) => a + b, 0) / dias.length) * 10) / 10 : null, suma: dias.reduce((a, b) => a + b, 0), de: cerradas.length },
      efectividad: { pct: pct(sinRechazo.length, cerradas.length), n: sinRechazo.length, de: cerradas.length },
      vencidas: vencidas.length,
      abiertas: capas.filter((c) => !c.cerrada).length,
    },
    abiertasCerradas,
    tendencia,
    departamentos,
    clasificaciones,
    fuentes,
    cumplimiento,
    hasta: today,
    plazo: { CAPA: FLOWS.CAPA.totalDias, W5H2: FLOWS.W5H2.totalDias },
  };
}
