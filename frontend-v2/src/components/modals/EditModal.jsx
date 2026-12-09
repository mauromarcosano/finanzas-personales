import React, { useState } from 'react';
import { Pencil, Trash2, X } from 'lucide-react';
import CardSelector from '../CardSelector';

const EditModal = ({
  editingGasto,
  setEditingGasto,
  handleSaveEdit,
  handleDelete,
  categoriasConfig,
  tarjetas = [],
  fetchTarjetas
}) => {
  const [selectedCat, setSelectedCat] = useState(editingGasto.categoria || (categoriasConfig?.[0]?.id) || 'Otros');
  const [metodoPago, setMetodoPago] = useState(editingGasto.metodo_pago || 'Debito_Efectivo');
  const defaultCard = tarjetas.find(t => t.es_default) || tarjetas[0] || null;
  const [selectedTarjetaId, setSelectedTarjetaId] = useState(
    editingGasto.tarjeta_id ? String(editingGasto.tarjeta_id) : (defaultCard ? String(defaultCard.id) : '')
  );

  const onDeleteClick = async () => {
    const deleted = await handleDelete(editingGasto.id);
    if (deleted) {
      setEditingGasto(null);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => setEditingGasto(null)}>
      <div className="modal-content" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Pencil size={15} color="#A1A1AA" /> Editar Gasto
          </h2>
          <button type="button" className="icon-btn compact" onClick={() => setEditingGasto(null)}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSaveEdit}>
          <div className="form-grid-2">
            <div className="form-group">
              <label>Descripción</label>
              <input type="text" name="descripcion" defaultValue={editingGasto.descripcion} required />
            </div>
            <div className="form-group">
              <label>Monto</label>
              <input type="number" name="monto" defaultValue={editingGasto.monto} required min="0" step="0.01" className="tabular-nums" />
            </div>
          </div>

          <div className="form-grid-2">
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
              <select name="subcategoria" required defaultValue={editingGasto.subcategoria || 'Otros'}>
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

          <div className="form-grid-2">
            <div className="form-group">
              <label>Método de Pago</label>
              <select name="metodo_pago" required value={metodoPago} onChange={e => setMetodoPago(e.target.value)}>
                <option value="Debito_Efectivo">Débito / Efectivo</option>
                <option value="Tarjeta_Credito">Tarjeta de Crédito</option>
              </select>
            </div>
            <div className="form-group">
              <label>Fecha</label>
              <input
                type="date"
                name="fecha"
                required
                className="tabular-nums"
                defaultValue={editingGasto.fecha ? new Date(editingGasto.fecha).toLocaleDateString('en-CA') : new Date().toLocaleDateString('en-CA')}
              />
            </div>
          </div>

          {metodoPago === 'Tarjeta_Credito' && tarjetas.length > 0 && (
            <CardSelector
              tarjetas={tarjetas}
              selectedTarjetaId={selectedTarjetaId}
              onSelectTarjeta={(id) => setSelectedTarjetaId(id)}
              onCardCreated={fetchTarjetas}
              label="Tarjeta usada"
            />
          )}

          <div className="modal-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <button type="button" className="danger-ghost" onClick={onDeleteClick}>
              <Trash2 size={14} /> Borrar
            </button>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="secondary" onClick={() => setEditingGasto(null)}>Cancelar</button>
              <button type="submit" className="primary">Guardar</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditModal;
