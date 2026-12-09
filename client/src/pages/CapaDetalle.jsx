import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Award, CalendarClock, Check, ChevronDown, CircleAlert, ClipboardList, Cloud, CloudCheck, Eye, FileText, Fish, History, Lightbulb, ListChecks, LoaderCircle,
  Lock, RotateCcw, Send, Shield, ShieldCheck, Trash2, TriangleAlert, Users,
} from 'lucide-react';
import { api } from '../api.js';
import { useApp, puedeAprobar } from '../ctx.js';
import { DateInput, EstadoPill, Modal, StatusChip } from '../components/ui.jsx';
import {
  AprobacionStep, CausaStep, ContencionStep, EquipoStep, PlanStep, PorquesStep, RegistroForm, ResponsableCampos, TratamientoStep, VerificacionPaso, W5H2Step,
} from '../components/steps.jsx';
import {
  FLOWS, accionesDe, puedeEliminar, completaAccion, respModificaAccion, accionesPorCumplir, editaFechas, cambiaResponsable, capaEstado, diffDays, enviaCorreccion, filaCorregida, esResponsable, nombresResponsables, responsablesDe, filasDe, pendienteVerificar, subeEvidencia, faltaParaCompletar, fmtFecha, fmtFechaHora, hoy, pasoActual, pasosRechazados, pasosVencidos, pasosVerificables, puedeEditar,
  stepInfo, verifInfo, verificable, verCierre, verifResultado, decisionVerificacion } from '../../../shared/flows.js';

const ICONOS = {
  registro: FileText, equipo: Users, w5h2: ListChecks, porques: Lightbulb, contencion: Shield, causa: Fish,
  plan: ClipboardList, tratamiento: ClipboardList, verificacion: ShieldCheck, aprobacion: Award,
};

function AnilloAvance({ hechos, total, cerrada }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const p = total ? hechos / total : 0;
  return (
    <div className={`ring ${cerrada ? 'done' : ''}`} title={`${hechos} de ${total} pasos completados`}>
      <svg viewBox="0 0 64 64" width="64" height="64">
        <circle cx="32" cy="32" r={r} className="ring-bg" />
        <circle cx="32" cy="32" r={r} className="ring-fg" strokeDasharray={c} strokeDashoffset={c * (1 - p)} />
      </svg>
      <span>{cerrada ? <Check size={22} strokeWidth={3} /> : <><b>{hechos}</b>/{total}</>}</span>
    </div>
  );
}

function Celebracion({ texto }) {
  return (
    <div className="celebra" role="status">
      <div className="celebra-card">
        <svg viewBox="0 0 52 52" className="celebra-check"><circle cx="26" cy="26" r="24" /><path d="M15 27 l7 7 l15 -16" /></svg>
        <span>{texto}</span>
      </div>
    </div>
  );
}

function Guardado({ estado }) {
  if (estado === 'saving') return <span className="saved"><LoaderCircle size={15} className="spin" /> Guardando…</span>;
  if (estado === 'saved') return <span className="saved ok"><CloudCheck size={15} /> Guardado</span>;
  if (estado === 'error') return <span className="saved bad"><CircleAlert size={15} /> No se guardó</span>;
  return <span className="saved"><Cloud size={15} /> Se guarda solo</span>;
}

/** Ajuste de fechas (solo Nadia): emisión, contestación de los pasos completados y fecha de sus acciones. Sin avisos. */
function EditarFechas({ doc, onClose, onGuardar }) {
  const flow = FLOWS[doc.tipo];
  const hechos = flow.steps.filter((s) => s.kind !== 'registro' && doc.steps[s.key].done);
  const [em, setEm] = useState(doc.header.fechaEmision || '');
  const [cont, setCont] = useState(() => Object.fromEntries(hechos.map((s) => [s.key, doc.steps[s.key].fechaContestacion || ''])));
  const filas = hechos.filter((s) => s.tablas).flatMap((s) => s.tablas.flatMap((t) => (doc.steps[s.key].data?.[t] || []).filter((r) => r?.id).map((r) => ({ s, t, r }))));
  const [acc, setAcc] = useState(() => Object.fromEntries(filas.map(({ s, t, r }) => [`${s.key}|${t}|${r.id}`, r.fecha || ''])));
  const [busy, setBusy] = useState(false);
  const guardar = async () => {
    const body = {};
    if (em !== doc.header.fechaEmision) body.fechaEmision = em;
    const c = Object.fromEntries(Object.entries(cont).filter(([k, f]) => f && f !== doc.steps[k].fechaContestacion));
    if (Object.keys(c).length) body.contestacion = c;
    const a = filas.filter(({ s, t, r }) => (acc[`${s.key}|${t}|${r.id}`] || '') !== (r.fecha || '')).map(({ s, t, r }) => ({ paso: s.key, tabla: t, id: r.id, fecha: acc[`${s.key}|${t}|${r.id}`] }));
    if (a.length) body.acciones = a;
    if (!Object.keys(body).length) { onClose(); return; }
    setBusy(true);
    const ok = await onGuardar(body);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal title={`Modificar fechas · ${doc.folio}`} onClose={onClose} wide>
      <p className="muted small fx-nota">Para pasar al sistema las CAPAs que se llevaban a mano. <b>No se envía ningún correo ni aviso</b>; el cambio queda en el historial. Las fechas límite se recalculan solas.</p>
      <div className="fx-grupo">
        <h4>Emisión</h4>
        <div className="fx-fila"><span>Fecha de emisión</span><DateInput value={em} max={hoy()} onChange={(v) => v && setEm(v)} /></div>
      </div>
      <div className="fx-grupo">
        <h4>Fechas de contestación</h4>
        {!hechos.length && <p className="muted small">Todavía no hay pasos completados.</p>}
        {hechos.map((s) => (
          <div key={s.key} className="fx-fila"><span><b>{s.short}</b> {s.title}</span><DateInput value={cont[s.key]} min={em} max={hoy()} onChange={(v) => v && setCont((x) => ({ ...x, [s.key]: v }))} /></div>
        ))}
      </div>
      {filas.length > 0 && (
        <div className="fx-grupo">
          <h4>Fechas de las acciones</h4>
          {filas.map(({ s, t, r }) => {
            const k = `${s.key}|${t}|${r.id}`;
            return <div key={k} className="fx-fila"><span><b>{s.short}</b> {r.actividad || 'Sin nombre'}{r.responsable ? <small> · {r.responsable}</small> : null}</span><DateInput value={acc[k]} onChange={(v) => v && setAcc((x) => ({ ...x, [k]: v }))} /></div>;
          })}
        </div>
      )}
      <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancelar</button><button type="button" className="btn primary" disabled={busy} onClick={guardar}>{busy ? 'Guardando…' : 'Guardar fechas'}</button></div>
    </Modal>
  );
}

/** Cambiar al responsable (o agregar / quitar responsables) de una CAPA ya emitida: se les avisa por correo */
function CambiarResponsable({ doc, onClose, onGuardar }) {
  const { users } = useApp();
  const campos = ['responsable', 'responsableUsuario', 'responsableCorreo', 'departamento', 'puesto'];
  const [h, setH] = useState(() => ({ ...Object.fromEntries(campos.map((k) => [k, doc.header[k] || ''])), otrosResponsables: (doc.header.otrosResponsables || []).map((r) => ({ ...r })) }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (p) => setH((x) => ({ ...x, ...p }));
  const correoOk = (c) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c || '');
  const guardar = async () => {
    setError('');
    if (!h.responsableUsuario) { setError('Elige al responsable de la lista (escribe su nombre o número de control).'); return; }
    const elegido = users.find((u) => u.usuario === h.responsableUsuario);
    if (elegido && !elegido.email && !correoOk(h.responsableCorreo)) { setError(`${elegido.nombre} aún no se registra en el sistema: escribe su correo para enviarle el aviso.`); return; }
    for (const r of h.otrosResponsables) {
      if (!r.responsable && !r.responsableUsuario) continue;
      if (!r.responsableUsuario) { setError(`Elige de la lista a «${r.responsable}» (o quítalo con la ✕).`); return; }
      if (!correoOk(r.responsableCorreo)) { setError(`${r.responsable} aún no se registra en el sistema: escribe su correo para enviarle el aviso.`); return; }
    }
    setBusy(true);
    const ok = await onGuardar(h);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal title={`Cambiar responsable · ${doc.folio}`} onClose={onClose} wide>
      <p className="muted small fx-nota">Al guardar, al nuevo responsable le llega el correo de que se le asignó la {FLOWS[doc.tipo].label} (si aún no se registra, con la invitación a hacerlo) y al que quitaste, que ya no es responsable. Lo que ya se llenó se queda igual.</p>
      <div className="form-grid"><ResponsableCampos h={h} set={set} /></div>
      {error && <div className="form-error">{error}</div>}
      <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancelar</button><button type="button" className="btn primary" disabled={busy} onClick={guardar}>{busy ? 'Guardando…' : 'Guardar y avisar'}</button></div>
    </Modal>
  );
}

export default function CapaDetalle() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { user, notify } = useApp();
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('idle');
  const [verHist, setVerHist] = useState(false);
  const [celebra, setCelebra] = useState(null);
  const [confirmar, setConfirmar] = useState(false);
  const [fechas, setFechas] = useState(false);
  const [cambiarResp, setCambiarResp] = useState(false);
  useEffect(() => {
    if (!celebra) return undefined;
    const t = setTimeout(() => setCelebra(null), 1500);
    return () => clearTimeout(t);
  }, [celebra]);
  const pend = useRef({});
  const hdrPatch = useRef({});
  const stepPatch = useRef({}); // por paso: solo los campos que cambiaste (para no borrar lo que otro responsable llenó al mismo tiempo)
  const ocupado = useRef(0); // guardados / acciones en curso
  const visto = useRef(''); // la última versión completa que llegó del servidor
  const histN = useRef(0);
  const today = hoy();

  /** Pone la versión del servidor en pantalla y recuerda cuál es */
  const ponerDoc = useCallback((d) => {
    visto.current = JSON.stringify(d);
    histN.current = (d.historial || []).length;
    setDoc(d);
  }, []);

  useEffect(() => {
    setDoc(null);
    visto.current = '';
    api(`/capas/${id}`).then(ponerDoc).catch((e) => setError(e.message));
  }, [id, ponerDoc]);

  // Se actualiza sola: si alguien más verifica, rechaza, aprueba o llena algo, aparece sin recargar la página.
  // No se toca mientras hay algo tuyo sin guardar.
  useEffect(() => {
    let vivo = true;
    const libre = () => !Object.keys(pend.current).length && !ocupado.current;
    const revisar = async () => {
      if (document.hidden || !visto.current || !libre()) return;
      let srv;
      try { srv = await api(`/capas/${id}`, { auto: true }); } catch { return; }
      if (!vivo || !libre()) return;
      const json = JSON.stringify(srv);
      if (json === visto.current) return;
      const nuevos = (srv.historial || []).slice(histN.current).filter((h) => h.usuario !== user.nombre && !h.silencioso);
      ponerDoc(srv);
      const u = nuevos[nuevos.length - 1];
      if (u) notify(`Actualizado: ${u.usuario} ${u.accion.charAt(0).toLowerCase() + u.accion.slice(1)}`);
    };
    const t = setInterval(revisar, 15000);
    const alVolver = () => { if (!document.hidden) revisar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { vivo = false; clearInterval(t); document.removeEventListener('visibilitychange', alVolver); };
  }, [id, user.nombre, notify, ponerDoc]);

  // ---------- autoguardado ----------
  const run = useCallback(async (canal) => {
    const p = pend.current[canal];
    if (!p) return;
    delete pend.current[canal];
    clearTimeout(p.t);
    ocupado.current += 1;
    try {
      await p.fn();
      if (!Object.keys(pend.current).length) setSaving('saved');
    } catch (e) {
      setSaving('error');
      notify(e.message, 'err');
    } finally {
      ocupado.current -= 1;
    }
  }, [notify]);

  const schedule = (canal, fn) => {
    clearTimeout(pend.current[canal]?.t);
    setSaving('saving');
    pend.current[canal] = { fn, t: setTimeout(() => run(canal), 650) };
  };
  const flush = () => Promise.all(Object.keys(pend.current).map(run));

  useEffect(() => () => {
    // al salir de la pantalla se guarda lo pendiente
    Object.values(pend.current).forEach((p) => { clearTimeout(p.t); p.fn().catch(() => {}); });
    pend.current = {};
  }, [id]);

  useEffect(() => {
    const h = (e) => { if (Object.keys(pend.current).length) { flush(); e.preventDefault(); } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  });

  // en celular la lista de pasos es horizontal: centrar el paso seleccionado
  const pasoUrl = sp.get('paso');
  useEffect(() => {
    if (window.innerWidth > 1100) return;
    document.querySelector('.step-item.sel')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [pasoUrl, !!doc]);

  if (error) return <div className="page"><div className="form-error">{error}</div><Link to="/" className="btn ghost">Volver a la matriz</Link></div>;
  if (!doc) return <div className="page"><div className="skeleton" /></div>;

  const flow = FLOWS[doc.tipo];
  const actual = pasoActual(doc);
  const selKey = flow.steps.some((s) => s.key === sp.get('paso')) ? sp.get('paso') : (actual?.key || flow.steps[flow.steps.length - 1].key);
  const def = flow.steps.find((s) => s.key === selKey);
  const st = doc.steps[selKey];
  const estado = capaEstado(doc, today);
  const vencidos = pasosVencidos(doc, today);
  const diasEmision = diffDays(doc.header.fechaEmision, today);
  const diasCierre = diffDays(today, doc.header.fechaCierre);
  const irA = (key) => { setSp({ paso: key }, { replace: true }); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  // Las fechas límite las calcula el servidor (ej. F5 se recorre a la fecha de la acción más tardía): se toman de su respuesta
  const tomarFechas = (srv) => setDoc((d) => ({
    ...d,
    header: { ...d.header, fechaCierre: srv.header.fechaCierre, fechaCierreManual: srv.header.fechaCierreManual },
    verificacion: srv.verificacion,
    steps: Object.fromEntries(Object.entries(d.steps).map(([k, s]) => [k, { ...s, fechaCompromiso: srv.steps[k].fechaCompromiso, fechaContestacion: srv.steps[k].fechaContestacion, verificacion: srv.steps[k].verificacion }])),
  }));

  // Se envía solo lo que cambió en este paso: si dos responsables llenan el mismo paso a la vez
  // (cada uno un campo distinto), no se borran lo del otro.
  const setStepData = (key, data) => {
    const antes = doc.steps[key].data || {};
    setDoc((d) => ({ ...d, steps: { ...d.steps, [key]: { ...d.steps[key], data } } }));
    const cambios = (stepPatch.current[key] ||= {});
    for (const k of Object.keys(data)) if (data[k] !== antes[k]) cambios[k] = data[k];
    const ruta = doc.steps[key].done ? `/capas/${id}/steps/${key}/rechazadas` : `/capas/${id}/steps/${key}`;
    schedule(`s:${key}`, async () => {
      const body = stepPatch.current[key] || {};
      delete stepPatch.current[key];
      if (!Object.keys(body).length) return;
      try { tomarFechas(await api(ruta, { method: 'PATCH', body: { data: body } })); }
      catch (e) { stepPatch.current[key] = { ...body, ...(stepPatch.current[key] || {}) }; throw e; } // si falla, se reintenta con el siguiente cambio
    });
  };

  const setHeader = (patch) => {
    setDoc((d) => ({ ...d, header: { ...d.header, ...patch } }));
    Object.assign(hdrPatch.current, patch);
    schedule('header', async () => {
      const body = hdrPatch.current;
      hdrPatch.current = {};
      tomarFechas(await api(`/capas/${id}/header`, { method: 'PATCH', body }));
    });
  };

  const accion = async (fn, msg) => {
    await flush();
    ocupado.current += 1;
    try {
      const d = await fn();
      ponerDoc(d);
      if (msg) notify(msg);
      return d;
    } catch (e) { notify(e.message, 'err'); return null; } finally { ocupado.current -= 1; }
  };

  const completar = async () => {
    setConfirmar(false);
    const d = await accion(
      () => api(`/capas/${id}/steps/${selKey}/complete`, { method: 'POST', body: {} }),
      def.kind === 'contencion' || def.kind === 'tratamiento' ? `✓ ${def.short} completado · correo enviado a los responsables` : `✓ ${def.short} completado`,
    );
    if (d) {
      setCelebra(`${def.short} completado`);
      const sig = FLOWS[d.tipo].steps.find((s) => !d.steps[s.key].done);
      if (sig) irA(sig.key);
    }
  };
  const reabrir = () => {
    const msg = doc.cerrada
      ? `¿Reabrir la ${doc.folio}? Dejará de estar cerrada y se podrá volver a editar.`
      : `¿Reabrir ${def.short} · ${def.title}? El responsable podrá volver a modificarlo y quedará registrado en el historial.`;
    if (!window.confirm(msg)) return;
    accion(() => api(`/capas/${id}/steps/${selKey}/reopen`, { method: 'POST' }), doc.cerrada ? `${doc.folio} reabierta` : 'Paso reabierto');
  };
  const aprobar = (decision, comentario) => accion(
    () => api(`/capas/${id}/aprobar`, { method: 'POST', body: { decision, comentario } }),
    decision === 'aprobada' ? `✓ ${flow.label} aprobada y cerrada` : `${flow.label} rechazada · se notificó al equipo`,
  ).then((d) => { if (d && decision === 'aprobada') setCelebra(`${d.folio} cerrada`); });
  // Verificación por actividad, por paso y su evidencia (solo el verificador)
  const msgVerif = (r) => (r === 'Pendiente' ? 'Verificación quitada' : r === 'Rechazado' ? 'Rechazado · se avisó al responsable' : '✓ Verificado');
  const verificarAccion = (accId, resultado, comentario) => accion(
    () => api(`/capas/${id}/steps/${selKey}/acciones/${accId}/verificacion`, { method: 'PATCH', body: { resultado, comentario } }),
    msgVerif(resultado),
  );
  const verificarPaso = (resultado, comentario) => accion(
    () => api(`/capas/${id}/steps/${selKey}/verificacion`, { method: 'PATCH', body: { resultado, comentario } }),
    msgVerif(resultado),
  );
  // evidencia de una actividad, subida por su responsable
  const evidenciaAccion = (accId, evidencias) => accion(
    () => api(`/capas/${id}/steps/${selKey}/acciones/${accId}/evidencias`, { method: 'PATCH', body: { evidencias } }),
    'Evidencia guardada',
  );
  // eliminar una acción: únicamente Nadia
  const eliminarAccion = (accId) => accion(() => api(`/capas/${id}/steps/${selKey}/acciones/${accId}`, { method: 'DELETE' }), 'Acción eliminada');
  // el responsable de una acción, con su evidencia, la completa
  const completarAccion = (accId) => accion(() => api(`/capas/${id}/steps/${selKey}/acciones/${accId}/completar`, { method: 'POST', body: {} }), '✓ Acción completada · pasa a verificación');
  const evidenciaVerif = (evidencias) => accion(() => api(`/capas/${id}/steps/${selKey}/evidencia-verificacion`, { method: 'PATCH', body: { evidencias } }));
  const eliminar = async () => {
    if (!window.confirm(`¿Eliminar definitivamente la ${doc.folio}? Esta acción no se puede deshacer.`)) return;
    try { await api(`/capas/${id}`, { method: 'DELETE' }); notify(`${doc.folio} eliminada`); nav('/'); } catch (e) { notify(e.message, 'err'); }
  };

  const data = st.data || {};
  const setData = (v) => setStepData(selKey, v);
  // Nadia (204851) cambia las fechas directo donde aparecen (además del botón «Fechas»); sin avisos
  const puedeFechas = editaFechas(user);
  const guardarFechas = (body) => accion(() => api(`/capas/${id}/fechas`, { method: 'PATCH', body }), '✓ Fecha actualizada · sin avisos');
  const propsVerif = {
    readOnly: !puedeEditar(user, doc, def),
    canVerify: user.rol === 'verificador' && verificable(doc, def),
    onVerificar: verificarAccion,
    legado: !!doc.verificacion?.legado,
    puedeSubir: (r) => subeEvidencia(user, doc, r),
    onEvidencia: evidenciaAccion,
    // paso completado con actividades rechazadas: el responsable de la CAPA modifica las suyas y agrega otras, sin reabrir el paso
    // (también sin rechazos: puede agregar más acciones mientras la CAPA esté abierta; si Nadia ya verificó todas las
    // acciones del paso, ya no, hasta que ella rechace alguna)
    soloRechazadas: !!st.done && !doc.cerrada && !doc.verificacion && !!def.tablas && verifResultado(doc, def) !== 'Verificado' && (user.rol === 'admin' || esResponsable(user, doc)),
    puedeEnviar: (r) => enviaCorreccion(user, doc, def, r),
    hecho: !!st.done,
    puedeCompletar: (r) => completaAccion(user, doc, def, r),
    onCompletar: completarAccion,
    modificaAccion: (r) => respModificaAccion(doc, r),
    onEliminarAccion: puedeEliminar(user) && !doc.cerrada ? eliminarAccion : null,
    // fecha de cada acción de un paso completado (solo Nadia)
    fechaAccion: puedeFechas && st.done ? (tabla, accId, fecha) => guardarFechas({ acciones: [{ paso: selKey, tabla, id: accId, fecha }] }) : null,
    onCorregir: (accId) => accion(
      () => api(`/capas/${id}/steps/${selKey}/acciones/${accId}/corregir`, { method: 'POST', body: {} }),
      '✓ Corrección enviada · se avisó al verificador',
    ),
  };
  let cuerpo;
  switch (def.kind) {
    case 'registro': cuerpo = <RegistroForm h={doc.header} set={setHeader} tipo={doc.tipo} />; break;
    case 'equipo': cuerpo = <EquipoStep data={data} set={setData} />; break;
    case 'w5h2': cuerpo = <W5H2Step data={data} set={setData} />; break;
    case 'porques': cuerpo = <PorquesStep data={data} set={setData} doc={doc} editable={puedeEditar(user, doc, def)} />; break;
    case 'contencion': cuerpo = <ContencionStep data={data} set={setData} {...propsVerif} />; break;
    case 'causa': cuerpo = <CausaStep data={data} set={setData} doc={doc} editable={puedeEditar(user, doc, def)} />; break;
    case 'plan': cuerpo = <PlanStep data={data} set={setData} {...propsVerif} />; break;
    case 'tratamiento': cuerpo = <TratamientoStep data={data} set={setData} {...propsVerif} />; break;
    case 'aprobacion': cuerpo = <AprobacionStep doc={doc} flow={flow} st={st} canApprove={puedeAprobar(user)} onApprove={aprobar} />; break;
    default: cuerpo = null;
  }
  const infoSel = stepInfo(def, st, today, doc.cerrada);
  const decide = def.kind === 'verificacion' || def.kind === 'aprobacion';
  // Verificador y aprobadores solo consultan las CAPAs de otras personas
  const editable = puedeEditar(user, doc, def);
  // Las fases solo las llena el responsable: para los demás (salvo el administrador) es de consulta
  const ajena = user.rol !== 'admin' && !esResponsable(user, doc);
  // actividades a cargo de este usuario (de las que sube la evidencia)
  const misAcciones = accionesDe(user, doc);
  // paso ya completado con acciones rechazadas que este usuario corrige: abajo, en lugar de «Completar paso», «Enviar corrección»
  const misRechazadas = st.done && !doc.cerrada ? filasDe(def, st).filter((r) => enviaCorreccion(user, doc, def, r)) : [];

  return (
    <div className="page capa">
      <Link to="/" className="back"><ArrowLeft size={17} /> Matriz</Link>

      <div className="capa-head card">
        <div className="capa-title">
          <div className="capa-title-l">
          <AnilloAvance hechos={flow.steps.filter((s) => doc.steps[s.key].done).length} total={flow.steps.length} cerrada={doc.cerrada} />
          <div>
            <div className="folio-row">
              <h1>{doc.folio}</h1>
              {doc.demo && <span className="tag-demo">DEMO</span>}
              <EstadoPill estado={estado} />
            </div>
            <p className="capa-desc">{doc.header.descripcion}</p>
          </div>
          </div>
          <div className="capa-actions">
            {editaFechas(user) && <button className="btn ghost" onClick={() => setFechas(true)} title="Modificar fechas (sin avisos)"><CalendarClock size={17} /> Fechas</button>}
            <Link to={`/capa/${id}/reporte`} className="btn ghost"><FileText size={17} /> Reporte</Link>
            {puedeEliminar(user) && <button className="icon-btn" onClick={eliminar} title="Eliminar"><Trash2 size={17} /></button>}
          </div>
        </div>
        <div className="capa-meta">
          <div>
            <small>{responsablesDe(doc).length > 1 ? 'Responsables' : 'Responsable'}</small>
            <strong>{nombresResponsables(doc) || '—'}</strong>
            {cambiaResponsable(user, doc) && <button type="button" className="meta-cambiar" onClick={() => setCambiarResp(true)} title="Cambiar al responsable (se le avisa por correo)"><Users size={13} /> Cambiar</button>}
          </div>
          <div><small>Departamento</small><strong>{doc.header.departamento || '—'}</strong></div>
          <div><small>Emisor</small><strong>{doc.header.emisor || '—'}</strong></div>
          <div className={puedeFechas ? 'fecha-edit' : ''}>
            <small>Emisión</small>
            {puedeFechas
              ? <DateInput value={doc.header.fechaEmision} max={today} title="Cambiar la fecha de emisión (sin avisos)" onChange={(v) => v && v !== doc.header.fechaEmision && guardarFechas({ fechaEmision: v })} />
              : <strong>{fmtFecha(doc.header.fechaEmision)}</strong>}
          </div>
          {verCierre(user) && <div><small>Límite de cierre</small><strong>{fmtFecha(doc.header.fechaCierre)}</strong></div>}
          {(verCierre(user) || doc.cerrada) && (
            <div>
              <small>{doc.cerrada ? 'Cerrada' : 'Días restantes'}</small>
              <strong className={!doc.cerrada && diasCierre < 0 ? 'txt-bad' : ''}>
                {doc.cerrada ? fmtFecha(doc.fechaCierreReal) : diasCierre >= 0 ? `${diasCierre} días` : `${-diasCierre} días tarde`}
              </strong>
            </div>
          )}
        </div>
      </div>

      {vencidos.length > 0 && (
        <button className="alert bad" onClick={() => irA(vencidos[0].key)}>
          <TriangleAlert size={20} />
          <div>
            <strong>
              Han pasado {diasEmision} días y {ajena ? `${nombresResponsables(doc) || 'el responsable'} no ${responsablesDe(doc).length > 1 ? 'han' : 'ha'} llenado` : 'no has llenado'}{' '}
              {vencidos.map((v) => v.title.toLowerCase()).join(', ')}.
            </strong>
            <span>{vencidos.map((v) => `${v.short} vencía el ${fmtFecha(doc.steps[v.key].fechaCompromiso)}`).join(' · ')}</span>
          </div>
        </button>
      )}
      {doc.rechazo && (
        <div className="alert warn">
          <RotateCcw size={20} />
          <div>
            <strong>Rechazada en {doc.rechazo.etapa.toLowerCase()} por {doc.rechazo.por} ({fmtFecha(doc.rechazo.fecha)})</strong>
            <span>“{doc.rechazo.comentario}” — corrige el plan de acción y vuelve a completarlo.</span>
          </div>
        </div>
      )}
      {pasosRechazados(doc).length > 0 && (() => {
        const pasos = [];
        const acciones = [];
        for (const d of pasosRechazados(doc)) {
          const sd = doc.steps[d.key];
          const filas = filasDe(d, sd).filter((r) => r.verificacion === 'Rechazado');
          if (filas.length && sd.done) filas.forEach((r) => acciones.push({ d, r }));
          else pasos.push(d);
        }
        return (
          <button className="alert warn" onClick={() => irA(pasosRechazados(doc)[0].key)}>
            <RotateCcw size={20} />
            <div>
              {pasos.length > 0 && (
                <>
                  <strong>Rechazado en verificación: {pasos.map((d) => `${d.short} · ${d.title}`).join(', ')}.</strong>
                  <span>{pasos.map((d) => doc.steps[d.key].verificacion?.comentario).filter(Boolean).join(' · ')} — corrige y vuelve a completar el paso.</span>
                </>
              )}
              {acciones.length > 0 && (
                <>
                  <strong>Acción pendiente por resolver: {acciones.map(({ d, r }) => `«${r.actividad || 'sin nombre'}» de ${r.responsable || 'sin responsable'} (${d.short})`).join(', ')}.</strong>
                  <span>{acciones.map(({ r }) => r.verifComentario).filter(Boolean).join(' · ')} — quien tiene la acción la corrige y presiona «Enviar corrección». No hace falta volver a completar el paso.</span>
                </>
              )}
            </div>
          </button>
        );
      })()}
      {doc.cerrada && (
        <div className="alert ok">
          <Lock size={20} />
          <div>
            <strong>{flow.label} cerrada el {fmtFecha(doc.fechaCierreReal)}: ya no se puede modificar.</strong>
            <span>Puedes consultarla y ver su reporte.{user.rol === 'admin' ? ' Si se cerró por error, como administrador puedes reabrirla desde el paso de cierre.' : ''}</span>
          </div>
        </div>
      )}
      {ajena && !doc.cerrada && (
        <div className="alert info">
          <Eye size={20} />
          <div>
            <strong>Modo consulta: puedes ver el avance de esta {flow.label}, pero no editarla.</strong>
            <span>
              {user.rol === 'participante'
                ? `Las fases las ${responsablesDe(doc).length > 1 ? 'llenan los responsables' : 'llena el responsable'}: ${nombresResponsables(doc) || 'sin asignar'}.${misAcciones.length ? ` Tienes ${misAcciones.length === 1 ? 'una actividad' : `${misAcciones.length} actividades`} a tu cargo (${[...new Set(misAcciones.map((a) => a.def.short))].join(', ')}): ahí puedes subir su evidencia.` : ''}`
                : user.rol === 'verificador'
                ? (() => {
                  const vs = pasosVerificables(doc);
                  const plan = flow.steps.find((x) => x.key === flow.planKey).short;
                  return `Lo único que llenas aquí es la verificación de cada paso completado (${vs[0].short} a ${vs[vs.length - 1].short}) y, en ${plan}, su evidencia.`;
                })()
                : `Lo único que haces aquí es aprobar o rechazar en el paso ${flow.steps.find((s) => s.key === flow.aprobKey).short}.`}
            </span>
          </div>
        </div>
      )}

      <div className="capa-grid">
        <aside className="stepper">
          {(() => {
            // ¿A quién le toca qué? El color de cada paso guía a la persona
            const responsable = esResponsable(user, doc);
            const primeroPorLlenar = flow.steps.find((x) => !doc.steps[x.key].done && x.kind !== 'aprobacion' && x.kind !== 'verificacion');
            const turnoDe = (s, sst) => {
              if (doc.cerrada) return null;
              const res = s.verifica ? verifResultado(doc, s) : null;
              if (responsable && res === 'Rechazado') {
                // actividad rechazada de otra persona: el paso sigue completado, solo se espera su corrección
                const rech = filasDe(s, sst).filter((r) => r.verificacion === 'Rechazado');
                if (!rech.length || !sst.done || rech.some((r) => enviaCorreccion(user, doc, s, r))) return 'Requiere corrección';
                return 'Acción pendiente';
              }
              if (responsable && s.key === primeroPorLlenar?.key) return 'Requiere tu atención';
              // actividad a su cargo todavía sin evidencia
              if (!responsable && misAcciones.some((a) => a.def.key === s.key && a.row.verificacion === 'Rechazado' && subeEvidencia(user, doc, a.row))) return 'Requiere corrección';
              if (misAcciones.some((a) => a.def.key === s.key && completaAccion(user, doc, s, a.row))) return 'Requiere tu atención';
              if (user.rol === 'verificador' && s.verifica && pendienteVerificar(doc, s)) return 'Requiere tu verificación';
              if (user.rol === 'aprobador_final' && s.kind === 'aprobacion' && !sst.done && decisionVerificacion(doc)) return 'Requiere tu aprobación';
              return null;
            };
            return flow.steps.map((s, i) => {
            const sst = doc.steps[s.key];
            const sinFecha = s.kind === 'aprobacion' && !verCierre(user) && !sst.done;
            const info = sinFecha ? { code: 'pending', label: 'Pendiente' } : stepInfo(s, sst, today, doc.cerrada);
            const res = s.verifica ? verifResultado(doc, s) : null;
            // color del paso: verificado (verde), esperando verificación (ámbar), rechazado (rojo)
            const color = res === 'Rechazado' ? 'rechazado' : sst.done ? (s.verifica && res !== 'Verificado' ? 'espera' : 'listo') : '';
            const turno = turnoDe(s, sst);
            return (
              <button key={s.key} className={`step-item st-${info.code} ${color ? 'c-' + color : ''} ${turno && turno !== 'Acción pendiente' ? 'turno' : ''} ${s.key === selKey ? 'sel' : ''}`} onClick={() => irA(s.key)}>
                <span className="step-dot">{sst.done ? <Check size={14} strokeWidth={3} /> : i}</span>
                <span className="step-txt">
                  <span className="step-name"><b>{s.short}</b> {s.title}</span>
                  <span className="step-sub">
                    {sst.done ? `Contestado ${fmtFecha(sst.fechaContestacion)}` : sinFecha ? 'Lo aprueban los aprobadores finales' : `Vence ${fmtFecha(sst.fechaCompromiso)}`}
                  </span>
                  <span className="step-chips">
                    <StatusChip info={info} small />
                    {s.verifica && sst.done && (() => { const vi = verifInfo(doc, s, today); return vi.label === 'Sin verificar' ? null : <span className={`chip sm s-verif s-${vi.resultado}`}>{vi.label}</span>; })()}
                    {turno && <span className={`step-turno ${turno === 'Requiere corrección' ? 'bad' : turno === 'Acción pendiente' ? 'esp' : ''}`}>{turno}</span>}
                  </span>
                </span>
              </button>
            );
            });
          })()}
          <div className="step-guia" aria-label="Guía de colores">
            <span><i className="g-turno" />Requiere tu atención</span>
            <span><i className="g-espera" />Esperando verificación</span>
            <span><i className="g-listo" />Listo y verificado</span>
            <span><i className="g-mal" />Rechazado o vencido</span>
            <span><i className="g-sig" />Por llenar</span>
          </div>
        </aside>

        <section className="panel card">
          <div className="panel-head">
            <div className="panel-title">
              {(() => { const Ic = ICONOS[def.kind] || FileText; return <span className="panel-icon"><Ic size={20} /></span>; })()}
              <div>
                <div className="panel-kicker">{def.short}{def.dias ? ` · ${def.dias} días` : ''}</div>
                <h2>{def.title}</h2>
              </div>
            </div>
            {editable ? <Guardado estado={saving} />
              : propsVerif.soloRechazadas && def.tablas ? <Guardado estado={saving} />
              : st.done && !doc.cerrada && def.kind !== 'aprobacion'
                ? <span className="saved"><Lock size={15} /> {accionesPorCumplir(def, st).length ? 'Completado · faltan acciones de su responsable' : 'Completado · ya no se modifica'}</span>
                : <span className="saved"><Eye size={15} /> Solo lectura</span>}
          </div>

          <div className="dates-row">
            {!(def.kind === 'aprobacion' && !verCierre(user)) && <div className="dates-fixed" title={def.key === flow.planKey && !flow.verifKey ? `Automática: emisión + ${def.offset} días, o la fecha de la acción más tardía si es posterior. No se puede modificar.` : def.kind === 'aprobacion' && !flow.verifKey ? `Automática: ${def.dias} días después de que se verifica todo (estimada mientras tanto). No se puede modificar.` : def.offset ? `Automática: emisión + ${def.offset} días. No se puede modificar.` : 'Es la fecha de emisión'}>
              <span>Fecha límite</span>
              <strong><Lock size={13} className="dates-lock" /> {fmtFecha(st.fechaCompromiso)}</strong>
            </div>}
            <div className={`dates-fixed${puedeFechas && st.done ? ' fecha-edit' : ''}`} title={puedeFechas && st.done ? 'Puedes cambiarla (sin avisos)' : 'Se registra sola al completar el paso; no se puede modificar'}>
              <span>Fecha de contestación</span>
              {st.done && st.fechaContestacion
                ? (puedeFechas
                  ? <DateInput value={st.fechaContestacion} min={def.kind === 'registro' ? undefined : doc.header.fechaEmision} max={today}
                    onChange={(v) => v && v !== st.fechaContestacion && guardarFechas(def.kind === 'registro' ? { fechaEmision: v } : { contestacion: { [selKey]: v } })} />
                  : <strong>{fmtFecha(st.fechaContestacion)}</strong>)
                : <em>Se registra al completar</em>}
            </div>
            <div className="dates-status"><span>Estatus</span><StatusChip info={def.kind === 'aprobacion' && !verCierre(user) && !st.done ? { code: 'pending', label: 'Pendiente' } : infoSel} /></div>
          </div>

          <div className="panel-body">
            {editable || def.kind === 'aprobacion' || def.tablas ? cuerpo : <fieldset disabled className="ro">{cuerpo}</fieldset>}
            <VerificacionPaso key={selKey} doc={doc} def={def} st={st} user={user} onVerificarPaso={verificarPaso} onEvidencia={evidenciaVerif} />
          </div>

          <div className="panel-foot">
            {st.done ? (
              <>
                <span className="done-txt"><Check size={17} /> Completado el {fmtFecha(st.fechaContestacion)}{st.completadoPor ? ` por ${st.completadoPor}` : ''}</span>
                {misRechazadas.length > 0 && (() => {
                  const una = misRechazadas.length === 1 ? misRechazadas[0] : null;
                  const lista = !!una && filaCorregida(una);
                  return (
                    <div className="foot-corr">
                      <span>
                        <b>{una ? `Acción rechazada a tu cargo: «${una.actividad || 'sin nombre'}».` : `Tienes ${misRechazadas.length} acciones rechazadas a tu cargo.`}</b>{' '}
                        El paso no se vuelve a completar: {una
                          ? (lista ? 'envía la corrección para que se verifique de nuevo.' : 'primero sube la evidencia corregida (o modifica la acción) y después envía la corrección.')
                          : 'en cada una sube la evidencia corregida y presiona «Enviar corrección».'}
                      </span>
                      {una && <button className="btn primary" disabled={!lista} onClick={() => propsVerif.onCorregir(una.id)}><Send size={17} /> Enviar corrección</button>}
                    </div>
                  );
                })()}
                {user.rol !== 'admin' || def.kind === 'registro' ? null
                  : doc.cerrada ? (def.kind === 'aprobacion' && <button className="link" onClick={reabrir}>Reabrir CAPA</button>)
                    : <button className="link" onClick={reabrir} title="Solo el administrador puede reabrir un paso completado">Reabrir paso</button>}
              </>
            ) : decide ? (
              <span className="muted small">Este paso se cierra con «Aprobar» o «Rechazar».</span>
            ) : !editable ? (
              <span className="muted small">Solo lectura · lo llena el responsable de la {flow.label}.</span>
            ) : (
              <>
                <span className="muted small">Puedes llenar los pasos en cualquier orden. Al completarlo ya no se podrá modificar.</span>
                <button className="btn primary lg" onClick={async () => { const falta = faltaParaCompletar(def, st); if (falta) return notify(falta, 'err'); await flush(); return setConfirmar(true); }}><Check size={18} /> Completar paso</button>
              </>
            )}
          </div>
        </section>
      </div>

      {confirmar && (
        <Modal title={`¿Completar ${def.short} · ${def.title}?`} onClose={() => setConfirmar(false)}>
          <div className="confirma">
            <p><Lock size={18} /> <span>Una vez completado, <b>ya no podrás modificar este paso</b>{def.verifica ? ', a menos que te lo rechacen en la verificación' : ', ni tú ni nadie más'}. Revisa que la información esté completa.</span></p>
            <p className="muted small">La fecha de contestación se registra sola: {fmtFecha(today)}.</p>
            <div className="confirma-actions">
              <button className="btn ghost" onClick={() => setConfirmar(false)}>Seguir revisando</button>
              <button className="btn primary" onClick={completar} autoFocus><Check size={17} /> Sí, completar</button>
            </div>
          </div>
        </Modal>
      )}

      {cambiarResp && <CambiarResponsable doc={doc} onClose={() => setCambiarResp(false)} onGuardar={async (body) => !!(await accion(() => api(`/capas/${id}/responsables`, { method: 'PATCH', body }), '✓ Responsable cambiado · se le avisó por correo'))} />}
      {fechas && <EditarFechas doc={doc} onClose={() => setFechas(false)} onGuardar={async (body) => !!(await accion(() => api(`/capas/${id}/fechas`, { method: 'PATCH', body }), '✓ Fechas actualizadas · sin avisos'))} />}
      {celebra && <Celebracion texto={celebra} />}
      <div className="card hist">
        <button className="hist-toggle" onClick={() => setVerHist(!verHist)}>
          <History size={17} /> Historial y comentarios ({(doc.historial || []).length})
          <ChevronDown size={17} className={verHist ? 'rot' : ''} />
        </button>
        {verHist && (
          <ul className="hist-list">
            {[...(doc.historial || [])].reverse().map((h, i) => (
              <li key={i}>
                <span className="hist-date">{fmtFechaHora(h.fecha)}</span>
                <span><strong>{h.usuario}</strong> {h.accion.charAt(0).toLowerCase() + h.accion.slice(1)}</span>
                {h.comentario && <q>{h.comentario}</q>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
