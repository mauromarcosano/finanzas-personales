import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE } from '../../config';

const CreateModal = ({ currentTab, setIsCreating, handleSaveCreate, categoriasConfig }) => {
  const [isSuscripcion, setIsSuscripcion] = useState(false);
  const [montoValue, setMontoValue] = useState(0);
  const [cuotasValue, setCuotasValue] = useState(1);
  const [montoTipo, setMontoTipo] = useState('por_cuota');
  const [selectedCat, setSelectedCat] = useState(categoriasConfig?.[0]?.id || 'Otros');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSuscripcion && currentTab === 'tarjetas') {
      const formData = new FormData(e.target);
      const data = {
        descripcion: formData.get('descripcion'),
        monto: parseFloat(formData.get('monto')),
        categoria: formData.get('categoria'),
        subcategoria: formData.get('subcategoria')
      };

      try {
        const res = await fetch(`${API_BASE}/api/suscripciones`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        });
        if (res.ok) {
          handleSaveCreate(e, true);
        } else {
          toast.error('Error al guardar la suscripción');
        }
      } catch (err) {
        console.error(err);
        toast.error('Error de conexión al guardar suscripción');
      }
      return;
    }

    handleSaveCreate(e, isSuscripcion);
  };

  return (
    <div className="modal-overlay" onClick={() => setIsCreating(false)}>
      <div className="modal-content" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Plus size={16} color="#A1A1AA" /> Nuevo Registro {currentTab === 'tarjetas' && '(Tarjeta)'}
          </h2>
          <button type="button" className="icon-btn compact" onClick={() => setIsCreating(false)}>
            <X size={16} />
          </button>
        </div>

        {currentTab === 'tarjetas' && (
          <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1.25rem', padding: '0.45rem 0.65rem', background: 'var(--bg-elevated)', border: '1px solid var(--border-color)', borderRadius: '8px', fontSize: '0.82rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', flex: 1 }}>
              <input type="radio" name="tipo_gasto" checked={!isSuscripcion} onChange={() => setIsSuscripcion(false)} style={{ accentColor: '#5E6AD2' }} />
              Compra Única / Cuotas
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', flex: 1 }}>
              <input type="radio" name="tipo_gasto" checked={isSuscripcion} onChange={() => setIsSuscripcion(true)} style={{ accentColor: '#5E6AD2' }} />
              Suscripción Fija (Mensual)
            </label>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-grid-2">
            <div className="form-group">
              <label>Descripción</label>
              <input type="text" name="descripcion" required placeholder={isSuscripcion ? 'Ej: Spotify, Netflix, Seguro' : 'Ej: Supermercado'} />
            </div>
            <div className="form-group">
              <label>Monto ($)</label>
              <input
                type="number"
                step="0.01"
                name="monto"
                required
                className="tabular-nums"
                placeholder={isSuscripcion ? 'Ej: 5000 (mensual)' : 'Ej: 47000'}
                onChange={e => setMontoValue(parseFloat(e.target.value) || 0)}
              />
            </div>
          </div>

          {currentTab === 'tarjetas' && !isSuscripcion && (
            <>
              <div className="form-grid-3">
                <div className="form-group">
                  <label>Método de Pago</label>
                  <select name="metodo_pago" defaultValue="Tarjeta_Credito" id="create_metodo_pago">
                    <option value="Tarjeta_Credito">Tarjeta de Crédito</option>
                    <option value="Debito_Efectivo">Débito / Efectivo</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Total de Cuotas</label>
                  <input
                    type="number"
                    name="cuotas"
                    defaultValue="1"
                    min="1"
                    max="24"
                    className="tabular-nums"
                    onChange={e => setCuotasValue(parseInt(e.target.value, 10) || 1)}
                  />
                </div>

                <div className="form-group">
                  <label>Cuota actual</label>
                  <input type="number" name="cuota_actual" defaultValue="1" min="1" max="24" className="tabular-nums" />
                </div>
              </div>

              {cuotasValue > 1 && (
                <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)', padding: '0.8rem', borderRadius: '8px', marginBottom: '1rem' }}>
                  <div className="tabular-nums" style={{ fontSize: '0.78rem', fontWeight: 500, marginBottom: '0.45rem', color: 'var(--text-main)' }}>
                    El monto (${montoValue.toLocaleString('es-AR')}) corresponde a:
                  </div>
                  <div style={{ display: 'flex', gap: '1.25rem', fontSize: '0.8rem', flexWrap: 'wrap', color: 'var(--text-secondary)' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                      <input type="radio" name="monto_tipo" value="por_cuota" checked={montoTipo === 'por_cuota'} onChange={() => setMontoTipo('por_cuota')} style={{ accentColor: '#5E6AD2' }} />
                      Precio de cada cuota
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                      <input type="radio" name="monto_tipo" value="total" checked={montoTipo === 'total'} onChange={() => setMontoTipo('total')} style={{ accentColor: '#5E6AD2' }} />
                      Precio total de la compra
                    </label>
                  </div>
                  <div className="tabular-nums" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
                    {montoTipo === 'por_cuota' ? (
                      <span>{cuotasValue} cuotas de ${montoValue.toLocaleString('es-AR')} = <b style={{ color: 'var(--text-main)' }}>${(montoValue * cuotasValue).toLocaleString('es-AR')}</b></span>
                    ) : (
                      <span>Total ${montoValue.toLocaleString('es-AR')} = <b style={{ color: 'var(--text-main)' }}>{cuotasValue} cuotas de ${(montoValue / (cuotasValue || 1)).toLocaleString('es-AR', { maximumFractionDigits: 2 })}</b></span>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          <div className="form-grid-3">
            <div className="form-group">
              <label>Fecha</label>
              <input type="date" name="fecha" defaultValue={new Date().toLocaleDateString('en-CA')} required className="tabular-nums" />
            </div>
            <div className="form-group">
              <label>Categoría</label>
              <select name="categoria" required value={selectedCat} onChange={e => setSelectedCat(e.target.value)}>
                {categoriasConfig.map(cat => (
                  <option key={cat.id} value={cat.id}>{cat.label}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Subcategoría</label>
              <select name="subcategoria" required defaultValue="Otros">
                {(() => {
                  const catData = categoriasConfig.find(c => c.id === selectedCat);
                  if (!catData || !catData.subcategorias.length) {
                    return <option value="Otros">Otros</option>;
                  }
                  return (
                    <optgroup label={catData.label}>
                      {catData.subcategorias.map(sub => (
                        <option key={sub.id} value={sub.id}>{sub.label}</option>
                      ))}
                    </optgroup>
                  );
                })()}
              </select>
            </div>
          </div>

          <div className="modal-actions">
            <button type="button" className="secondary" onClick={() => setIsCreating(false)}>Cancelar</button>
            <button type="submit" className="primary">Guardar</button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateModal;
