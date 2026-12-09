import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight, ChartColumn, CircleCheck, CircleCheckBig, ClipboardList, Inbox, ListTodo, Plus, Search, ShieldCheck, ThumbsUp, TriangleAlert, X,
} from 'lucide-react';
import { api, store } from '../api.js';
import { useApp, puedeAprobar, puedeVerificar } from '../ctx.js';
import { DateInput, EstadoPill, Segmented, StatusChip } from '../components/ui.jsx';
import {
  FLOWS, accionesDe, capaEstado, enviaCorreccion, fmtFecha, hoy, normalizar, porVerificar, subeEvidencia, progreso, stepInfo, textoBusqueda, diffDays, verifInfo, verifResultado, esResponsable, nombresResponsables, completaAccion, puedeCrear, veIndicadores, verCierre } from '../../../shared/flows.js';

const iniciales = (n) => String(n || '?').split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();

function Olas() {
  return (
    <svg className="hero-waves" viewBox="0 0 600 220" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 120 C 120 70, 240 170, 360 120 S 540 70, 600 110 L600 220 L0 220Z" fill="#00afaa" opacity=".22" />
      <path d="M0 160 C 140 115, 260 200, 380 155 S 540 120, 600 150 L600 220 L0 220Z" fill="#00afaa" opacity=".35" />
      <path d="M0 195 C 150 165, 280 225, 420 190 S 560 175, 600 190 L600 220 L0 220Z" fill="#ffffff" opacity=".08" />
    </svg>
  );
}

function MisPendientes({ items }) {
  return (
    <div className="pend card">
      <div className="pend-head"><ListTodo size={18} /><strong>Mis pendientes</strong>{items.length > 0 && <span className="count">{items.length}</span>}</div>
      {!items.length ? (
        <div className="pend-empty"><CircleCheckBig size={30} /><span>Estás al día. No tienes nada pendiente.</span></div>
      ) : (
        <div className="pend-list">
          {items.slice(0, 5).map((p) => (
            <Link key={`${p.c.id}-${p.paso}-${p.fila || ''}`} to={`/capa/${p.c.id}?paso=${p.paso}`} className="pend-item">
              <span className={`pend-dot t-${p.tipo}`}>{p.icon}</span>
              <span className="pend-txt">
                <b>{p.c.folio}</b>
                <span>{p.txt}</span>
              </span>
              <StatusChip info={p.info} small />
              <ArrowRight size={16} className="pend-arrow" />
            </Link>
          ))}
          {items.length > 5 && <div className="pend-more">y {items.length - 5} más en la matriz</div>}
        </div>
      )}
    </div>
  );
}

const FILTRO_INICIAL = { q: '', tipo: 'todas', estado: 'abiertas', desde: '', hasta: '' };

function Celda({ doc, def, st, today, cerrada, sinFecha }) {
  if (sinFecha && !st.done) {
    // participantes: la aprobación (cierre) sin fecha
    return <td className="mx-cell st-pending" title={def.title}><div className="mx-date">—</div><div className="mx-sub">Aprobación</div></td>;
  }
  const info = stepInfo(def, st, today, cerrada);
  const verif = def.verifica && st.done && verifResultado(doc, def) === 'Verificado';
  const titulo = st.done
    ? `${def.title}\nFecha límite: ${fmtFecha(st.fechaCompromiso)}\nContestado: ${fmtFecha(st.fechaContestacion)} por ${st.completadoPor || '—'}`
    : `${def.title}\nFecha límite: ${fmtFecha(st.fechaCompromiso)}\n${info.label}`;
  return (
    <td className={`mx-cell st-${info.code}`} title={titulo}>
      <div className="mx-date">{fmtFecha(st.done ? st.fechaContestacion : st.fechaCompromiso)}</div>
      <div className="mx-sub">{st.done && info.code === 'done' ? (verif ? '✓ verificado' : '✓ listo') : info.label}</div>
    </td>
  );
}

function Matriz({ tipo, rows, today }) {
  const nav = useNavigate();
  const { user } = useApp();
  const conCierre = verCierre(user);
  const flow = FLOWS[tipo];
  if (!rows.length) return null;
  return (
    <div className="card mx-card">
      <div className="mx-title">
        <h3>{flow.label}</h3>
        <span className="muted">{flow.nombre}{conCierre ? ` · ${flow.totalDias} días` : ''}</span>
        <span className="count">{rows.length}</span>
      </div>
      <div className="mx-scroll">
        <table className="matrix">
          <thead>
            <tr>
              <th className="sticky">{flow.label}</th>
              {flow.steps.map((s) => (
                <th key={s.key} className="mx-th">
                  {s.short}
                  <small>{s.dias ? `${s.dias} días` : s.offset ? `día ${s.offset}` : 'día 0'}</small>
                </th>
              ))}
              <th>Estatus</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className={`row-${c._estado.vencida ? 'vencida' : c._estado.code}`} onClick={() => nav(`/capa/${c.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && nav(`/capa/${c.id}`)}>
                <td className="sticky mx-info">
                  <div className="mx-folio">{c.folio}{c.demo && <span className="tag-demo">DEMO</span>}</div>
                  <div className="mx-desc">{c.header.descripcion}</div>
                  <div className="mx-meta">
                    <span className="mini-avatar" title={c.header.responsable || 'Sin responsable'}>{iniciales(c.header.responsable)}</span>
                    {[nombresResponsables(c), c.header.departamento].filter(Boolean).join(' · ') || 'Sin responsable'}
                  </div>
                </td>
                {flow.steps.map((s) => <Celda key={s.key} doc={c} def={s} st={c.steps[s.key]} today={today} cerrada={c.cerrada} sinFecha={!conCierre && s.kind === 'aprobacion'} />)}
                <td className="mx-status">
                  <EstadoPill estado={c._estado} />
                  <div className="bar"><span style={{ width: `${c._prog}%` }} /></div>
                  <small className="muted">
                    {c.cerrada ? `Cerrada ${fmtFecha(c.fechaCierreReal)}` : conCierre ? `Cierre ${fmtFecha(c.header.fechaCierre)} · ${diffDays(today, c.header.fechaCierre)} d` : ''}
                  </small>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useApp();
  const [capas, setCapas] = useState(null);
  const [error, setError] = useState('');
  const [f, setF] = useState(() => ({ ...FILTRO_INICIAL, ...(store('capa_filtros') || {}) }));
  const today = hoy();

  useEffect(() => {
    api('/capas').then(setCapas).catch((e) => setError(e.message));
    // la matriz se actualiza sola (cada 30 s y al regresar a la pestaña)
    const cargar = () => { if (!document.hidden) api('/capas', { auto: true }).then(setCapas).catch(() => {}); };
    const t = setInterval(cargar, 30000);
    document.addEventListener('visibilitychange', cargar);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', cargar); };
  }, []);
  useEffect(() => { store('capa_filtros', f); }, [f]);

  const todas = useMemo(() => (capas || []).map((c) => ({
    ...c, _estado: capaEstado(c, today), _txt: textoBusqueda(c), _prog: progreso(c),
  })), [capas, today]);

  const mio = (c) => esResponsable(user, c) || (!c.header.responsableUsuario && normalizar(c.header.responsable) === normalizar(user.nombre));
  const kpis = {
    abiertas: todas.filter((c) => !c.cerrada).length,
    vencidas: todas.filter((c) => c._estado.vencida).length,
    verificacion: todas.filter((c) => c._estado.code === 'verificacion').length,
    aprobacion: todas.filter((c) => c._estado.code === 'aprobacion').length,
    cerradas: todas.filter((c) => c.cerrada).length,
    mias: todas.filter((c) => !c.cerrada && mio(c)).length,
  };

  const filtradas = todas.filter((c) => {
    if (f.tipo !== 'todas' && c.tipo !== f.tipo) return false;
    const e = c._estado;
    if (f.estado === 'abiertas' && c.cerrada) return false;
    if (f.estado === 'vencidas' && !e.vencida) return false;
    if (f.estado === 'verificacion' && e.code !== 'verificacion') return false;
    if (f.estado === 'aprobacion' && e.code !== 'aprobacion') return false;
    if (f.estado === 'cerradas' && !c.cerrada) return false;
    if (f.estado === 'mias' && (c.cerrada || !mio(c))) return false;
    if (f.desde && c.header.fechaEmision < f.desde) return false;
    if (f.hasta && c.header.fechaEmision > f.hasta) return false;
    if (f.q) {
      const palabras = normalizar(f.q).split(/\s+/).filter(Boolean);
      if (!palabras.every((p) => c._txt.includes(p))) return false;
    }
    return true;
  });

  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const hayFiltros = f.q || f.desde || f.hasta || f.tipo !== 'todas' || f.estado !== 'abiertas';

  const tiles = [
    ['abiertas', 'Abiertas', kpis.abiertas, ClipboardList, 'navy'],
    ['vencidas', 'Vencidas', kpis.vencidas, TriangleAlert, 'red'],
    ['verificacion', 'En verificación', kpis.verificacion, ShieldCheck, 'amber'],
    ['aprobacion', 'Por aprobar', kpis.aprobacion, ThumbsUp, 'teal'],
    ['cerradas', 'Cerradas', kpis.cerradas, CircleCheck, 'green'],
  ];
  // Lo que le toca hacer a este usuario, ordenado por fecha de vencimiento
  const pendientes = [];
  for (const c of todas) {
    if (c.cerrada) continue;
    const flow = FLOWS[c.tipo];
    const defDe = (k) => flow.steps.find((s) => s.key === k);
    const pushPaso = (def, extra) => pendientes.push({ c, paso: def.key, def, info: stepInfo(def, c.steps[def.key], today), fecha: c.steps[def.key].fechaCompromiso, ...extra });
    if (flow.verifKey && puedeVerificar(user) && c._estado.code === 'verificacion') {
      pushPaso(defDe(flow.verifKey), { txt: 'Verificar el plan de acción', tipo: 'verif', icon: <ShieldCheck size={15} /> });
    } else if (user.rol === 'verificador' && porVerificar(c).length) {
      for (const def of porVerificar(c)) {
        const vi = verifInfo(c, def, today);
        pendientes.push({ c, paso: def.key, def, info: { code: vi.code, label: vi.plazo }, fecha: vi.limite, txt: `Verificar ${def.short} · ${def.title}`, tipo: 'verif', icon: <ShieldCheck size={15} /> });
      }
    } else if (puedeAprobar(user) && c._estado.code === 'aprobacion') {
      pushPaso(defDe(flow.aprobKey), { txt: 'Aprobar o rechazar', tipo: 'aprob', icon: <ThumbsUp size={15} /> });
    }
    // Si además es el responsable de la CAPA (también puede serlo el verificador o un aprobador), su paso por llenar
    if (mio(c)) {
      const def = flow.steps.find((s) => !c.steps[s.key].done && s.kind !== 'verificacion' && s.kind !== 'aprobacion');
      if (def) pushPaso(def, { txt: `${c.steps[def.key].verificacion?.resultado === 'Rechazado' ? 'Corregir' : 'Llenar'} ${def.short} · ${def.title}`, tipo: 'llenar', icon: <ClipboardList size={15} /> });
    }
    // Actividades a su cargo: subir evidencia (en CAPAs de otra persona) o corregir una rechazada (en cualquiera).
    // Aplica a cualquier rol: al verificador o a un aprobador también se le pueden asignar acciones.
    {
      for (const { def, row } of accionesDe(user, c)) {
        const corregir = row.verificacion === 'Rechazado' && enviaCorreccion(user, c, def, row);
        const completar = completaAccion(user, c, def, row);
        if (!corregir && !completar) continue;
        const d = row.fecha ? diffDays(today, row.fecha) : null;
        const info = d === null ? { code: 'pending', label: 'Sin fecha' } : d < 0 ? { code: 'overdue', label: `Vencida hace ${-d} d` } : { code: d <= 2 ? 'soon' : 'pending', label: d === 0 ? 'Vence hoy' : `Faltan ${d} d` };
        pendientes.push({ c, paso: def.key, fila: row.id, def, info, fecha: row.fecha, txt: `${corregir ? 'Corregir acción rechazada' : (row.evidencias || []).length ? 'Completar acción' : 'Subir evidencia y completar'}: ${row.actividad || 'actividad'} (${def.short})`, tipo: 'llenar', icon: <ClipboardList size={15} /> });
      }
    }
  }
  pendientes.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const fechaLarga = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  const vencidasMias = pendientes.filter((p) => p.info.code === 'overdue').length;

  return (
    <div className="page">
      <section className="hero-row">
        <div className="hero">
          <Olas />
          <div className="hero-txt">
            <small>{fechaLarga.charAt(0).toUpperCase() + fechaLarga.slice(1)}</small>
            <h1>Hola, {user.nombre.split(' ')[0]}</h1>
            <p>
              {pendientes.length
                ? <>Tienes <strong>{pendientes.length}</strong> pendiente{pendientes.length > 1 ? 's' : ''}{vencidasMias ? <> · <strong className="hero-bad">{vencidasMias} vencido{vencidasMias > 1 ? 's' : ''}</strong></> : null}.</>
                : 'Todo en orden. Aquí tienes el seguimiento de las acciones correctivas y preventivas.'}
            </p>
            <div className="hero-btns">
              {puedeCrear(user) && <Link to="/nueva" className="btn primary"><Plus size={18} /> Nueva</Link>}
              {veIndicadores(user) && <Link to="/indicadores" className="btn on-dark"><ChartColumn size={17} /> Ver indicadores</Link>}
            </div>
          </div>
        </div>
        <MisPendientes items={pendientes} />
      </section>

      <div className="kpis">
        {tiles.map(([k, l, n, Icon, color]) => (
          <button key={k} className={`kpi k-${color} ${f.estado === k ? 'on' : ''}`} onClick={() => set({ estado: f.estado === k ? 'todas' : k })}>
            <span className="kpi-icon"><Icon size={18} /></span>
            <span className="kpi-n">{n}</span>
            <span className="kpi-l">{l}</span>
          </button>
        ))}
      </div>

      <div className="filters card">
        <div className="search">
          <Search size={17} />
          <input value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Buscar por código, acción, responsable, descripción…" />
          {f.q && <button className="icon-btn" onClick={() => set({ q: '' })} aria-label="Limpiar"><X size={15} /></button>}
        </div>
        <Segmented size="sm" value={f.tipo} onChange={(v) => set({ tipo: v })} options={[['todas', 'Todas'], ['CAPA', 'CAPA'], ['W5H2', '5W+2H']]} />
        <select value={f.estado} onChange={(e) => set({ estado: e.target.value })}>
          <option value="todas">Todos los estatus</option>
          <option value="abiertas">Abiertas</option>
          <option value="mias">Mis CAPA</option>
          <option value="vencidas">Vencidas</option>
          <option value="verificacion">En verificación</option>
          <option value="aprobacion">Por aprobar</option>
          <option value="cerradas">Cerradas</option>
        </select>
        <div className="date-range">
          <span>Emitidas</span>
          <DateInput clearable placeholder="Desde" value={f.desde} max={f.hasta || undefined} onChange={(v) => set({ desde: v })} aria-label="Desde" />
          <span>a</span>
          <DateInput clearable placeholder="Hasta" value={f.hasta} min={f.desde || undefined} onChange={(v) => set({ hasta: v })} aria-label="Hasta" />
        </div>
        {hayFiltros && <button className="link" onClick={() => setF(FILTRO_INICIAL)}>Limpiar filtros</button>}
      </div>

      {error && <div className="form-error">{error}</div>}
      {!capas && !error && <div className="skeleton" />}
      {capas && !filtradas.length && (
        <div className="empty card">
          <Inbox size={34} />
          <p>{capas.length ? 'Ninguna CAPA coincide con los filtros.' : 'Todavía no hay CAPAs registradas.'}</p>
          {capas.length ? <button className="btn ghost" onClick={() => setF({ ...FILTRO_INICIAL, estado: 'todas' })}>Ver todas</button>
            : puedeCrear(user) ? <Link to="/nueva" className="btn primary"><Plus size={17} /> Registrar la primera</Link> : null}
        </div>
      )}
      {(f.tipo === 'todas' || f.tipo === 'CAPA') && <Matriz tipo="CAPA" rows={filtradas.filter((c) => c.tipo === 'CAPA')} today={today} />}
      {(f.tipo === 'todas' || f.tipo === 'W5H2') && <Matriz tipo="W5H2" rows={filtradas.filter((c) => c.tipo === 'W5H2')} today={today} />}

      <div className="legend">
        <span><i className="st-done" /> Completado</span>
        <span><i className="st-pending" /> En tiempo</span>
        <span><i className="st-soon" /> Por vencer</span>
        <span><i className="st-overdue" /> Vencido</span>
      </div>
    </div>
  );
}
