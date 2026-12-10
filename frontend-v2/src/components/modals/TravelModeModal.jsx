import React, { useState, useEffect } from 'react';
import { Plane, X, RefreshCw, Calendar } from 'lucide-react';
import BottomSheet from '../BottomSheet';
import {
  TRAVEL_DESTINATIONS,
  TRAVEL_WALLETS,
  getRateFor,
  normalizeTravelConfig
} from '../../services/currencyService';

export default function TravelModeModal({
  isOpen,
  onClose,
  travelConfig,
  travelRates,
  onSave,
  onRefreshRates,
  refreshingRates = false
}) {
  const [draft, setDraft] = useState(() => normalizeTravelConfig(travelConfig));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraft(normalizeTravelConfig(travelConfig));
    }
  }, [isOpen, travelConfig]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const sourceLabel = travelRates?.fromCache
    ? 'Caché offline'
    : travelRates?.source === 'comparapix'
      ? 'ComparaPix en vivo'
      : travelRates?.source === 'dolarapi_fallback'
        ? 'DolarApi (respaldo)'
        : 'Referencia local';

  const updatedLabel = travelRates?.updatedAt
    ? new Date(travelRates.updatedAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <BottomSheet onClose={onClose} style={{ maxWidth: '520px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <Plane size={17} color="var(--primary)" />
          <div>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 600, margin: 0, color: 'var(--text-main)' }}>
              Modo Viaje
            </h2>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Cotizaciones reales por billetera y conversión automática a ARS
            </div>
          </div>
        </div>
        <button type="button" className="icon-btn compact" onClick={onClose} title="Cerrar">
          <X size={16} />
        </button>
      </div>

      <form onSubmit={handleSubmit}>
        <div
          className="travel-toggle-card"
          onClick={() => setDraft(prev => ({ ...prev, enabled: !prev.enabled }))}
          role="switch"
          aria-checked={draft.enabled}
          tabIndex={0}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setDraft(prev => ({ ...prev, enabled: !prev.enabled }));
            }
          }}
        >
          <div>
            <div style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-main)' }}>
              Activar Modo Viaje
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.12rem' }}>
              {draft.enabled
                ? 'Activo — tus nuevos gastos se cargan en moneda de viaje'
                : 'Desactivado — los gastos se cargan normalmente en ARS'}
            </div>
          </div>
          <span className={`ios-switch ${draft.enabled ? 'on' : ''}`} aria-hidden="true">
            <span className="ios-switch-thumb" />
          </span>
        </div>

        <div className="form-group">
          <label>Destino / Moneda principal</label>
          <div className="travel-dest-grid">
            {TRAVEL_DESTINATIONS.map(dest => {
              const active = draft.currency === dest.code;
              const sampleRate = getRateFor(travelRates, dest.code, draft.wallet);
              return (
                <button
                  key={dest.code}
                  type="button"
                  className={`travel-dest-card ${active ? 'active' : ''}`}
                  onClick={() => setDraft(prev => ({ ...prev, currency: dest.code }))}
                >
                  <span style={{ fontSize: '1.15rem', lineHeight: 1 }}>{dest.flag}</span>
                  <div style={{ minWidth: 0, textAlign: 'left' }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-main)' }}>{dest.label}</div>
                    <div className="tabular-nums" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {dest.symbol} 1 ≈ ${Math.round(sampleRate).toLocaleString('es-AR')}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem', gap: '0.5rem' }}>
            <label style={{ marginBottom: 0 }}>Billetera / Medio por defecto</label>
            <button
              type="button"
              className="ghost"
              style={{ height: '24px', padding: '0 0.45rem', fontSize: '0.71rem' }}
              onClick={() => onRefreshRates && onRefreshRates(true)}
              disabled={refreshingRates}
            >
              <RefreshCw size={11} className={refreshingRates ? 'spin' : ''} />
              <span>{refreshingRates ? 'Actualizando...' : 'Actualizar'}</span>
            </button>
          </div>

          <div className="travel-wallet-grid">
            {TRAVEL_WALLETS.map(w => {
              const isSelected = draft.wallet === w.id;
              const rate = getRateFor(travelRates, draft.currency, w.id);
              return (
                <button
                  key={w.id}
                  type="button"
                  className={`travel-wallet-option ${isSelected ? 'active' : ''}`}
                  onClick={() => setDraft(prev => ({ ...prev, wallet: w.id }))}
                >
                  <span className="travel-wallet-option-name">{w.label}</span>
                  <span className="travel-wallet-option-rate tabular-nums">
                    ${rate.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="tabular-nums" style={{ fontSize: '0.71rem', color: 'var(--text-muted)', marginTop: '0.45rem' }}>
            Fuente: <b style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{sourceLabel}</b>
            {updatedLabel ? ` · Act. ${updatedLabel} hs` : ''}
          </div>
        </div>

        <div className="form-grid-2">
          <div className="form-group">
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
              <Calendar size={11} /> Inicio del viaje (opc.)
            </label>
            <input
              type="date"
              className="tabular-nums"
              value={draft.startDate}
              onChange={e => setDraft(prev => ({ ...prev, startDate: e.target.value }))}
            />
          </div>
          <div className="form-group">
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
              <Calendar size={11} /> Fin del viaje (opc.)
            </label>
            <input
              type="date"
              className="tabular-nums"
              value={draft.endDate}
              onChange={e => setDraft(prev => ({ ...prev, endDate: e.target.value }))}
            />
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
          <button type="submit" className="primary" disabled={saving}>
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </form>
    </BottomSheet>
  );
}
