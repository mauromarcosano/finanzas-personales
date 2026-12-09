import React, { useState } from 'react';
import { Plus, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import BankBadge, { BANKS_CATALOG } from './BankBadge';
import { API_BASE } from '../config';

const CardSelector = ({
  tarjetas = [],
  selectedTarjetaId,
  onSelectTarjeta,
  onCardCreated,
  label = 'Tarjeta'
}) => {
  const [isAddingCard, setIsAddingCard] = useState(false);
  const [savingCard, setSavingCard] = useState(false);
  const [newNombre, setNewNombre] = useState('');
  const [newBanco, setNewBanco] = useState('macro');
  const [newCierre, setNewCierre] = useState('');
  const [newVencimiento, setNewVencimiento] = useState('');

  const handleQuickCreate = async () => {
    const cleanName = newNombre.trim();
    if (!cleanName) {
      toast.error('Escribí un nombre para la tarjeta');
      return;
    }

    const bankMeta = BANKS_CATALOG.find(b => b.id === newBanco) || BANKS_CATALOG[BANKS_CATALOG.length - 1];
    setSavingCard(true);
    try {
      const res = await fetch(`${API_BASE}/api/tarjetas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: cleanName,
          banco: bankMeta.id,
          color: bankMeta.color,
          fecha_cierre: newCierre || null,
          fecha_vencimiento: newVencimiento || null
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null);
        toast.error(err?.error || 'Error al crear la tarjeta');
        return;
      }

      const created = await res.json();
      if (onCardCreated) {
        await onCardCreated(created);
      }
      if (onSelectTarjeta) {
        onSelectTarjeta(String(created.id), created);
      }
      setIsAddingCard(false);
      setNewNombre('');
      setNewCierre('');
      setNewVencimiento('');
      toast.success(`Tarjeta "${created.nombre}" agregada`);
    } catch (err) {
      console.error('Error creando tarjeta rápida:', err);
      toast.error('Error de conexión al crear la tarjeta');
    } finally {
      setSavingCard(false);
    }
  };

  return (
    <div className="form-group" style={{ marginBottom: '0.9rem' }}>
      <label>{label}</label>
      <input type="hidden" name="tarjeta_id" value={selectedTarjetaId || ''} />

      <div className="card-selector-pills">
        {tarjetas.map((t) => {
          const isSelected = String(t.id) === String(selectedTarjetaId);
          return (
            <button
              key={t.id}
              type="button"
              className={`card-pill ${isSelected ? 'active' : ''}`}
              onClick={() => onSelectTarjeta && onSelectTarjeta(String(t.id), t)}
            >
              <BankBadge banco={t.banco} nombre={t.nombre} size={15} />
              <span>{t.nombre}</span>
            </button>
          );
        })}

        <button
          type="button"
          className={`card-pill add-pill ${isAddingCard ? 'active' : ''}`}
          onClick={() => setIsAddingCard(v => !v)}
          title="Agregar una tarjeta nueva"
        >
          <Plus size={13} />
          <span>Nueva</span>
        </button>
      </div>

      {isAddingCard && (
        <div
          style={{
            marginTop: '0.6rem',
            padding: '0.85rem',
            borderRadius: '8px',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-color)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-main)' }}>
              Agregar nueva tarjeta
            </span>
            <button type="button" className="icon-btn compact" onClick={() => setIsAddingCard(false)}>
              <X size={13} />
            </button>
          </div>

          <div className="form-grid-2" style={{ gap: '0.65rem' }}>
            <div className="form-group" style={{ marginBottom: '0.55rem' }}>
              <label>Nombre</label>
              <input
                type="text"
                value={newNombre}
                onChange={e => setNewNombre(e.target.value)}
                placeholder="Ej: Visa Galicia, Naranja X"
              />
            </div>
            <div className="form-group" style={{ marginBottom: '0.55rem' }}>
              <label>Banco / Emisor</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <BankBadge banco={newBanco} size={22} />
                <select value={newBanco} onChange={e => setNewBanco(e.target.value)}>
                  {BANKS_CATALOG.map(b => (
                    <option key={b.id} value={b.id}>{b.label}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="form-grid-2" style={{ gap: '0.65rem' }}>
            <div className="form-group" style={{ marginBottom: '0.55rem' }}>
              <label>Cierre (opcional)</label>
              <input type="date" className="tabular-nums" value={newCierre} onChange={e => setNewCierre(e.target.value)} />
            </div>
            <div className="form-group" style={{ marginBottom: '0.55rem' }}>
              <label>Vencimiento (opcional)</label>
              <input type="date" className="tabular-nums" value={newVencimiento} onChange={e => setNewVencimiento(e.target.value)} />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem', marginTop: '0.35rem' }}>
            <button type="button" className="secondary" style={{ height: '30px', fontSize: '0.75rem' }} onClick={() => setIsAddingCard(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="primary"
              style={{ height: '30px', fontSize: '0.75rem' }}
              onClick={handleQuickCreate}
              disabled={savingCard}
            >
              <Check size={13} />
              {savingCard ? 'Guardando...' : 'Crear tarjeta'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default CardSelector;
