import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, CalendarClock, Info, Target, Timer, TriangleAlert } from 'lucide-react';
import { api, store } from '../api.js';
import { Segmented } from '../components/ui.jsx';
import {
  BarrasApiladas, BarrasPorcentaje, ChartCard, ColumnasApiladas, Medidor, TablaDatos,
} from '../components/charts.jsx';
import { PERIODOS, SERIES, calcular, mesLabel } from '../indicadores.js';
import { fmtFecha } from '../../../shared/flows.js';

function Formula({ nombre, arriba, abajo, por100, sustitucion }) {
  return (
    <div className="formula">
      <div className="formula-eq">
        <span>{nombre} =</span>
        <span className="frac"><span>{arriba}</span><span>{abajo}</span></span>
        {por100 && <span>× 100</span>}
      </div>
      {sustitucion && <div className="formula-sub">{sustitucion}</div>}
    </div>
  );
}

function Kpi({ icon: Icon, tono, titulo, valor, unidad, detalle, formula }) {
  const [ver, setVer] = useState(false);
  return (
    <div className={`kpi-big t-${tono}`}>
      <div className="kpi-big-top">
        <span className="kpi-big-icon"><Icon size={18} /></span>
        <span className="kpi-big-title">{titulo}</span>
        {formula && (
          <button className={`kpi-f ${ver ? 'on' : ''}`} onClick={() => setVer(!ver)} title="Ver fórmula" aria-expanded={ver}>
            <Info size={15} /> Fórmula
          </button>
        )}
      </div>
      <div className="kpi-big-val">
        {valor === null ? <span className="kpi-na">—</span> : <>{valor}<small>{unidad}</small></>}
      </div>
      <div className="kpi-big-det">{detalle}</div>
      {ver && formula}
    </div>
  );
}

export default function Indicadores() {
  const [capas, setCapas] = useState(null);
  const [error, setError] = useState('');
  const [f, setF] = useState(() => ({ periodo: '12', tipo: 'todas', ...(store('capa_ind') || {}) }));
  useEffect(() => { api('/capas').then(setCapas).catch((e) => setError(e.message)); }, []);
  useEffect(() => { store('capa_ind', f); }, [f]);
  const r = useMemo(() => (capas ? calcular(capas, f) : null), [capas, f]);

  const series = SERIES.filter((s) => f.tipo === 'todas' || s.key === f.tipo);
  const nombreTipo = f.tipo === 'todas' ? 'CAPA y 5W+2H' : SERIES.find((s) => s.key === f.tipo).label;

  return (
    <div className="page ind">
      <div className="page-head">
        <div>
          <h1>Indicadores</h1>
          <p className="muted">Eficiencia y tendencia del sistema de acciones correctivas / preventivas.</p>
        </div>
      </div>

      <div className="filters card ind-filters">
        <Segmented size="sm" value={f.tipo} onChange={(v) => setF({ ...f, tipo: v })} options={[['todas', 'Todas'], ['CAPA', 'CAPA'], ['W5H2', '5W+2H']]} />
        <select value={f.periodo} onChange={(e) => setF({ ...f, periodo: e.target.value })} aria-label="Periodo">
          {PERIODOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {r && <span className="muted small"><CalendarClock size={14} /> Emitidas del {fmtFecha(r.desde)} al {fmtFecha(r.hasta)} · {r.total} registro{r.total === 1 ? '' : 's'}</span>}
      </div>

      {error && <div className="form-error">{error}</div>}
      {!r && !error && <div className="skeleton" />}
      {r && (
        <>
          {r.hayDemo && <div className="note warn"><Info size={16} /> Solo hay datos de demostración; los indicadores se calcularán con las CAPAs reales en cuanto existan.</div>}

          <div className="kpi-row">
            <Kpi
              icon={Target}
              tono="teal"
              titulo="Cerradas a tiempo"
              valor={r.kpi.aTiempo.pct}
              unidad="%"
              detalle={r.kpi.aTiempo.de ? `${r.kpi.aTiempo.n} de ${r.kpi.aTiempo.de} cerradas dentro del plazo` : 'Aún no hay cerradas en el periodo'}
              formula={(
                <Formula
                  nombre="Cerradas a tiempo (%)"
                  arriba="N° cerradas dentro del plazo"
                  abajo="Total de cerradas"
                  por100
                  sustitucion={r.kpi.aTiempo.de ? `= ${r.kpi.aTiempo.n} ÷ ${r.kpi.aTiempo.de} × 100 = ${r.kpi.aTiempo.pct}%` : null}
                />
              )}
            />
            <Kpi
              icon={Timer}
              tono="navy"
              titulo="Tiempo promedio de cierre"
              valor={r.kpi.promedio.dias}
              unidad=" días"
              detalle={`Plazo: CAPA ${r.plazo.CAPA} d · 5W+2H ${r.plazo.W5H2} d`}
              formula={(
                <Formula
                  nombre="Tiempo promedio"
                  arriba="Suma de días para cerrar"
                  abajo="Total de cerradas"
                  sustitucion={r.kpi.promedio.de ? `= ${r.kpi.promedio.suma} ÷ ${r.kpi.promedio.de} = ${r.kpi.promedio.dias} días` : null}
                />
              )}
            />
            <Kpi
              icon={Award}
              tono="green"
              titulo="Efectividad"
              valor={r.kpi.efectividad.pct}
              unidad="%"
              detalle={r.kpi.efectividad.de ? `${r.kpi.efectividad.n} de ${r.kpi.efectividad.de} aprobadas sin rechazos` : 'Aún no hay cerradas en el periodo'}
              formula={(
                <Formula
                  nombre="Efectividad (%)"
                  arriba="N° cerradas sin ningún rechazo"
                  abajo="Total de cerradas"
                  por100
                  sustitucion={r.kpi.efectividad.de ? `= ${r.kpi.efectividad.n} ÷ ${r.kpi.efectividad.de} × 100 = ${r.kpi.efectividad.pct}%` : null}
                />
              )}
            />
            <Kpi
              icon={TriangleAlert}
              tono="red"
              titulo="Vencidas hoy"
              valor={r.kpi.vencidas}
              unidad=""
              detalle={<>de {r.kpi.abiertas} abierta{r.kpi.abiertas === 1 ? '' : 's'} · <Link to="/">ver en la matriz</Link></>}
            />
          </div>

          <ChartCard
            title="Abiertas vs cerradas"
            subtitle={`${nombreTipo} emitidas en el periodo`}
            tabla={<TablaDatos columnas={['Tipo', 'Abiertas', 'Cerradas', 'Total']} filas={r.abiertasCerradas.filter((s) => f.tipo === 'todas' || s.key === f.tipo).map((s) => [s.label, s.abiertas, s.cerradas, s.total])} />}
          >
            <div className="ac-grid">
              {r.abiertasCerradas.filter((s) => f.tipo === 'todas' || s.key === f.tipo).map((s) => (
                <div key={s.key} className="ac-item">
                  <div className="ac-top">
                    <span className="ac-name"><i style={{ background: s.color }} />{s.label}</span>
                    <span className="ac-pct">{s.total ? Math.round((s.cerradas / s.total) * 100) : 0}% cerradas</span>
                  </div>
                  <Medidor cerradas={s.cerradas} total={s.total} color={s.color} />
                  <div className="ac-nums">
                    <span><b>{s.abiertas}</b> abiertas</span>
                    <span><b>{s.cerradas}</b> cerradas</span>
                    <span className="muted">{s.total} total</span>
                  </div>
                </div>
              ))}
            </div>
          </ChartCard>

          <ChartCard
            title="Tendencia de no conformidades"
            subtitle="Registros emitidos por mes"
            series={series}
            tabla={<TablaDatos columnas={['Mes', ...series.map((s) => s.label), 'Total']} filas={r.tendencia.map((d) => [mesLabel(d.key, true), ...series.map((s) => d.values[s.key]), series.reduce((a, s) => a + d.values[s.key], 0)])} />}
          >
            <ColumnasApiladas data={r.tendencia} series={series} />
          </ChartCard>

          <div className="ind-grid">
            <ChartCard
              title="Cumplimiento por paso"
              subtitle="% de pasos contestados a tiempo (de los que ya vencieron o se contestaron)"
              tabla={<TablaDatos columnas={['Tipo', 'Paso', 'A tiempo', 'Evaluados', '%']} filas={r.cumplimiento.flatMap((s) => s.pasos.map((p) => [s.label, p.label, p.ok, p.evaluados, p.pct === null ? '—' : `${p.pct}%`]))} />}
            >
              {r.cumplimiento.map((s) => (
                <div key={s.key} className="cump">
                  <div className="cump-title"><i style={{ background: s.color }} />{s.label}</div>
                  <BarrasPorcentaje pasos={s.pasos} color={s.color} />
                </div>
              ))}
            </ChartCard>

            <ChartCard
              title="Por departamento"
              subtitle="No conformidades por área"
              series={series}
              tabla={<TablaDatos columnas={['Departamento', ...series.map((s) => s.label), 'Total']} filas={r.departamentos.map((d) => [d.label, ...series.map((s) => d.values[s.key]), series.reduce((a, s) => a + d.values[s.key], 0)])} />}
            >
              <BarrasApiladas rows={r.departamentos} series={series} />
            </ChartCard>

            <ChartCard
              title="Por clasificación"
              subtitle="Mayor, menor, observación u oportunidad de mejora"
              series={series}
              tabla={<TablaDatos columnas={['Clasificación', ...series.map((s) => s.label), 'Total']} filas={r.clasificaciones.map((d) => [d.label, ...series.map((s) => d.values[s.key]), series.reduce((a, s) => a + d.values[s.key], 0)])} />}
            >
              <BarrasApiladas rows={r.clasificaciones} series={series} />
            </ChartCard>

            <ChartCard
              title="Por fuente"
              subtitle="Origen interno o externo"
              series={series}
              tabla={<TablaDatos columnas={['Fuente', ...series.map((s) => s.label), 'Total']} filas={r.fuentes.map((d) => [d.label, ...series.map((s) => d.values[s.key]), series.reduce((a, s) => a + d.values[s.key], 0)])} />}
            >
              <BarrasApiladas rows={r.fuentes} series={series} />
            </ChartCard>
          </div>
        </>
      )}
    </div>
  );
}
