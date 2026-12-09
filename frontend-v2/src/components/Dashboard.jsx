import React from 'react';
import { CreditCard, AlertCircle, Pencil, Download, Search, X, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactCountUp from 'react-countup';
import BankBadge from './BankBadge';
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
  onOpenBudgets
}) => {
  const [hoveredSlice, setHoveredSlice] = React.useState(null);
  const [hoveredMonth, setHoveredMonth] = React.useState(null);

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
              className="tabular-nums"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.15rem',
                fontSize: '0.72rem',
                fontWeight: 500,
                padding: '0.15rem 0.5rem',
                borderRadius: '999px',
                background: comp.deltaPct <= 0 ? 'rgba(34, 197, 94, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                color: comp.deltaPct <= 0 ? '#4ADE80' : '#F87171'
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
        className="glass-card card-tarjeta"
      >
        <div className="card-title">Consumo tarjeta (mes)</div>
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
        className="glass-card card-mayor"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
          <div className="card-title">Mayor gasto del mes</div>
          {mayorGasto && (
            <span className="tabular-nums" style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
              {mayorPct.toFixed(1)}% del mes
            </span>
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
            <div style={{ width: '100%', height: '3px', background: 'rgba(255, 255, 255, 0.07)', borderRadius: '999px', overflow: 'hidden', marginBottom: '0.45rem' }}>
              <div style={{ width: `${Math.min(100, mayorPct)}%`, height: '100%', background: '#5E6AD2', borderRadius: '999px', transition: 'width 0.5s ease' }} />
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
        <div className="card-title" style={{ marginBottom: '0.75rem' }}>Distribución por categorías</div>
        <div className="chart-container">
          <svg viewBox="-21 -21 42 42" className="donut-chart">
            {chartData.length === 0 ? (
              <circle
                cx="0" cy="0" r="16.5"
                fill="none"
                stroke="rgba(255,255,255,0.06)"
                strokeWidth="2.6"
              />
            ) : (
              chartData.map((slice, i) => {
                const isHovered = hoveredSlice?.filterKey === slice.filterKey;
                const isDimmed = hoveredSlice && !isHovered;

                return (
                  <circle
                    key={i}
                    cx="0" cy="0" r="16.5"
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={isHovered ? 3.5 : 2.6}
                    strokeDasharray={`${slice.pct} ${100 - slice.pct}`}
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

          <div className="chart-center-info">
            {hoveredSlice ? (
              <>
                <div className="center-cat-name" style={{ color: hoveredSlice.color }}>
                  {hoveredSlice.name}
                </div>
                <div className="center-amount">
                  $<CountUp end={hoveredSlice.value} duration={0.4} separator="." />
                </div>
                <div className="center-badge">
                  {hoveredSlice.pct.toFixed(1)}%
                </div>
              </>
            ) : (
              <>
                <div className="center-cat-name">Total</div>
                <div className="center-amount">
                  $<CountUp end={totalMes} duration={0.9} separator="." />
                </div>
                <div className="center-badge">
                  {chartData.length} {chartData.length === 1 ? 'categoría' : 'categorías'}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="chart-legend">
          {chartData.map((slice, i) => {
            const isHovered = hoveredSlice?.filterKey === slice.filterKey;
            const isSelected = categoryFilter === slice.filterKey;
            const isDimmed = hoveredSlice && !isHovered;

            return (
              <div
                className={`legend-item ${isSelected ? 'selected' : ''}`}
                key={i}
                onMouseEnter={() => setHoveredSlice(slice)}
                onMouseLeave={() => setHoveredSlice(null)}
                onClick={() => {
                  setCategoryFilter(categoryFilter === slice.filterKey ? 'Todas' : slice.filterKey);
                  setSubCategoryFilter('Todas');
                }}
                style={{
                  opacity: categoryFilter === 'Todas' ? (isDimmed ? 0.35 : 1) : (isSelected ? 1 : 0.35)
                }}
              >
                <div className="legend-name">
                  <span className="legend-color" style={{ backgroundColor: slice.color }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{slice.name}</span>
                </div>
                <div className="tabular-nums" style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexShrink: 0 }}>
                  <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', minWidth: '32px', textAlign: 'right' }}>
                    {slice.pct.toFixed(0)}%
                  </span>
                  <span style={{ fontWeight: 500, color: 'var(--text-main)', minWidth: '72px', textAlign: 'right' }}>
                    ${slice.value.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                  </span>
                </div>
              </div>
            );
          })}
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
            className="secondary"
            title="Descargar gastos del mes en CSV"
            style={{ height: '30px', padding: '0 0.7rem', fontSize: '0.75rem' }}
          >
            <Download size={13} /> Exportar CSV
          </button>
        </div>

        {/* Compact Single-Row Filter Toolbar (h-9) */}
        <div className="filter-toolbar">
          <div className="filter-search-wrap">
            <Search size={13} color="#71717A" style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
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
                style={{ position: 'absolute', right: '0.5rem', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: '#71717A', cursor: 'pointer', display: 'flex' }}
              >
                <X size={13} />
              </button>
            )}
          </div>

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
                return (
                  <motion.div
                    layout="position"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="expense-row"
                    key={g.id}
                  >
                    <div className="expense-row-left">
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
                      <span className="expense-row-amount">
                        ${parseFloat(g.monto).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                      </span>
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
