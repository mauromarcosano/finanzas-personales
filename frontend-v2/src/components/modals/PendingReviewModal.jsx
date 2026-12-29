import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Trash2,
  Check,
  Sparkles,
  Brain,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import BottomSheet from '../BottomSheet';
import { API_BASE } from '../../config';
import { getCurrencyMeta, formatTravelSubtitle } from '../../services/currencyService';
import { formatRelativeExpenseDate, getShortCategoryLabel, getExpenseVisual } from '../../utils/expenseVisuals';

const GENERIC_DESCS = new Set([
  'gasto',
  'otros',
  'consumo uala',
  'transferencia uala',
  'consumo arq',
  'transferencia arq',
  'pago pix arq',
  'sin descripcion',
  'uala'
]);

const normalizeForPattern = (desc) => {
  if (!desc || typeof desc !== 'string') return '';
  let stripped = desc.trim();
  let prev;
  do {
    prev = stripped;
    stripped = stripped.replace(/^(?:transferencia\s+a|pago\s+a|compra\s+en|consumo\s+en)\s+/i, '').trim();
  } while (stripped !== prev);
  const norm = stripped
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (norm.length < 3 || GENERIC_DESCS.has(norm)) return '';
  return stripped;
};

const getOriginMeta = (gasto) => {
  const origen = String(gasto?.origen || '').toLowerCase();
  if (origen === 'arq') return { label: 'ARQ', color: '#10B981', bg: 'rgba(16, 185, 129, 0.14)' };
  if (origen === 'uala') return { label: 'Ualá', color: '#EE3158', bg: 'rgba(238, 49, 88, 0.14)' };
  if (origen === 'mercadopago') return { label: 'Mercado Pago', color: '#009EE3', bg: 'rgba(0, 158, 227, 0.14)' };
  return { label: 'Automático', color: 'var(--primary)', bg: 'rgba(94, 106, 210, 0.14)' };
};

export default function PendingReviewModal({
  isOpen,
  onClose,
  pendingGastos = [],
  initialGastoId = null,
  categoriasConfig = [],
  onItemResolved,
  onDeleteGasto
}) {
  const [queue, setQueue] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [totalInitial, setTotalInitial] = useState(0);
  const [resolvedCount, setResolvedCount] = useState(0);
  const [selectedCat, setSelectedCat] = useState('');
  const [selectedSub, setSelectedSub] = useState('Otros');
  const [descripcion, setDescripcion] = useState('');
  const [rememberRule, setRememberRule] = useState(false);
  const [saving, setSaving] = useState(false);
  const [allDone, setAllDone] = useState(false);

  // Initialize queue whenever the modal opens
  useEffect(() => {
    if (!isOpen) return;
    const list = Array.isArray(pendingGastos) ? [...pendingGastos] : [];
    setQueue(list);
    setTotalInitial(list.length);
    setResolvedCount(0);
    setAllDone(list.length === 0);

    if (list.length > 0 && initialGastoId) {
      const idx = list.findIndex(g => String(g.id) === String(initialGastoId));
      setCurrentIndex(idx >= 0 ? idx : 0);
    } else {
      setCurrentIndex(0);
    }
  }, [isOpen, initialGastoId]);

  const currentItem = queue[currentIndex] || null;

  // Populate form state when active item changes
  useEffect(() => {
    if (!currentItem) return;
    const existingCat = currentItem.categoria || '';
    const hasMatch = categoriasConfig.some(c => c.id === existingCat);
    const nextCat = hasMatch ? existingCat : (existingCat === 'Otros' ? '' : existingCat);
    setSelectedCat(nextCat);

    const catObj = categoriasConfig.find(c => c.id === nextCat);
    const subList = Array.isArray(catObj?.subcategorias) ? catObj.subcategorias : [];
    const existingSub = currentItem.subcategoria || 'Otros';
    const subMatch = subList.some(s => s.id === existingSub);
    setSelectedSub(subMatch ? existingSub : (subList[0]?.id || existingSub || 'Otros'));

    setDescripcion(currentItem.descripcion || '');
    setRememberRule(false);
  }, [currentItem?.id, categoriasConfig]);

  const activeCategoryObj = useMemo(
    () => categoriasConfig.find(c => c.id === selectedCat) || null,
    [categoriasConfig, selectedCat]
  );

  const subcategorias = useMemo(
    () => (Array.isArray(activeCategoryObj?.subcategorias) ? activeCategoryObj.subcategorias : []),
    [activeCategoryObj]
  );

  const patternPreview = useMemo(
    () => normalizeForPattern(currentItem?.descripcion || ''),
    [currentItem?.descripcion]
  );

  if (!isOpen) return null;

  const advanceOrFinish = (nextQueue, didResolve = true) => {
    if (didResolve) setResolvedCount(prev => prev + 1);
    if (nextQueue.length === 0) {
      setQueue([]);
      setAllDone(true);
      setTimeout(() => {
        if (onClose) onClose();
      }, 950);
      return;
    }
    setQueue(nextQueue);
    setCurrentIndex(prev => Math.min(prev, nextQueue.length - 1));
  };

  const handleSelectCategory = (catObj) => {
    setSelectedCat(catObj.id);
    const subs = Array.isArray(catObj.subcategorias) ? catObj.subcategorias : [];
    setSelectedSub(subs[0]?.id || 'Otros');
  };

  const handleConfirm = async () => {
    if (!currentItem) return;
    if (!selectedCat) {
      toast.info('Elegí una categoría para continuar');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/gastos/${currentItem.id}/categorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          categoria: selectedCat,
          subcategoria: selectedSub || 'Otros',
          descripcion: descripcion.trim() || currentItem.descripcion,
          remember_rule: Boolean(rememberRule && patternPreview)
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'No se pudo categorizar el gasto');
        return;
      }

      if (data.rule_saved) {
        toast.success(`Categorizado · Regla guardada para "${data.rule_saved.patron}"`);
      } else {
        toast.success('Gasto categorizado');
      }

      const nextQueue = queue.filter(g => g.id !== currentItem.id);
      if (onItemResolved) onItemResolved(data.gasto, 'categorize');
      advanceOrFinish(nextQueue, true);
    } catch (_) {
      toast.error('Error de conexión al guardar');
    } finally {
      setSaving(false);
    }
  };

  const handleDismiss = async () => {
    if (!currentItem) return;
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/gastos/${currentItem.id}/dismiss-pending`, {
        method: 'POST'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'No se pudo actualizar el gasto');
        return;
      }
      toast.success('Dejado como está');
      const nextQueue = queue.filter(g => g.id !== currentItem.id);
      if (onItemResolved) onItemResolved(data, 'dismiss');
      advanceOrFinish(nextQueue, true);
    } catch (_) {
      toast.error('Error de conexión');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCurrent = async () => {
    if (!currentItem || !onDeleteGasto) return;
    setSaving(true);
    try {
      const deleted = await onDeleteGasto(currentItem.id);
      if (deleted) {
        const nextQueue = queue.filter(g => g.id !== currentItem.id);
        if (onItemResolved) onItemResolved(currentItem, 'delete');
        advanceOrFinish(nextQueue, true);
      }
    } finally {
      setSaving(false);
    }
  };

  const progressPct = totalInitial > 0
    ? Math.min(100, Math.round((resolvedCount / totalInitial) * 100))
    : 100;

  const isForeign = currentItem?.moneda_origen && currentItem.moneda_origen !== 'ARS';
  const foreignMeta = isForeign ? getCurrencyMeta(currentItem.moneda_origen) : null;
  const travelSub = isForeign ? formatTravelSubtitle(currentItem) : null;
  const originMeta = getOriginMeta(currentItem);
  const isLast = queue.length <= 1;

  return (
    <BottomSheet onClose={onClose} className="pending-review-sheet">
      <div className="pending-review-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
          <Sparkles size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} />
          <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700, color: 'var(--text-main)' }}>
            Por categorizar
          </h3>
          {queue.length > 0 && (
            <span className="pending-count-pill tabular-nums">
              {currentIndex + 1} de {queue.length}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
          {queue.length > 1 && (
            <>
              <button
                type="button"
                className="icon-btn compact"
                disabled={currentIndex === 0 || saving}
                onClick={() => setCurrentIndex(i => Math.max(0, i - 1))}
                aria-label="Anterior"
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                className="icon-btn compact"
                disabled={currentIndex >= queue.length - 1 || saving}
                onClick={() => setCurrentIndex(i => Math.min(queue.length - 1, i + 1))}
                aria-label="Siguiente"
              >
                <ChevronRight size={15} />
              </button>
            </>
          )}
          <button type="button" className="icon-btn compact" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>
      </div>

      {totalInitial > 0 && (
        <div className="pending-progress-track">
          <div className="pending-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      )}

      {allDone || !currentItem ? (
        <div className="pending-all-done">
          <div className="pending-done-circle">
            <Check size={28} strokeWidth={2.5} />
          </div>
          <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-main)' }}>
            ¡Todo ordenado!
          </div>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            No te quedan gastos automáticos pendientes de revisar.
          </div>
        </div>
      ) : (
        <>
          <div className="pending-review-body">
            {/* Tarjeta protagonista del gasto */}
            <div className="pending-expense-hero">
              <div className="pending-expense-meta">
                <span
                  className="pending-origin-pill"
                  style={{ color: originMeta.color, background: originMeta.bg }}
                >
                  {originMeta.label}
                </span>
                <span className="tabular-nums" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  {formatRelativeExpenseDate(currentItem.fecha)}
                </span>
              </div>

              <div className="pending-expense-amount tabular-nums">
                ${parseFloat(currentItem.monto || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 })}
              </div>

              {isForeign && travelSub && (
                <div className="pending-expense-foreign tabular-nums">
                  <span>{foreignMeta.flag}</span>
                  <span>{travelSub}</span>
                </div>
              )}

              <div className="pending-desc-field">
                <label htmlFor="pending-desc-input">Detalle / Comercio</label>
                <input
                  id="pending-desc-input"
                  type="text"
                  value={descripcion}
                  onChange={e => setDescripcion(e.target.value)}
                  placeholder="Ej: Almuerzo en la playa"
                  autoComplete="off"
                />
              </div>
            </div>

            {/* Grilla rápida de categorías */}
            <div className="pending-section-label">Elegí una categoría</div>
            <div className="pending-cat-grid">
              {categoriasConfig.map(cat => {
                const isActive = selectedCat === cat.id;
                const visual = getExpenseVisual({ categoria: cat.id });
                const CatIcon = visual.Icon;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    className={`pending-cat-btn ${isActive ? 'active' : ''}`}
                    onClick={() => handleSelectCategory(cat)}
                  >
                    <span
                      className="pending-cat-icon-badge"
                      style={{ background: visual.bg, color: visual.color }}
                    >
                      <CatIcon size={14} />
                    </span>
                    <span className="pending-cat-text">{getShortCategoryLabel(cat)}</span>
                    {isActive && <Check size={13} strokeWidth={2.8} className="pending-cat-check" />}
                  </button>
                );
              })}
            </div>

            {/* Chips de subcategorías */}
            {subcategorias.length > 0 && (
              <div style={{ marginTop: '0.85rem' }}>
                <div className="pending-section-label">Subcategoría</div>
                <div className="pending-sub-row no-scrollbar">
                  {subcategorias.map(sub => {
                    const isSubActive = selectedSub === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        className={`pending-sub-chip ${isSubActive ? 'active' : ''}`}
                        onClick={() => setSelectedSub(sub.id)}
                      >
                        {sub.label || sub.id.replace(/_/g, ' ')}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Toggle para recordar regla */}
            {patternPreview && (
              <button
                type="button"
                className={`pending-rule-toggle ${rememberRule ? 'on' : ''}`}
                onClick={() => setRememberRule(prev => !prev)}
              >
                <span className="pending-rule-left">
                  <Brain size={15} />
                  <span>
                    Recordar para futuros pagos a <b>&ldquo;{patternPreview}&rdquo;</b>
                  </span>
                </span>
                <span className={`ios-switch ${rememberRule ? 'on' : ''}`} style={{ transform: 'scale(0.82)' }}>
                  <span
                    className="ios-switch-thumb"
                    style={{ transform: rememberRule ? 'translateX(18px)' : 'translateX(0)' }}
                  />
                </span>
              </button>
            )}
          </div>

          <div className="pending-review-footer">
            <button
              type="button"
              className="icon-btn pending-trash-btn"
              onClick={handleDeleteCurrent}
              disabled={saving}
              title="Eliminar gasto"
              aria-label="Eliminar gasto"
            >
              <Trash2 size={17} />
            </button>

            <button
              type="button"
              className="secondary"
              style={{ height: '46px', borderRadius: '12px', padding: '0 0.9rem', fontSize: '0.86rem' }}
              onClick={handleDismiss}
              disabled={saving}
            >
              Dejar así
            </button>

            <button
              type="button"
              className="primary"
              style={{ flex: 1, height: '46px', borderRadius: '12px', fontSize: '0.9rem', fontWeight: 600 }}
              onClick={handleConfirm}
              disabled={saving || !selectedCat}
            >
              {saving
                ? 'Guardando...'
                : (isLast ? 'Confirmar' : 'Confirmar y siguiente')}
            </button>
          </div>
        </>
      )}
    </BottomSheet>
  );
}
