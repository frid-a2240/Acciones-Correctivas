import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, Check } from 'lucide-react';
import { api } from '../api.js';
import { useApp } from '../ctx.js';
import { RegistroForm } from '../components/steps.jsx';
import { FLOWS, clasificacionesDe, fuentesDe, hoy, puedeCrear } from '../../../shared/flows.js';

export default function NuevaCapa() {
  const { user, users, notify, loadUsers } = useApp();
  const nav = useNavigate();
  const [tipo, setTipo] = useState('CAPA');
  const [folio, setFolio] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [h, setH] = useState({
    fuente: 'Interna', clasificacion: '', descripcion: '', responsable: '', responsableUsuario: '', responsableCorreo: '', departamento: '', puesto: '',
    emisor: user.nombre, referencia: '', fechaEmision: hoy(), evidencias: [],
  });

  const permitido = puedeCrear(user);
  // al abrir la pantalla, la lista de personas con sus correos más recientes
  useEffect(() => { loadUsers(); }, [loadUsers]);
  useEffect(() => {
    if (!permitido) return;
    api(`/folio?tipo=${tipo}&fecha=${h.fechaEmision || hoy()}`).then((r) => setFolio(r.folio)).catch(() => {});
  }, [tipo, h.fechaEmision, permitido]);

  const set = (patch) => setH((prev) => ({ ...prev, ...patch }));
  const cambiarTipo = (t) => {
    setTipo(t);
    // cada tipo tiene sus propias clasificaciones; el 5W+2H siempre es de fuente interna
    setH((prev) => ({
      ...prev,
      clasificacion: clasificacionesDe(t).includes(prev.clasificacion) ? prev.clasificacion : '',
      fuente: fuentesDe(t).includes(prev.fuente) ? prev.fuente : fuentesDe(t)[0],
    }));
  };

  const crear = async () => {
    if (!h.descripcion.trim()) { setError('Describe la no conformidad para continuar.'); return; }
    if (!h.clasificacion) { setError('Elige la clasificación.'); return; }
    if (!h.responsableUsuario) { setError('Elige al responsable de la lista (escribe su nombre o número de control).'); return; }
    const elegido = users.find((u) => u.usuario === h.responsableUsuario);
    // aún no se registra: quien emite escribe su correo (ahí le llega el aviso con la invitación a registrarse)
    if (elegido && !elegido.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(h.responsableCorreo || '')) { setError(`${elegido.nombre} aún no se registra en el sistema: escribe su correo para enviarle el aviso.`); return; }
    // otros responsables (opcional): cada uno elegido de la lista y con correo
    for (const r of h.otrosResponsables || []) {
      if (!r.responsable && !r.responsableUsuario) continue;
      if (!r.responsableUsuario) { setError(`Elige de la lista a «${r.responsable}» (o quítalo con la ✕).`); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.responsableCorreo || '')) { setError(`${r.responsable} aún no se registra en el sistema: escribe su correo para enviarle el aviso.`); return; }
    }
    setBusy(true);
    setError('');
    try {
      const doc = await api('/capas', { method: 'POST', body: { tipo, header: h } });
      notify(`${doc.folio} creada`);
      nav(`/capa/${doc.id}`, { replace: true });
    } catch (e) { setError(e.message); setBusy(false); }
  };

  // Solo el verificador y los aprobadores finales emiten CAPAs y 5W+2H
  if (!permitido) return <Navigate to="/" replace />;

  return (
    <div className="page narrow">
      <button className="back" onClick={() => nav(-1)}><ArrowLeft size={17} /> Volver</button>
      <div className="page-head">
        <div>
          <h1>Nueva {FLOWS[tipo].label}</h1>
          <p className="muted">Código: <strong className="folio-prev">{folio || '…'}</strong></p>
        </div>
      </div>

      <div className="tipo-cards">
        {Object.values(FLOWS).map((fl) => (
          <button key={fl.key} type="button" className={`tipo-card ${tipo === fl.key ? 'on' : ''}`} onClick={() => cambiarTipo(fl.key)}>
            <span className="tipo-check">{tipo === fl.key && <Check size={14} />}</span>
            <strong>{fl.label}</strong>
            <span className="tipo-days">{fl.totalDias} días</span>
            <p>{fl.descripcion}</p>
            <div className="tipo-steps">{fl.steps.slice(1).map((s) => <span key={s.key}>{s.short}</span>)}</div>
          </button>
        ))}
      </div>

      <div className="card pad">
        <RegistroForm h={h} set={set} tipo={tipo} />
        {error && <div className="form-error">{error}</div>}
        <div className="form-footer">
          <span className="muted small">Lo demás se llena después, paso por paso. Revisa bien: una vez creado, el registro ya no se puede modificar.</span>
          <button className="btn primary lg" onClick={crear} disabled={busy}>{busy ? 'Creando…' : `Crear ${FLOWS[tipo].label}`}</button>
        </div>
      </div>
    </div>
  );
}
