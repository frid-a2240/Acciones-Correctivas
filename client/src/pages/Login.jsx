import React, { useState } from 'react';
import { Eye } from 'lucide-react';
import { api, setToken, ruta } from '../api.js';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ver, setVer] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const entrar = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api('/login', { method: 'POST', body: { email, password } });
      setToken(r.token);
      onLogin(r.user);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <div className="login">
      <div className="login-side">
        <img src={ruta('/logo.png')} alt="" className="login-mark" />
        <h1>Sistema de Acciones Correctivas / Acciones Preventivas</h1>
        <p>Registra, da seguimiento y cierra tus CAPA y reportes 5W+2H en un solo lugar.</p>
        <div className="login-waves" aria-hidden="true" />
      </div>
      <form className="login-card" onSubmit={entrar}>
        <img src={ruta('/logo-completo.jpg')} alt="ISP Infraestructura y Servicios Portuarios" className="login-logo" />
        <h2>Iniciar sesión</h2>
        <label className="field"><span>Correo</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus autoComplete="username" required />
        </label>
        <label className="field"><span>Contraseña</span>
          <div className="pass-wrap">
            <input type={ver ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            <button type="button" className="icon-btn" onClick={() => setVer(!ver)} aria-label="Mostrar contraseña"><Eye size={17} /></button>
          </div>
        </label>
        {error && <div className="form-error">{error}</div>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </div>
  );
}
