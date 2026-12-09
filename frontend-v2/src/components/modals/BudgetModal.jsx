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
      <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '540px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.05rem', fontWeight: 600 }}>
            <Target size={17} color="#A1A1AA" /> Presupuestos del Mes
          </h2>
          <button type="button" className="icon-btn compact" onClick={onClose} title="Cerrar">
            <X size={16} />
          </button>
        </div>

        <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '1rem', lineHeight: 1.45 }}>
          Definí un tope mensual global o por categoría (dejá vacío o en 0 para quitar). Te avisamos por Telegram al cruzar el <b>80%</b> y <b>100%</b>.
        </p>

        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <div style={{
            padding: '0.8rem 0.9rem',
            borderRadius: '8px',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-color)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem'
          }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: '0.86rem', color: 'var(--text-main)' }}>Presupuesto Global del Mes</div>
              <div className="tabular-nums" style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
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
              className="tabular-nums"
              style={{
                width: '140px',
                height: '34px',
                padding: '0 0.65rem',
                borderRadius: '6px',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-main)',
                fontSize: '0.85rem',
                textAlign: 'right',
                outline: 'none'
              }}
            />
          </div>

          <div style={{ maxHeight: '40vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', borderTop: '1px solid var(--border-subtle)' }}>
            {categoriasConfig.map(cat => {
              const spent = categoryTotalsMap[cat.id] || 0;
              return (
                <div
                  key={cat.id}
                  style={{
                    padding: '0.6rem 0.25rem',
                    borderBottom: '1px solid var(--border-subtle)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '1rem'
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 500, fontSize: '0.84rem', color: 'var(--text-main)' }}>{cat.label}</div>
                    <div className="tabular-nums" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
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
                    className="tabular-nums"
                    style={{
                      width: '135px',
                      height: '32px',
                      padding: '0 0.6rem',
                      borderRadius: '6px',
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-main)',
                      fontSize: '0.82rem',
                      textAlign: 'right',
                      outline: 'none'
                    }}
                  />
                </div>
              );
            })}
          </div>

          <div className="modal-actions">
            <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="primary" disabled={saving}>
              <Save size={14} /> {saving ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default BudgetModal;
