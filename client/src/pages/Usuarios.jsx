import React, { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { KeyRound, Mail, Pencil, Search, Upload, UserPlus, X } from 'lucide-react';
import { api, ruta } from '../api.js';
import { useApp } from '../ctx.js';
import { Field, Modal, Segmented } from '../components/ui.jsx';
import { ROLES, fmtFechaHora, normalizar } from '../../../shared/flows.js';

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
  const [f, setF] = useState(u
    ? { ...u, numeroEmpleado: u.numeroEmpleado || '', usuario: u.usuario || '' }
    : { nombre: '', usuario: '', numeroEmpleado: '', email: '', departamento: '', puesto: '', rol: 'participante', activo: true });
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const guardar = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { nombre, usuario, numeroEmpleado, email, departamento, puesto, rol, activo } = f;
      await api(u ? `/users/${u.id}` : '/users', { method: u ? 'PUT' : 'POST', body: { nombre, usuario, numeroEmpleado, email, departamento, puesto, rol, activo } });
      notify(u ? 'Usuario actualizado' : `Usuario creado: entra con ${usuario} y la contraseña inicial`);
      onSaved();
      onClose();
    } catch (err) { notify(err.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={u ? 'Editar usuario' : 'Nuevo usuario'} onClose={onClose}>
      <form onSubmit={guardar} className="form-grid">
        <Field label="Nombre completo *"><input value={f.nombre} onChange={(e) => set({ nombre: e.target.value })} autoFocus /></Field>
        <Field label="Usuario *" hint="Con esto entra: su número de control (ej. 204563) o un usuario como admin.isp.">
          <input value={f.usuario} onChange={(e) => set({ usuario: e.target.value.trim() })} autoCapitalize="none" spellCheck={false} />
        </Field>
        <Field label="Número de control"><input value={f.numeroEmpleado} onChange={(e) => set({ numeroEmpleado: e.target.value })} /></Field>
        <Field label="Correo" hint={u ? 'Lo registra la persona en su primer ingreso; aquí lo puedes corregir.' : 'Opcional: si lo dejas vacío, lo registra la persona en su primer ingreso.'}>
          <input type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} />
        </Field>
        <Field label="Departamento"><input value={f.departamento} onChange={(e) => set({ departamento: e.target.value })} /></Field>
        <Field label="Puesto"><input value={f.puesto} onChange={(e) => set({ puesto: e.target.value })} /></Field>
        <Field label="Rol">
          <select value={f.rol} onChange={(e) => set({ rol: e.target.value })}>
            {Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        {u && (
          <Field label="Estado" hint="Inactivo = ya no puede entrar (por ejemplo, si deja la empresa).">
            <Segmented options={[[true, 'Activo'], [false, 'Inactivo']]} value={f.activo} onChange={(v) => set({ activo: v })} />
          </Field>
        )}
        {!u && <div className="note wide"><KeyRound size={16} /> Entra con la contraseña inicial y, en su primer ingreso, el sistema le pide crear la suya y registrar su correo.</div>}
        {u && <FirmaEditor u={u} onSaved={onSaved} />}
        <div className="modal-actions wide"><button type="button" className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy}>Guardar</button></div>
      </form>
    </Modal>
  );
}

/** Estado de la cuenta para el monitoreo */
function estadoDe(u) {
  if (!u.activo) return { code: 'inactivo', label: 'Inactivo' };
  if (u.pendiente?.password && !u.ultimoAcceso) return { code: 'nunca', label: 'No ha entrado' };
  if (u.pendiente) return { code: 'pendiente', label: u.pendiente.password ? 'Debe cambiar contraseña' : 'Sin correo' };
  return { code: 'activo', label: 'Activo' };
}

function ListaUsuarios({ onEditar, version }) {
  const { user, notify } = useApp();
  const [lista, setLista] = useState(null);
  const [q, setQ] = useState('');
  const [filtro, setFiltro] = useState('todos');
  const [rol, setRol] = useState('todos');
  const cargar = useCallback(() => api('/admin/usuarios').then(setLista).catch((e) => notify(e.message, 'err')), [notify]);
  useEffect(() => { cargar(); }, [cargar, version]);

  const restablecer = async (u) => {
    if (!window.confirm(`¿Restablecer la contraseña de ${u.nombre}?\n\nQuedará con la contraseña inicial y, al entrar, el sistema le pedirá crear una nueva. Se cierran sus sesiones abiertas.`)) return;
    try {
      await api(`/users/${u.id}/restablecer`, { method: 'POST' });
      notify(`Listo: ${u.nombre} entra con su usuario ${u.usuario || ''} y la contraseña inicial`);
      cargar();
    } catch (e) { notify(e.message, 'err'); }
  };

  if (!lista) return <div className="skeleton" />;
  const conEstado = lista.map((u) => ({ ...u, _e: estadoDe(u) }));
  const cuenta = (code) => conEstado.filter((u) => u._e.code === code).length;
  const buscar = normalizar(q.trim());
  const vista = conEstado.filter((u) => (filtro === 'todos' ? u._e.code !== 'inactivo' : u._e.code === filtro)
    && (rol === 'todos' || u.rol === rol)
    && (!buscar || normalizar([u.nombre, u.usuario, u.numeroEmpleado, u.email, u.departamento, u.puesto].join(' ')).includes(buscar)));
  const MAX = 150;

  return (
    <>
      <div className="us-kpis">
        {[['todos', 'Activos', conEstado.length - cuenta('inactivo')], ['activo', 'Ya entraron', cuenta('activo')], ['nunca', 'No han entrado', cuenta('nunca')], ['pendiente', 'Registro incompleto', cuenta('pendiente')], ['inactivo', 'Inactivos', cuenta('inactivo')]]
          .map(([k, l, n]) => (
            <button key={k} className={`us-kpi us-${k} ${filtro === k ? 'on' : ''}`} onClick={() => setFiltro(k)}>
              <strong>{n}</strong><span>{l}</span>
            </button>
          ))}
      </div>
      <div className="filters card">
        <div className="search">
          <Search size={17} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, usuario, número, correo, departamento…" />
          {q && <button className="icon-btn" onClick={() => setQ('')} aria-label="Limpiar"><X size={15} /></button>}
        </div>
        <select value={rol} onChange={(e) => setRol(e.target.value)}>
          <option value="todos">Todos los roles</option>
          {Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <div className="card">
        <table className="simple us-tabla">
          <thead><tr><th>Usuario</th><th>Nombre</th><th>Departamento · Puesto</th><th>Rol</th><th>Correo</th><th>Estado</th><th>Último acceso</th><th>Firma</th><th /></tr></thead>
          <tbody>
            {vista.slice(0, MAX).map((u) => (
              <tr key={u.id} className={u.activo ? '' : 'inactive'}>
                <td data-l="Usuario"><code className="us-user">{u.usuario || '—'}</code></td>
                <td data-l="Nombre"><strong>{u.nombre}</strong></td>
                <td data-l="Departamento" className="small">{[u.departamento, u.puesto].filter(Boolean).join(' · ') || '—'}</td>
                <td data-l="Rol"><span className={`pill rol-${u.rol}`}>{ROLES[u.rol]}</span></td>
                <td data-l="Correo" className="small">{u.email || <span className="muted">Sin registrar</span>}</td>
                <td data-l="Estado"><span className={`pill us-st-${u._e.code}`}>{u._e.label}</span></td>
                <td data-l="Último acceso" className="small nowrap">{u.ultimoAcceso ? fmtFechaHora(u.ultimoAcceso) : <span className="muted">Nunca</span>}</td>
                <td data-l="Firma">{u.firma ? <img src={ruta(u.firma)} alt="" className="firma-thumb" /> : <span className="muted small">—</span>}</td>
                <td className="nowrap"><div className="us-acciones">
                  <button className="icon-btn" onClick={() => onEditar(u)} title="Editar"><Pencil size={16} /></button>
                  {u.id !== user.id && u.activo && <button className="icon-btn" onClick={() => restablecer(u)} title="Restablecer contraseña"><KeyRound size={16} /></button>}
                </div></td>
              </tr>
            ))}
            {!vista.length && <tr><td colSpan={9} className="muted">No hay usuarios con esos filtros.</td></tr>}
          </tbody>
        </table>
        {vista.length > MAX && <p className="muted small us-mas">Se muestran {MAX} de {vista.length}. Usa el buscador para encontrar a alguien.</p>}
      </div>
    </>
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
  const { user, loadUsers } = useApp();
  const [tab, setTab] = useState('usuarios');
  const [edit, setEdit] = useState(null);
  const [version, setVersion] = useState(0); // al guardar, la lista se vuelve a cargar
  if (user.rol !== 'admin') return <Navigate to="/" replace />;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Administración</h1><p className="muted">Usuarios, accesos y bitácora de correos.</p></div>
        {tab === 'usuarios' && <button className="btn primary" onClick={() => setEdit('nuevo')}><UserPlus size={17} /> Nuevo usuario</button>}
      </div>
      <Segmented value={tab} onChange={setTab} options={[['usuarios', 'Usuarios'], ['correos', 'Correos enviados']]} />
      <div style={{ height: 14 }} />
      {tab === 'usuarios' ? <ListaUsuarios onEditar={setEdit} version={version} /> : <Correos />}
      {edit && <UsuarioForm u={edit === 'nuevo' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setVersion((v) => v + 1); loadUsers(); }} />}
    </div>
  );
}
