import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  AlertTriangle,
  CalendarClock,
  Pencil,
  Check,
  RotateCcw,
  RefreshCw,
  Send
} from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE } from '../../config';
import CardSelector from '../CardSelector';
import BottomSheet from '../BottomSheet';
import {
  TRAVEL_WALLETS,
  getCurrencyMeta,
  getRateFor
} from '../../services/currencyService';
import { getShortCategoryLabel } from '../../utils/expenseVisuals';

const addMonthsYmd = (ymd, monthOffset) => {
  const match = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return '';
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  const total = (year * 12) + (month - 1) + monthOffset;
  const targetYear = Math.floor(total / 12);
  const targetMonthIdx = ((total % 12) + 12) % 12;
  const maxDay = new Date(targetYear, targetMonthIdx + 1, 0).getDate();
  return `${targetYear}-${String(targetMonthIdx + 1).padStart(2, '0')}-${String(Math.min(day, maxDay)).padStart(2, '0')}`;
};

const formatYmd = (ymd) => {
  const match = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
};

/**
 * Calcula el vencimiento de la cuota actual a partir del cierre/vencimiento configurado en la tarjeta.
 */
const computeCurrentDue = (card, fechaCompra, cuotaActual) => {
  if (!card?.fecha_vencimiento) return '';
  const todayYmd = new Date().toLocaleDateString('en-CA');
  const reference = cuotaActual > 1 ? todayYmd : (fechaCompra || todayYmd);
  let due = String(card.fecha_vencimiento).slice(0, 10);
  let cierre = card.fecha_cierre ? String(card.fecha_cierre).slice(0, 10) : '';

  for (let i = 0; i < 36; i++) {
    const pastCycle = cierre ? reference > cierre : reference > due;
    if (!pastCycle) break;
    due = addMonthsYmd(due, 1);
    if (cierre) cierre = addMonthsYmd(cierre, 1);
  }
  return due;
};

const CreateModal = ({
  currentTab,
  setIsCreating,
  handleSaveCreate,
  categoriasConfig = [],
  tarjetas = [],
  fetchTarjetas,
  travelConfig,
  travelRates,
  onRefreshTravelRates,
  currentUser,
  onOpenConexiones
}) => {
  const [isSuscripcion, setIsSuscripcion] = useState(false);
  const [metodoPago, setMetodoPago] = useState(() => {
    if (currentTab === 'tarjetas') return 'Tarjeta_Credito';
    if (travelConfig?.enabled && travelConfig?.wallet === 'Tarjeta') return 'Tarjeta_Credito';
    return 'Debito_Efectivo';
  });
  const [montoValue, setMontoValue] = useState(0);
  const [cuotasValue, setCuotasValue] = useState(1);
  const [montoTipo, setMontoTipo] = useState('por_cuota');
  const [selectedCat, setSelectedCat] = useState('');
  const [fechaCompra, setFechaCompra] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [cuotaActualValue, setCuotaActualValue] = useState(1);
  const [selectedCurrency, setSelectedCurrency] = useState(() =>
    travelConfig?.enabled ? (travelConfig.currency || 'BRL') : 'ARS'
  );
  const [selectedWallet, setSelectedWallet] = useState(() => travelConfig?.wallet || 'ARQ');
  const [manualRate, setManualRate] = useState(null);
  const [rateDraft, setRateDraft] = useState('');
  const [isEditingRate, setIsEditingRate] = useState(false);
  const [hideTelegramTip, setHideTelegramTip] = useState(() => {
    try {
      return localStorage.getItem('hide_telegram_tip_v1') === '1';
    } catch (_) {
      return false;
    }
  });

  const curMeta = getCurrencyMeta(selectedCurrency);
  const liveRate = useMemo(
    () => getRateFor(travelRates, selectedCurrency, selectedWallet),
    [travelRates, selectedCurrency, selectedWallet]
  );
  const appliedRate = selectedCurrency === 'ARS'
    ? 1
    : (manualRate !== null && Number.isFinite(manualRate) && manualRate > 0 ? manualRate : liveRate);
  const convertedArs = useMemo(() => {
    if (!Number.isFinite(montoValue) || montoValue <= 0) return 0;
    if (selectedCurrency === 'ARS') return montoValue;
    return Number((montoValue * (appliedRate || 0)).toFixed(2));
  }, [montoValue, selectedCurrency, appliedRate]);

  const activeTravelCur = travelConfig?.currency || 'BRL';
  const quickCurrencyCodes = useMemo(() => {
    const second = activeTravelCur === 'BRL' ? 'USD' : 'BRL';
    return Array.from(new Set(['ARS', activeTravelCur, second]));
  }, [activeTravelCur]);

  const handleSelectCurrency = (code) => {
    setSelectedCurrency(code);
    setManualRate(null);
    setIsEditingRate(false);
  };

  const handleSelectTravelWallet = (w) => {
    setSelectedWallet(w.id);
    setManualRate(null);
    setIsEditingRate(false);
    if (!isSuscripcion) {
      setMetodoPago(w.isCard ? 'Tarjeta_Credito' : 'Debito_Efectivo');
    }
  };

  const handleDismissTip = () => {
    setHideTelegramTip(true);
    try {
      localStorage.setItem('hide_telegram_tip_v1', '1');
    } catch (_) {}
  };

  const defaultCard = tarjetas.find(t => t.es_default) || tarjetas[0] || null;
  const [selectedTarjetaId, setSelectedTarjetaId] = useState(defaultCard ? String(defaultCard.id) : '');

  useEffect(() => {
    if (!selectedTarjetaId && tarjetas.length > 0) {
      const def = tarjetas.find(t => t.es_default) || tarjetas[0];
      setSelectedTarjetaId(String(def.id));
    }
  }, [tarjetas, selectedTarjetaId]);

  const handleSelectCard = (cardId) => {
    setSelectedTarjetaId(cardId);
  };

  const selectedCard = tarjetas.find(t => String(t.id) === String(selectedTarjetaId)) || null;
  const computedDue = useMemo(
    () => computeCurrentDue(selectedCard, fechaCompra, cuotaActualValue),
    [selectedCard, fechaCompra, cuotaActualValue]
  );
  const selectedCatData = categoriasConfig.find(c => c.id === selectedCat) || null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedCat) {
      toast.error('Elegí una categoría tocando alguna píldora');
      return;
    }

    if (isSuscripcion && currentTab === 'tarjetas') {
      const formData = new FormData(e.target);
      const data = {
        descripcion: formData.get('descripcion'),
        monto: parseFloat(formData.get('monto')),
        categoria: formData.get('categoria'),
        subcategoria: formData.get('subcategoria'),
        tarjeta_id: selectedTarjetaId ? parseInt(selectedTarjetaId, 10) : undefined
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

  const showCardFields = metodoPago === 'Tarjeta_Credito' && !isSuscripcion;

  return (
    <BottomSheet onClose={() => setIsCreating(false)}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem' }}>
        <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, letterSpacing: '-0.025em', color: 'var(--text-main)' }}>
          Registrar {currentTab === 'tarjetas' && <span style={{ fontSize: '0.88rem', color: 'var(--text-muted)', fontWeight: 500 }}>(Tarjeta)</span>}
        </h2>
        <button type="button" className="icon-btn compact" onClick={() => setIsCreating(false)}>
          <X size={16} />
        </button>
      </div>

      {currentTab === 'tarjetas' && (
        <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '0.9rem', padding: '0.45rem 0.65rem', background: 'var(--bg-elevated)', border: '1px solid var(--border-color)', borderRadius: '10px', fontSize: '0.82rem' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', flex: 1 }}>
            <input type="radio" name="tipo_gasto" checked={!isSuscripcion} onChange={() => setIsSuscripcion(false)} style={{ accentColor: 'var(--primary)' }} />
            Compra Única / Cuotas
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', flex: 1 }}>
            <input type="radio" name="tipo_gasto" checked={isSuscripcion} onChange={() => setIsSuscripcion(true)} style={{ accentColor: 'var(--primary)' }} />
            Suscripción Fija
          </label>
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <input type="hidden" name="monto" value={selectedCurrency === 'ARS' ? montoValue : convertedArs} />
        <input type="hidden" name="moneda_origen" value={selectedCurrency} />
        <input type="hidden" name="monto_origen" value={selectedCurrency !== 'ARS' ? montoValue : ''} />
        <input type="hidden" name="cotizacion_aplicada" value={selectedCurrency !== 'ARS' ? appliedRate : ''} />
        <input type="hidden" name="billetera_viaje" value={selectedCurrency !== 'ARS' ? selectedWallet : ''} />
        <input type="hidden" name="categoria" value={selectedCat} />
        <input type="hidden" name="metodo_pago" value={metodoPago} />

        {/* Card Hero: Añadir gasto rápido */}
        <div className="quick-entry-card">
          <div className="quick-entry-head">
            <span className="quick-entry-label">
              {isSuscripcion ? 'Suscripción mensual' : 'Añadir gasto rápido'}
            </span>
            <div className="currency-quick-toggle" role="group" aria-label="Moneda del gasto">
              {quickCurrencyCodes.map(code => {
                const meta = getCurrencyMeta(code);
                return (
                  <button
                    key={code}
                    type="button"
                    className={`currency-quick-btn ${selectedCurrency === code ? 'active' : ''}`}
                    onClick={() => handleSelectCurrency(code)}
                  >
                    {code !== 'ARS' && <span>{meta.flag}</span>}
                    <span>{code}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="quick-amount-row">
            <span className="quick-amount-symbol tabular-nums">{curMeta.symbol}</span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              name="monto_display"
              required
              className="quick-amount-input tabular-nums"
              placeholder="0"
              onChange={e => setMontoValue(parseFloat(e.target.value) || 0)}
              autoFocus
            />
          </div>

          {selectedCurrency !== 'ARS' && (
            <div className="travel-form-section" style={{ marginTop: '0.55rem', marginBottom: '0.65rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Medio / Billetera
                </span>
                {onRefreshTravelRates && (
                  <button
                    type="button"
                    className="ghost"
                    style={{ height: '22px', padding: '0 0.4rem', fontSize: '0.69rem' }}
                    onClick={() => onRefreshTravelRates(true)}
                  >
                    <RefreshCw size={10} /> Actualizar
                  </button>
                )}
              </div>

              <div className="travel-wallet-pills">
                {TRAVEL_WALLETS.map(w => {
                  const isActive = selectedWallet === w.id;
                  const wRate = getRateFor(travelRates, selectedCurrency, w.id);
                  return (
                    <button
                      key={w.id}
                      type="button"
                      className={`travel-wallet-pill ${isActive ? 'active' : ''}`}
                      onClick={() => handleSelectTravelWallet(w)}
                    >
                      <span>{w.shortLabel}</span>
                      <span className="travel-wallet-pill-rate tabular-nums">${Math.round(wRate)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="travel-conversion-preview">
                <div className="travel-conversion-main tabular-nums">
                  <span className="travel-conversion-ars">
                    ≈ $ {convertedArs.toLocaleString('es-AR', { maximumFractionDigits: 0 })} ARS
                  </span>
                  <span className="travel-conversion-rate">
                    Cotización {selectedWallet}: ${appliedRate.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                {isEditingRate ? (
                  <div className="travel-rate-edit-row">
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      className="tabular-nums"
                      value={rateDraft}
                      onChange={e => setRateDraft(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const parsed = parseFloat(rateDraft);
                          if (Number.isFinite(parsed) && parsed > 0) {
                            setManualRate(Number(parsed.toFixed(2)));
                          }
                          setIsEditingRate(false);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setIsEditingRate(false);
                        }
                      }}
                      placeholder="Cotización ARS"
                      autoFocus
                    />
                    <button
                      type="button"
                      className="cat-tool-btn success"
                      title="Aplicar cotización"
                      onClick={() => {
                        const parsed = parseFloat(rateDraft);
                        if (Number.isFinite(parsed) && parsed > 0) {
                          setManualRate(Number(parsed.toFixed(2)));
                        }
                        setIsEditingRate(false);
                      }}
                    >
                      <Check size={14} />
                    </button>
                    <button
                      type="button"
                      className="cat-tool-btn"
                      title="Cancelar"
                      onClick={() => setIsEditingRate(false)}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0 }}>
                    {manualRate !== null && (
                      <button
                        type="button"
                        className="cat-tool-btn"
                        title="Volver a cotización automática"
                        onClick={() => setManualRate(null)}
                      >
                        <RotateCcw size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="cat-tool-btn"
                      title="Editar cotización manualmente"
                      onClick={() => {
                        setRateDraft(String(appliedRate));
                        setIsEditingRate(true);
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Horizontal Quick Category Pills */}
          <div className="quick-cat-pills" role="listbox" aria-label="Elegir categoría">
            {categoriasConfig.map(cat => {
              const isSelected = selectedCat === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`quick-cat-pill ${isSelected ? 'active' : ''}`}
                  onClick={() => setSelectedCat(isSelected ? '' : cat.id)}
                >
                  {getShortCategoryLabel(cat)}
                </button>
              );
            })}
          </div>
          {!selectedCat && (
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
              Tocá una categoría para clasificar el gasto
            </div>
          )}
        </div>

        {/* Dismissible Telegram Bot Card */}
        {!hideTelegramTip && !isSuscripcion && currentTab !== 'tarjetas' && (
          <div className="telegram-tip-card">
            <div className="telegram-tip-top">
              <div className="telegram-tip-eyebrow">
                <Send size={13} color="var(--primary)" />
                <span>Vía Telegram Bot</span>
              </div>
              <button
                type="button"
                className="telegram-tip-close"
                onClick={handleDismissTip}
                title="Ocultar aviso"
                aria-label="Ocultar aviso de Telegram"
              >
                <X size={14} />
              </button>
            </div>

            <div className="telegram-tip-title">Anotá al instante desde Telegram</div>
            <p className="telegram-tip-body">
              Enviale un texto, audio o comprobante PDF a <b>@GastosMBot</b> sin abrir la app. Ej: <i>"Súper $2.500"</i> o <i>"Taxi $800"</i>.
            </p>

            {currentUser?.telegram_linked ? (
              <span className="telegram-tip-status linked">Bot conectado ✓</span>
            ) : (
              <button
                type="button"
                className="telegram-tip-status unlinked"
                onClick={() => {
                  setIsCreating(false);
                  if (onOpenConexiones) onOpenConexiones();
                }}
              >
                Conectar bot →
              </button>
            )}
          </div>
        )}

        {/* Descripción */}
        <div className="form-group">
          <label>Descripción</label>
          <input
            type="text"
            name="descripcion"
            required
            placeholder={isSuscripcion ? 'Ej: Spotify, Netflix, Seguro' : (selectedCurrency !== 'ARS' ? 'Ej: Cena, Supermercado, Praia' : 'Ej: Supermercado, Mercado Libre')}
          />
        </div>

        {/* Subcategoría + Fecha */}
        <div className="form-grid-2">
          <div className="form-group">
            <label>Subcategoría</label>
            {!selectedCatData ? (
              <select disabled className="select-placeholder" value="">
                <option value="">Elegí categoría arriba</option>
              </select>
            ) : !selectedCatData.subcategorias?.length ? (
              <select name="subcategoria" key={`${selectedCat}-otros`} defaultValue="Otros">
                <option value="Otros">Otros</option>
              </select>
            ) : (
              <select name="subcategoria" key={selectedCat} required defaultValue="">
                <option value="" disabled>Elegí subcategoría</option>
                {selectedCatData.subcategorias.map(sub => (
                  <option key={sub.id} value={sub.id}>{sub.label}</option>
                ))}
              </select>
            )}
          </div>

          <div className="form-group">
            <label>{showCardFields ? 'Fecha de compra' : 'Fecha'}</label>
            <input
              type="date"
              name="fecha"
              value={fechaCompra}
              onChange={e => setFechaCompra(e.target.value)}
              required
              className="tabular-nums"
            />
          </div>
        </div>

        {/* Método de pago */}
        {!isSuscripcion && (
          <div className="form-group" style={{ marginBottom: '0.9rem' }}>
            <label>Método de pago</label>
            <div className="quick-pay-segmented" role="group" aria-label="Método de pago">
              <button
                type="button"
                className={`quick-pay-btn ${metodoPago === 'Debito_Efectivo' ? 'active' : ''}`}
                onClick={() => setMetodoPago('Debito_Efectivo')}
              >
                Débito / Efectivo
              </button>
              <button
                type="button"
                className={`quick-pay-btn ${metodoPago === 'Tarjeta_Credito' ? 'active' : ''}`}
                onClick={() => setMetodoPago('Tarjeta_Credito')}
              >
                Tarjeta / Cuotas
              </button>
            </div>
          </div>
        )}

        {(metodoPago === 'Tarjeta_Credito' || isSuscripcion) && (
          <CardSelector
            tarjetas={tarjetas}
            selectedTarjetaId={selectedTarjetaId}
            onSelectTarjeta={handleSelectCard}
            onCardCreated={fetchTarjetas}
            label="Tarjeta usada"
          />
        )}

        {showCardFields && (
          <>
            <div className="form-grid-2">
              <div className="form-group">
                <label>Total de Cuotas</label>
                <input
                  type="number"
                  name="cuotas"
                  defaultValue="1"
                  min="1"
                  max="48"
                  className="tabular-nums"
                  onChange={e => setCuotasValue(parseInt(e.target.value, 10) || 1)}
                />
              </div>

              <div className="form-group">
                <label>Cuota actual</label>
                <input
                  type="number"
                  name="cuota_actual"
                  defaultValue="1"
                  min="1"
                  max="48"
                  className="tabular-nums"
                  onChange={e => setCuotaActualValue(parseInt(e.target.value, 10) || 1)}
                />
              </div>
            </div>

            {computedDue ? (
              <div className="due-info-box">
                <input type="hidden" name="fecha_primer_vencimiento" value={computedDue} />
                <CalendarClock size={15} />
                <div>
                  <div className="due-info-title tabular-nums">Vence cuota actual: {formatYmd(computedDue)}</div>
                  <div className="due-info-sub">Según el cierre y vencimiento configurados en {selectedCard?.nombre || 'la tarjeta'}.</div>
                </div>
              </div>
            ) : selectedCard ? (
              <div className="due-warning-box">
                <AlertTriangle size={15} />
                <div>
                  <div className="due-info-title">{selectedCard.nombre} no tiene vencimiento configurado</div>
                  <div className="due-info-sub">Podés guardar igual. Configuralo en Tarjetas → Gestionar Tarjetas y la compra va a tomar esa fecha automáticamente.</div>
                </div>
              </div>
            ) : null}

            {cuotasValue > 1 && (
              <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)', padding: '0.8rem', borderRadius: '10px', marginBottom: '1rem' }}>
                <div className="tabular-nums" style={{ fontSize: '0.78rem', fontWeight: 500, marginBottom: '0.45rem', color: 'var(--text-main)' }}>
                  El monto (${montoValue.toLocaleString('es-AR')}) corresponde a:
                </div>
                <div style={{ display: 'flex', gap: '1.25rem', fontSize: '0.8rem', flexWrap: 'wrap', color: 'var(--text-secondary)' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                    <input type="radio" name="monto_tipo" value="por_cuota" checked={montoTipo === 'por_cuota'} onChange={() => setMontoTipo('por_cuota')} style={{ accentColor: 'var(--primary)' }} />
                    Precio de cada cuota
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                    <input type="radio" name="monto_tipo" value="total" checked={montoTipo === 'total'} onChange={() => setMontoTipo('total')} style={{ accentColor: 'var(--primary)' }} />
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

        <div className="modal-actions">
          <button type="button" className="secondary" onClick={() => setIsCreating(false)}>Cancelar</button>
          <button type="submit" className="primary">Guardar</button>
        </div>
      </form>
    </BottomSheet>
  );
};

export default CreateModal;
