import React, { useState, useEffect } from 'react';
import { Bell, X, Check, Clock, Send } from 'lucide-react';
import { API_BASE } from '../../config';

const ReminderModal = ({ isOpen, onClose }) => {
  const [hora, setHora] = useState('21:30');
  const [activo, setActivo] = useState(true);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    if (isOpen) {
      fetch(`${API_BASE}/api/recordatorio`)
        .then(r => r.json())
        .then(data => {
          if (data.hora) setHora(data.hora);
          if (data.activo !== undefined) setActivo(data.activo);
        })
        .catch(err => console.error('Error cargando config recordatorio:', err));
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`${API_BASE}/api/recordatorio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hora, activo })
      });
      if (res.ok) {
        setMessage({ type: 'success', text: 'Ajustes guardados correctamente.' });
        setTimeout(() => onClose(), 1200);
      } else {
        throw new Error('Error al guardar');
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'No se pudo guardar la configuración.' });
    } finally {
      setLoading(false);
    }
  };

  const handleTestNotification = async () => {
    setTesting(true);
    setMessage(null);
    try {
      const res = await fetch(`${API_BASE}/api/recordatorio/test`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        setMessage({ type: 'success', text: 'Notificación de prueba enviada a Telegram.' });
      } else {
        throw new Error(data.error || 'Error enviando prueba');
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'No se pudo enviar la notificación de prueba.' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '460px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Bell size={17} color="#A1A1AA" />
            <div>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 600, margin: 0 }}>Recordatorio Diario</h2>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Notificaciones por Telegram</div>
            </div>
          </div>
          <button type="button" className="icon-btn compact" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSave}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', margin: '0.75rem 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-elevated)', padding: '0.8rem 0.95rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
              <div>
                <div style={{ fontWeight: 500, fontSize: '0.86rem' }}>Estado del Recordatorio</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  {activo ? 'Activo — recibirás aviso diario' : 'Desactivado'}
                </div>
              </div>
              <input
                type="checkbox"
                checked={activo}
                onChange={e => setActivo(e.target.checked)}
                style={{ width: '18px', height: '18px', accentColor: '#5E6AD2', cursor: 'pointer' }}
              />
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <Clock size={12} /> Hora del Recordatorio (ARG)
              </label>
              <select
                value={hora}
                onChange={e => setHora(e.target.value)}
                disabled={!activo}
                style={{ opacity: activo ? 1 : 0.5 }}
              >
                <option value="20:00">20:00 hs</option>
                <option value="20:30">20:30 hs</option>
                <option value="21:00">21:00 hs</option>
                <option value="21:30">21:30 hs (Recomendado)</option>
                <option value="22:00">22:00 hs</option>
                <option value="22:30">22:30 hs</option>
                <option value="23:00">23:00 hs</option>
              </select>
            </div>

            <button
              type="button"
              className="secondary"
              onClick={handleTestNotification}
              disabled={testing}
              style={{ width: '100%' }}
            >
              <Send size={14} /> {testing ? 'Enviando prueba...' : 'Enviar notificación de prueba'}
            </button>

            {message && (
              <div style={{
                padding: '0.6rem 0.8rem',
                borderRadius: '8px',
                fontSize: '0.8rem',
                textAlign: 'center',
                backgroundColor: message.type === 'success' ? 'rgba(34, 197, 94, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                color: message.type === 'success' ? '#4ADE80' : '#F87171',
                border: message.type === 'success' ? '1px solid rgba(34, 197, 94, 0.25)' : '1px solid rgba(239, 68, 68, 0.25)'
              }}>
                {message.text}
              </div>
            )}
          </div>

          <div className="modal-actions">
            <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="primary" disabled={loading}>
              <Check size={14} /> Guardar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ReminderModal;
