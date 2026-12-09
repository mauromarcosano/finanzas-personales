import React, { useState, useEffect } from 'react';
import { Lock, KeyRound, ShieldCheck, Eye, EyeOff, User } from 'lucide-react';
import { API_BASE } from '../config';
import { STORAGE_TOKEN_KEY } from '../apiInterceptor';

const LAST_USER_KEY = 'billetera_last_username';

export function getIsAuthenticated() {
  return !!localStorage.getItem(STORAGE_TOKEN_KEY);
}

export function logoutUser() {
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  window.location.reload();
}

export function hasConfiguredPin() {
  return true;
}

const AuthLockScreen = ({ onAuthenticated }) => {
  const [pinExists, setPinExists] = useState(true);
  const [loading, setLoading] = useState(true);
  const [username, setUsername] = useState(() => localStorage.getItem(LAST_USER_KEY) || 'mauro');
  const [displayName, setDisplayName] = useState('Mauro');
  const [pinInput, setPinInput] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  useEffect(() => {
    const checkStatus = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/auth/status`);
        const data = await res.json();
        setPinExists(data.isSetup);
      } catch (err) {
        console.error('Error verificando estado de auth:', err);
      } finally {
        setLoading(false);
      }
    };
    checkStatus();
  }, []);

  const handleUnlock = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    try {
      const cleanUser = username.trim().toLowerCase();
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, pin: pinInput })
      });
      const data = await res.json();

      if (res.ok && data.token) {
        localStorage.setItem(STORAGE_TOKEN_KEY, data.token);
        if (cleanUser) localStorage.setItem(LAST_USER_KEY, cleanUser);
        setSuccess('Acceso concedido.');
        setTimeout(() => {
          onAuthenticated(data.user || null);
        }, 250);
      } else {
        setError(data.error || 'Usuario o PIN incorrecto.');
        setPinInput('');
      }
    } catch (err) {
      setError('Error de red. Intentá nuevamente.');
    }
  };

  const handleSetupPin = async (e) => {
    e.preventDefault();
    setError(null);

    if (pinInput.length < 4) {
      setError('El PIN debe tener al menos 4 caracteres.');
      return;
    }
    if (pinInput !== confirmPin) {
      setError('Los PINs no coinciden.');
      return;
    }

    try {
      const cleanUser = username.trim().toLowerCase() || 'mauro';
      const res = await fetch(`${API_BASE}/api/auth/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanUser,
          display_name: displayName.trim() || cleanUser,
          pin: pinInput
        })
      });
      const data = await res.json();

      if (res.ok && data.token) {
        localStorage.setItem(STORAGE_TOKEN_KEY, data.token);
        localStorage.setItem(LAST_USER_KEY, cleanUser);
        setSuccess('Cuenta configurada.');
        setTimeout(() => {
          onAuthenticated(data.user || null);
        }, 300);
      } else {
        setError(data.error || 'Error al configurar la cuenta.');
      }
    } catch (err) {
      setError('Error de red. Intentá nuevamente.');
    }
  };

  if (loading) return null;

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      zIndex: 99999,
      background: 'var(--bg-dark)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      paddingTop: 'calc(1.25rem + env(safe-area-inset-top, 0px))',
      paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))',
      paddingLeft: '1.25rem',
      paddingRight: '1.25rem'
    }}>
      <div style={{
        maxWidth: '390px',
        width: '100%',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-color)',
        borderRadius: '12px',
        padding: '2rem',
        textAlign: 'center'
      }}>
        <div style={{
          width: '48px',
          height: '48px',
          borderRadius: '10px',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '0 auto 1.25rem auto'
        }}>
          <Lock size={20} color="var(--text-main)" />
        </div>

        <h2 style={{ fontSize: '1.15rem', fontWeight: 600, margin: '0 0 0.35rem 0', color: 'var(--text-main)' }}>
          {pinExists ? 'Acceso Protegido' : 'Crear Cuenta Administrador'}
        </h2>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: '0 0 1.4rem 0', lineHeight: 1.45 }}>
          {pinExists
            ? 'Ingresá tu usuario y PIN para acceder a Mi Billetera Virtual.'
            : 'Configurá tu usuario administrador y clave inicial.'}
        </p>

        {pinExists ? (
          <form onSubmit={handleUnlock} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ position: 'relative' }}>
              <User size={15} color="var(--text-muted)" style={{ position: 'absolute', left: '0.85rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
              <input
                type="text"
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="Usuario (ej: mauro)"
                autoCapitalize="none"
                autoCorrect="off"
                required
                style={{
                  width: '100%',
                  padding: '0.68rem 0.9rem 0.68rem 2.3rem',
                  borderRadius: '8px',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-main)',
                  fontSize: '0.9rem',
                  outline: 'none'
                }}
              />
            </div>

            <div style={{ position: 'relative' }}>
              <input
                type={showPin ? 'text' : 'password'}
                value={pinInput}
                onChange={e => setPinInput(e.target.value)}
                placeholder="Ingresá tu PIN..."
                autoFocus
                style={{
                  width: '100%',
                  padding: '0.7rem 2.5rem 0.7rem 0.9rem',
                  borderRadius: '8px',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-main)',
                  fontSize: '1.05rem',
                  letterSpacing: '0.18em',
                  textAlign: 'center',
                  outline: 'none'
                }}
              />
              <button
                type="button"
                onClick={() => setShowPin(!showPin)}
                style={{
                  position: 'absolute',
                  right: '0.65rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer'
                }}
              >
                {showPin ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>

            {error && <div style={{ fontSize: '0.8rem', color: 'var(--danger)' }}>{error}</div>}
            {success && <div style={{ fontSize: '0.8rem', color: 'var(--success)' }}>{success}</div>}

            <button
              type="submit"
              className="primary"
              style={{ width: '100%', height: '38px', marginTop: '0.15rem' }}
            >
              <KeyRound size={16} /> Desbloquear
            </button>
          </form>
        ) : (
          <form onSubmit={handleSetupPin} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <input
              type="text"
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              placeholder="Tu nombre (ej: Mauro)"
              required
              style={{
                width: '100%',
                padding: '0.65rem 0.9rem',
                borderRadius: '8px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-main)',
                fontSize: '0.88rem',
                outline: 'none'
              }}
            />
            <input
              type="text"
              value={username}
              onChange={e => setUsername(e.target.value)}
              placeholder="Usuario (ej: mauro)"
              autoCapitalize="none"
              required
              style={{
                width: '100%',
                padding: '0.65rem 0.9rem',
                borderRadius: '8px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-main)',
                fontSize: '0.88rem',
                outline: 'none'
              }}
            />
            <input
              type="password"
              value={pinInput}
              onChange={e => setPinInput(e.target.value)}
              placeholder="Nuevo PIN (mínimo 4 caracteres)"
              autoFocus
              style={{
                width: '100%',
                padding: '0.7rem 0.9rem',
                borderRadius: '8px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-main)',
                fontSize: '0.95rem',
                textAlign: 'center',
                letterSpacing: '0.12em',
                outline: 'none'
              }}
            />
            <input
              type="password"
              value={confirmPin}
              onChange={e => setConfirmPin(e.target.value)}
              placeholder="Repetí el PIN"
              style={{
                width: '100%',
                padding: '0.7rem 0.9rem',
                borderRadius: '8px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-main)',
                fontSize: '0.95rem',
                textAlign: 'center',
                letterSpacing: '0.12em',
                outline: 'none'
              }}
            />

            {error && <div style={{ fontSize: '0.8rem', color: 'var(--danger)' }}>{error}</div>}
            {success && <div style={{ fontSize: '0.8rem', color: 'var(--success)' }}>{success}</div>}

            <button
              type="submit"
              className="primary"
              style={{ width: '100%', height: '38px' }}
            >
              <ShieldCheck size={16} /> Guardar y Entrar
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default AuthLockScreen;
