import React, { useState } from 'react';
import { Pencil, Trash2, X } from 'lucide-react';
import CardSelector from '../CardSelector';
import BottomSheet from '../BottomSheet';
import { getCurrencyMeta, formatTravelSubtitle } from '../../services/currencyService';

const parseDecimalInput = (raw) => {
  const cleaned = String(raw || '').replace(/[^\d.,]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : 0;
};

const formatArDateYmd = (dateValue) => {
  const d = dateValue ? new Date(dateValue) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(safe);
};

const EditModal = ({
  editingGasto,
  setEditingGasto,
  handleSaveEdit,
  handleDelete,
  categoriasConfig,
  tarjetas = [],
  fetchTarjetas
}) => {
  const [selectedCat, setSelectedCat] = useState(editingGasto.categoria || 'Otros');
  const [selectedSubCat, setSelectedSubCat] = useState(editingGasto.subcategoria || 'Otros');
  const [montoInput, setMontoInput] = useState(String(editingGasto.monto ?? '').replace('.', ','));
  const [metodoPago, setMetodoPago] = useState(editingGasto.metodo_pago || 'Debito_Efectivo');
  const defaultCard = tarjetas.find(t => t.es_default) || tarjetas[0] || null;
  const [selectedTarjetaId, setSelectedTarjetaId] = useState(
    editingGasto.tarjeta_id ? String(editingGasto.tarjeta_id) : (defaultCard ? String(defaultCard.id) : '')
  );

  const handleCategoryChange = (nextCat) => {
    setSelectedCat(nextCat);
    const catObj = categoriasConfig.find(c => c.id === nextCat);
    const subs = Array.isArray(catObj?.subcategorias) ? catObj.subcategorias : [];
    setSelectedSubCat(subs.length > 0 ? subs[0].id : 'Otros');
  };

  const onDeleteClick = async () => {
    const deleted = await handleDelete(editingGasto.id);
    if (deleted) {
      setEditingGasto(null);
    }
  };

  return (
    <BottomSheet onClose={() => setEditingGasto(null)}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Pencil size={15} color="#A1A1AA" /> Editar Gasto
          </h2>
          <button type="button" className="icon-btn compact" onClick={() => setEditingGasto(null)}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSaveEdit}>
          {editingGasto.moneda_origen && editingGasto.moneda_origen !== 'ARS' && (
            <div className="due-info-box" style={{ marginBottom: '0.9rem' }}>
              <span style={{ fontSize: '1.05rem', lineHeight: 1 }}>{getCurrencyMeta(editingGasto.moneda_origen).flag}</span>
              <div>
                <div className="due-info-title tabular-nums">
                  Pago en viaje: {formatTravelSubtitle(editingGasto) || editingGasto.moneda_origen}
                </div>
                {editingGasto.cotizacion_aplicada && (
                  <div className="due-info-sub tabular-nums">
                    Cotización aplicada: ${parseFloat(editingGasto.cotizacion_aplicada).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ARS
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="form-grid-2">
            <div className="form-group">
              <label>Descripción</label>
              <input type="text" name="descripcion" defaultValue={editingGasto.descripcion} required />
            </div>
            <div className="form-group">
              <label>Monto</label>
              <input type="hidden" name="monto" value={parseDecimalInput(montoInput)} />
              <input
                type="text"
                inputMode="decimal"
                value={montoInput}
                onChange={e => setMontoInput(e.target.value.replace(/[^\d.,]/g, ''))}
                required
                className="tabular-nums"
                placeholder="0"
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="form-group">
              <label>Categoría</label>
              <select name="categoria" required value={selectedCat} onChange={e => handleCategoryChange(e.target.value)}>
                {categoriasConfig.map(cat => (
                  <option key={cat.id} value={cat.id}>{cat.label}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Subcategoría</label>
              <select name="subcategoria" required value={selectedSubCat} onChange={e => setSelectedSubCat(e.target.value)}>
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
                defaultValue={formatArDateYmd(editingGasto.fecha)}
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
    </BottomSheet>
  );
};

export default EditModal;
