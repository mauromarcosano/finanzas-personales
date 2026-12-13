import React, { useState, useEffect, useCallback } from 'react';
import {
  Lock,
  ShieldCheck,
  Eye,
  EyeOff,
  User,
  Wallet,
  Delete,
  Check
} from 'lucide-react';
import { API_BASE } from '../config';
import UserAvatar from './UserAvatar';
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
  const [isEditingUser, setIsEditingUser] = useState(() => !localStorage.getItem(LAST_USER_KEY));
  const [displayName, setDisplayName] = useState('Mauro');
  const [pinInput, setPinInput] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [useTextInput, setUseTextInput] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [shakeError, setShakeError] = useState(false);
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

  const triggerShake = () => {
    setShakeError(true);
    setTimeout(() => setShakeError(false), 450);
  };

  const submitUnlock = useCallback(async (pinToSubmit) => {
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser) {
      setIsEditingUser(true);
      setError('Ingresá tu usuario.');
      return;
    }
    if (!pinToSubmit || pinToSubmit.length < 4 || submitting) return;

    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, pin: pinToSubmit })
      });
      const data = await res.json();

      if (res.ok && data.token) {
        localStorage.setItem(STORAGE_TOKEN_KEY, data.token);
        localStorage.setItem(LAST_USER_KEY, cleanUser);
        setSuccess('Acceso concedido');
        setTimeout(() => {
          onAuthenticated(data.user || null);
        }, 220);
      } else {
        setError(data.error || 'Usuario o PIN incorrecto.');
        setPinInput('');
        triggerShake();
      }
    } catch (err) {
      setError('Error de red. Intentá nuevamente.');
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  }, [username, submitting, onAuthenticated]);

  const handleUnlockForm = (e) => {
    e.preventDefault();
    submitUnlock(pinInput);
  };

  const handleDigitPress = (digit) => {
    if (submitting) return;
    setError(null);
    setPinInput(prev => (prev.length >= 12 ? prev : `${prev}${digit}`));
  };

  const handleBackspace = () => {
    if (submitting) return;
    setError(null);
    setPinInput(prev => prev.slice(0, -1));
  };

  useEffect(() => {
    if (!pinExists || loading || isEditingUser || useTextInput || submitting) return;

    const handleKeyDown = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setError(null);
        setPinInput(prev => (prev.length >= 12 ? prev : `${prev}${e.key}`));
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setError(null);
        setPinInput(prev => prev.slice(0, -1));
      } else if (e.key === 'Enter' && pinInput.length >= 4) {
        e.preventDefault();
        submitUnlock(pinInput);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pinExists, loading, isEditingUser, useTextInput, submitting, pinInput, submitUnlock]);

  const handleSetupPin = async (e) => {
    e.preventDefault();
    setError(null);

    if (pinInput.length < 4) {
      setError('El PIN debe tener al menos 4 caracteres.');
      triggerShake();
      return;
    }
    if (pinInput !== confirmPin) {
      setError('Los PINs no coinciden.');
      triggerShake();
      return;
    }

    setSubmitting(true);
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
        setSuccess('Cuenta configurada');
        setTimeout(() => {
          onAuthenticated(data.user || null);
        }, 250);
      } else {
        setError(data.error || 'Error al configurar la cuenta.');
        triggerShake();
      }
    } catch (err) {
      setError('Error de red. Intentá nuevamente.');
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return null;

  const cleanUserLabel = username.trim() || 'mauro';
  const userInitial = cleanUserLabel.charAt(0).toUpperCase();
  const dotCount = Math.max(4, Math.min(8, pinInput.length || 4));

  return (
    <div className="auth-lock-overlay">
      <div className="auth-lock-card">
        <div className="auth-lock-emblem">
          <Wallet size={24} />
          <span className="auth-lock-emblem-badge">
            <Lock size={10} />
          </span>
        </div>

        <h2 className="auth-lock-title">
          {pinExists ? 'Mi Billetera' : 'Crear Cuenta Admin'}
        </h2>
        <p className="auth-lock-sub">
          {pinExists
            ? 'Ingresá tu PIN para desbloquear tus finanzas'
            : 'Configurá tu usuario administrador y clave inicial'}
        </p>

        {pinExists ? (
          <form onSubmit={handleUnlockForm} className="auth-lock-form">
            {!isEditingUser && username.trim() ? (
              <div className="auth-user-pill">
                <UserAvatar user={{ username: cleanUserLabel }} size={26} showRing={false} />
                <span className="auth-user-handle">@{cleanUserLabel}</span>
                <button
                  type="button"
                  className="auth-user-change-btn"
                  onClick={() => {
                    setError(null);
                    setIsEditingUser(true);
                  }}
                >
                  Cambiar
                </button>
              </div>
            ) : (
              <div className="auth-user-edit-row">
                <div style={{ position: 'relative', flex: 1 }}>
                  <User
                    size={15}
                    color="var(--text-muted)"
                    style={{ position: 'absolute', left: '0.85rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                  />
                  <input
                    type="text"
                    className="auth-lock-input"
                    style={{ paddingLeft: '2.35rem' }}
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    placeholder="Usuario (ej: mauro)"
                    autoCapitalize="none"
                    autoCorrect="off"
                    required
                  />
                </div>
                {username.trim() && (
                  <button
                    type="button"
                    className="auth-user-done-btn"
                    onClick={() => setIsEditingUser(false)}
                    title="Confirmar usuario"
                  >
                    <Check size={16} />
                  </button>
                )}
              </div>
            )}

            {!useTextInput ? (
              <>
                <div className={`auth-pin-bar ${shakeError ? 'shake' : ''}`}>
                  <div className="auth-pin-dots" aria-label={`PIN ingresado: ${pinInput.length} dígitos`}>
                    {showPin ? (
                      <span className="auth-pin-peek tabular-nums">
                        {pinInput || '••••'}
                      </span>
                    ) : (
                      Array.from({ length: dotCount }).map((_, idx) => (
                        <span
                          key={idx}
                          className={`auth-pin-dot ${idx < pinInput.length ? 'filled' : ''}`}
                        />
                      ))
                    )}
                  </div>
                  {pinInput.length > 0 && (
                    <button
                      type="button"
                      className="auth-peek-btn"
                      onClick={() => setShowPin(prev => !prev)}
                      aria-label={showPin ? 'Ocultar PIN' : 'Ver PIN'}
                    >
                      {showPin ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  )}
                </div>

                {error && <div className="auth-feedback error">{error}</div>}
                {success && <div className="auth-feedback success">{success}</div>}

                <div className="auth-numpad" role="group" aria-label="Teclado numérico de PIN">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => (
                    <button
                      key={d}
                      type="button"
                      className="auth-numpad-key tabular-nums"
                      onClick={() => handleDigitPress(d)}
                      disabled={submitting}
                    >
                      {d}
                    </button>
                  ))}

                  <button
                    type="button"
                    className="auth-numpad-key alt"
                    onClick={() => {
                      setError(null);
                      setUseTextInput(true);
                    }}
                    title="Escribir PIN con teclado"
                  >
                    ABC
                  </button>

                  <button
                    type="button"
                    className="auth-numpad-key tabular-nums"
                    onClick={() => handleDigitPress('0')}
                    disabled={submitting}
                  >
                    0
                  </button>

                  <button
                    type="button"
                    className="auth-numpad-key alt"
                    onClick={handleBackspace}
                    disabled={submitting || pinInput.length === 0}
                    aria-label="Borrar último dígito"
                  >
                    <Delete size={19} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className={`auth-text-pin-wrap ${shakeError ? 'shake' : ''}`}>
                  <input
                    type={showPin ? 'text' : 'password'}
                    className="auth-lock-input center"
                    value={pinInput}
                    onChange={e => {
                      setError(null);
                      setPinInput(e.target.value);
                    }}
                    placeholder="Ingresá tu PIN..."
                    autoFocus
                  />
                  <button
                    type="button"
                    className="auth-peek-btn inside"
                    onClick={() => setShowPin(prev => !prev)}
                    aria-label={showPin ? 'Ocultar PIN' : 'Ver PIN'}
                  >
                    {showPin ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>

                {error && <div className="auth-feedback error">{error}</div>}
                {success && <div className="auth-feedback success">{success}</div>}

                <button
                  type="button"
                  className="auth-switch-mode-btn"
                  onClick={() => {
                    setError(null);
                    setUseTextInput(false);
                  }}
                >
                  Usar teclado numérico
                </button>
              </>
            )}

            <button
              type="submit"
              className="primary auth-unlock-btn"
              disabled={submitting || pinInput.length < 4}
            >
              {submitting ? 'Verificando...' : 'Desbloquear'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSetupPin} className="auth-lock-form">
            <input
              type="text"
              className="auth-lock-input"
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              placeholder="Tu nombre (ej: Mauro)"
              required
            />
            <input
              type="text"
              className="auth-lock-input"
              value={username}
              onChange={e => setUsername(e.target.value)}
              placeholder="Usuario (ej: mauro)"
              autoCapitalize="none"
              required
            />
            <input
              type="password"
              className={`auth-lock-input center ${shakeError ? 'shake' : ''}`}
              value={pinInput}
              onChange={e => setPinInput(e.target.value)}
              placeholder="Nuevo PIN (mínimo 4 caracteres)"
              autoFocus
            />
            <input
              type="password"
              className="auth-lock-input center"
              value={confirmPin}
              onChange={e => setConfirmPin(e.target.value)}
              placeholder="Repetí el PIN"
            />

            {error && <div className="auth-feedback error">{error}</div>}
            {success && <div className="auth-feedback success">{success}</div>}

            <button
              type="submit"
              className="primary auth-unlock-btn"
              disabled={submitting}
            >
              <ShieldCheck size={16} />
              <span>{submitting ? 'Guardando...' : 'Guardar y Entrar'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default AuthLockScreen;
