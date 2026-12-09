import React, { useState } from 'react';
import { Target, X, Save } from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE } from '../../config';

const BudgetModal = ({
  onClose,
  categoriasConfig = [],
  presupuestos = [],
  setPresupuestos,
  categoryTotalsMap = {},
  totalMes = 0
}) => {
  const initialMap = () => {
    const map = {};
    presupuestos.forEach(p => {
      map[p.categoria] = String(p.monto_limite);
    });
    return map;
  };

  const [values, setValues] = useState(initialMap);
  const [saving, setSaving] = useState(false);

  const handleChange = (catId, val) => {
    setValues(prev => ({ ...prev, [catId]: val }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const allKeys = ['__GLOBAL__', ...categoriasConfig.map(c => c.id)];
      const payload = allKeys.map(catId => ({
        categoria: catId,
        monto_limite: parseFloat(values[catId]) || 0
      }));

      const res = await fetch(`${API_BASE}/api/presupuestos`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presupuestos: payload })
      });

      if (res.ok) {
        const data = await res.json();
        setPresupuestos(data.presupuestos || []);
        toast.success('Presupuestos actualizados');
        onClose();
      } else {
        toast.error('Error al guardar presupuestos');
      }
    } catch (err) {
      console.error('Error guardando presupuestos:', err);
      toast.error('Error de conexión al guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '580px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.25rem' }}>
            <Target color="#8b5cf6" size={22} /> Presupuestos del Mes
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} title="Cerrar">
            <X size={18} />
          </button>
        </div>

        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '1.25rem', lineHeight: 1.45 }}>
          Definí un tope mensual global o por categoría (dejá vacío o en 0 para quitar). Te avisamos por Telegram cuando cruces el <b>80%</b> y el <b>100%</b>.
        </p>

        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{
            padding: '0.9rem 1rem',
            borderRadius: '0.75rem',
            background: 'rgba(139, 92, 246, 0.12)',
            border: '1px solid rgba(139, 92, 246, 0.35)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem'
          }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#e9d5ff' }}>💰 Presupuesto Global del Mes</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Gastado este mes: ${totalMes.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
              </div>
            </div>
            <input
              type="number"
              min="0"
              step="100"
              placeholder="Ej: 600000"
              value={values.__GLOBAL__ || ''}
              onChange={e => handleChange('__GLOBAL__', e.target.value)}
              style={{
                width: '150px',
                padding: '0.5rem 0.75rem',
                borderRadius: '0.5rem',
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid rgba(139, 92, 246, 0.4)',
                color: '#fff',
                fontSize: '0.9rem',
                textAlign: 'right'
              }}
            />
          </div>

          <div style={{ maxHeight: '42vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.6rem', paddingRight: '0.25rem' }}>
            {categoriasConfig.map(cat => {
              const spent = categoryTotalsMap[cat.id] || 0;
              return (
                <div
                  key={cat.id}
                  style={{
                    padding: '0.7rem 0.9rem',
                    borderRadius: '0.65rem',
                    background: 'rgba(15, 23, 42, 0.55)',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '1rem'
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{cat.label}</div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                      Actual: ${spent.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    placeholder="Sin límite"
                    value={values[cat.id] || ''}
                    onChange={e => handleChange(cat.id, e.target.value)}
                    style={{
                      width: '140px',
                      padding: '0.45rem 0.65rem',
                      borderRadius: '0.5rem',
                      background: 'rgba(30, 41, 59, 0.75)',
                      border: '1px solid var(--border-color)',
                      color: '#fff',
                      fontSize: '0.85rem',
                      textAlign: 'right'
                    }}
                  />
                </div>
              );
            })}
          </div>

          <div className="modal-actions" style={{ marginTop: '0.75rem' }}>
            <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="primary" disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Save size={15} /> {saving ? 'Guardando...' : 'Guardar Presupuestos'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default BudgetModal;
