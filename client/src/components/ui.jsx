import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, Camera, FileText, Lock, Paperclip, Plus, ThumbsDown, ThumbsUp, Trash2, X } from 'lucide-react';
import { subirArchivo, ruta } from '../api.js';
import { useApp } from '../ctx.js';
import { ESTATUS_ACCION, VERIF_OPCIONES, fmtFecha, nuevoIdFila } from '../../../shared/flows.js';

export function Field({ label, hint, children, wide, className = '' }) {
  return (
    <label className={`field ${wide ? 'wide' : ''} ${className}`}>
      {label && <span>{label}</span>}
      {children}
      {hint && <small className="hint">{hint}</small>}
    </label>
  );
}

/**
 * Campo de fecha que siempre muestra el mes con nombre (11-sep-2026).
 * Usa el calendario nativo del navegador, pero sin su formato numérico.
 */
export function DateInput({ value, onChange, min, max, placeholder = 'Elegir fecha', clearable, disabled, ...rest }) {
  const ref = useRef(null);
  const abrir = () => {
    const el = ref.current;
    if (!el || el.matches(':disabled')) return; // también si está dentro de un fieldset de solo lectura
    try { el.showPicker(); } catch { el.focus(); }
  };
  return (
    <div
      className={`date-in ${value ? '' : 'vacio'}`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      onClick={(e) => { if (e.target !== ref.current && !e.target.closest('.date-x')) abrir(); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } }}
      {...rest}
    >
      <CalendarDays size={15} />
      <span className="date-txt">{value ? fmtFecha(value) : placeholder}</span>
      {clearable && value && !disabled && (
        <button type="button" className="date-x" onClick={() => onChange('')} aria-label="Quitar fecha"><X size={14} /></button>
      )}
      <input ref={ref} type="date" tabIndex={-1} aria-hidden="true" value={value || ''} min={min} max={max} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** Fecha que calcula el sistema y nadie puede cambiar */
export function FechaFija({ value, titulo }) {
  return (
    <div className="date-fija" title={titulo}>
      <Lock size={14} />
      <span>{fmtFecha(value)}</span>
    </div>
  );
}

/** Mini estatus de un paso (solo informativo) */
export function StatusChip({ info, small }) {
  return <span className={`chip st-${info.code} ${small ? 'sm' : ''}`}>{info.label}</span>;
}

export function EstadoPill({ estado }) {
  return (
    <span className={`pill es-${estado.vencida ? 'vencida' : estado.code}`}>
      {estado.vencida ? `Vencida · ${estado.vencidos.map((v) => v.short).join(', ')}` : estado.label}
    </span>
  );
}

export function Segmented({ options, value, onChange, size }) {
  return (
    <div className={`segmented ${size || ''}`}>
      {options.map(([v, l]) => (
        <button type="button" key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

/** Nombre con autocompletado de usuarios; al elegir uno llama onPick(usuario) */
export function PersonInput({ value, onChange, onPick, placeholder = 'Nombre', ...rest }) {
  const { users } = useApp();
  return (
    <input
      list="dl-usuarios"
      value={value || ''}
      placeholder={placeholder}
      autoComplete="off"
      onChange={(e) => {
        const v = e.target.value;
        onChange(v);
        const u = users.find((x) => x.nombre.toLowerCase() === v.trim().toLowerCase());
        if (u && onPick) onPick(u);
      }}
      {...rest}
    />
  );
}

/**
 * Tabla de acciones editable. columns: [{ key, label, type: text|person|date|status|email|textarea, w }]
 * En celular cada fila se convierte en tarjeta.
 */
/**
 * apilada: la primera columna (la actividad) va arriba a todo lo ancho y los demás datos abajo, cada uno con su
 * etiqueta. Así los correos y las fechas tienen espacio y no se enciman.
 */
export function ActionTable({ rows = [], onChange, columns, addLabel = 'Agregar acción', empty = 'Aún no hay acciones.', readOnly, detalle, filaFija, filaSoloVer, sinQuitar, apilada, sinAgregar, nueva }) {
  const tpl = (apilada ? columns.slice(1) : columns).map((c) => c.w || '1fr').join(' ') + (readOnly || apilada ? '' : ' 40px');
  const set = (i, patch) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = () => onChange([
    ...rows,
    { id: nuevoIdFila(), ...Object.fromEntries(columns.filter((c) => !c.render).map((c) => [c.key, c.type === 'status' ? 'Pendiente' : ''])), ...(nueva || {}) },
  ]);
  const del = (i) => {
    const r = rows[i];
    const tieneDatos = Object.entries(r || {}).some(([k, v]) => !['id', 'estatus', 'verificacion', 'rechazoPrevio'].includes(k) && (Array.isArray(v) ? v.length : v));
    const que = r?.verificacion === 'Rechazado' ? 'esta actividad rechazada' : apilada ? 'esta actividad' : 'esta fila';
    if (tieneDatos && !window.confirm(`¿Eliminar ${que} con todo lo que tiene (incluida su evidencia)? Después puedes agregar otra si hace falta.`)) return;
    onChange(rows.filter((_, j) => j !== i));
  };

  const input = (c, r, i) => {
    const v = r[c.key] ?? '';
    if (c.render) return c.render(r, i);
    if (readOnly || filaFija?.(r) || filaSoloVer?.(r)) return <div className="cell-ro">{c.type === 'date' ? fmtFecha(v) : (v || '—')}</div>;
    switch (c.type) {
      case 'person':
        return (
          <PersonInput
            value={v}
            onChange={(val) => set(i, { [c.key]: val, usuario: '' })}
            onPick={(u) => set(i, { [c.key]: u.nombre, usuario: u.usuario || '', correo: u.email || '', puesto: r.puesto || u.puesto, departamento: r.departamento || u.departamento })}
          />
        );
      case 'date':
        return <DateInput value={v} onChange={(val) => set(i, { [c.key]: val })} />;
      case 'status':
        return (
          <select className={`sel-status s-${String(v).replace(/\s/g, '')}`} value={v || 'Pendiente'} onChange={(e) => set(i, { [c.key]: e.target.value })}>
            {ESTATUS_ACCION.map((s) => <option key={s}>{s}</option>)}
          </select>
        );
      case 'email':
        return <input type="email" value={v} title={v} placeholder="correo@..." onChange={(e) => set(i, { [c.key]: e.target.value })} />;
      case 'textarea':
        return <textarea rows={1} value={v} placeholder={c.placeholder || ''} onChange={(e) => set(i, { [c.key]: e.target.value })} />;
      default:
        return <input value={v} placeholder={c.placeholder || ''} onChange={(e) => set(i, { [c.key]: e.target.value })} />;
    }
  };

  return (
    <div className={`atable${apilada ? ' apilada' : ''}${readOnly ? ' ro' : ''}`}>
      <div className="atable-head" style={{ gridTemplateColumns: tpl }}>
        {columns.map((c) => <div key={c.key}>{c.label}</div>)}
        {!readOnly && <div />}
      </div>
      {rows.map((r, i) => (
        <div className={`atable-fila ${detalle ? 'con-detalle' : ''}`} key={r.id || i} data-verif={r.verificacion || undefined}>
          <div className="atable-row" style={{ gridTemplateColumns: tpl }}>
            {columns.map((c, ci) => (
              <div className="cell" key={c.key}>
                <span className="cell-label">{apilada && ci === 0 && <span className="fila-num">{i + 1}</span>}{c.label}</span>
                {input(c, r, i)}
              </div>
            ))}
            {!readOnly && !filaFija?.(r) && !sinQuitar?.(r) && (apilada
              ? <button type="button" className="del-txt" onClick={() => del(i)} title="Eliminar esta actividad"><Trash2 size={14} /> Eliminar</button>
              : <button type="button" className="icon-btn del" onClick={() => del(i)} title="Quitar fila"><Trash2 size={16} /></button>
            )}
          </div>
          {detalle && <div className="atable-detalle">{detalle(r, i, (patch) => set(i, patch))}</div>}
        </div>
      ))}
      {!rows.length && <div className="atable-empty">{empty}</div>}
      {!readOnly && !sinAgregar && <button type="button" className="btn-add" onClick={add}><Plus size={16} /> {addLabel}</button>}
    </div>
  );
}

const tamano = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** puedeQuitar(archivo): si se da, solo esos archivos muestran la «X» para quitarlos */
export function Evidencias({ files = [], onChange, readOnly, compact, puedeQuitar }) {
  const { notify } = useApp();
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);

  const subir = async (list) => {
    if (!list.length) return;
    setBusy(true);
    try {
      const out = [];
      for (const f of list) out.push(await subirArchivo(f));
      onChange([...files, ...out]);
      notify(out.length > 1 ? `${out.length} archivos agregados` : 'Archivo agregado');
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <div
      className={`files ${drag ? 'drag' : ''} ${compact ? 'compact' : ''}`}
      onDragOver={(e) => { if (readOnly) return; e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { if (readOnly) return; e.preventDefault(); setDrag(false); subir([...e.dataTransfer.files]); }}
    >
      {files.map((f, i) => (
        <div className="file" key={f.url + i}>
          {f.tipo?.startsWith('image/') ? <img src={ruta(f.url)} alt="" className="thumb" /> : <FileText size={18} />}
          <a href={ruta(f.url)} target="_blank" rel="noreferrer">{f.nombre}</a>
          <span className="muted">{tamano(f.tam || 0)}</span>
          {!readOnly && (!puedeQuitar || puedeQuitar(f)) && <button type="button" className="icon-btn" onClick={() => onChange(files.filter((_, j) => j !== i))} title="Quitar"><X size={15} /></button>}
        </div>
      ))}
      {!readOnly && (
        <div className="file-actions">
          <label className={`btn ghost sm ${busy ? 'busy' : ''}`}>
            <Paperclip size={15} /> {busy ? 'Subiendo…' : 'Adjuntar archivo'}
            <input type="file" multiple hidden onChange={(e) => { subir([...e.target.files]); e.target.value = ''; }} />
          </label>
          <label className="btn ghost sm">
            <Camera size={15} /> Foto
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { subir([...e.target.files]); e.target.value = ''; }} />
          </label>
          {!compact && <small className="muted">Excel, Word, PDF, fotos u otros · también puedes arrastrarlos aquí</small>}
        </div>
      )}
      {readOnly && !files.length && <span className="muted">Sin evidencias.</span>}
    </div>
  );
}

export function Modal({ title, children, onClose, wide }) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Cerrar"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

/**
 * Marca de verificación (Verificado / Rechazado). Solo el verificador la elige; los demás la ven.
 * Al rechazar pide el motivo. onSet(resultado, comentario)
 */
export function MarcaVerif({ valor = 'Pendiente', por, fecha, canVerify, onSet, que = 'esta actividad' }) {
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const cls = `s-verif s-${valor}`;
  const quien = por ? `${por} · ${fmtFecha(fecha)}` : '';
  const cerrar = useCallback(() => setRechazando(false), []);
  const elegir = (v) => {
    if (v === 'Rechazado') { setMotivo(''); setRechazando(true); } else onSet(v, '');
  };
  const rechazar = async () => {
    if (!motivo.trim()) return;
    setBusy(true);
    try { await onSet('Rechazado', motivo.trim()); setRechazando(false); } finally { setBusy(false); }
  };
  return (
    <div className="verif-cell" title={canVerify ? '' : 'La verificación solo la marca el verificador'}>
      {canVerify ? (
        <select className={`sel-status ${cls}`} value={valor} onChange={(e) => elegir(e.target.value)} aria-label="Verificación">
          {VERIF_OPCIONES.map((o) => <option key={o} value={o}>{o === 'Pendiente' ? 'Por verificar' : o}</option>)}
        </select>
      ) : <span className={`chip sm ${cls}`}>{valor === 'Pendiente' ? 'Por verificar' : valor}</span>}
      {quien && <small>{quien}</small>}
      {rechazando && (
        <Modal title={`Rechazar ${que}`} onClose={cerrar}>
          <Field label="Motivo del rechazo *" hint="Le llega al responsable para que lo corrija.">
            <textarea rows={4} value={motivo} autoFocus onChange={(e) => setMotivo(e.target.value)} placeholder="¿Por qué se rechaza?" />
          </Field>
          <div className="confirma-actions" style={{ marginTop: 14 }}>
            <button type="button" className="btn ghost" onClick={cerrar}>Cancelar</button>
            <button type="button" className="btn danger-ghost" disabled={busy || !motivo.trim()} onClick={rechazar}><ThumbsDown size={16} /> Rechazar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Caja para aprobar / rechazar con comentario (obligatorio solo al rechazar) */
export function DecisionBox({ titulo, aprobarLabel, rechazarLabel, onDecide, nota }) {
  const [comentario, setComentario] = useState('');
  const [busy, setBusy] = useState(false);
  const [aviso, setAviso] = useState('');
  const go = async (ok) => {
    if (!ok && !comentario.trim()) { setAviso('Para rechazar escribe el motivo en el comentario.'); return; }
    setAviso('');
    setBusy(true);
    try { await onDecide(ok, comentario); setComentario(''); } finally { setBusy(false); }
  };
  return (
    <div className="decision">
      <div className="decision-title">{titulo}</div>
      {nota && <p className="muted small">{nota}</p>}
      <textarea rows={3} placeholder="Comentario (obligatorio si rechazas)" value={comentario} onChange={(e) => setComentario(e.target.value)} />
      {aviso && <div className="form-error">{aviso}</div>}
      <div className="decision-actions">
        <button className="btn danger-ghost" disabled={busy} onClick={() => go(false)}><ThumbsDown size={16} /> {rechazarLabel}</button>
        <button className="btn success" disabled={busy} onClick={() => go(true)}><ThumbsUp size={16} /> {aprobarLabel}</button>
      </div>
    </div>
  );
}

/** Firma de quien aprobó (solo en aprobaciones). Usa la guardada en la decisión; si es anterior a las firmas, la del usuario. */
export function firmaDe(decision, users = []) {
  if (!decision || !/^aprobad/.test(decision.resultado)) return null;
  return decision.firma || users.find((u) => u.nombre === decision.por)?.firma || null;
}

export function DecisionResultado({ decision, etiqueta }) {
  const { users } = useApp();
  if (!decision) return null;
  const ok = decision.resultado === 'aprobado' || decision.resultado === 'aprobada';
  const firma = firmaDe(decision, users);
  return (
    <div className={`resultado ${ok ? 'ok' : 'bad'}`}>
      <div className="resultado-body">
        <div>
          <div className="resultado-head">
            {ok ? <ThumbsUp size={17} /> : <ThumbsDown size={17} />}
            <strong>{etiqueta}: {ok ? 'Aprobado' : 'Rechazado'}</strong>
            <span className="muted">· {decision.por}, {fmtFecha(decision.fecha)}</span>
          </div>
          {decision.comentario && <p className="resultado-com">“{decision.comentario}”</p>}
        </div>
        {firma && (
          <figure className="firma-mini">
            <img src={ruta(firma)} alt={`Firma de ${decision.por}`} />
            <figcaption>{decision.por}</figcaption>
          </figure>
        )}
      </div>
    </div>
  );
}
