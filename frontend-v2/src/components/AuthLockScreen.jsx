import React, { useState, useEffect } from 'react';
import { Lock, KeyRound, ShieldCheck, Eye, EyeOff } from 'lucide-react';
import { API_BASE } from '../config';
import { STORAGE_TOKEN_KEY } from '../apiInterceptor';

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
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput })
      });
      const data = await res.json();

      if (res.ok && data.token) {
        localStorage.setItem(STORAGE_TOKEN_KEY, data.token);
        setSuccess('Acceso concedido.');
        setTimeout(() => {
          onAuthenticated();
        }, 350);
      } else {
        setError(data.error || 'PIN incorrecto. Intentá de nuevo.');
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
      const res = await fetch(`${API_BASE}/api/auth/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput })
      });
      const data = await res.json();

      if (res.ok && data.token) {
        localStorage.setItem(STORAGE_TOKEN_KEY, data.token);
        setSuccess('PIN configurado.');
        setTimeout(() => {
          onAuthenticated();
        }, 400);
      } else {
        setError(data.error || 'Error al configurar el PIN.');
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
      background: '#09090B',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '1.5rem'
    }}>
      <div style={{
        maxWidth: '390px',
        width: '100%',
        background: '#111113',
        borderRadius: '12px',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        padding: '2rem',
        textAlign: 'center'
      }}>
        <div style={{
          width: '48px',
          height: '48px',
          borderRadius: '10px',
          background: '#18181B',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '0 auto 1.25rem auto'
        }}>
          <Lock size={20} color="#FAFAFA" />
        </div>

        <h2 style={{ fontSize: '1.15rem', fontWeight: 600, margin: '0 0 0.35rem 0', color: '#FAFAFA' }}>
          {pinExists ? 'Acceso Protegido' : 'Crear PIN de Seguridad'}
        </h2>
        <p style={{ fontSize: '0.82rem', color: '#71717A', margin: '0 0 1.4rem 0', lineHeight: 1.45 }}>
          {pinExists
            ? 'Ingresá tu PIN para acceder a tus finanzas personales.'
            : 'Configurá una clave de acceso rápido para proteger tu información.'}
        </p>

        {pinExists ? (
          <form onSubmit={handleUnlock} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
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
                  background: '#18181B',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  color: '#FAFAFA',
                  fontSize: '1rem',
                  textAlign: 'center',
                  letterSpacing: showPin ? 'normal' : '0.22em',
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />
              <button
                type="button"
                onClick={() => setShowPin(!showPin)}
                style={{ position: 'absolute', right: '0.65rem', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: '#71717A', cursor: 'pointer', display: 'flex' }}
              >
                {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            {error && <div style={{ padding: '0.55rem 0.75rem', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.25)', color: '#F87171', fontSize: '0.8rem' }}>{error}</div>}
            {success && <div style={{ padding: '0.55rem 0.75rem', borderRadius: '8px', background: 'rgba(34, 197, 94, 0.12)', border: '1px solid rgba(34, 197, 94, 0.25)', color: '#4ADE80', fontSize: '0.8rem' }}>{success}</div>}

            <button type="submit" className="primary" style={{ height: '40px', width: '100%' }}>
              <KeyRound size={15} /> Desbloquear
            </button>
          </form>
        ) : (
          <form onSubmit={handleSetupPin} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <input
              type={showPin ? 'text' : 'password'}
              value={pinInput}
              onChange={e => setPinInput(e.target.value)}
              placeholder="Creá tu PIN (min. 4 caract.)"
              autoFocus
              style={{
                width: '100%',
                padding: '0.7rem 0.9rem',
                borderRadius: '8px',
                background: '#18181B',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                color: '#FAFAFA',
                fontSize: '0.9rem',
                textAlign: 'center',
                outline: 'none',
                boxSizing: 'border-box'
              }}
            />
            <input
              type={showPin ? 'text' : 'password'}
              value={confirmPin}
              onChange={e => setConfirmPin(e.target.value)}
              placeholder="Repetí tu PIN"
              style={{
                width: '100%',
                padding: '0.7rem 0.9rem',
                borderRadius: '8px',
                background: '#18181B',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                color: '#FAFAFA',
                fontSize: '0.9rem',
                textAlign: 'center',
                outline: 'none',
                boxSizing: 'border-box'
              }}
            />
            {error && <div style={{ padding: '0.55rem 0.75rem', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.25)', color: '#F87171', fontSize: '0.8rem' }}>{error}</div>}
            {success && <div style={{ padding: '0.55rem 0.75rem', borderRadius: '8px', background: 'rgba(34, 197, 94, 0.12)', border: '1px solid rgba(34, 197, 94, 0.25)', color: '#4ADE80', fontSize: '0.8rem' }}>{success}</div>}

            <button type="submit" className="primary" style={{ height: '40px', width: '100%', marginTop: '0.25rem' }}>
              <ShieldCheck size={15} /> Guardar PIN y Acceder
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default AuthLockScreen;
