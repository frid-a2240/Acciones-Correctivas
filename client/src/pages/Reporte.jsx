import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Printer, Share2 } from 'lucide-react';
import { api, ruta } from '../api.js';
import { useApp } from '../ctx.js';
import { firmaDe } from '../components/ui.jsx';
import { Pescado } from '../components/Pescado.jsx';
import {
  FLOWS, PREGUNTAS_5W2H, capaEstado, decisionVerificacion, esAuditoria, firmaResponsable, fmtFecha, fuenteTexto, hayCausas, hoy, problemaAnalizar, puedeEditar,
  stepInfo, verifResultado, verCierre, nombresResponsables, responsablesDe } from '../../../shared/flows.js';

// Hoja carta a 96 dpi: 8.5 × 11 in
const HOJA_W = 816;
const HOJA_H = 1056;

const vacio = <p className="hj-vacio">Sin registros.</p>;

function Tabla({ rows, cols, legado }) {
  if (!rows?.length) return vacio;
  return (
    <table className="hj-table">
      <thead><tr>{cols.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{cols.map(([k, , fecha]) => <td key={k} className={fecha || k === 'estatus' || k === 'verificacion' ? 'nw' : ''}>{fecha ? fmtFecha(r[k]) : ((k === 'verificacion' && r[k] === 'Pendiente' ? '' : r[k]) || (k === 'verificacion' && !legado ? 'Por verificar' : '—'))}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

const ACC = [['actividad', 'Actividad'], ['responsable', 'Responsable'], ['fecha', 'Fecha', true], ['verificacion', 'Verificación']];

function Respuestas({ data }) {
  const items = PREGUNTAS_5W2H.filter(([k]) => data[k]);
  if (!items.length) return vacio;
  return <dl className="hj-dl dos">{items.map(([k, l]) => <React.Fragment key={k}><dt>{l}</dt><dd>{data[k]}</dd></React.Fragment>)}</dl>;
}

function Porques({ data, siVacio = null }) {
  const pq = (data.porques || []).map((v, i) => [i + 1, v]).filter(([, v]) => v);
  if (!pq.length) return siVacio;
  return <dl className="hj-dl pq">{pq.map(([n, v]) => <React.Fragment key={n}><dt>{n}. ¿Por qué?</dt><dd>{v}</dd></React.Fragment>)}</dl>;
}

/** Un renglón del reporte por paso: inicia con su clave (D1-D2, D3… / F1, F2…) */
function Renglon({ doc, def, today, children, sinFecha }) {
  const st = doc.steps[def.key];
  const info = stepInfo(def, st, today, doc.cerrada);
  if (sinFecha && !st.done) {
    // participantes: la aprobación (cierre) sin fecha límite
    return (
      <section className="hj-r">
        <div className="hj-r-cod">{def.short}</div>
        <div className="hj-r-body">
          <header className="hj-r-head"><b>{def.title}</b><span><em className="hj-st st-pending">Pendiente</em></span></header>
          <div className="hj-r-cont">{children}</div>
        </div>
      </section>
    );
  }
  return (
    <section className="hj-r">
      <div className="hj-r-cod">{def.short}</div>
      <div className="hj-r-body">
        <header className="hj-r-head">
          <b>{def.title}</b>
          <span>
            Fecha límite <i>{fmtFecha(st.fechaCompromiso)}</i> · Contestado <i>{st.done ? fmtFecha(st.fechaContestacion) : '—'}</i> · <em className={`hj-st st-${info.code}`}>{info.label}</em>
          </span>
        </header>
        <div className="hj-r-cont">{children}</div>
      </div>
    </section>
  );
}

function Decision({ dec, ok, no }) {
  if (!dec) return null;
  return (
    <p className="hj-p hj-dec">
      <b>{/^(aprobad|Verificad)/.test(dec.resultado) ? ok : no}</b> por {dec.por} · {fmtFecha(dec.fecha)}{dec.comentario ? <> — “{dec.comentario}”</> : null}
    </p>
  );
}

/** Pasos en orden, uno por renglón */
function Pasos({ doc, flow, today }) {
  const { user } = useApp();
  const s = doc.steps;
  const legado = !!doc.verificacion?.legado; // verificada con el paso D6, que ya no existe
  const contenido = (def) => {
    const st = s[def.key];
    const d = st.data || {};
    switch (def.kind) {
      case 'registro':
        return <p className="hj-p hj-desc">{doc.header.descripcion}</p>;
      case 'equipo':
        return (
          <>
            <p className="hj-p"><b>Equipo:</b> {(d.equipo || []).map((e) => [e.nombre, e.puesto].filter(Boolean).join(' – ')).filter(Boolean).join(' · ') || '—'}</p>
            <Respuestas data={d} />
            {d.descripcionDetallada && <p className="hj-p"><b>Descripción detallada:</b> {d.descripcionDetallada}</p>}
          </>
        );
      case 'w5h2': return <Respuestas data={d} />;
      case 'porques': {
        const problema = String(problemaAnalizar(doc) || '').split('\n').map((x) => x.trim()).filter(Boolean).join(' · ');
        return (
          <>
            {problema && <p className="hj-p"><b>Problema a analizar:</b> {problema}</p>}
            <Porques data={d} siVacio={problema || d.causaRaiz ? null : vacio} />
            {(problema || d.causaRaiz || (d.porques || []).some(Boolean)) && <p className="hj-p hj-causa"><b>Causa raíz analizada:</b> {d.causaRaiz || '—'}</p>}
          </>
        );
      }
      case 'contencion': return <Tabla rows={d.acciones} cols={ACC} legado={legado} />;
      case 'causa': {
        // el resumen 5W+2H viene en renglones: en el reporte va en uno solo para que quepa en la hoja
        const problema = String(problemaAnalizar(doc) || '').split('\n').map((x) => x.trim()).filter(Boolean).join(' · ');
        return (
          <>
            {problema && <p className="hj-p"><b>Problema a analizar:</b> {problema}</p>}
            {hayCausas(d.ishikawa) && <Pescado ish={d.ishikawa} rep />}
            <Porques data={d} />
            <p className="hj-p hj-causa"><b>Causa raíz:</b> {d.causaRaiz || '—'}</p>
          </>
        );
      }
      case 'plan':
        return (
          <>
            <h5>Acciones correctivas</h5>
            <Tabla rows={d.correctivas} cols={ACC} legado={legado} />
            {d.preventivas?.length > 0 && (<><h5>Acciones preventivas</h5><Tabla rows={d.preventivas} cols={ACC} legado={legado} /></>)}
          </>
        );
      case 'tratamiento':
        return <Tabla rows={d.acciones} cols={ACC} legado={legado} />;
      case 'verificacion':
        return (
          <>
            <p className="hj-p"><b>¿Se implementaron todas las acciones?</b> {d.implementadas || '—'}{d.comentarios ? ` · ${d.comentarios}` : ''}</p>
            <Decision dec={st.decision} ok="Aprobado" no="Rechazado" />
          </>
        );
      case 'aprobacion':
        return st.decision ? <Decision dec={st.decision} ok="Aprobada" no="Rechazada" /> : <p className="hj-vacio">Pendiente de aprobación.</p>;
      default: return null;
    }
  };
  // «Verificado por…» de cada paso de la CAPA
  const verif = (def) => {
    if (!def.verifica || verifResultado(doc, def) === 'Pendiente') return null;
    return <Decision dec={s[def.key].verificacion || doc.verificacion} ok="Verificado" no="Rechazado" />;
  };
  return (
    <div className="hj-renglones">
      {flow.steps.map((def) => <Renglon key={def.key} doc={doc} def={def} today={today} sinFecha={def.kind === 'aprobacion' && !verCierre(user)}>{contenido(def)}{verif(def)}</Renglon>)}
    </div>
  );
}

export default function Reporte() {
  const { id } = useParams();
  const { notify, user, users } = useApp();
  const [doc, setDoc] = useState(null);
  const [ref, setRef] = useState('');
  const [escala, setEscala] = useState(1);
  const t = useRef(null);
  const contenido = useRef(null);
  const marco = useRef(null);
  const today = hoy();

  useEffect(() => {
    api(`/capas/${id}`).then((d) => { setDoc(d); setRef(d.header.referencia || ''); }).catch((e) => notify(e.message, 'err'));
  }, [id, notify]);

  // Ajusta el tamaño para LLENAR la hoja sin pasarse de UNA página:
  // busca el zoom más grande con el que todo el contenido todavía cabe (agranda si sobra espacio, reduce si no cabe).
  const ajustar = useCallback(() => {
    const el = contenido.current;
    if (!el) return;
    const hoja = el.parentElement;
    const disponible = hoja.clientHeight;
    el.style.minHeight = '0';
    // proporción contenido/hoja; ambos con la misma escala de pantalla, así funciona también en celular
    // el pescado se vuelve a acomodar porque el ancho disponible cambia con el zoom
    const poner = (z) => { el.style.zoom = String(z); el.querySelectorAll('.pez').forEach((x) => x.acomodar?.()); };
    const cabe = (z) => { poner(z); return el.getBoundingClientRect().height <= hoja.getBoundingClientRect().height; };
    let lo = 0.45;
    let hi = 1.2; // tope para que un reporte casi vacío no se vea con letra gigante
    if (cabe(hi)) lo = hi;
    else {
      for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (cabe(m)) lo = m; else hi = m; }
    }
    const z = Math.floor(lo * 1000) / 1000;
    poner(z);
    el.style.minHeight = `${disponible / z}px`; // las firmas quedan al pie de la hoja
  }, []);
  useLayoutEffect(() => { ajustar(); }, [doc, ref, users, ajustar]);
  useEffect(() => {
    window.addEventListener('beforeprint', ajustar);
    document.fonts?.ready.then(ajustar);
    // las imágenes (logo y firmas) cambian el alto al terminar de cargar
    const imgs = contenido.current ? [...contenido.current.querySelectorAll('img')] : [];
    imgs.forEach((im) => { if (!im.complete) im.addEventListener('load', ajustar, { once: true }); });
    return () => window.removeEventListener('beforeprint', ajustar);
  }, [ajustar, doc, users]);

  // En pantallas angostas (celular) la hoja se muestra a escala
  useLayoutEffect(() => {
    const el = marco.current;
    if (!el) return undefined;
    const medir = () => setEscala(Math.min(1, el.clientWidth / HOJA_W));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc]);

  const cambiarRef = (v) => {
    setRef(v);
    clearTimeout(t.current);
    t.current = setTimeout(() => api(`/capas/${id}/header`, { method: 'PATCH', body: { referencia: v } }).catch((e) => notify(e.message, 'err')), 600);
  };

  if (!doc) return <div className="page"><div className="skeleton" /></div>;
  const flow = FLOWS[doc.tipo];
  const h = doc.header;
  const estado = capaEstado(doc, today);
  const editaRef = puedeEditar(user, doc, flow.steps[0]);
  const compartir = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: `Reporte ${doc.folio}`, url });
      else { await navigator.clipboard.writeText(url); notify('Enlace copiado'); }
    } catch { /* cancelado */ }
  };

  // Orden de firmas: responsable (firma digital: su nombre), verificador y aprobador final
  const resp = firmaResponsable(doc);
  const stAprob = doc.steps[flow.aprobKey];
  const firmas = [
    { titulo: 'Cumplió', rol: 'Responsable', digital: true, dec: resp && { por: resp.nombre, fecha: resp.fecha } },
    { titulo: 'Verificó', rol: 'Aprobador (Verificador)', dec: decisionVerificacion(doc) },
    { titulo: doc.cerrada ? 'Aprobó y cerró' : 'Aprobación final', rol: 'Aprobador final', dec: stAprob.done ? stAprob.decision : null },
  ];

  return (
    <div className="page reporte">
      <div className="no-print r-toolbar">
        <Link to={`/capa/${id}`} className="back"><ArrowLeft size={17} /> Volver a la {flow.label}</Link>
        <div className="r-btns">
          <button className="btn ghost" onClick={compartir}><Share2 size={17} /> Compartir</button>
          <button className="btn primary" onClick={() => { ajustar(); window.print(); }}><Printer size={17} /> Imprimir / PDF</button>
        </div>
      </div>

      <div className="hj-marco" ref={marco}>
        <div className="hj-escala" style={{ transform: `scale(${escala})`, height: HOJA_H * escala, width: HOJA_W * escala }}>
          <article className="hj-hoja">
            <div className="hj-contenido" ref={contenido}>
              <header className="hj-head">
                <img src={ruta('/logo-completo.jpg')} alt="ISP Infraestructura y Servicios Portuarios" />
                <div className="hj-titulo">
                  <h1>{doc.tipo === 'CAPA' ? 'Reporte de Acción Correctiva / Acción Preventiva' : 'Reporte de No Conformidad / Observación / Oportunidad de Mejora'}</h1>
                  <span>{doc.tipo === 'CAPA' ? 'Metodología 8D' : 'Metodología 5W + 2H'} · Sistema de Acciones Correctivas / Preventivas</span>
                </div>
                <div className="hj-folio">
                  <small>No. de acción correctiva</small>
                  <strong>{doc.folio}</strong>
                  <span className={`hj-estado es-${estado.vencida ? 'vencida' : estado.code}`}>{estado.vencida ? 'Vencida' : estado.label.split(' · ')[0]}</span>
                </div>
              </header>

              <div className="hj-datos">
                <div><small>{responsablesDe(doc).length > 1 ? 'Responsables' : 'Responsable'}</small><b>{nombresResponsables(doc) || '—'}</b></div>
                <div><small>Departamento</small><b>{h.departamento || '—'}</b></div>
                <div><small>Puesto</small><b>{h.puesto || '—'}</b></div>
                <div><small>Emisor / Originador</small><b>{h.emisor || '—'}</b></div>
                <label className="hj-ref">
                  <small>Referencia</small>
                  <textarea rows={1} value={ref} readOnly={!editaRef} onChange={(e) => cambiarRef(e.target.value.replace(/\n/g, ' '))} placeholder={editaRef ? 'Escribe la referencia…' : '—'} />
                </label>
                <div><small>{esAuditoria(h.clasificacion) ? 'Fuente / Auditoría' : 'Fuente'}</small><b>{fuenteTexto(h)}</b></div>
                <div><small>Clasificación</small><b>{h.clasificacion || '—'}</b></div>
                <div><small>Emisión</small><b>{fmtFecha(h.fechaEmision)}</b></div>
                {verCierre(user) && <div><small>Límite de cierre</small><b>{fmtFecha(h.fechaCierre)}</b></div>}
                <div><small>{doc.cerrada ? 'Cerrada el' : 'Estatus'}</small><b>{doc.cerrada ? fmtFecha(doc.fechaCierreReal) : estado.label}</b></div>
              </div>

              <Pasos doc={doc} flow={flow} today={today} />

              <section className="hj-firmas">
                {firmas.map(({ titulo, rol, dec, digital }) => {
                  const firma = dec && !digital ? firmaDe(dec, users) : null;
                  return (
                    <div key={titulo} className="hj-firma">
                      <div className="hj-firma-img">
                        {firma ? <img src={ruta(firma)} alt={`Firma de ${dec.por}`} />
                          : dec && digital ? <em className="hj-firma-digital">{dec.por}</em>
                            : <span>{dec ? 'Sin firma registrada' : 'Pendiente'}</span>}
                      </div>
                      <div className="hj-firma-linea" />
                      <b>{dec ? (digital ? rol : dec.por) : ' '}</b>
                      <small>{digital && dec ? 'Firma digital' : digital ? rol : `${rol} · ${titulo}`}{dec && <> · <span className="nw">{fmtFecha(dec.fecha)}</span></>}</small>
                      {dec?.comentario && <small className="hj-firma-com">“{dec.comentario}”</small>}
                    </div>
                  );
                })}
              </section>

            </div>
          </article>
        </div>
      </div>
    </div>
  );
}
