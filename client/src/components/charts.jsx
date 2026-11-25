import React, { useRef, useState } from 'react';
import { ChartColumn, Table2 } from 'lucide-react';

/** Escala "bonita" para el eje: 0 … max redondeado */
function escala(max, pasos = 4) {
  if (max <= 0) return { top: pasos, ticks: Array.from({ length: pasos + 1 }, (_, i) => i) };
  const bruto = max / pasos;
  const mag = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 5, 10].map((m) => m * mag).find((p) => p >= bruto) || bruto;
  const p = Math.max(1, Math.ceil(paso));
  const top = p * Math.ceil(max / p);
  return { top, ticks: Array.from({ length: Math.round(top / p) + 1 }, (_, i) => i * p) };
}

function useTooltip() {
  const ref = useRef(null);
  const [tip, setTip] = useState(null);
  const mover = (e, contenido, idx) => {
    const r = ref.current.getBoundingClientRect();
    const x = e.clientX - r.left;
    setTip({ x: Math.min(Math.max(x, 80), r.width - 80), y: e.clientY - r.top, contenido, idx });
  };
  const capa = tip && (
    <div className="viz-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">{tip.contenido}</div>
  );
  return { ref, mover, salir: () => setTip(null), capa, activo: tip };
}

export function Leyenda({ series }) {
  return (
    <div className="viz-legend">
      {series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}
    </div>
  );
}

/** Tarjeta de gráfica con alternar a tabla (accesibilidad) */
export function ChartCard({ title, subtitle, series, tabla, children, className = '' }) {
  const [verTabla, setVerTabla] = useState(false);
  return (
    <section className={`card viz-card ${className}`}>
      <header className="viz-head">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {tabla && (
          <button className="viz-toggle" onClick={() => setVerTabla(!verTabla)} title={verTabla ? 'Ver gráfica' : 'Ver tabla'}>
            {verTabla ? <ChartColumn size={16} /> : <Table2 size={16} />}
            <span>{verTabla ? 'Gráfica' : 'Tabla'}</span>
          </button>
        )}
      </header>
      {series && series.length > 1 && !verTabla && <Leyenda series={series} />}
      {verTabla ? <div className="viz-table-wrap">{tabla}</div> : children}
    </section>
  );
}

export function TablaDatos({ columnas, filas }) {
  return (
    <table className="viz-table">
      <thead><tr>{columnas.map((c) => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>{filas.map((f, i) => <tr key={i}>{f.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
    </table>
  );
}

function TipSerie({ titulo, filas, total }) {
  return (
    <>
      <strong>{titulo}</strong>
      {filas.map((f) => (
        <div key={f.label} className="tip-row"><i style={{ background: f.color }} />{f.label}<b>{f.valor}</b></div>
      ))}
      {total !== undefined && <div className="tip-row tip-total">Total<b>{total}</b></div>}
    </>
  );
}

/** Columnas apiladas por mes (tendencia). data: [{key,label,values:{serie:n}}] */
export function ColumnasApiladas({ data, series, alto = 230 }) {
  const t = useTooltip();
  const totales = data.map((d) => series.reduce((a, s) => a + (d.values[s.key] || 0), 0));
  const { top, ticks } = escala(Math.max(0, ...totales));
  const ultimo = totales.length - 1;
  const saltar = data.length > 12 ? Math.ceil(data.length / 12) : 1;
  return (
    <div className="cols" ref={t.ref} style={{ height: alto }} onMouseLeave={t.salir}>
      <div className="cols-grid">
        {ticks.map((v) => (
          <div key={v} className="cols-tick" style={{ bottom: `${(v / top) * 100}%` }}><span>{v}</span></div>
        ))}
      </div>
      <div className="cols-plot">
        {data.map((d, i) => {
          const tot = totales[i];
          const activo = t.activo && t.activo.idx === i;
          const contenido = <TipSerie titulo={d.label} total={tot} filas={series.map((s) => ({ label: s.label, color: s.color, valor: d.values[s.key] || 0 }))} />;
          return (
            <div key={d.key} className={`col ${activo ? 'on' : ''}`} onMouseMove={(e) => t.mover(e, contenido, i)}>
              <div className="col-stack" style={{ height: `${(tot / top) * 100}%` }}>
                {series.map((s) => {
                  const v = d.values[s.key] || 0;
                  return v ? <div key={s.key} className="col-seg" style={{ flexGrow: v, background: s.color }} /> : null;
                })}
                {i === ultimo && tot > 0 && <span className="col-cap">{tot}</span>}
              </div>
              <span className={`col-label ${(ultimo - i) % 2 ? 'impar' : ''}`}>{i % saltar === 0 || i === ultimo ? d.label : ''}</span>
            </div>
          );
        })}
      </div>
      {t.capa}
    </div>
  );
}

/** Barras horizontales apiladas. rows: [{label, values}] */
export function BarrasApiladas({ rows, series, vacio = 'Sin datos en el periodo.' }) {
  const t = useTooltip();
  if (!rows.length) return <div className="viz-empty">{vacio}</div>;
  const totales = rows.map((r) => series.reduce((a, s) => a + (r.values[s.key] || 0), 0));
  const max = Math.max(1, ...totales);
  return (
    <div className="hbars" ref={t.ref} onMouseLeave={t.salir}>
      {rows.map((r, i) => {
        const contenido = <TipSerie titulo={r.label} total={totales[i]} filas={series.map((s) => ({ label: s.label, color: s.color, valor: r.values[s.key] || 0 }))} />;
        return (
          <div key={r.label} className="hbar" onMouseMove={(e) => t.mover(e, contenido)}>
            <span className="hbar-label" title={r.label}>{r.label}</span>
            <div className="hbar-track">
              <div className="hbar-fill" style={{ width: `${(totales[i] / max) * 100}%` }}>
                {series.map((s) => (r.values[s.key] ? <div key={s.key} className="hbar-seg" style={{ flexGrow: r.values[s.key], background: s.color }} /> : null))}
              </div>
              <span className="hbar-val">{totales[i]}</span>
            </div>
          </div>
        );
      })}
      {t.capa}
    </div>
  );
}

/** Porcentaje por paso (0–100%). pasos: [{key,label,short,pct,ok,evaluados}] */
export function BarrasPorcentaje({ pasos, color }) {
  const t = useTooltip();
  return (
    <div className="hbars pct" ref={t.ref} onMouseLeave={t.salir}>
      {pasos.map((p) => (
        <div
          key={p.key}
          className="hbar"
          onMouseMove={(e) => t.mover(e, (
            <>
              <strong>{p.label}</strong>
              <div className="tip-row">A tiempo<b>{p.ok}</b></div>
              <div className="tip-row">Evaluados<b>{p.evaluados}</b></div>
            </>
          ))}
        >
          <span className="hbar-label" title={p.label}>{p.short}</span>
          <div className="hbar-track full">
            {p.pct === null
              ? <span className="hbar-na">Sin pasos vencidos aún</span>
              : p.pct > 0 && <div className="hbar-fill" style={{ width: `${p.pct}%` }}><div className="hbar-seg" style={{ flexGrow: 1, background: color }} /></div>}
            {p.pct !== null && <span className="hbar-val">{p.pct}%</span>}
          </div>
        </div>
      ))}
      {t.capa}
    </div>
  );
}

/** Medidor abiertas vs cerradas */
export function Medidor({ cerradas, total, color }) {
  const p = total ? (cerradas / total) * 100 : 0;
  return (
    <div className="meter" role="img" aria-label={`${cerradas} de ${total} cerradas`}>
      <div className="meter-fill" style={{ width: `${p}%`, background: color }} />
    </div>
  );
}
