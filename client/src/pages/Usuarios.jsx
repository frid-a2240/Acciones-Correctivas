import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Mail, Pencil, Upload, UserPlus } from 'lucide-react';
import { api, ruta } from '../api.js';
import { useApp } from '../ctx.js';
import { Field, Modal, Segmented } from '../components/ui.jsx';
import { ROLES, fmtFechaHora } from '../../../shared/flows.js';

function FirmaEditor({ u, onSaved }) {
  const { notify } = useApp();
  const [firma, setFirma] = useState(u.firma);
  const [busy, setBusy] = useState(false);
  const subir = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api(`/users/${u.id}/firma`, { method: 'POST', form: fd });
      setFirma(r.firma);
      onSaved();
      notify('Firma actualizada');
    } catch (e) { notify(e.message, 'err'); } finally { setBusy(false); }
  };
  const quitar = async () => {
    if (!window.confirm(`¿Quitar la firma de ${u.nombre}?`)) return;
    try { await api(`/users/${u.id}/firma`, { method: 'DELETE' }); setFirma(null); onSaved(); notify('Firma eliminada'); } catch (e) { notify(e.message, 'err'); }
  };
  return (
    <div className="field wide">
      <span>Firma</span>
      <div className="firma-edit">
        <div className="firma-prev">{firma ? <img src={ruta(firma)} alt={`Firma de ${u.nombre}`} /> : <span className="muted small">Sin firma</span>}</div>
        <div className="firma-btns">
          <label className={`btn ghost sm ${busy ? 'busy' : ''}`}>
            <Upload size={15} /> {firma ? 'Cambiar firma' : 'Subir firma'}
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { subir(e.target.files[0]); e.target.value = ''; }} />
          </label>
          {firma && <button type="button" className="link" onClick={quitar}>Quitar</button>}
          <small className="hint">PNG o JPG con fondo blanco o transparente. Sale en el reporte cuando esta persona aprueba.</small>
        </div>
      </div>
    </div>
  );
}

function UsuarioForm({ u, onClose, onSaved }) {
  const { notify } = useApp();
  const [f, setF] = useState(u ? { ...u, password: '' } : { nombre: '', email: '', departamento: '', puesto: '', rol: 'participante', password: '', activo: true });
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const guardar = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...f };
      if (!body.password) delete body.password;
      await api(u ? `/users/${u.id}` : '/users', { method: u ? 'PUT' : 'POST', body });
      notify(u ? 'Usuario actualizado' : 'Usuario creado');
      onSaved();
      onClose();
    } catch (err) { notify(err.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={u ? 'Editar usuario' : 'Nuevo usuario'} onClose={onClose}>
      <form onSubmit={guardar} className="form-grid">
        <Field label="Nombre *"><input value={f.nombre} onChange={(e) => set({ nombre: e.target.value })} autoFocus /></Field>
        <Field label="Correo *"><input type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label="Departamento"><input value={f.departamento} onChange={(e) => set({ departamento: e.target.value })} /></Field>
        <Field label="Puesto"><input value={f.puesto} onChange={(e) => set({ puesto: e.target.value })} /></Field>
        <Field label="Rol">
          <select value={f.rol} onChange={(e) => set({ rol: e.target.value })}>
            {Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label={u ? 'Nueva contraseña' : 'Contraseña'} hint={u ? 'Déjala vacía para no cambiarla' : 'Vacía = contraseña inicial'}>
          <input type="text" value={f.password} onChange={(e) => set({ password: e.target.value })} />
        </Field>
        {u && (
          <Field label="Estado">
            <Segmented options={[[true, 'Activo'], [false, 'Inactivo']]} value={f.activo} onChange={(v) => set({ activo: v })} />
          </Field>
        )}
        {u && <FirmaEditor u={u} onSaved={onSaved} />}
        <div className="modal-actions wide"><button type="button" className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy}>Guardar</button></div>
      </form>
    </Modal>
  );
}

function Correos() {
  const [r, setR] = useState(null);
  const [ver, setVer] = useState(null);
  useEffect(() => { api('/emails').then(setR).catch(() => {}); }, []);
  if (!r) return <div className="skeleton" />;
  return (
    <>
      <div className={`note ${r.smtp ? '' : 'warn'}`}>
        <Mail size={16} />
        {r.smtp ? 'El envío de correos (SMTP) está activo.' : 'El SMTP no está configurado: los correos se registran aquí pero no se envían. Configúralo en el archivo .env.'}
      </div>
      <div className="card">
        <table className="simple">
          <thead><tr><th>Fecha</th><th>Asunto</th><th>Para</th><th>Estado</th></tr></thead>
          <tbody>
            {r.emails.map((e) => (
              <tr key={e.id} onClick={() => setVer(e)} className="clickable">
                <td className="nowrap">{fmtFechaHora(e.fecha)}</td>
                <td>{e.asunto}</td>
                <td className="muted">{e.para}</td>
                <td><span className={`pill em-${e.estado}`} title={e.error || ''}>{e.estado}</span></td>
              </tr>
            ))}
            {!r.emails.length && <tr><td colSpan={4} className="muted">Aún no se han generado correos.</td></tr>}
          </tbody>
        </table>
      </div>
      {ver && (
        <Modal title={ver.asunto} onClose={() => setVer(null)} wide>
          <p className="muted small">Para: {ver.para}</p>
          <iframe title="correo" className="mail-frame" srcDoc={ver.html} sandbox="" />
        </Modal>
      )}
    </>
  );
}

export default function Usuarios() {
  const { user, users, loadUsers } = useApp();
  const [tab, setTab] = useState('usuarios');
  const [edit, setEdit] = useState(null);
  if (user.rol !== 'admin') return <Navigate to="/" replace />;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Administración</h1><p className="muted">Usuarios, roles y bitácora de correos.</p></div>
        {tab === 'usuarios' && <button className="btn primary" onClick={() => setEdit('nuevo')}><UserPlus size={17} /> Nuevo usuario</button>}
      </div>
      <Segmented value={tab} onChange={setTab} options={[['usuarios', 'Usuarios'], ['correos', 'Correos enviados']]} />
      <div style={{ height: 14 }} />
      {tab === 'usuarios' ? (
        <div className="card">
          <table className="simple">
            <thead><tr><th>Nombre</th><th>Correo</th><th>Departamento</th><th>Puesto</th><th>Rol</th><th>Firma</th><th /></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={u.activo ? '' : 'inactive'}>
                  <td data-l="Nombre"><strong>{u.nombre}</strong>{!u.activo && <span className="muted"> (inactivo)</span>}</td>
                  <td data-l="Correo">{u.email}</td>
                  <td data-l="Departamento">{u.departamento || '—'}</td>
                  <td data-l="Puesto">{u.puesto || '—'}</td>
                  <td data-l="Rol"><span className={`pill rol-${u.rol}`}>{ROLES[u.rol]}</span></td>
                  <td data-l="Firma">{u.firma ? <img src={ruta(u.firma)} alt="" className="firma-thumb" /> : <span className="muted small">—</span>}</td>
                  <td><button className="icon-btn" onClick={() => setEdit(u)} title="Editar"><Pencil size={16} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Correos />}
      {edit && <UsuarioForm u={edit === 'nuevo' ? null : edit} onClose={() => setEdit(null)} onSaved={loadUsers} />}
    </div>
  );
}
