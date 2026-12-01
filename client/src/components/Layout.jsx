import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Bell, ChartColumn, ChevronDown, KeyRound, LayoutGrid, LogOut, Plus, Users } from 'lucide-react';
import { api, setToken, ruta } from '../api.js';
import { useApp } from '../ctx.js';
import { ROLES, fmtFechaHora, puedeCrear, veIndicadores } from '../../../shared/flows.js';
import { Modal } from './ui.jsx';

function useClickOutside(ref, fn) {
  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) fn(); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [ref, fn]);
}

function Campana() {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const nav = useNavigate();
  useClickOutside(ref, () => setOpen(false));

  const load = () => api('/notifications', { auto: true }).then(setItems).catch(() => {});
  useEffect(() => {
    load();
    // se actualiza sola; y en cuanto regresas a la pestaña
    const t = setInterval(() => { if (!document.hidden) load(); }, 20000);
    const alVolver = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alVolver); };
  }, []);

  const sinLeer = items.filter((n) => !n.leida).length;
  const abrir = async (n) => {
    setOpen(false);
    if (!n.leida) api('/notifications/read', { method: 'POST', body: { id: n.id } }).then(load);
    if (n.capa_id) nav(`/capa/${n.capa_id}`);
  };
  const leerTodo = () => api('/notifications/read', { method: 'POST', body: {} }).then(load);

  return (
    <div className="menu-wrap" ref={ref}>
      <button className="top-icon" onClick={() => { setOpen(!open); if (!open) load(); }} aria-label="Notificaciones">
        <Bell size={19} />
        {sinLeer > 0 && <span className="badge-dot">{sinLeer > 9 ? '9+' : sinLeer}</span>}
      </button>
      {open && (
        <div className="dropdown notif">
          <div className="dropdown-head">
            <strong>Notificaciones</strong>
            {sinLeer > 0 && <button className="link" onClick={leerTodo}>Marcar todo como leído</button>}
          </div>
          {!items.length && <div className="empty-sm">Sin notificaciones por ahora.</div>}
          <div className="notif-list">
            {items.map((n) => (
              <button key={n.id} className={`notif-item ${n.leida ? '' : 'unread'}`} onClick={() => abrir(n)}>
                <div className="notif-title">{n.titulo}</div>
                <div className="notif-msg">{n.mensaje}</div>
                <div className="notif-date">{fmtFechaHora(n.fecha)}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CambiarPassword({ onClose }) {
  const { notify } = useApp();
  const [f, setF] = useState({ actual: '', nueva: '' });
  const [busy, setBusy] = useState(false);
  const guardar = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/me/password', { method: 'PUT', body: f });
      notify('Contraseña actualizada');
      onClose();
    } catch (err) { notify(err.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Cambiar contraseña" onClose={onClose}>
      <form onSubmit={guardar} className="form-grid one">
        <label className="field"><span>Contraseña actual</span><input type="password" value={f.actual} onChange={(e) => setF({ ...f, actual: e.target.value })} autoFocus /></label>
        <label className="field"><span>Nueva contraseña</span><input type="password" value={f.nueva} onChange={(e) => setF({ ...f, nueva: e.target.value })} /></label>
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy}>Guardar</button></div>
      </form>
    </Modal>
  );
}

function MenuUsuario() {
  const { user } = useApp();
  const [open, setOpen] = useState(false);
  const [pass, setPass] = useState(false);
  const ref = useRef(null);
  useClickOutside(ref, () => setOpen(false));
  const salir = async () => {
    await api('/logout', { method: 'POST' }).catch(() => {});
    setToken(null);
    window.dispatchEvent(new Event('capa:logout'));
  };
  const iniciales = user.nombre.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="menu-wrap" ref={ref}>
      <button className="user-btn" onClick={() => setOpen(!open)}>
        <span className="avatar">{iniciales}</span>
        <span className="user-txt"><strong>{user.nombre}</strong><small>{ROLES[user.rol]}</small></span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="dropdown">
          <button className="dd-item" onClick={() => { setOpen(false); setPass(true); }}><KeyRound size={16} /> Cambiar contraseña</button>
          <button className="dd-item" onClick={salir}><LogOut size={16} /> Cerrar sesión</button>
        </div>
      )}
      {pass && <CambiarPassword onClose={() => setPass(false)} />}
    </div>
  );
}

export default function Layout({ children }) {
  const { user, users } = useApp();
  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand">
          <img src={ruta('/logo.png')} alt="ISP" />
          <span className="brand-txt"><strong>ISP · CAPA</strong><small>Acciones Correctivas / Preventivas</small></span>
        </Link>
        <nav className="topnav">
          <NavLink to="/" end><LayoutGrid size={17} /><span>Matriz</span></NavLink>
          {veIndicadores(user) && <NavLink to="/indicadores"><ChartColumn size={17} /><span>Indicadores</span></NavLink>}
          {puedeCrear(user) && <NavLink to="/nueva"><Plus size={17} /><span>Nueva</span></NavLink>}
          {user.rol === 'admin' && <NavLink to="/usuarios"><Users size={17} /><span>Usuarios</span></NavLink>}
        </nav>
        <div className="top-right">
          <Campana />
          <MenuUsuario />
        </div>
      </header>
      <main className="main">{children}</main>
      <datalist id="dl-usuarios">
        {users.filter((u) => u.activo).map((u) => (
          <option key={u.id} value={u.nombre}>{[u.numeroEmpleado, u.puesto, u.departamento].filter(Boolean).join(' · ')}</option>
        ))}
      </datalist>
    </div>
  );
}
