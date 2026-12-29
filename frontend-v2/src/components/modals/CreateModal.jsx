import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  AlertTriangle,
  CalendarClock,
  Pencil,
  Check,
  RotateCcw,
  RefreshCw,
  Calendar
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
import { getExpenseVisual, getShortCategoryLabel } from '../../utils/expenseVisuals';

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

const formatShortDay = (ymd) => {
  const match = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}` : '';
};

const getTodayYmd = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Argentina/Buenos_Aires',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(new Date());

const getYesterdayYmd = () => {
  const d = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
};

const parseDecimalInput = (raw) => {
  const cleaned = String(raw || '').replace(/[^\d.,]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num > 0 ? num : 0;
};

const isTouchDevice = () => {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(pointer: coarse)').matches;
};

/**
 * Calcula el vencimiento de la cuota actual a partir del cierre/vencimiento configurado en la tarjeta.
 */
const computeCurrentDue = (card, fechaCompra, cuotaActual) => {
  if (!card?.fecha_vencimiento) return '';
  const todayYmd = getTodayYmd();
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

const QUICK_CUOTAS = [1, 3, 6, 12];

const CreateModal = ({
  currentTab,
  setIsCreating,
  handleSaveCreate,
  categoriasConfig = [],
  tarjetas = [],
  fetchTarjetas,
  travelConfig,
  travelRates,
  onRefreshTravelRates
}) => {
  const isTravelActive = Boolean(travelConfig?.enabled);
  const activeTravelCurrency = travelConfig?.currency || 'BRL';
  const activeTravelMeta = getCurrencyMeta(activeTravelCurrency);

  const [isSuscripcion, setIsSuscripcion] = useState(false);
  const [metodoPago, setMetodoPago] = useState(() => {
    if (currentTab === 'tarjetas') return 'Tarjeta_Credito';
    if (isTravelActive && travelConfig?.wallet === 'Tarjeta') return 'Tarjeta_Credito';
    return 'Debito_Efectivo';
  });
  const [montoValue, setMontoValue] = useState(0);
  const [montoInput, setMontoInput] = useState('');
  const [cuotasValue, setCuotasValue] = useState(1);
  const [customCuotasOpen, setCustomCuotasOpen] = useState(false);
  const [montoTipo, setMontoTipo] = useState('por_cuota');
  const [selectedCat, setSelectedCat] = useState('');
  const [selectedSubCat, setSelectedSubCat] = useState('');
  const [fechaCompra, setFechaCompra] = useState(() => getTodayYmd());
  const [showCustomDate, setShowCustomDate] = useState(false);
  const [cuotaActualValue, setCuotaActualValue] = useState(1);
  const [selectedCurrency, setSelectedCurrency] = useState(() =>
    isTravelActive ? activeTravelCurrency : 'ARS'
  );
  const [selectedWallet, setSelectedWallet] = useState(() => travelConfig?.wallet || 'ARQ');
  const [manualRate, setManualRate] = useState(null);
  const [rateDraft, setRateDraft] = useState('');
  const [isEditingRate, setIsEditingRate] = useState(false);

  // Bloqueo estricto: fuera de Modo Viaje sólo se permite ARS
  useEffect(() => {
    if (!isTravelActive) {
      setSelectedCurrency('ARS');
      setManualRate(null);
      setIsEditingRate(false);
    }
  }, [isTravelActive]);

  const effectiveCurrency = isTravelActive ? selectedCurrency : 'ARS';
  const curMeta = getCurrencyMeta(effectiveCurrency);
  const liveRate = useMemo(
    () => getRateFor(travelRates, effectiveCurrency, selectedWallet),
    [travelRates, effectiveCurrency, selectedWallet]
  );
  const appliedRate = effectiveCurrency === 'ARS'
    ? 1
    : (manualRate !== null && Number.isFinite(manualRate) && manualRate > 0 ? manualRate : liveRate);
  const convertedArs = useMemo(() => {
    if (!Number.isFinite(montoValue) || montoValue <= 0) return 0;
    if (effectiveCurrency === 'ARS') return montoValue;
    return Number((montoValue * (appliedRate || 0)).toFixed(2));
  }, [montoValue, effectiveCurrency, appliedRate]);

  const handleSelectCurrency = (code) => {
    if (!isTravelActive && code !== 'ARS') return;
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

  const defaultCard = tarjetas.find(t => t.es_default) || tarjetas[0] || null;
  const [selectedTarjetaId, setSelectedTarjetaId] = useState(defaultCard ? String(defaultCard.id) : '');

  useEffect(() => {
    if (!selectedTarjetaId && tarjetas.length > 0) {
      const def = tarjetas.find(t => t.es_default) || tarjetas[0];
      setSelectedTarjetaId(String(def.id));
    }
  }, [tarjetas, selectedTarjetaId]);

  const selectedCard = tarjetas.find(t => String(t.id) === String(selectedTarjetaId)) || null;
  const computedDue = useMemo(
    () => computeCurrentDue(selectedCard, fechaCompra, cuotaActualValue),
    [selectedCard, fechaCompra, cuotaActualValue]
  );
  const selectedCatData = categoriasConfig.find(c => c.id === selectedCat) || null;

  const todayYmd = getTodayYmd();
  const yesterdayYmd = getYesterdayYmd();
  const isTodaySelected = fechaCompra === todayYmd && !showCustomDate;
  const isYesterdaySelected = fechaCompra === yesterdayYmd && !showCustomDate;
  const isOtherDateSelected = !isTodaySelected && !isYesterdaySelected;

  const ctaAmountLabel = useMemo(() => {
    if (!Number.isFinite(montoValue) || montoValue <= 0) return 'Guardar';
    const formatted = montoValue.toLocaleString('es-AR', {
      maximumFractionDigits: effectiveCurrency === 'ARS' ? 0 : 2
    });
    return `Guardar · ${curMeta.symbol}${formatted}`;
  }, [montoValue, effectiveCurrency, curMeta.symbol]);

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
        subcategoria: formData.get('subcategoria') || 'Otros',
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
      <div className="ux-sheet-header">
        <h2 className="ux-sheet-title">
          {currentTab === 'tarjetas' ? 'Nueva compra' : 'Nuevo gasto'}
        </h2>
        <button type="button" className="icon-btn compact" onClick={() => setIsCreating(false)} aria-label="Cerrar">
          <X size={16} />
        </button>
      </div>

      {currentTab === 'tarjetas' && (
        <div className="quick-pay-segmented" style={{ marginBottom: '0.85rem' }}>
          <button
            type="button"
            className={`quick-pay-btn ${!isSuscripcion ? 'active' : ''}`}
            onClick={() => setIsSuscripcion(false)}
          >
            Compra / Cuotas
          </button>
          <button
            type="button"
            className={`quick-pay-btn ${isSuscripcion ? 'active' : ''}`}
            onClick={() => setIsSuscripcion(true)}
          >
            Suscripción Fija
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="ux-create-form">
        <input type="hidden" name="monto" value={effectiveCurrency === 'ARS' ? montoValue : convertedArs} />
        <input type="hidden" name="moneda_origen" value={effectiveCurrency} />
        <input type="hidden" name="monto_origen" value={effectiveCurrency !== 'ARS' ? montoValue : ''} />
        <input type="hidden" name="cotizacion_aplicada" value={effectiveCurrency !== 'ARS' ? appliedRate : ''} />
        <input type="hidden" name="billetera_viaje" value={effectiveCurrency !== 'ARS' ? selectedWallet : ''} />
        <input type="hidden" name="categoria" value={selectedCat} />
        <input type="hidden" name="subcategoria" value={selectedSubCat || 'Otros'} />
        <input type="hidden" name="metodo_pago" value={metodoPago} />
        <input type="hidden" name="cuotas" value={cuotasValue} />
        <input type="hidden" name="cuota_actual" value={cuotaActualValue} />
        <input type="hidden" name="monto_tipo" value={montoTipo} />
        <input type="hidden" name="fecha" value={fechaCompra} />

        {/* 1. Hero Monto */}
        <div className="ux-amount-card">
          <div className="quick-entry-head">
            <span className="ux-field-eyebrow">
              {isSuscripcion
                ? 'Importe mensual'
                : (isTravelActive && effectiveCurrency !== 'ARS'
                  ? `Monto · ${curMeta.flag} Modo Viaje`
                  : 'Monto')}
            </span>

            {isTravelActive && (
              <div className="currency-quick-toggle" role="group" aria-label="Moneda del gasto">
                <button
                  type="button"
                  className={`currency-quick-btn ${effectiveCurrency === activeTravelCurrency ? 'active' : ''}`}
                  onClick={() => handleSelectCurrency(activeTravelCurrency)}
                >
                  <span>{activeTravelMeta.flag}</span>
                  <span>{activeTravelCurrency}</span>
                </button>
                <button
                  type="button"
                  className={`currency-quick-btn ${effectiveCurrency === 'ARS' ? 'active' : ''}`}
                  onClick={() => handleSelectCurrency('ARS')}
                >
                  <span>ARS</span>
                </button>
              </div>
            )}
          </div>

          <div className="ux-amount-row">
            <span className="ux-amount-symbol tabular-nums">{curMeta.symbol}</span>
            <input
              type="text"
              inputMode="decimal"
              name="monto_display"
              required
              className="ux-amount-input tabular-nums"
              placeholder="0"
              value={montoInput}
              onChange={e => {
                const raw = e.target.value.replace(/[^\d.,]/g, '');
                setMontoInput(raw);
                setMontoValue(parseDecimalInput(raw));
              }}
              autoFocus={!isTouchDevice()}
            />
          </div>

          {isTravelActive && effectiveCurrency !== 'ARS' && (
            <div className="travel-form-section" style={{ marginTop: '0.55rem', marginBottom: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.67rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Billetera / Medio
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
                  const wRate = getRateFor(travelRates, effectiveCurrency, w.id);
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
                    {selectedWallet}: ${appliedRate.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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
        </div>

        {/* 2. Descripción */}
        <div className="ux-field-block">
          <label className="ux-field-label" htmlFor="create_descripcion">¿En qué gastaste?</label>
          <input
            id="create_descripcion"
            type="text"
            name="descripcion"
            required
            className="ux-text-input"
            enterKeyHint="done"
            placeholder={isSuscripcion ? 'Ej: Spotify, Netflix, Seguro' : (effectiveCurrency !== 'ARS' ? 'Ej: Cena, Supermercado, Praia' : 'Ej: Almuerzo, Nafta, Farmacia')}
          />
        </div>

        {/* 3. Categoría en 1 toque */}
        <div className="ux-field-block">
          <div className="ux-label-row">
            <span className="ux-field-label">Categoría</span>
            {!selectedCat && <span className="ux-label-hint">Elegí una</span>}
          </div>
          <div className="ux-chip-row" role="listbox" aria-label="Elegir categoría">
            {categoriasConfig.map(cat => {
              const isSelected = selectedCat === cat.id;
              const { Icon } = getExpenseVisual({ categoria: cat.id });
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`ux-chip ${isSelected ? 'active' : ''}`}
                  onClick={() => {
                    if (isSelected) {
                      setSelectedCat('');
                      setSelectedSubCat('');
                    } else {
                      setSelectedCat(cat.id);
                      setSelectedSubCat('');
                    }
                  }}
                >
                  <Icon size={13} />
                  <span>{getShortCategoryLabel(cat)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 4. Subcategoría opcional en 1 toque */}
        {selectedCatData && selectedCatData.subcategorias?.length > 0 && (
          <div className="ux-field-block">
            <div className="ux-label-row">
              <span className="ux-field-label">Subcategoría</span>
              <span className="ux-label-hint">Opcional</span>
            </div>
            <div className="ux-chip-row" role="listbox" aria-label="Elegir subcategoría">
              {selectedCatData.subcategorias.map(sub => {
                const isSelected = selectedSubCat === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`ux-chip sub ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedSubCat(isSelected ? '' : sub.id)}
                  >
                    <span>{sub.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 5. Pago & Fecha compactos */}
        <div className="ux-pay-date-grid">
          {!isSuscripcion && (
            <div className="ux-field-block" style={{ marginBottom: 0 }}>
              <span className="ux-field-label">Pago</span>
              <div className="quick-pay-segmented" role="group" aria-label="Método de pago">
                <button
                  type="button"
                  className={`quick-pay-btn ${metodoPago === 'Debito_Efectivo' ? 'active' : ''}`}
                  onClick={() => setMetodoPago('Debito_Efectivo')}
                >
                  Débito / Efvo.
                </button>
                <button
                  type="button"
                  className={`quick-pay-btn ${metodoPago === 'Tarjeta_Credito' ? 'active' : ''}`}
                  onClick={() => setMetodoPago('Tarjeta_Credito')}
                >
                  Tarjeta
                </button>
              </div>
            </div>
          )}

          {!isSuscripcion && (
            <div className="ux-field-block" style={{ marginBottom: 0 }}>
              <span className="ux-field-label">Fecha</span>
              <div className="ux-date-pills">
                <button
                  type="button"
                  className={`ux-date-pill ${isTodaySelected ? 'active' : ''}`}
                  onClick={() => {
                    setFechaCompra(getTodayYmd());
                    setShowCustomDate(false);
                  }}
                >
                  Hoy
                </button>
                <button
                  type="button"
                  className={`ux-date-pill ${isYesterdaySelected ? 'active' : ''}`}
                  onClick={() => {
                    setFechaCompra(getYesterdayYmd());
                    setShowCustomDate(false);
                  }}
                >
                  Ayer
                </button>
                <button
                  type="button"
                  className={`ux-date-pill ${isOtherDateSelected || showCustomDate ? 'active' : ''}`}
                  onClick={() => setShowCustomDate(prev => !prev)}
                >
                  <Calendar size={12} />
                  <span>{isOtherDateSelected ? formatShortDay(fechaCompra) : 'Otra'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {showCustomDate && !isSuscripcion && (
          <div className="ux-field-block" style={{ marginTop: '0.6rem' }}>
            <input
              type="date"
              value={fechaCompra}
              onChange={e => {
                if (e.target.value) setFechaCompra(e.target.value);
              }}
              required
              className="ux-text-input tabular-nums"
            />
          </div>
        )}

        {/* 6. Tarjeta y cuotas */}
        {(metodoPago === 'Tarjeta_Credito' || isSuscripcion) && (
          <div style={{ marginTop: '0.75rem' }}>
            <CardSelector
              tarjetas={tarjetas}
              selectedTarjetaId={selectedTarjetaId}
              onSelectTarjeta={setSelectedTarjetaId}
              onCardCreated={fetchTarjetas}
              label="Tarjeta usada"
            />
          </div>
        )}

        {showCardFields && (
          <>
            <div className="ux-field-block" style={{ marginTop: '0.2rem' }}>
              <span className="ux-field-label">Cuotas</span>
              <div className="ux-cuotas-row">
                {QUICK_CUOTAS.map(n => (
                  <button
                    key={n}
                    type="button"
                    className={`ux-cuota-pill tabular-nums ${cuotasValue === n && !customCuotasOpen ? 'active' : ''}`}
                    onClick={() => {
                      setCuotasValue(n);
                      setCustomCuotasOpen(false);
                      if (n === 1) setCuotaActualValue(1);
                    }}
                  >
                    {n === 1 ? '1 pago' : `${n}x`}
                  </button>
                ))}
                <button
                  type="button"
                  className={`ux-cuota-pill ${customCuotasOpen || !QUICK_CUOTAS.includes(cuotasValue) ? 'active' : ''}`}
                  onClick={() => setCustomCuotasOpen(prev => !prev)}
                >
                  {!QUICK_CUOTAS.includes(cuotasValue) ? `${cuotasValue}x` : 'Otro'}
                </button>
              </div>
            </div>

            {(customCuotasOpen || cuotasValue > 1) && (
              <div className="form-grid-2" style={{ marginBottom: '0.75rem' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Total de cuotas</label>
                  <input
                    type="number"
                    min="1"
                    max="48"
                    value={cuotasValue}
                    className="tabular-nums"
                    onChange={e => setCuotasValue(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Cuota actual</label>
                  <input
                    type="number"
                    min="1"
                    max={Math.max(48, cuotasValue)}
                    value={cuotaActualValue}
                    className="tabular-nums"
                    onChange={e => setCuotaActualValue(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  />
                </div>
              </div>
            )}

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
              <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)', padding: '0.8rem', borderRadius: '10px', marginBottom: '0.85rem' }}>
                <div className="tabular-nums" style={{ fontSize: '0.78rem', fontWeight: 500, marginBottom: '0.45rem', color: 'var(--text-main)' }}>
                  El monto (${montoValue.toLocaleString('es-AR')}) corresponde a:
                </div>
                <div style={{ display: 'flex', gap: '1.25rem', fontSize: '0.8rem', flexWrap: 'wrap', color: 'var(--text-secondary)' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                    <input type="radio" checked={montoTipo === 'por_cuota'} onChange={() => setMontoTipo('por_cuota')} style={{ accentColor: 'var(--primary)' }} />
                    Precio de cada cuota
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                    <input type="radio" checked={montoTipo === 'total'} onChange={() => setMontoTipo('total')} style={{ accentColor: 'var(--primary)' }} />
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
          <button type="submit" className="primary tabular-nums">{ctaAmountLabel}</button>
        </div>
      </form>
    </BottomSheet>
  );
};

export default CreateModal;
