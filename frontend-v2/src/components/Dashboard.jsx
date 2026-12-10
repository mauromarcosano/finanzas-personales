import React from 'react';
import { CreditCard, AlertCircle, Pencil, Download, Search, X, ArrowUpRight, ArrowDownRight, SlidersHorizontal, ChevronRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactCountUp from 'react-countup';
import BankBadge from './BankBadge';
import { getCurrencyMeta, formatTravelSubtitle } from '../services/currencyService';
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
  onSelectMonth,
  presupuestos = [],
  categoryTotalsMap = {},
  categoriasConfig = [],
  onOpenBudgets,
  onOpenTarjetas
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
  const mayorPct = mayorGasto && totalMes > 0 ? (parseFloat(mayorGasto.monto) / totalMes) * 100 : 0;
  const activeFocusSlice = hoveredSlice || chartData.find(s => s.filterKey === categoryFilter) || chartData[0] || null;

  return (
    <main className="bento-grid">
      {/* KPI 1: Dinero Total del Mes */}
      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
        className="glass-card card-total"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div className="card-title">Dinero total del mes</div>
          {comp && comp.deltaPct !== null && comp.deltaPct !== undefined && (
            <span
              className={`tabular-nums kpi-delta-badge ${comp.deltaPct <= 0 ? 'down' : 'up'}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.15rem',
                fontSize: '0.72rem',
                fontWeight: 500,
                padding: '0.15rem 0.5rem',
                borderRadius: '999px'
              }}
              title={`Mes anterior: $${(comp.previousTotal || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 })}`}
            >
              {comp.deltaPct > 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
              {comp.deltaPct > 0 ? `+${comp.deltaPct}%` : `${comp.deltaPct}%`} vs ant.
            </span>
          )}
        </div>
        <div className="card-value">
          <span className="currency">$</span>
          <CountUp end={totalMes} duration={0.9} separator="." />
        </div>
        <div className="tabular-nums" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.6rem' }}>
          {comp && comp.isCurrentMonth && comp.projectedTotal > 0 ? (
            <>
              Proyección cierre: <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>~${Math.round(comp.projectedTotal).toLocaleString('es-AR')}</span>
              <span> · ${Math.round(comp.dailyAvg).toLocaleString('es-AR')}/día</span>
            </>
          ) : (
            <span>Total acumulado del período</span>
          )}
        </div>
      </motion.div>

      {/* KPI 2: Consumo Tarjeta */}
      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: 0.04 }}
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
          <div className="card-title">Consumo tarjeta (mes)</div>
          <ChevronRight size={14} className="kpi-nav-chevron" />
        </div>
        <div className="card-value">
          <span className="currency">$</span>
          <CountUp end={totalTarjeta} duration={0.9} separator="." />
        </div>
        <div className="tabular-nums" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.6rem' }}>
          {tarjetaShare.toFixed(1)}% del gasto total del mes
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
          <div className="card-title">Mayor gasto del mes</div>
          {mayorGasto && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', flexShrink: 0 }}>
              <span className="tabular-nums" style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                {mayorPct.toFixed(1)}%
              </span>
              <ChevronRight size={14} className="kpi-nav-chevron" />
            </div>
          )}
        </div>
        <div className="card-value">
          {mayorGasto ? (
            <>
              <span className="currency">$</span>
              <CountUp end={parseFloat(mayorGasto.monto)} duration={0.9} separator="." />
            </>
          ) : '—'}
        </div>
        {mayorGasto ? (
          <div style={{ marginTop: '0.6rem' }}>
            <div style={{ width: '100%', height: '3px', background: 'var(--border-subtle)', borderRadius: '999px', overflow: 'hidden', marginBottom: '0.45rem' }}>
              <div style={{ width: `${Math.min(100, mayorPct)}%`, height: '100%', background: 'var(--primary)', borderRadius: '999px', transition: 'width 0.5s ease' }} />
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {mayorGasto.descripcion} · {(mayorGasto.categoria || 'Otros').replace(/_/g, ' ')}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.6rem' }}>Sin registros aún</div>
        )}
      </motion.div>

      {/* Distribución por Categorías */}
      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: 0.12 }}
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

      {/* Últimos Gastos Registrados (Flat Structured Rows) */}
      <motion.div
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: 0.16 }}
        className="glass-card list-section"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div className="card-title">Últimos gastos registrados</div>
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

        {/* Compact Single-Row Filter Toolbar (h-9) */}
        <div className="filter-toolbar">
          <div className="filter-search-row">
            <div className="filter-search-wrap">
              <Search size={13} color="var(--text-muted)" style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
              <input
                type="text"
                className="filter-input"
                placeholder="Buscar gasto o destinatario..."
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
            borderRadius: '8px',
            background: 'rgba(255, 255, 255, 0.03)',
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
          <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
            <AlertCircle size={32} style={{ margin: '0 auto 0.75rem', opacity: 0.45 }} />
            <p style={{ fontSize: '0.85rem' }}>No hay gastos para este período o filtro.</p>
          </div>
        ) : (
          <div className="expense-table">
            <AnimatePresence initial={false}>
              {filteredGastos.map(g => {
                const isCatActive = categoryFilter !== 'Todas' && g.categoria === categoryFilter;
                const isForeign = g.moneda_origen && g.moneda_origen !== 'ARS';
                const foreignMeta = isForeign ? getCurrencyMeta(g.moneda_origen) : null;
                const travelSub = isForeign ? formatTravelSubtitle(g) : null;
                return (
                  <motion.div
                    layout="position"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    id={`expense-row-${g.id}`}
                    className={`expense-row ${highlightedGastoId === g.id ? 'expense-row-highlighted' : ''}`}
                    key={g.id}
                  >
                    <div className="expense-row-left">
                      {isForeign && (
                        <span className="expense-flag-badge" title={`${foreignMeta.label}${g.billetera_viaje ? ` · ${g.billetera_viaje}` : ''}`}>
                          {foreignMeta.flag}
                        </span>
                      )}
                      <span className="expense-row-title">{g.descripcion}</span>
                      {g.metodo_pago === 'Tarjeta_Credito' && (
                        g.tarjeta_banco
                          ? <BankBadge banco={g.tarjeta_banco} nombre={g.tarjeta_nombre} size={15} />
                          : <CreditCard size={13} color="#71717A" title="Tarjeta de Crédito" style={{ flexShrink: 0 }} />
                      )}
                      <button
                        type="button"
                        className={`expense-row-pill ${isCatActive ? 'active' : ''}`}
                        onClick={() => {
                          if (categoryFilter === g.categoria && subCategoryFilter === g.subcategoria) {
                            setCategoryFilter('Todas');
                            setSubCategoryFilter('Todas');
                          } else if (categoryFilter === g.categoria) {
                            setSubCategoryFilter(g.subcategoria || 'Todas');
                          } else {
                            setCategoryFilter(g.categoria);
                            setSubCategoryFilter('Todas');
                          }
                        }}
                        title="Filtrar por esta categoría"
                      >
                        {(g.categoria || 'Otros').replace(/_/g, ' ')}
                        {g.subcategoria && g.subcategoria !== 'Otros' && (
                          <span style={{ color: 'var(--text-muted)' }}> / {g.subcategoria.replace(/_/g, ' ')}</span>
                        )}
                      </button>
                    </div>

                    <div className="expense-row-right">
                      <span className="expense-row-date">
                        {new Date(g.fecha).toLocaleDateString('es-AR', { month: 'short', day: 'numeric' })}
                      </span>
                      <div className="expense-amount-stack">
                        <span className="expense-row-amount">
                          ${parseFloat(g.monto).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                        </span>
                        {travelSub && (
                          <span className="expense-origin-sub tabular-nums">
                            {travelSub}
                          </span>
                        )}
                      </div>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="icon-btn compact"
                          onClick={() => setEditingGasto(g)}
                          title="Editar o eliminar"
                        >
                          <Pencil size={14} />
                        </button>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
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
                  <div style={{ width: '100%', maxWidth: '40px', height: '115px', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', background: 'rgba(255,255,255,0.02)', borderRadius: '6px', padding: '2px' }}>
                    <div
                      style={{
                        width: '100%',
                        height: `${pct}%`,
                        borderRadius: '4px',
                        background: isSelected ? '#5E6AD2' : '#27272A',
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
                  <div style={{ width: '100%', height: '4px', background: 'rgba(255,255,255,0.07)', borderRadius: '999px', overflow: 'hidden' }}>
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
