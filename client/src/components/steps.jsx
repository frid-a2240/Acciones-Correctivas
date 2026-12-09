import React from 'react';
import { CalendarClock, CircleCheck, Clock, Fish, Lightbulb, ListChecks, Mail, MessageCircleQuestion, Paperclip, Plus, Send, ShieldAlert, ShieldCheck, Users, Wand2, Trash2, Wrench, X } from 'lucide-react';
import { useApp } from '../ctx.js';
import {
  CLASIFICACIONES, FLOWS, PREGUNTAS_5W2H, VERIF_DIAS, APROB_DIAS, diasVerificacion, addDays, clasificacionesDe, decisionVerificacion,
  esAuditoria, filaCorregida, filasDe, fmtFecha, MAX_RESPONSABLES, fuentesDe, hoy, pasoFuenteProblema, problemaAuto, problemaAnalizar, problemaManual, verifInfo, verifResultado, verificable,
  verCierre } from '../../../shared/flows.js';
import {
  ActionTable, DateInput, DecisionBox, DecisionResultado, Evidencias, FechaFija, Field, MarcaVerif, PersonInput, Segmented,
} from './ui.jsx';
import { Pescado } from './Pescado.jsx';

const COLS_ACCION = [
  { key: 'actividad', label: 'Actividad', type: 'textarea', w: '2fr', placeholder: '¿Qué se va a hacer?' },
  { key: 'responsable', label: 'Responsable', type: 'person', w: '1.2fr' },
  { key: 'correo', label: 'Correo', type: 'email', w: '1.5fr' },
  { key: 'fecha', label: 'Fecha', type: 'date', w: '170px' },
  { key: 'estatus', label: 'Estatus', type: 'status', w: '135px' },
];

function Seccion({ icon: Icon, title, desc, children }) {
  return (
    <section className="sec">
      <div className="sec-head">
        {Icon && <span className="sec-icon"><Icon size={17} /></span>}
        <div><h4>{title}</h4>{desc && <p>{desc}</p>}</div>
      </div>
      {children}
    </section>
  );
}

/** Lista de clasificaciones del tipo (CAPA o 5W+2H); los hallazgos de auditoría van agrupados */
function ClasificacionSelect({ tipo, value, onChange }) {
  const legado = value && !clasificacionesDe(tipo).includes(value); // valor de antes de este catálogo
  return (
    <select value={value || ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">Selecciona…</option>
      {legado && <option value={value}>{value} (anterior)</option>}
      {(CLASIFICACIONES[tipo] || []).map((c) => (typeof c === 'string'
        ? <option key={c} value={c}>{c}</option>
        : (
          <optgroup key={c.grupo} label={c.grupo}>
            {c.opciones.map((o) => <option key={o} value={o}>{o.split(' · ').pop()}</option>)}
          </optgroup>
        )))}
    </select>
  );
}

// ---------- Otros responsables (opcional: casi siempre es uno solo) ----------
const OTRO_VACIO = { responsable: '', responsableUsuario: '', responsableCorreo: '', departamento: '', puesto: '' };
function OtrosResponsables({ h, set }) {
  const { users } = useApp();
  const lista = Array.isArray(h.otrosResponsables) ? h.otrosResponsables : [];
  const poner = (l) => set({ otrosResponsables: l });
  const cambia = (i, patch) => poner(lista.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const puedeMas = lista.length + 1 < MAX_RESPONSABLES;
  return (
    <div className="field wide otros-resp">
      {lista.length > 0 && <span>Otros responsables</span>}
      {lista.map((r, i) => {
        const u = r.responsableUsuario ? users.find((x) => x.usuario === r.responsableUsuario) : null;
        const sinCorreo = !!u && !u.email;
        return (
          <div key={i} className="otro-resp">
            <PersonInput
              value={r.responsable}
              placeholder="Nombre o número de control"
              onChange={(v) => cambia(i, { ...OTRO_VACIO, responsable: v })}
              onPick={(x) => cambia(i, { responsable: x.nombre, responsableUsuario: x.usuario || '', responsableCorreo: x.email || '', departamento: x.departamento || '', puesto: x.puesto || '' })}
            />
            {sinCorreo
              ? <input type="email" value={r.responsableCorreo || ''} placeholder="Aún no se registra: escribe su correo" onChange={(e) => cambia(i, { responsableCorreo: e.target.value.trim() })} />
              : <input type="email" value={r.responsableCorreo || ''} readOnly placeholder={u ? '—' : 'Su correo se llena solo'} />}
            <button type="button" className="otro-quitar" title="Quitar a este responsable" onClick={() => poner(lista.filter((_, j) => j !== i))}><X size={16} /></button>
            {r.departamento && <small className="hint">{[r.departamento, r.puesto].filter(Boolean).join(' · ')}</small>}
          </div>
        );
      })}
      {puedeMas && (
        <button type="button" className="btn-add" onClick={() => poner([...lista, { ...OTRO_VACIO }])}>
          <Plus size={16} /> {lista.length ? 'Agregar otro responsable' : '¿Son varios responsables? Agregar otro'}
        </button>
      )}
      {lista.length > 0 && <small className="hint">Todos pueden llenar las fases y a todos les llegan los mismos avisos. Si alguno aún no se registra, escribe su correo: le llegará la invitación a registrarse.</small>}
    </div>
  );
}

// ---------- Responsable(s): en la emisión y al cambiarlo después ----------
export function ResponsableCampos({ h, set }) {
  const { users } = useApp();
  // ¿El responsable elegido aún no registra su correo? (lo registra en su primer ingreso)
  const elegido = h.responsableUsuario ? users.find((u) => u.usuario === h.responsableUsuario) : null;
  const sinCorreo = !!elegido && !elegido.email;
  return (
    <>
      <Field label="Responsable *" hint={elegido ? 'Es quien llenará las fases.' : 'Escribe su nombre o número de control y elígelo de la lista.'}>
        <PersonInput
          value={h.responsable}
          placeholder="Nombre o número de control"
          onChange={(v) => set({ responsable: v, responsableUsuario: '', responsableCorreo: '', departamento: '', puesto: '' })}
          onPick={(u) => set({ responsable: u.nombre, responsableUsuario: u.usuario || '', responsableCorreo: u.email, departamento: u.departamento, puesto: u.puesto })}
        />
      </Field>
      <Field
        label={sinCorreo ? 'Correo del responsable *' : 'Correo del responsable'}
        hint={sinCorreo ? 'Aún no se registra en el sistema: escribe su correo. Le llegará el aviso de su CAPA con la invitación a registrarse; cuando se registre, se usará el de su cuenta.' : 'Se llena solo con el que registró.'}
      >
        {sinCorreo
          ? <input type="email" value={h.responsableCorreo || ''} placeholder="correo@ejemplo.com" onChange={(e) => set({ responsableCorreo: e.target.value.trim() })} />
          : <input type="email" value={h.responsableCorreo || ''} readOnly placeholder="—" />}
      </Field>
      <OtrosResponsables h={h} set={set} />
    </>
  );
}

// ---------- Registro (encabezado) ----------
export function RegistroForm({ h, set, tipo }) {
  const { user } = useApp();
  const flow = FLOWS[tipo];
  const calc = h.fechaCierre || (h.fechaEmision ? addDays(h.fechaEmision, flow.totalDias) : '');
  const aud = esAuditoria(h.clasificacion); // NC mayor / menor: la fuente indica si la auditoría fue interna o externa
  return (
    <div className="form-grid">
      <Field
        label={aud ? <>Fuente <span className="lbl-aud">/ Auditoría</span></> : 'Fuente'}
        hint={aud ? '¿El hallazgo viene de una auditoría interna o de una externa (cliente, certificadora)?' : undefined}
      >
        {fuentesDe(tipo).length > 1
          ? <Segmented options={fuentesDe(tipo).map((f) => [f, aud ? `Auditoría ${f.toLowerCase()}` : f])} value={h.fuente} onChange={(v) => set({ fuente: v })} />
          : <input value={fuentesDe(tipo)[0]} readOnly title={`El ${flow.label} siempre es interno`} />}
      </Field>
      <Field label="Clasificación *">
        <ClasificacionSelect tipo={tipo} value={h.clasificacion} onChange={(v) => set({ clasificacion: v })} />
      </Field>
      <Field label="Descripción de la no conformidad *" wide>
        <textarea rows={4} value={h.descripcion || ''} placeholder="Describe brevemente qué se encontró…" onChange={(e) => set({ descripcion: e.target.value })} />
      </Field>
      <ResponsableCampos h={h} set={set} />
      <Field label="Departamento / Área"><input value={h.departamento || ''} readOnly /></Field>
      <Field label="Puesto"><input value={h.puesto || ''} readOnly /></Field>
      <Field label="Emisor / Originador">
        <PersonInput value={h.emisor} onChange={(v) => set({ emisor: v })} placeholder="Quién detectó / emite" />
      </Field>
      <Field label="Referencia" hint="Auditoría, queja, cláusula, folio externo…">
        <input value={h.referencia || ''} onChange={(e) => set({ referencia: e.target.value })} />
      </Field>
      <Field label="Fecha de emisión">
        <DateInput value={h.fechaEmision || ''} max={hoy()} onChange={(v) => v && set({ fechaEmision: v })} />
      </Field>
      {verCierre(user) && <Field label="Fecha límite de cierre" hint={flow.verifKey
        ? `Automática: emisión + ${flow.totalDias} días. No se puede modificar.`
        : `Automática: emisión + ${flow.totalDias} días (ya incluye los ${APROB_DIAS} de aprobación). Solo se recorre si una acción de ${flow.steps.find((s) => s.key === flow.planKey).short} tiene fecha posterior. No se puede modificar.`}>
        <FechaFija value={calc} titulo="La calcula el sistema; nadie la puede cambiar" />
      </Field>}
      <Field label="Evidencia" wide>
        <Evidencias files={h.evidencias || []} onChange={(v) => set({ evidencias: v })} />
      </Field>
    </div>
  );
}

// ---------- 5W + 2H ----------
export function W5H2Fields({ data, set }) {
  return (
    <div className="w5h2">
      {PREGUNTAS_5W2H.map(([k, l, hint, significado]) => (
        <label key={k} className="w-item">
          <span className="w-q">{l} <small className="w-desc">({significado})</small></span>
          <textarea rows={2} placeholder={hint} value={data[k] || ''} onChange={(e) => set({ ...data, [k]: e.target.value })} />
        </label>
      ))}
    </div>
  );
}

/** 5W+2H · F1 (clave F2): las respuestas pasan en resumen a F2 · Problema a analizar */
export function W5H2Step({ data, set }) {
  return (
    <Seccion icon={MessageCircleQuestion} title="5W + 2H" desc="Responde lo que aplique; no es obligatorio llenar todo. El resumen de tus respuestas pasa en automático a F2 · Problema a analizar.">
      <W5H2Fields data={data} set={set} />
    </Seccion>
  );
}

export function EquipoStep({ data, set }) {
  return (
    <>
      <Seccion icon={Users} title="Equipo multidisciplinario" desc="¿Quiénes participan en la solución?">
        <ActionTable
          rows={data.equipo || []}
          onChange={(v) => set({ ...data, equipo: v })}
          addLabel="Agregar integrante"
          empty="Agrega a las personas del equipo."
          columns={[
            { key: 'nombre', label: 'Nombre', type: 'person', w: '1.4fr' },
            { key: 'departamento', label: 'Departamento', w: '1fr' },
            { key: 'puesto', label: 'Puesto', w: '1fr' },
            { key: 'correo', label: 'Correo', type: 'email', w: '1.3fr' },
          ]}
        />
      </Seccion>
      <Seccion icon={MessageCircleQuestion} title="5W + 2H" desc="Responde lo que aplique; no es obligatorio llenar todo. El resumen de tus respuestas pasa en automático a F4 · Problema a analizar.">
        <W5H2Fields data={data} set={set} />
      </Seccion>
    </>
  );
}

function AvisoCorreo({ texto }) {
  return <div className="note"><Mail size={16} /> {texto}</div>;
}

const useVerificadores = () => {
  const { users } = useApp();
  return users.filter((u) => u.rol === 'verificador' && u.activo).map((u) => u.nombre).join(', ') || 'el verificador';
};

/** Tabla de actividades con su verificación (solo el verificador) y su propia evidencia */
function TablaActividades({ rows = [], onChange, readOnly, canVerify, onVerificar, legado, empty, que = 'actividad', puedeSubir, onEvidencia, soloRechazadas, puedeEnviar, onCorregir, tabla = 'acciones', fechaAccion, hecho, puedeCompletar, onCompletar, modificaAccion, onEliminarAccion }) {
  const { user } = useApp();
  // eliminar acciones con datos: únicamente Nadia, con su botón «Eliminar acción» (los renglones vacíos, cualquiera que edite)
  const conDatos = (r) => !!(String(r.actividad || '').trim() || String(r.responsable || '').trim() || (r.evidencias || []).length);
  // cada quien quita solo los archivos que subió (el administrador, cualquiera)
  const quitaArchivo = (f) => user?.rol === 'admin' || !f.subidoPor || f.subidoPor === user?.nombre;
  const cols = [
    // Nadia cambia la fecha de cada acción de un paso completado (sin avisos)
    ...COLS_ACCION.filter((c) => c.key !== 'estatus').map((c) => (c.key === 'fecha' && fechaAccion
      ? { ...c, render: (r) => <div className="fecha-edit"><DateInput value={r.fecha || ''} onChange={(v) => v && v !== r.fecha && fechaAccion(tabla, r.id, v)} /></div> }
      : c)),
    {
      key: 'verificacion',
      label: 'Verificación',
      w: '160px',
      // antes de este cambio las actividades no se verificaban una por una
      render: (r) => (legado && (r.verificacion || 'Pendiente') === 'Pendiente' ? <div className="cell-ro">—</div>
        // acción de otra persona que aún no se cumple: no se puede verificar todavía
        : hecho && !r.cumplidaFecha && (r.verificacion || 'Pendiente') === 'Pendiente' && String(r.actividad || '').trim()
          ? <div className="cell-ro acc-espera" title="Se verifica cuando su responsable sube la evidencia y presiona «Completar acción»">Pendiente de {String(r.responsable || 'su responsable').split(' ')[0]}</div>
          : (
        <MarcaVerif valor={r.verificacion || 'Pendiente'} por={r.verificadoPor} fecha={r.verificadoFecha} canVerify={canVerify && !!r.id} onSet={(v, com) => onVerificar(r.id, v, com)} />
      )),
    },
  ];
  // Paso completado con actividades rechazadas: el responsable de la CAPA modifica SUS acciones (rechazadas o sin cumplir) y puede
  // agregar más; las de otras personas solo las ve (las corrige quien la tiene)
  const soloVer = (r) => !!soloRechazadas && !modificaAccion?.(r);
  const fija = (r) => r.verificacion === 'Verificado' || soloVer(r);
  const editable = !readOnly || !!soloRechazadas;
  return (
    <ActionTable
      apilada
      rows={rows}
      onChange={onChange}
      columns={cols}
      readOnly={!editable}
      empty={empty}
      filaFija={fija}
      filaSoloVer={soloVer}
      sinQuitar={conDatos}
      nueva={soloRechazadas ? { agregadaTrasCompletar: true } : undefined}
      addLabel={soloRechazadas ? 'Agregar otra acción' : undefined}
      detalle={(r, i, setRow) => {
        // el responsable de esta actividad (aunque no llene la CAPA) sube aquí su evidencia
        const propia = !editable && !!puedeSubir?.(r);
        return (
        <>
          {propia && <div className="acc-mia"><Paperclip size={14} /> {r.verificacion === 'Rechazado' ? 'Esta actividad está a tu cargo y la rechazaron: sube aquí la evidencia corregida.' : r.cumplidaFecha ? `Completaste esta acción el ${fmtFecha(r.cumplidaFecha)}.` : 'Esta actividad está a tu cargo: sube aquí su evidencia y presiona «Completar acción».'}</div>}
          {puedeCompletar?.(r) && (() => {
            const lista = (r.evidencias || []).length > 0;
            return (
              <div className={`acc-corr ${lista ? 'ok' : ''}`}>
                <span>{lista ? 'Listo: completa la acción para que se verifique.' : 'Sube la evidencia y después presiona «Completar acción».'}</span>
                <button type="button" className="btn primary sm" disabled={!lista} onClick={() => onCompletar(r.id)}><CircleCheck size={14} /> Completar acción</button>
              </div>
            );
          })()}
          {!editable && onEliminarAccion && r.id && (
            <div className="acc-borrar">
              <button type="button" className="del-txt" onClick={() => window.confirm(`¿Eliminar la acción «${r.actividad || 'sin nombre'}» con su evidencia? Queda en el historial.`) && onEliminarAccion(r.id)}><Trash2 size={14} /> Eliminar acción</button>
            </div>
          )}
          {r.verificacion === 'Rechazado' && r.verifComentario && (
            <div className="verif-motivo"><b>Rechazada:</b> {r.verifComentario}</div>
          )}
          {r.verificacion === 'Rechazado' && (() => {
            // quien la corrige la envía de nuevo a verificación; los demás ven que está pendiente
            const envia = !!puedeEnviar?.(r);
            const lista = filaCorregida(r);
            return (
              <div className={`acc-corr ${envia && lista ? 'ok' : ''}`}>
                <span>
                  {envia
                    ? (lista ? 'Listo: envía la corrección para que se verifique de nuevo.' : 'Sube la evidencia corregida y después presiona «Enviar corrección».')
                    : `Acción pendiente por resolver de ${r.responsable || 'su responsable'}: la corrige y la envía de nuevo a verificación.${soloRechazadas ? ' Tú no necesitas hacer nada.' : ''}`}
                </span>
                {envia && <button type="button" className="btn primary sm" disabled={!lista} onClick={() => onCorregir(r.id)}><Send size={14} /> Enviar corrección</button>}
              </div>
            );
          })()}
          {r.verificacion !== 'Rechazado' && r.rechazoPrevio?.comentario && (
            <div className="verif-motivo previo"><b>Rechazo anterior{r.rechazoPrevio.fecha ? ` (${fmtFecha(r.rechazoPrevio.fecha)})` : ''}:</b> {r.rechazoPrevio.comentario}</div>
          )}
          <div className="acc-evid">
            <span className="acc-evid-lbl"><Paperclip size={13} /> Evidencia de la {que} {i + 1}</span>
            <Evidencias
              compact
              readOnly={(!editable && !propia) || fija(r) || soloVer(r)}
              files={r.evidencias || []}
              puedeQuitar={quitaArchivo}
              onChange={(v) => (propia ? onEvidencia(r.id, v) : setRow({ evidencias: v }))}
            />
          </div>
        </>
        );
      }}
    />
  );
}

function EvidenciaGeneral({ data, set, readOnly }) {
  if (!(data.evidencias || []).length) return null;
  return (
    <Seccion title="Evidencia general" desc="Archivos que se subieron antes de que cada actividad tuviera su propia evidencia.">
      <Evidencias readOnly={readOnly} files={data.evidencias} onChange={(v) => set({ ...data, evidencias: v })} />
    </Seccion>
  );
}

export function ContencionStep({ data, set, readOnly, canVerify, onVerificar, legado, puedeSubir, onEvidencia, soloRechazadas, puedeEnviar, onCorregir, fechaAccion, ...mas }) {
  const verificadores = useVerificadores();
  return (
    <>
      <Seccion
        icon={ShieldAlert}
        title="Acciones de contención"
        desc={`Acciones inmediatas para contener el problema. Cada actividad lleva su propia evidencia. La verificación la marca ${verificadores}.`}
      >
        <TablaActividades rows={data.acciones} onChange={(v) => set({ ...data, acciones: v })} readOnly={readOnly} canVerify={canVerify} onVerificar={onVerificar} legado={legado} puedeSubir={puedeSubir} onEvidencia={onEvidencia} soloRechazadas={soloRechazadas} puedeEnviar={puedeEnviar} onCorregir={onCorregir} fechaAccion={fechaAccion} tabla="acciones" {...mas} />
      </Seccion>
      <EvidenciaGeneral data={data} set={set} readOnly={readOnly} />
      {!readOnly && <AvisoCorreo texto={`Al presionar «Completar paso» se envía un correo a cada responsable con sus acciones y se avisa a ${verificadores} para verificarlas.`} />}
    </>
  );
}

/**
 * Verificación de un paso: marca y fecha límite (solo la ve el verificador).
 * Solo el plan de acción (CAPA F5 / 5W+2H F4) lleva evidencia de la verificación; los demás pasos solo se marcan.
 * En los pasos con tabla de actividades la marca va por actividad; aquí solo se resume.
 */
export function VerificacionPaso({ doc, def, st, user, onVerificarPaso, onEvidencia }) {
  const verificadores = useVerificadores();
  if (!def.verifica) return null;
  const abierta = verificable(doc, def);
  const res = verifResultado(doc, def);
  const files = st.evidVerif || [];
  const conEvidencia = def.key === FLOWS[doc.tipo].planKey;
  if (!abierta && res === 'Pendiente' && !files.length) {
    return doc.cerrada ? null : <div className="vp-espera"><ShieldCheck size={16} /> Al completar el paso, lo verifica {verificadores}.</div>;
  }
  const esVerif = user.rol === 'verificador';
  const canVerify = esVerif && abierta;
  const info = verifInfo(doc, def);
  const filas = filasDe(def, st);
  const listas = filas.filter((a) => a.verificacion === 'Verificado').length;
  const v = st.verificacion;
  const legado = !v && doc.verificacion?.legado ? doc.verificacion : null;
  return (
    <section className={`vp vp-${res}`}>
      <div className="vp-head">
        <span className="vp-tit"><ShieldCheck size={18} /> Verificación de {def.short}</span>
        {filas.length > 0 && !legado ? (
          <div className="vp-marca">
            <span className={`chip s-verif s-${res}`}>{res === 'Pendiente' ? 'Por verificar' : res}</span>
            <small>{listas} de {filas.length} actividad{filas.length === 1 ? '' : 'es'} verificada{filas.length === 1 ? '' : 's'}{canVerify && res !== 'Verificado' ? ' · márcalas en la tabla' : ''}</small>
          </div>
        ) : (
          <div className="vp-marca">
            <MarcaVerif valor={res} por={v?.por || legado?.por} fecha={v?.fecha || legado?.fecha} canVerify={canVerify && !legado} onSet={onVerificarPaso} que={`${def.short} · ${def.title}`} />
          </div>
        )}
        {esVerif && info.limite && (
          <span className={`vp-limite st-${info.code}`} title={`${diasVerificacion(def)} días desde la fecha límite del paso (o desde la fecha más tardía de sus acciones o de cuando se completó). Solo tú ves esta fecha.`}>
            <CalendarClock size={15} /> Tu fecha límite: <b>{fmtFecha(info.limite)}</b> · {info.plazo}
          </span>
        )}
      </div>
      {res === 'Rechazado' && !filas.length && v?.comentario && <div className="verif-motivo"><b>Motivo del rechazo:</b> {v.comentario}</div>}
      {res !== 'Rechazado' && st.rechazoPrevio?.comentario && !filas.length && (
        <div className="verif-motivo previo"><b>Rechazo anterior ({fmtFecha(st.rechazoPrevio.fecha)}):</b> {st.rechazoPrevio.comentario}</div>
      )}
      {(conEvidencia || files.length > 0) && (
        <div className="acc-evid">
          <span className="acc-evid-lbl"><Paperclip size={13} /> Evidencia de la verificación</span>
          <Evidencias compact readOnly={!canVerify || !conEvidencia} files={files} onChange={onEvidencia} />
        </div>
      )}
    </section>
  );
}

/** Lista de los 5 porqués (CAPA · Causa raíz y 5W+2H · 5 porqués) */
export function CincoPorques({ data, set }) {
  const pq = data.porques || ['', '', '', '', ''];
  return (
    <Seccion icon={Lightbulb} title="5 porqués" desc="Pregunta «¿por qué?» hasta llegar al origen. No es obligatorio llenar los 5: si llegas antes a la causa, ahí termina.">
      <div className="pq2-list">
        {pq.map((v, i) => (
          <label key={i} className="pq2">
            <span className="pq2-n">{i + 1}</span>
            <span className="pq2-l">¿Por qué?</span>
            <textarea
              rows={1}
              value={v}
              placeholder="Escribe tu respuesta…"
              onChange={(e) => { const n = [...pq]; n[i] = e.target.value; set({ ...data, porques: n }); }}
            />
          </label>
        ))}
      </div>
    </Seccion>
  );
}

/** «Problema a analizar»: resumen automático de las respuestas 5W+2H (se puede ajustar; queda fijo al completar) */
function ProblemaAnalizar({ data, set, doc, editable }) {
  const auto = problemaAuto(doc);
  const manual = problemaManual(data);
  const fuente = pasoFuenteProblema(doc)?.short || 'F1-F2';
  return (
    <>
      <Field
        label="Problema / No conformidad a analizar"
        wide
        hint={manual ? 'Ajustado a mano.' : auto ? `Resumen automático de las respuestas 5W+2H de ${fuente}.` : `Se llena solo con el resumen de las respuestas 5W+2H de ${fuente}.`}
      >
        <textarea
          rows={3}
          className="auto-grow"
          value={problemaAnalizar(doc)}
          placeholder={doc.header.descripcion || 'Efecto a analizar'}
          onChange={(e) => set({ ...data, problema: e.target.value, problemaAuto: false })}
        />
      </Field>
      {editable && auto && manual && data.problema !== auto && (
        <button type="button" className="link regen" onClick={() => set({ ...data, problema: '', problemaAuto: true })}>
          <Wand2 size={14} /> Volver a usar el resumen de {fuente}
        </button>
      )}
    </>
  );
}

export function CausaStep({ data, set, doc, editable }) {
  return (
    <>
      <ProblemaAnalizar data={data} set={set} doc={doc} editable={editable} />
      <div className="d4-sep" />
      <Seccion icon={Fish} title="Diagrama de pescado (6M)" desc="Escribe la posible causa en cada espina; si hay más, usa «+ Agregar causa» (hasta 3). Llena solo las que apliquen.">
        <Pescado ish={data.ishikawa || {}} readOnly={!editable} onChange={(v) => set({ ...data, ishikawa: v })} />
      </Seccion>
      <CincoPorques data={data} set={set} />
      <Field label="Causa raíz identificada" wide className="highlight">
        <textarea rows={3} value={data.causaRaiz || ''} onChange={(e) => set({ ...data, causaRaiz: e.target.value })} placeholder="Conclusión del análisis" />
      </Field>
    </>
  );
}

/** 5W+2H · F3: problema a analizar (resumen de F2), 5 porqués y causa raíz */
export function PorquesStep({ data, set, doc, editable }) {
  return (
    <>
      <ProblemaAnalizar data={data} set={set} doc={doc} editable={editable} />
      <div className="d4-sep" />
      <CincoPorques data={data} set={set} />
      <Field label="Causa raíz analizada" wide className="highlight">
        <textarea rows={3} value={data.causaRaiz || ''} onChange={(e) => set({ ...data, causaRaiz: e.target.value })} placeholder="Conclusión de los 5 porqués: ¿cuál es el origen del problema?" />
      </Field>
    </>
  );
}

export function PlanStep({ data, set, readOnly, canVerify, onVerificar, legado, puedeSubir, onEvidencia, soloRechazadas, puedeEnviar, onCorregir, fechaAccion, ...mas }) {
  const verificadores = useVerificadores();
  const props = { readOnly, canVerify, onVerificar, legado, puedeSubir, onEvidencia, soloRechazadas, puedeEnviar, onCorregir, fechaAccion, ...mas };
  return (
    <>
      <Seccion icon={Wrench} title="Acciones correctivas" desc={`Acciones para eliminar la causa raíz. Cada actividad lleva su propia evidencia. Si una acción tiene fecha posterior a la fecha límite, la fecha límite de este paso se recorre a esa fecha. La verificación la marca ${verificadores}.`}>
        <TablaActividades {...props} tabla="correctivas" que="acción correctiva" rows={data.correctivas} onChange={(v) => set({ ...data, correctivas: v })} />
      </Seccion>
      <Seccion icon={ShieldCheck} title="Acciones preventivas (evitar que se repita)">
        <TablaActividades {...props} tabla="preventivas" que="acción preventiva" rows={data.preventivas} onChange={(v) => set({ ...data, preventivas: v })} empty={readOnly ? 'Sin acciones preventivas.' : undefined} />
      </Seccion>
      <EvidenciaGeneral data={data} set={set} readOnly={readOnly} />
      {!readOnly && <AvisoCorreo texto={`Completa este paso cuando ya se cumplieron las acciones: se avisa a ${verificadores}, que tiene ${VERIF_DIAS} días para verificar, contados desde la fecha límite de este paso (o desde la fecha de la acción más tardía, si es posterior).`} />}
    </>
  );
}

export function TratamientoStep({ data, set, readOnly, canVerify, onVerificar, legado, puedeSubir, onEvidencia, soloRechazadas, puedeEnviar, onCorregir, fechaAccion, ...mas }) {
  const verificadores = useVerificadores();
  return (
    <>
      <Seccion icon={ListChecks} title="Acciones de tratamiento" desc={`Acciones para atender la causa raíz. Cada actividad lleva su propia evidencia. Si una acción tiene fecha posterior a la fecha límite, la fecha límite de este paso se recorre a esa fecha. La verificación la marca ${verificadores}.`}>
        <TablaActividades readOnly={readOnly} canVerify={canVerify} onVerificar={onVerificar} legado={legado} puedeSubir={puedeSubir} onEvidencia={onEvidencia} soloRechazadas={soloRechazadas} puedeEnviar={puedeEnviar} onCorregir={onCorregir} fechaAccion={fechaAccion} {...mas} tabla="acciones" que="acción de tratamiento" rows={data.acciones} onChange={(v) => set({ ...data, acciones: v })} />
      </Seccion>
      <EvidenciaGeneral data={data} set={set} readOnly={readOnly} />
      {!readOnly && <AvisoCorreo texto={`Al presionar «Completar paso» se envía un correo a cada responsable con sus acciones y se avisa a ${verificadores}, que tiene ${VERIF_DIAS} días para verificar, contados desde la fecha límite de este paso (o desde la fecha de la acción más tardía, si es posterior).`} />}
    </>
  );
}

export function AprobacionStep({ doc, flow, st, canApprove, onApprove }) {
  const { users } = useApp();
  const verificadores = useVerificadores();
  const verif = decisionVerificacion(doc);
  const aprobadores = users.filter((u) => u.rol === 'aprobador_final' && u.activo).map((u) => u.nombre).join(' o ') || 'el aprobador final';
  return (
    <>
      {verif ? (
        <DecisionResultado decision={verif} etiqueta="Verificación" />
      ) : (
        <div className="note warn"><Clock size={16} /> Aún no queda todo verificado. La {flow.label} se puede aprobar hasta que {verificadores} verifique{flow.verifKey ? ' el plan' : ' todos los pasos'}.</div>
      )}
      {st.decision && <DecisionResultado decision={st.decision} etiqueta={`Aprobación de la ${flow.label}`} />}
      {st.done ? (
        <div className="closed-banner"><ShieldCheck size={20} /> {flow.label} cerrada el {fmtFecha(st.fechaContestacion)}</div>
      ) : !verif ? null : canApprove ? (
        <DecisionBox
          titulo={`Aprobación de la ${flow.label}`}
          nota={`Al aprobar, la ${flow.label} queda cerrada y se avisa al responsable y al equipo.`}
          aprobarLabel={`Aprobar ${flow.label}`}
          rechazarLabel="Rechazar"
          onDecide={(ok, comentario) => onApprove(ok ? 'aprobada' : 'rechazada', comentario)}
        />
      ) : (
        <div className="waiting"><ShieldCheck size={18} /> Pendiente de aprobación por {aprobadores}.</div>
      )}
    </>
  );
}
