import React, { useState } from 'react';
import { Eye, EyeOff, AlertCircle, KeyRound, MailCheck, LogOut } from 'lucide-react';
import { api, setToken, ruta } from '../api.js';
import './login.css';

const PASS_MIN = 8;
// Contraseña genérica del primer ingreso (DEFAULT_PASSWORD del servidor). Al entrar, el sistema obliga a cambiarla.
const PASS_GENERICA = 'isp2026';

function CampoPassword({ id, label, value, onChange, placeholder = '••••••••', autoComplete = 'current-password', autoFocus }) {
  const [ver, setVer] = useState(false);
  return (
    <div className="ls-field">
      <label className="ls-label" htmlFor={id}>{label}</label>
      <div className="ls-input-wrap">
        <input id={id} className="ls-input" type={ver ? 'text' : 'password'} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} autoFocus={autoFocus} />
        <button type="button" className="ls-eye" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
          {ver ? <EyeOff size={19} /> : <Eye size={19} />}
        </button>
      </div>
    </div>
  );
}

/** Foto a la izquierda y marca ISP a la derecha (login y primer ingreso) */
function Marco({ shake, children }) {
  return (
    <div className="ls-root">
      <div className="ls-right">
        {/* Fondo difuminado de la misma foto: rellena el espacio sobrante para que la foto se vea completa */}
        <img src={ruta('/acciones-correctivas.jpg')} alt="" aria-hidden="true" className="ls-photo-fondo" />
        <img src={ruta('/acciones-correctivas.jpg')} alt="Equipo ISP en reunión" className="ls-photo" />
      </div>
      <div className={`ls-left${shake ? ' shake' : ''}`}>
        <div className="ls-inner">
          <div className="ls-brand">
            <img src={ruta('/logo.png')} alt="ISP" className="ls-logo" />
            <p className="ls-company">Infraestructura y Servicios Portuarios</p>
            <p className="ls-system">Sistema de Acciones Correctivas</p>
          </div>
          {children}
          <p className="ls-footer">ISP · {new Date().getFullYear()}</p>
        </div>
      </div>
    </div>
  );
}

const useSacudir = () => {
  const [shake, setShake] = useState(false);
  return [shake, () => { setShake(true); setTimeout(() => setShake(false), 500); }];
};

/**
 * Primer ingreso: obligatorio cambiar la contraseña inicial y registrar el correo
 * (solo lo que le falte a cada quien). Hasta terminar no puede usar el sistema.
 */
export function PrimerIngreso({ user, onListo, onSalir }) {
  const falta = user.pendiente || {};
  const [email, setEmail] = useState('');
  const [email2, setEmail2] = useState('');
  const [nueva, setNueva] = useState('');
  const [nueva2, setNueva2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, sacudir] = useSacudir();
  const falla = (m) => { setError(m); sacudir(); };
  const guardar = async (e) => {
    e.preventDefault();
    setError('');
    if (falta.correo) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return falla('Escribe un correo válido.');
      if (email.trim().toLowerCase() !== email2.trim().toLowerCase()) return falla('Los correos no coinciden.');
    }
    if (falta.password) {
      if (nueva.length < PASS_MIN) return falla(`La nueva contraseña debe tener al menos ${PASS_MIN} caracteres.`);
      if (nueva !== nueva2) return falla('Las contraseñas no coinciden.');
    }
    setBusy(true);
    try {
      onListo(await api('/me/primer-ingreso', { method: 'POST', body: { email: email.trim(), nueva } }));
    } catch (err) { falla(err.message); } finally { setBusy(false); }
  };
  const nombre = user.nombre.split(' ')[0];
  return (
    <Marco shake={shake}>
      <form className="ls-paso" onSubmit={guardar} noValidate>
        <h2 className="ls-title">¡Bienvenido, {nombre}!</h2>
        <p className="ls-subtitle">
          {falta.password && falta.correo ? 'Es tu primer ingreso: crea tu propia contraseña y registra tu correo para continuar.'
            : falta.password ? 'Crea tu propia contraseña para continuar.'
              : 'Registra tu correo para continuar: ahí te llegarán los avisos del sistema.'}
        </p>
        {falta.correo && (
          <>
            <div className="ls-field">
              <label className="ls-label" htmlFor="pi-email">Tu correo</label>
              <input id="pi-email" className="ls-input" type="email" placeholder="tucorreo@ejemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
            </div>
            <div className="ls-field">
              <label className="ls-label" htmlFor="pi-email2">Confirma tu correo</label>
              <input id="pi-email2" className="ls-input" type="email" placeholder="Escríbelo otra vez" value={email2} onChange={(e) => setEmail2(e.target.value)} autoComplete="off" onPaste={(e) => e.preventDefault()} />
            </div>
          </>
        )}
        {falta.password && (
          <>
            <CampoPassword id="pi-n1" label="Nueva contraseña" value={nueva} onChange={setNueva} placeholder={`Mínimo ${PASS_MIN} caracteres`} autoComplete="new-password" autoFocus={!falta.correo} />
            <CampoPassword id="pi-n2" label="Confirmar contraseña" value={nueva2} onChange={setNueva2} placeholder="Repítela" autoComplete="new-password" />
          </>
        )}
        {falta.correo && <div className="ls-info"><MailCheck size={18} />Con tu correo recibirás los avisos de tus CAPAs y podrás recuperar tu contraseña si la olvidas.</div>}
        {error && <div className="ls-error" role="alert"><AlertCircle size={18} />{error}</div>}
        <button className="ls-btn" type="submit" disabled={busy}>
          {busy && <span className="ls-spinner" />}
          {busy ? 'Guardando…' : 'Guardar y entrar'}
        </button>
        <button type="button" className="ls-btn-secondary" onClick={onSalir}><LogOut size={14} /> Salir</button>
      </form>
    </Marco>
  );
}

// Mismo login que los demás sistemas ISP (infraestructura, control de acceso, ingeniería)
export default function Login({ onLogin }) {
  // login | olvide (pedir código) | codigo (escribir código y contraseña nueva)
  const [paso, setPaso] = useState('login');
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [codigo, setCodigo] = useState('');
  const [nueva, setNueva] = useState('');
  const [nueva2, setNueva2] = useState('');
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, sacudir] = useSacudir();

  const falla = (msg) => { setError(msg); sacudir(); };
  const ir = (p) => { setPaso(p); setError(''); setAviso(''); };

  const enviar = async (fn) => {
    setError('');
    setBusy(true);
    try { await fn(); } catch (err) { falla(err.message); } finally { setBusy(false); }
  };
  const entrarCon = (r) => { setToken(r.token); onLogin(r.user); };

  const entrar = (e) => {
    e.preventDefault();
    if (!usuario.trim() || !password) return falla('Ingresa tu usuario y contraseña.');
    return enviar(async () => entrarCon(await api('/login', { method: 'POST', body: { usuario: usuario.trim(), password } })));
  };

  const pedirCodigo = (e) => {
    e?.preventDefault();
    if (!usuario.trim()) return falla('Escribe tu usuario (número de control) o tu correo.');
    return enviar(async () => {
      await api('/recuperar/solicitar', { method: 'POST', body: { usuario: usuario.trim() } });
      setCodigo('');
      setPaso('codigo');
      setAviso('Si tu usuario existe y ya registraste tu correo, te llegó un código de 6 dígitos. Revisa también la carpeta de spam.');
    });
  };

  const cambiar = (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(codigo.trim())) return falla('Escribe el código de 6 dígitos que te llegó por correo.');
    if (nueva.length < PASS_MIN) return falla(`La nueva contraseña debe tener al menos ${PASS_MIN} caracteres.`);
    if (nueva !== nueva2) return falla('Las contraseñas no coinciden.');
    return enviar(async () => entrarCon(await api('/recuperar/confirmar', { method: 'POST', body: { usuario: usuario.trim(), codigo: codigo.trim(), nueva } })));
  };

  const errorBox = error && <div className="ls-error" role="alert"><AlertCircle size={18} />{error}</div>;

  return (
    <Marco shake={shake}>
          {paso === 'login' && (
            <form key="login" className="ls-paso" onSubmit={entrar} noValidate>
              <h2 className="ls-title">Iniciar sesión</h2>
              <p className="ls-subtitle">Ingresa tus credenciales para acceder al sistema</p>
              <div className="ls-field">
                <label className="ls-label" htmlFor="ls-user">Usuario</label>
                <input id="ls-user" className="ls-input" type="text" placeholder="Tu número de control" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
              </div>
              <CampoPassword id="ls-pw" label="Contraseña" value={password} onChange={setPassword} />
              <div className="ls-info">
                <KeyRound size={18} />
                <span>¿Es tu primera vez? Entra con tu número de control y la contraseña genérica <strong>{PASS_GENERICA}</strong>. Después crearás la tuya.</span>
              </div>
              {errorBox}
              <button className="ls-btn" type="submit" disabled={busy}>
                {busy && <span className="ls-spinner" />}
                {busy ? 'Verificando…' : 'Ingresar'}
              </button>
              <div className="ls-link-row">
                <button type="button" className="ls-link" onClick={() => ir('olvide')}>¿Olvidaste tu contraseña?</button>
              </div>
            </form>
          )}

          {paso === 'olvide' && (
            <form key="olvide" className="ls-paso" onSubmit={pedirCodigo} noValidate>
              <h2 className="ls-title">Recuperar contraseña</h2>
              <p className="ls-subtitle">Escribe tu usuario o tu correo y te enviaremos un código para crear una contraseña nueva. Si nunca has entrado, usa la contraseña inicial que te dio el administrador.</p>
              <div className="ls-field">
                <label className="ls-label" htmlFor="ls-user2">Usuario o correo</label>
                <input id="ls-user2" className="ls-input" type="text" placeholder="Número de control o correo" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
              </div>
              {errorBox}
              <button className="ls-btn" type="submit" disabled={busy}>
                {busy && <span className="ls-spinner" />}
                {busy ? 'Enviando…' : 'Enviarme el código'}
              </button>
              <button type="button" className="ls-btn-secondary" onClick={() => ir('login')}>← Volver a iniciar sesión</button>
            </form>
          )}

          {paso === 'codigo' && (
            <form key="codigo" className="ls-paso" onSubmit={cambiar} noValidate>
              <h2 className="ls-title">Revisa tu correo</h2>
              {aviso && <div className="ls-info"><MailCheck size={18} />{aviso}</div>}
              <div className="ls-field">
                <label className="ls-label" htmlFor="ls-cod">Código de 6 dígitos</label>
                <input id="ls-cod" className="ls-input ls-codigo" inputMode="numeric" maxLength={6} placeholder="000000" autoComplete="one-time-code" autoFocus value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} />
              </div>
              <CampoPassword id="ls-n1" label="Nueva contraseña" value={nueva} onChange={setNueva} placeholder={`Mínimo ${PASS_MIN} caracteres`} autoComplete="new-password" />
              <CampoPassword id="ls-n2" label="Confirmar contraseña" value={nueva2} onChange={setNueva2} placeholder="Repítela" autoComplete="new-password" />
              {errorBox}
              <button className="ls-btn" type="submit" disabled={busy}>
                {busy && <span className="ls-spinner" />}
                {busy ? 'Guardando…' : 'Cambiar contraseña y entrar'}
              </button>
              <button type="button" className="ls-btn-secondary" onClick={() => ir('olvide')}>← Pedir otro código</button>
            </form>
          )}
    </Marco>
  );
}
