import React, { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { api, getToken, ruta, setToken } from './api.js';
import { Ctx } from './ctx.js';
import { veIndicadores } from '../../shared/flows.js';
import Layout from './components/Layout.jsx';
import Login, { PrimerIngreso } from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import NuevaCapa from './pages/NuevaCapa.jsx';
import CapaDetalle from './pages/CapaDetalle.jsx';
import Reporte from './pages/Reporte.jsx';
import Usuarios from './pages/Usuarios.jsx';
import Indicadores from './pages/Indicadores.jsx';

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [users, setUsers] = useState([]);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (!getToken()) { setReady(true); return; }
    api('/me').then(setUser).catch(() => {}).finally(() => setReady(true));
  }, []);

  useEffect(() => {
    const out = () => setUser(null);
    window.addEventListener('capa:logout', out);
    return () => window.removeEventListener('capa:logout', out);
  }, []);

  // auto: actualización automática (no cuenta como actividad para el cierre de sesión)
  const loadUsers = useCallback((auto) => api('/users', { auto: auto === true }).then(setUsers).catch(() => {}), []);
  useEffect(() => {
    if (!user) return undefined;
    loadUsers();
    // la lista de personas (con su correo) se mantiene al día: alguien pudo registrar su correo mientras tanto
    const cargar = () => { if (!document.hidden) loadUsers(true); };
    const t = setInterval(cargar, 60000);
    document.addEventListener('visibilitychange', cargar);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', cargar); };
  }, [user, loadUsers]);

  const notify = useCallback((msg, type = 'ok') => setToast({ msg, type, id: Date.now() }), []);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3400);
    return () => clearTimeout(t);
  }, [toast]);

  if (!ready) return <div className="splash"><img src={ruta('/logo.png')} alt="" /></div>;
  if (!user) return <Login onLogin={setUser} />;
  // Primer ingreso: cambiar la contraseña inicial y registrar su correo antes de usar el sistema
  if (user.pendiente) {
    const salir = async () => { await api('/logout', { method: 'POST' }).catch(() => {}); setToken(null); setUser(null); };
    return <PrimerIngreso user={user} onListo={setUser} onSalir={salir} />;
  }

  return (
    <Ctx.Provider value={{ user, setUser, users, loadUsers, notify }}>
      <Layout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/nueva" element={<NuevaCapa />} />
          <Route path="/capa/:id" element={<CapaDetalle />} />
          <Route path="/capa/:id/reporte" element={<Reporte />} />
          <Route path="/usuarios" element={<Usuarios />} />
          {veIndicadores(user) && <Route path="/indicadores" element={<Indicadores />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
      {toast && (
        <div key={toast.id} className={`toast ${toast.type}`} role="status">{toast.msg}</div>
      )}
    </Ctx.Provider>
  );
}
