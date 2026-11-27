import React, { useState } from 'react';
import { Eye, EyeOff, AlertCircle } from 'lucide-react';
import { api, setToken, ruta } from '../api.js';
import './login.css';

// Mismo login que los demás sistemas ISP (infraestructura, control de acceso, ingeniería)
export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ver, setVer] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);

  const sacudir = () => { setShake(true); setTimeout(() => setShake(false), 500); };

  const entrar = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) { setError('Ingresa tu correo y contraseña.'); sacudir(); return; }
    setBusy(true);
    try {
      const r = await api('/login', { method: 'POST', body: { email: email.trim(), password } });
      setToken(r.token);
      onLogin(r.user);
    } catch (err) {
      setError(err.message);
      sacudir();
    } finally { setBusy(false); }
  };

  return (
    <div className="ls-root">
      <div className="ls-right">
        {/* Fondo difuminado de la misma foto: rellena el espacio sobrante para que la foto se vea completa */}
        <img src={ruta('/acciones-correctivas.jpg')} alt="" aria-hidden="true" className="ls-photo-fondo" />
        <img src={ruta('/acciones-correctivas.jpg')} alt="Equipo ISP en reunión" className="ls-photo" />
      </div>

      <div className={`ls-left${shake ? ' shake' : ''}`}>
        <form className="ls-inner" onSubmit={entrar} noValidate>
          <div className="ls-brand">
            <img src={ruta('/logo.png')} alt="ISP" className="ls-logo" />
            <p className="ls-company">Infraestructura y Servicios Portuarios</p>
            <p className="ls-system">Sistema de Acciones Correctivas</p>
          </div>

          <h2 className="ls-title">Iniciar sesión</h2>
          <p className="ls-subtitle">Ingresa tus credenciales para acceder al sistema</p>

          <div className="ls-field">
            <label className="ls-label" htmlFor="ls-email">Correo</label>
            <input
              id="ls-email"
              className="ls-input"
              type="email"
              placeholder="tucorreo@ejemplo.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              autoFocus
            />
          </div>

          <div className="ls-field">
            <label className="ls-label" htmlFor="ls-pw">Contraseña</label>
            <div className="ls-input-wrap">
              <input
                id="ls-pw"
                className="ls-input"
                type={ver ? 'text' : 'password'}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
              <button type="button" className="ls-eye" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
                {ver ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>
          </div>

          {error && <div className="ls-error" role="alert"><AlertCircle size={18} />{error}</div>}

          <button className="ls-btn" type="submit" disabled={busy}>
            {busy && <span className="ls-spinner" />}
            {busy ? 'Verificando…' : 'Ingresar'}
          </button>

          <p className="ls-footer">ISP · {new Date().getFullYear()}</p>
        </form>
      </div>
    </div>
  );
}
