import React from 'react';
import {
  CreditCard,
  AlertCircle,
  Pencil,
  Download,
  Search,
  X,
  ArrowUpRight,
  ArrowDownRight,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  Plus,
  Sparkles
} from 'lucide-react';
import { motion } from 'framer-motion';
import ReactCountUp from 'react-countup';
import BankBadge from './BankBadge';
import { getCurrencyMeta, formatTravelSubtitle, formatShortTravelAmount } from '../services/currencyService';
import { getExpenseVisual, formatRelativeExpenseDate, formatCompactRelativeDate, cleanExpenseTitle } from '../utils/expenseVisuals';

const CountUp = ReactCountUp.default || ReactCountUp;

const Dashboard = ({
  totalMes,
  totalTarjeta,
  mayorGasto,
  chartData,
  uniqueCategories,
  uniqueSubCategories,
  categoryFilter,
  setCategoryFilter,
  subCategoryFilter,
  setSubCategoryFilter,
  paymentMethodFilter,
  setPaymentMethodFilter,
  filteredGastos,
  foreignCount = 0,
  setIsCreating,
  setEditingGasto,
  handleExportCsv,
  searchQuery = '',
  setSearchQuery,
  sortBy = 'date_desc',
  setSortBy,
  filteredSubtotal = 0,
  hasActiveFilters = false,
  handleClearFilters,
  monthlyStats = null,
  selectedYear,
  selectedMonth,
  capitalizedMonth = '',
  shortMonth = '',
  onPrevMonth,
  onNextMonth,
  onSelectMonth,
  presupuestos = [],
  categoryTotalsMap = {},
  categoriasConfig = [],
  onOpenBudgets,
  onOpenTarjetas,
  pendingGastos = [],
  onOpenPendingReview
}) => {
  const [hoveredSlice, setHoveredSlice] = React.useState(null);
  const [hoveredMonth, setHoveredMonth] = React.useState(null);
  const [showMobileFilters, setShowMobileFilters] = React.useState(false);
  const [highlightedGastoId, setHighlightedGastoId] = React.useState(null);
  const highlightTimeoutRef = React.useRef(null);

  React.useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
    };
  }, []);

  const handleGoToMayorGasto = () => {
    if (!mayorGasto) return;
    if (!filteredGastos.some(g => g.id === mayorGasto.id) && handleClearFilters) {
      handleClearFilters();
    }
    setHighlightedGastoId(mayorGasto.id);
    if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
    setTimeout(() => {
      const el = document.getElementById(`expense-row-${mayorGasto.id}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 90);
    highlightTimeoutRef.current = setTimeout(() => setHighlightedGastoId(null), 2400);
  };

  const activeSelectFiltersCount =
    (categoryFilter !== 'Todas' ? 1 : 0) +
    (subCategoryFilter !== 'Todas' ? 1 : 0) +
    (paymentMethodFilter !== 'Todos' ? 1 : 0) +
    (sortBy !== 'date_desc' ? 1 : 0);

  const comp = monthlyStats?.comparison || null;
  const monthSeries = Array.isArray(monthlyStats?.months) ? monthlyStats.months : [];
  const maxMonthTotal = Math.max(1, ...monthSeries.map(m => m.total || 0));

  const getCatLabel = (catId) => {
    if (catId === '__GLOBAL__') return 'Presupuesto Global';
    const found = categoriasConfig.find(c => c.id === catId);
    return found ? found.label : catId.replace(/_/g, ' ');
  };

  const sortedBudgets = [...presupuestos].sort((a, b) => {
    if (a.categoria === '__GLOBAL__') return -1;
    if (b.categoria === '__GLOBAL__') return 1;
    return a.categoria.localeCompare(b.categoria);
  });

  const tarjetaShare = totalMes > 0 ? (totalTarjeta / totalMes) * 100 : 0;
  const debitoShare = totalMes > 0 ? Math.max(0, 100 - tarjetaShare) : 0;
  const mayorPct = mayorGasto && totalMes > 0 ? (parseFloat(mayorGasto.monto) / totalMes) * 100 : 0;
  const activeFocusSlice = hoveredSlice || chartData.find(s => s.filterKey === categoryFilter) || chartData[0] || null;
  const monthLower = (capitalizedMonth || '').toLowerCase();

  return (
    <main className="bento-grid">
      {/* KPI 1: Hero "Este mes" */}
      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
        className="glass-card card-total ios-hero-card"
      >
        <div className="ios-hero-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className="ios-hero-eyebrow">Este mes</span>
            {comp && comp.deltaPct !== null && comp.deltaPct !== undefined && (
              <span
                className={`tabular-nums kpi-delta-badge ${comp.deltaPct <= 0 ? 'down' : 'up'}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.15rem',
                  fontSize: '0.7rem',
                  fontWeight: 600,
                  padding: '0.12rem 0.48rem',
                  borderRadius: '999px'
                }}
                title={`Mes anterior: $${(comp.previousTotal || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 })}`}
              >
                {comp.deltaPct > 0 ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                {comp.deltaPct > 0 ? `+${comp.deltaPct}%` : `${comp.deltaPct}%`} vs ant.
              </span>
            )}
          </div>

          <div className="month-picker compact-inline">
            <button
              type="button"
              className="icon-btn compact"
              onClick={onPrevMonth}
              title="Mes anterior"
            >
              <ChevronLeft size={14} />
            </button>
            <div className="month-picker-label">
              <span className="desktop-only">{capitalizedMonth}</span>
              <span className="mobile-only">{shortMonth}</span>{' '}
              <span style={{ color: 'var(--text-muted)' }}>{selectedYear}</span>
            </div>
            <button
              type="button"
              className="icon-btn compact"
              onClick={onNextMonth}
              title="Mes siguiente"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>

        <div className="ios-hero-amount tabular-nums">
          <span className="currency">$</span>
          <CountUp
            end={totalMes}
            duration={0.65}
            separator="."
            decimal=","
            decimals={totalMes % 1 !== 0 ? 2 : 0}
            preserveValue
          />
        </div>

        <div className="ios-hero-sub tabular-nums">
          <span>Gastado en {monthLower || 'este período'}</span>
          {comp && comp.isCurrentMonth && comp.projectedTotal > 0 && (
            <span style={{ color: 'var(--text-muted)' }}>
              {' · '}Proyección ~${Math.round(comp.projectedTotal).toLocaleString('es-AR')}
            </span>
          )}
        </div>

        <div className="ios-hero-pill tabular-nums">
          {totalMes > 0 ? (
            <>
              <span>{Math.round(tarjetaShare)}% tarjeta · {Math.round(debitoShare)}% débito/efectivo</span>
              {foreignCount > 0 && (
                <span> · {foreignCount} en viaje</span>
              )}
            </>
          ) : (
            <span>Sin movimientos en {monthLower || 'este mes'}</span>
          )}
        </div>
      </motion.div>

      {/* KPI 2: Consumo Tarjeta */}
      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: 0.05 }}
        className="glass-card card-tarjeta kpi-clickable"
        role="button"
        tabIndex={0}
        onClick={() => onOpenTarjetas && onOpenTarjetas()}
        onKeyDown={e => {
          if ((e.key === 'Enter' || e.key === ' ') && onOpenTarjetas) {
            e.preventDefault();
            onOpenTarjetas();
          }
        }}
        title="Ir a Tarjetas"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
          <div className="card-title">Consumo tarjeta</div>
          <ChevronRight size={14} className="kpi-nav-chevron" />
        </div>
        <div className="card-value">
          <span className="currency">$</span>
          <CountUp end={totalTarjeta} duration={0.8} separator="." />
        </div>
        <div className="tabular-nums" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
          {tarjetaShare.toFixed(1)}% del mes
        </div>
      </motion.div>

      {/* KPI 3: Mayor Gasto del Mes */}
      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: 0.08 }}
        className={`glass-card card-mayor ${mayorGasto ? 'kpi-clickable' : ''}`}
        role={mayorGasto ? 'button' : undefined}
        tabIndex={mayorGasto ? 0 : undefined}
        onClick={mayorGasto ? handleGoToMayorGasto : undefined}
        onKeyDown={mayorGasto ? (e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleGoToMayorGasto();
          }
        }) : undefined}
        title={mayorGasto ? 'Ir a este gasto' : undefined}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
          <div className="card-title">Mayor gasto</div>
          {mayorGasto && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', flexShrink: 0 }}>
              <span className="tabular-nums" style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                {mayorPct.toFixed(0)}%
              </span>
              <ChevronRight size={14} className="kpi-nav-chevron" />
            </div>
          )}
        </div>
        <div className="card-value">
          {mayorGasto ? (
            <>
              <span className="currency">$</span>
              <CountUp end={parseFloat(mayorGasto.monto)} duration={0.8} separator="." />
            </>
          ) : '—'}
        </div>
        {mayorGasto ? (
          <div style={{ marginTop: '0.5rem' }}>
            <div style={{ width: '100%', height: '3px', background: 'var(--border-subtle)', borderRadius: '999px', overflow: 'hidden', marginBottom: '0.4rem' }}>
              <div style={{ width: `${Math.min(100, mayorPct)}%`, height: '100%', background: 'var(--primary)', borderRadius: '999px', transition: 'width 0.5s ease' }} />
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.25, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {cleanExpenseTitle(mayorGasto.descripcion)}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>Sin registros aún</div>
        )}
      </motion.div>

      {/* Bandeja rápida de gastos automáticos por categorizar */}
      {pendingGastos.length > 0 && (
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="pending-inbox-banner"
          onClick={() => onOpenPendingReview && onOpenPendingReview(pendingGastos[0]?.id || null)}
        >
          <div className="pending-inbox-icon">
            <Sparkles size={18} />
          </div>
          <div className="pending-inbox-content">
            <div className="pending-inbox-title tabular-nums">
              {pendingGastos.length === 1
                ? '1 gasto nuevo para ordenar'
                : `${pendingGastos.length} gastos nuevos para ordenar`}
            </div>
            <div className="pending-inbox-sub">
              {pendingGastos[0]?.descripcion || 'Gasto automático'} · $
              {parseFloat(pendingGastos[0]?.monto || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
              {pendingGastos.length > 1 ? ' y más' : ''}
            </div>
          </div>
          <span className="pending-inbox-cta">
            Ordenar <ChevronRight size={14} />
          </span>
        </motion.button>
      )}

      {/* Últimos Movimientos */}
      <div className="glass-card list-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.8rem', gap: '0.75rem', flexWrap: 'wrap' }}>
          <h2 className="ios-section-title">Últimos movimientos</h2>
          <button
            type="button"
            onClick={handleExportCsv}
            className="secondary desktop-only"
            title="Descargar gastos del mes en CSV"
            style={{ height: '30px', padding: '0 0.7rem', fontSize: '0.75rem' }}
          >
            <Download size={13} /> Exportar CSV
          </button>
        </div>

        {/* Buscador + Botón Filtrar compacto */}
        <div className="filter-toolbar">
          <div className="filter-search-row">
            <div className="filter-search-wrap">
              <Search size={13} color="var(--text-muted)" style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
              <input
                type="text"
                className="filter-input"
                placeholder="Buscar gasto..."
                value={searchQuery}
                onChange={e => setSearchQuery && setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery && setSearchQuery('')}
                  title="Limpiar búsqueda"
                  style={{ position: 'absolute', right: '0.5rem', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <button
              type="button"
              className={`secondary mobile-only mobile-filter-toggle ${showMobileFilters || activeSelectFiltersCount > 0 ? 'active' : ''}`}
              onClick={() => setShowMobileFilters(prev => !prev)}
            >
              <SlidersHorizontal size={14} />
              <span>Filtrar</span>
              {activeSelectFiltersCount > 0 && (
                <span className="mobile-filter-badge">{activeSelectFiltersCount}</span>
              )}
            </button>
          </div>

          <div className={`filter-selects-group ${showMobileFilters ? 'mobile-open' : ''}`}>
            <select
              className="filter-select"
              value={categoryFilter}
              onChange={e => {
                setCategoryFilter(e.target.value);
                setSubCategoryFilter('Todas');
              }}
              title="Categoría"
            >
              <option value="Todas">Categoría: Todas</option>
              {uniqueCategories.map(cat => (
                <option key={cat} value={cat}>{cat.replace(/_/g, ' ')}</option>
              ))}
            </select>

            <select
              className="filter-select"
              value={subCategoryFilter}
              onChange={e => setSubCategoryFilter(e.target.value)}
              title="Subcategoría"
              disabled={uniqueSubCategories.length === 0}
            >
              <option value="Todas">Subcategoría: Todas</option>
              {uniqueSubCategories.map(subcat => (
                <option key={subcat} value={subcat}>{subcat.replace(/_/g, ' ')}</option>
              ))}
            </select>

            <select
              className="filter-select"
              value={paymentMethodFilter}
              onChange={e => setPaymentMethodFilter(e.target.value)}
              title="Método de Pago"
            >
              <option value="Todos">Pago: Todos</option>
              <option value="Debito_Efectivo">Débito / Efectivo</option>
              <option value="Tarjeta_Credito">Tarjeta de Crédito</option>
              <option value="Mercado Pago">Mercado Pago</option>
            </select>

            <select
              className="filter-select"
              value={sortBy}
              onChange={e => setSortBy && setSortBy(e.target.value)}
              title="Ordenar"
            >
              <option value="date_desc">Fecha ↓</option>
              <option value="amount_desc">Monto ↓</option>
              <option value="amount_asc">Monto ↑</option>
            </select>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="tabular-nums" style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            padding: '0.45rem 0.75rem',
            marginBottom: '0.5rem',
            borderRadius: '10px',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            fontSize: '0.78rem',
            color: 'var(--text-secondary)'
          }}>
            <span>
              Mostrando <b style={{ color: 'var(--text-main)' }}>{filteredGastos.length}</b> {filteredGastos.length === 1 ? 'movimiento' : 'movimientos'} · Subtotal: <b style={{ color: 'var(--text-main)' }}>${filteredSubtotal.toLocaleString('es-AR', { maximumFractionDigits: 0 })}</b>
            </span>
            <button
              type="button"
              className="ghost"
              onClick={handleClearFilters}
              style={{ height: '24px', padding: '0 0.5rem', fontSize: '0.72rem' }}
            >
              Limpiar
            </button>
          </div>
        )}

        {filteredGastos.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-muted)' }}>
            <AlertCircle size={30} style={{ margin: '0 auto 0.65rem', opacity: 0.45 }} />
            <p style={{ fontSize: '0.84rem' }}>No hay movimientos para este período o filtro.</p>
          </div>
        ) : (
          <div className="ios-movement-list">
            {filteredGastos.map((g, idx) => {
              const isForeign = g.moneda_origen && g.moneda_origen !== 'ARS';
              const foreignMeta = isForeign ? getCurrencyMeta(g.moneda_origen) : null;
              const travelSub = isForeign ? formatTravelSubtitle(g) : null;
              const shortTravelAmt = isForeign ? formatShortTravelAmount(g) : null;
              const visual = getExpenseVisual(g);
              const Icon = visual.Icon;
              const catText = (g.categoria || 'Otros').replace(/_/g, ' ');
              const subText = g.subcategoria && g.subcategoria !== 'Otros'
                ? ` · ${g.subcategoria.replace(/_/g, ' ')}`
                : '';

              return (
                <div
                  id={`expense-row-${g.id}`}
                  className={`ios-movement-row ios-movement-row-animated ${highlightedGastoId === g.id ? 'expense-row-highlighted' : ''}`}
                  style={{ animationDelay: `${Math.min(idx * 25, 220)}ms` }}
                  key={g.id}
                  onClick={() => (
                    g.pendiente_revision && onOpenPendingReview
                      ? onOpenPendingReview(g.id)
                      : setEditingGasto(g)
                  )}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (g.pendiente_revision && onOpenPendingReview) onOpenPendingReview(g.id);
                      else setEditingGasto(g);
                    }
                  }}
                >
                  <div className="ios-movement-icon" style={{ background: visual.bg, color: visual.color }}>
                    <Icon size={18} />
                  </div>

                  <div className="ios-movement-body">
                    <div className="ios-movement-top-row">
                      <div className="ios-movement-title-wrap">
                        <span className="ios-movement-title">{g.descripcion}</span>
                      </div>
                      <div className="ios-movement-amount tabular-nums">
                        -${parseFloat(g.monto).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                      </div>
                    </div>

                    <div className="ios-movement-bottom-row">
                      <div className="ios-movement-sub">
                        {g.metodo_pago === 'Tarjeta_Credito' && (
                          g.tarjeta_banco
                            ? <BankBadge banco={g.tarjeta_banco} nombre={g.tarjeta_nombre} size={13} />
                            : <CreditCard size={12} style={{ flexShrink: 0, opacity: 0.7 }} />
                        )}
                        {(g.origen === 'mercadopago' || g.metodo_pago === 'Mercado Pago') && (
                          <>
                            <BankBadge banco="mercadopago" nombre="Mercado Pago" size={13} />
                            <span className="mp-origin-badge">MP</span>
                          </>
                        )}
                        <span className="ios-movement-cat-text">
                          {catText}
                          <span className="desktop-only">{subText}</span>
                        </span>
                        {g.pendiente_revision && (
                          <span className="pending-badge-chip">Por ordenar</span>
                        )}
                      </div>

                      <div className="ios-movement-meta tabular-nums">
                        {isForeign && shortTravelAmt ? (
                          <>
                            <span className="mobile-only ios-movement-foreign-inline" title={travelSub || ''}>
                              <span className="expense-flag-badge">{foreignMeta.flag}</span>
                              <span>{shortTravelAmt}</span>
                              <span className="meta-dot">·</span>
                              <span>{formatCompactRelativeDate(g.fecha)}</span>
                            </span>
                            <span className="desktop-only ios-movement-foreign-inline">
                              <span className="expense-flag-badge">{foreignMeta.flag}</span>
                              <span>{travelSub} · {formatRelativeExpenseDate(g.fecha)}</span>
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="mobile-only">{formatCompactRelativeDate(g.fecha)}</span>
                            <span className="desktop-only">{formatRelativeExpenseDate(g.fecha)}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="icon-btn compact desktop-only row-edit-subtle"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingGasto(g);
                    }}
                    title="Editar o eliminar"
                  >
                    <Pencil size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {setIsCreating && (
          <button
            type="button"
            className="ios-add-cta-btn"
            style={{ marginTop: '0.85rem' }}
            onClick={() => setIsCreating(true)}
          >
            <Plus size={16} />
            <span>Añadir gasto</span>
          </button>
        )}
      </div>

      {/* Distribución por Categorías */}
      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: 0.16 }}
        className="glass-card chart-section"
      >
        <div className="card-title" style={{ marginBottom: '0.85rem' }}>Distribución por categorías</div>

        <div className="premium-chart-body">
          <div className="premium-chart-hero">
            <div className="premium-donut-wrap">
              <svg viewBox="-21 -21 42 42" className="premium-donut-svg">
                {chartData.length === 0 ? (
                  <circle
                    cx="0" cy="0" r="16"
                    fill="none"
                    stroke="var(--border-subtle)"
                    strokeWidth="3"
                  />
                ) : (
                  chartData.map((slice, i) => {
                    const isFocused = activeFocusSlice?.filterKey === slice.filterKey;
                    const isDimmed = hoveredSlice && hoveredSlice.filterKey !== slice.filterKey;
                    const hasMultiple = chartData.length > 1;
                    const dashLen = hasMultiple ? Math.max(0.8, slice.pct - 1.2) : slice.pct;

                    return (
                      <circle
                        key={i}
                        cx="0" cy="0" r="16"
                        fill="none"
                        stroke={slice.color}
                        strokeWidth={isFocused ? 3.8 : 3.0}
                        strokeLinecap={hasMultiple ? 'round' : 'butt'}
                        strokeDasharray={`${dashLen} ${100 - dashLen}`}
                        strokeDashoffset={slice.offset}
                        pathLength="100"
                        className="donut-segment"
                        style={{
                          opacity: isDimmed ? 0.3 : 1,
                          cursor: 'pointer'
                        }}
                        onMouseEnter={() => setHoveredSlice(slice)}
                        onMouseLeave={() => setHoveredSlice(null)}
                        onClick={() => {
                          setCategoryFilter(categoryFilter === slice.filterKey ? 'Todas' : slice.filterKey);
                          setSubCategoryFilter('Todas');
                        }}
                      />
                    );
                  })
                )}
              </svg>
              <div className="premium-donut-center tabular-nums">
                {activeFocusSlice ? `${activeFocusSlice.pct.toFixed(0)}%` : '0%'}
              </div>
            </div>

            <div className="premium-spotlight">
              <div className="premium-spotlight-label">
                {categoryFilter !== 'Todas'
                  ? 'Categoría filtrada'
                  : hoveredSlice
                    ? 'Explorando'
                    : 'Principal del mes'}
              </div>

              {activeFocusSlice ? (
                <>
                  <div className="premium-spotlight-cat">
                    <span className="legend-color" style={{ backgroundColor: activeFocusSlice.color, marginRight: 0 }} />
                    <span>{activeFocusSlice.name}</span>
                  </div>
                  <div className="premium-spotlight-amount tabular-nums">
                    ${Math.round(activeFocusSlice.value).toLocaleString('es-AR')}
                  </div>
                  <div className="premium-spotlight-meta tabular-nums">
                    {activeFocusSlice.pct.toFixed(1)}% de ${Math.round(totalMes).toLocaleString('es-AR')} · {chartData.length} {chartData.length === 1 ? 'categoría' : 'categorías'}
                  </div>
                </>
              ) : (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                  Sin gastos en este mes
                </div>
              )}
            </div>
          </div>

          {chartData.length > 0 && (
            <div className="premium-stacked-bar" aria-label="Proporción de gastos por categoría">
              {chartData.map((slice, i) => {
                const isSelected = categoryFilter === slice.filterKey;
                const isDimmed = categoryFilter !== 'Todas' && !isSelected;
                return (
                  <button
                    key={i}
                    type="button"
                    className={`premium-stacked-seg ${isSelected ? 'selected' : ''}`}
                    style={{
                      flexGrow: slice.pct,
                      backgroundColor: slice.color,
                      opacity: isDimmed ? 0.32 : 1
                    }}
                    title={`${slice.name}: ${slice.pct.toFixed(1)}% ($${Math.round(slice.value).toLocaleString('es-AR')})`}
                    onMouseEnter={() => setHoveredSlice(slice)}
                    onMouseLeave={() => setHoveredSlice(null)}
                    onClick={() => {
                      setCategoryFilter(categoryFilter === slice.filterKey ? 'Todas' : slice.filterKey);
                      setSubCategoryFilter('Todas');
                    }}
                  />
                );
              })}
            </div>
          )}

          <div className="premium-cat-list">
            {chartData.map((slice, i) => {
              const isHovered = hoveredSlice?.filterKey === slice.filterKey;
              const isSelected = categoryFilter === slice.filterKey;
              const isDimmed = hoveredSlice && !isHovered;

              return (
                <div
                  key={i}
                  className={`premium-cat-row ${isSelected ? 'selected' : ''}`}
                  onMouseEnter={() => setHoveredSlice(slice)}
                  onMouseLeave={() => setHoveredSlice(null)}
                  onClick={() => {
                    setCategoryFilter(categoryFilter === slice.filterKey ? 'Todas' : slice.filterKey);
                    setSubCategoryFilter('Todas');
                  }}
                  style={{
                    opacity: categoryFilter === 'Todas' ? (isDimmed ? 0.45 : 1) : (isSelected ? 1 : 0.42)
                  }}
                >
                  <div className="premium-cat-row-top">
                    <div className="premium-cat-left">
                      <span
                        className="premium-cat-dot"
                        style={{
                          backgroundColor: slice.color,
                          boxShadow: `0 0 0 3px ${slice.color}24`
                        }}
                      />
                      <span className="premium-cat-name">{slice.name}</span>
                    </div>
                    <div className="premium-cat-right tabular-nums">
                      <span className="premium-cat-pct-pill">{slice.pct.toFixed(0)}%</span>
                      <span className="premium-cat-amount">
                        ${slice.value.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                      </span>
                    </div>
                  </div>
                  <div className="premium-cat-bar-track">
                    <div
                      className="premium-cat-bar-fill"
                      style={{
                        width: `${Math.max(2, slice.pct)}%`,
                        backgroundColor: slice.color
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </motion.div>

      {/* Evolución Últimos 6 Meses */}
      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: 0.2 }}
        className="glass-card evolution-section"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div className="card-title">Evolución últimos 6 meses</div>
          {hoveredMonth ? (
            <div className="tabular-nums" style={{ fontSize: '0.75rem', color: 'var(--text-main)' }}>
              <b>{hoveredMonth.label} {hoveredMonth.year}:</b> ${hoveredMonth.total.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
              <span style={{ color: 'var(--text-muted)', marginLeft: '0.4rem' }}>
                (Déb ${hoveredMonth.total_debito.toLocaleString('es-AR', { maximumFractionDigits: 0 })} · TC ${hoveredMonth.total_tarjeta.toLocaleString('es-AR', { maximumFractionDigits: 0 })})
              </span>
            </div>
          ) : (
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Clic en un mes para navegar</div>
          )}
        </div>

        {monthSeries.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
            Cargando evolución mensual...
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${monthSeries.length}, 1fr)`, gap: '0.65rem', alignItems: 'end', height: '180px', paddingTop: '1rem' }}>
            {monthSeries.map((item) => {
              const isSelected = item.year === selectedYear && item.month === selectedMonth;
              const pct = Math.max(item.total > 0 ? 8 : 2, Math.round((item.total / maxMonthTotal) * 100));
              return (
                <div
                  key={`${item.year}-${item.month}`}
                  onMouseEnter={() => setHoveredMonth(item)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  onClick={() => onSelectMonth && onSelectMonth(item.year, item.month)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    height: '100%',
                    cursor: 'pointer',
                    gap: '0.4rem'
                  }}
                >
                  <div className="tabular-nums" style={{ fontSize: '0.68rem', color: isSelected ? 'var(--text-main)' : 'var(--text-muted)', fontWeight: isSelected ? 600 : 400 }}>
                    {item.total > 0 ? `$${item.total >= 1000 ? `${Math.round(item.total / 1000)}k` : Math.round(item.total)}` : '$0'}
                  </div>
                  <div style={{ width: '100%', maxWidth: '40px', height: '115px', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', background: 'var(--bg-elevated)', borderRadius: '6px', padding: '2px' }}>
                    <div
                      style={{
                        width: '100%',
                        height: `${pct}%`,
                        borderRadius: '4px',
                        background: isSelected ? 'var(--primary)' : 'var(--border-hover)',
                        transition: 'height 0.25s ease, background-color 0.15s ease'
                      }}
                    />
                  </div>
                  <div style={{ fontSize: '0.73rem', fontWeight: isSelected ? 600 : 400, color: isSelected ? 'var(--text-main)' : 'var(--text-muted)' }}>
                    {item.label}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </motion.div>

      {/* Presupuestos del Mes */}
      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: 0.24 }}
        className="glass-card budget-section"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem', gap: '0.5rem' }}>
          <div className="card-title">Presupuestos</div>
          <button
            type="button"
            className="secondary"
            onClick={onOpenBudgets}
            style={{ height: '28px', padding: '0 0.6rem', fontSize: '0.72rem' }}
          >
            Configurar
          </button>
        </div>

        {sortedBudgets.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '1.5rem 0.5rem', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
            <p style={{ marginBottom: '0.85rem', lineHeight: 1.45 }}>Sin topes configurados. Agregá presupuestos para recibir alertas al 80% y 100% por Telegram.</p>
            <button type="button" className="secondary" onClick={onOpenBudgets} style={{ height: '32px', fontSize: '0.78rem' }}>
              Crear presupuestos
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', maxHeight: '210px', overflowY: 'auto', paddingRight: '0.2rem' }}>
            {sortedBudgets.map(b => {
              const spent = b.categoria === '__GLOBAL__' ? totalMes : (categoryTotalsMap[b.categoria] || 0);
              const limit = parseFloat(b.monto_limite) || 1;
              const pct = (spent / limit) * 100;
              const barColor = pct >= 100 ? '#EF4444' : (pct >= 80 ? '#F59E0B' : '#22C55E');

              return (
                <div key={b.categoria}>
                  <div className="tabular-nums" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: '0.3rem', gap: '0.5rem' }}>
                    <span style={{ fontWeight: 500, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {getCatLabel(b.categoria)}
                    </span>
                    <span style={{ color: barColor, fontWeight: 600, flexShrink: 0 }}>
                      {Math.round(pct)}%
                    </span>
                  </div>
                  <div style={{ width: '100%', height: '4px', background: 'var(--border-subtle)', borderRadius: '999px', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.min(100, pct)}%`,
                        height: '100%',
                        background: barColor,
                        borderRadius: '999px',
                        transition: 'width 0.35s ease'
                      }}
                    />
                  </div>
                  <div className="tabular-nums" style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.25rem', display: 'flex', justifyContent: 'space-between' }}>
                    <span>${spent.toLocaleString('es-AR', { maximumFractionDigits: 0 })}</span>
                    <span>Tope ${limit.toLocaleString('es-AR', { maximumFractionDigits: 0 })}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </motion.div>
    </main>
  );
};

export default Dashboard;
