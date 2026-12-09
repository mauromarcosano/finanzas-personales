import React from 'react';
import { Wallet, CreditCard, TrendingUp, PieChart, Filter, AlertCircle, Plus, Pencil, Download, Search, X, Target, BarChart3, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactCountUp from 'react-countup';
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
  setIsCreating,
  setEditingGasto,
  handleDelete,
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

  return (
    <main className="bento-grid">
      {/* Metric Cards */}
      <motion.div 
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 24 }}
        className="glass-card card-total"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div className="card-title">
            <Wallet size={16} color="#8b5cf6" />
            Dinero Total Del Mes
          </div>
          {comp && comp.deltaPct !== null && comp.deltaPct !== undefined && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.15rem',
                fontSize: '0.72rem',
                fontWeight: 700,
                padding: '0.18rem 0.5rem',
                borderRadius: '999px',
                background: comp.deltaPct <= 0 ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                color: comp.deltaPct <= 0 ? '#4ade80' : '#f87171',
                border: `1px solid ${comp.deltaPct <= 0 ? 'rgba(34, 197, 94, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`
              }}
              title={`Mes anterior: $${(comp.previousTotal || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 })}`}
            >
              {comp.deltaPct > 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
              {comp.deltaPct > 0 ? `+${comp.deltaPct}%` : `${comp.deltaPct}%`} vs ant.
            </span>
          )}
        </div>
        <div className="card-value">
          <span className="currency">$</span>
          <CountUp end={totalMes} duration={1.5} separator="." />
        </div>
        {comp && comp.isCurrentMonth && comp.projectedTotal > 0 && (
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.55rem' }}>
            Proyección cierre: <b style={{ color: '#c4b5fd' }}>~${Math.round(comp.projectedTotal).toLocaleString('es-AR')}</b>
            <span style={{ opacity: 0.75 }}> (${Math.round(comp.dailyAvg).toLocaleString('es-AR')}/día)</span>
          </div>
        )}
      </motion.div>

      <motion.div 
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 24, delay: 0.05 }}
        className="glass-card card-tarjeta"
      >
        <div className="card-title" style={{color: '#f97316'}}>
          <CreditCard size={16} color="#f97316" />
          Consumo Tarjeta (Mes)
        </div>
        <div className="card-value">
          <span className="currency" style={{color: '#f97316'}}>$</span>
          <CountUp end={totalTarjeta} duration={1.5} separator="." />
        </div>
      </motion.div>

      <motion.div 
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 24, delay: 0.1 }}
        className="glass-card card-mayor" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <div style={{ flex: 1, minWidth: 0, paddingRight: '1rem' }}>
          <div className="card-title">
            <TrendingUp size={16} color="#ef4444" />
            Mayor Gasto del Mes
          </div>
          <div className="card-value" style={{ fontSize: '2.1rem', marginTop: '1rem' }}>
            {mayorGasto ? (
               <>
                 <span className="currency" style={{color: '#ef4444'}}>$</span>
                 <CountUp end={parseFloat(mayorGasto.monto)} duration={1.5} separator="." />
               </>
            ) : '-'}
          </div>
          {mayorGasto && <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.5rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{mayorGasto.descripcion} ({mayorGasto.categoria.replace(/_/g, ' ')})</div>}
        </div>
        
        {mayorGasto && (
          <div style={{ width: '100px', flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            {(() => {
               const pct = totalMes > 0 ? (parseFloat(mayorGasto.monto) / totalMes) * 100 : 0;
               const radius = 40;
               const circumference = Math.PI * radius;
               const dashOffset = circumference - (Math.min(pct, 100) / 100) * circumference;
               return (
                 <svg viewBox="0 0 100 55" style={{ width: '100%', height: 'auto', overflow: 'visible' }}>
                   <path d="M 10 50 A 40 40 0 0 1 90 50" fill="none" stroke="rgba(239, 68, 68, 0.15)" strokeWidth="8" strokeLinecap="round" />
                   <path 
                     d="M 10 50 A 40 40 0 0 1 90 50" 
                     fill="none" 
                     stroke="#ef4444" 
                     strokeWidth="8" 
                     strokeLinecap="round" 
                     strokeDasharray={circumference} 
                     strokeDashoffset={dashOffset} 
                     style={{ transition: 'stroke-dashoffset 1s cubic-bezier(0.4, 0, 0.2, 1)', filter: 'drop-shadow(0 0 6px rgba(239, 68, 68, 0.6))' }}
                   />
                   <text x="50" y="42" textAnchor="middle" fill="#ef4444" fontSize="20" fontWeight="800">
                     {pct.toFixed(1)}%
                   </text>
                 </svg>
               )
            })()}
            <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', textAlign: 'center', marginTop: '4px', fontWeight: 600 }}>DEL MES</div>
          </div>
        )}
      </motion.div>

      {/* Chart Section */}
      <motion.div 
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 24, delay: 0.15 }}
        className="glass-card chart-section"
      >
        <div className="card-title mb-4">
          <PieChart size={16} color="#8b5cf6" />
          Distribución por Categorías
        </div>
        <div className="chart-container">
          <svg viewBox="-22 -22 44 44" className="donut-chart">
            {chartData.length === 0 ? (
              <circle
                cx="0" cy="0" r="15.9155"
                fill="none"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="5.5"
              />
            ) : (
              chartData.map((slice, i) => {
                const isHovered = hoveredSlice?.filterKey === slice.filterKey;
                const isDimmed = hoveredSlice && !isHovered;
                const isSelected = categoryFilter === slice.filterKey;

                return (
                  <circle
                    key={i}
                    cx="0" cy="0" r="15.9155"
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={isHovered ? 7 : 5.5}
                    strokeDasharray={`${slice.pct} ${100 - slice.pct}`}
                    strokeDashoffset={slice.offset}
                    className="donut-segment"
                    style={{
                      opacity: isDimmed ? 0.35 : 1,
                      filter: isHovered ? `drop-shadow(0 0 10px ${slice.color}bb)` : isSelected ? `drop-shadow(0 0 4px ${slice.color}66)` : 'none',
                      transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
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
                  $<CountUp end={hoveredSlice.value} duration={0.5} separator="." />
                </div>
                <div 
                  className="center-badge" 
                  style={{ 
                    backgroundColor: `${hoveredSlice.color}25`, 
                    color: hoveredSlice.color, 
                    borderColor: `${hoveredSlice.color}55` 
                  }}
                >
                  {hoveredSlice.pct.toFixed(1)}% del total
                </div>
              </>
            ) : (
              <>
                <div className="center-cat-name">Gastos Totales</div>
                <div className="center-amount">
                  $<CountUp end={totalMes} duration={1.5} separator="." />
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
                className="legend-item" 
                key={i}
                onMouseEnter={() => setHoveredSlice(slice)}
                onMouseLeave={() => setHoveredSlice(null)}
                onClick={() => {
                  setCategoryFilter(categoryFilter === slice.filterKey ? 'Todas' : slice.filterKey);
                  setSubCategoryFilter('Todas');
                }}
                style={{ 
                  cursor: 'pointer', 
                  opacity: categoryFilter === 'Todas' ? (isDimmed ? 0.35 : 1) : (isSelected ? 1 : 0.3),
                  transition: 'all 0.2s ease',
                  padding: '0.35rem 0.6rem',
                  borderRadius: '0.5rem',
                  background: isHovered || isSelected ? 'rgba(255,255,255,0.08)' : 'transparent',
                  border: isHovered ? `1px solid ${slice.color}66` : '1px solid transparent',
                  transform: isHovered ? 'translateX(4px)' : 'none'
                }}
              >
                <div className="legend-name">
                  <div 
                    className="legend-color" 
                    style={{ 
                      backgroundColor: slice.color, 
                      boxShadow: isHovered ? `0 0 8px ${slice.color}` : 'none' 
                    }}
                  ></div>
                  <span>{slice.name}</span>
                  {isSelected && <Filter size={12} style={{marginLeft: '0.25rem', color: slice.color}} />}
                </div>
                <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>({slice.pct.toFixed(0)}%)</span>
                  <span>${slice.value.toLocaleString('es-AR', { maximumFractionDigits: 0 })}</span>
                </div>
              </div>
            );
          })}
        </div>
      </motion.div>

      {/* List Section */}
      <motion.div 
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 24, delay: 0.2 }}
        className="glass-card list-section"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div className="card-title" style={{ marginBottom: 0 }}>Últimos Gastos Registrados</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
            <button 
              onClick={handleExportCsv}
              className="secondary" 
              title="Descargar gastos del mes en CSV (Excel)"
              style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', padding: '0.5rem 0.85rem', fontSize: '0.75rem' }}
            >
              <Download size={14} /> Exportar CSV
            </button>
            <button 
              onClick={() => setIsCreating(true)}
              className="primary" 
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1rem', fontSize: '0.75rem' }}
            >
              <Plus size={14} /> Nuevo Gasto
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
          <div style={{ position: 'relative', flex: '1 1 190px', minWidth: '170px' }}>
            <Search size={14} color="var(--text-muted)" style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
            <input
              type="text"
              placeholder="Buscar gasto o destinatario..."
              value={searchQuery}
              onChange={e => setSearchQuery && setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                background: 'rgba(15, 23, 42, 0.55)',
                color: 'var(--text-main)',
                border: '1px solid var(--border-color)',
                borderRadius: '0.5rem',
                padding: '0.35rem 1.8rem 0.35rem 2rem',
                fontSize: '0.78rem',
                outline: 'none'
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery && setSearchQuery('')}
                title="Limpiar búsqueda"
                style={{ position: 'absolute', right: '0.45rem', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <Filter size={14} color="var(--text-muted)" />
          <select 
            style={{ background: 'transparent', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '0.5rem', padding: '0.32rem 0.5rem', fontSize: '0.75rem', outline: 'none' }}
            value={categoryFilter}
            onChange={e => {
              setCategoryFilter(e.target.value);
              setSubCategoryFilter('Todas');
            }}
            title="Categoría"
          >
            <option value="Todas" style={{ background: '#0f172a' }}>Todas (Cat)</option>
            {uniqueCategories.map(cat => (
              <option key={cat} value={cat} style={{ background: '#0f172a' }}>{cat.replace(/_/g, ' ')}</option>
            ))}
          </select>
          
          <select 
            style={{ background: 'transparent', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '0.5rem', padding: '0.32rem 0.5rem', fontSize: '0.75rem', outline: 'none' }}
            value={subCategoryFilter}
            onChange={e => setSubCategoryFilter(e.target.value)}
            title="Subcategoría"
            disabled={uniqueSubCategories.length === 0}
          >
            <option value="Todas" style={{ background: '#0f172a' }}>Todas (Sub)</option>
            {uniqueSubCategories.map(subcat => (
              <option key={subcat} value={subcat} style={{ background: '#0f172a' }}>{subcat.replace(/_/g, ' ')}</option>
            ))}
          </select>
          
          <select 
            style={{ background: 'transparent', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '0.5rem', padding: '0.32rem 0.5rem', fontSize: '0.75rem', outline: 'none' }}
            value={paymentMethodFilter}
            onChange={e => setPaymentMethodFilter(e.target.value)}
            title="Método de Pago"
          >
            <option value="Todos" style={{ background: '#0f172a' }}>Todos (Pagos)</option>
            <option value="Debito_Efectivo" style={{ background: '#0f172a' }}>💵 Débito/Efectivo</option>
            <option value="Tarjeta_Credito" style={{ background: '#0f172a' }}>💳 Tarjeta de Créd.</option>
          </select>

          <select
            style={{ background: 'transparent', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '0.5rem', padding: '0.32rem 0.5rem', fontSize: '0.75rem', outline: 'none' }}
            value={sortBy}
            onChange={e => setSortBy && setSortBy(e.target.value)}
            title="Ordenar"
          >
            <option value="date_desc" style={{ background: '#0f172a' }}>Fecha ↓</option>
            <option value="amount_desc" style={{ background: '#0f172a' }}>Monto ↓</option>
            <option value="amount_asc" style={{ background: '#0f172a' }}>Monto ↑</option>
          </select>
        </div>

        {hasActiveFilters && (
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            padding: '0.5rem 0.85rem',
            marginBottom: '0.85rem',
            borderRadius: '0.65rem',
            background: 'rgba(139, 92, 246, 0.12)',
            border: '1px solid rgba(139, 92, 246, 0.3)',
            fontSize: '0.8rem',
            flexWrap: 'wrap'
          }}>
            <span>
              Mostrando <b>{filteredGastos.length}</b> {filteredGastos.length === 1 ? 'gasto' : 'gastos'} • Subtotal filtrado: <b style={{ color: '#c4b5fd' }}>${filteredSubtotal.toLocaleString('es-AR', { maximumFractionDigits: 0 })}</b>
            </span>
            <button
              type="button"
              onClick={handleClearFilters}
              style={{
                background: 'rgba(255,255,255,0.08)',
                border: '1px solid rgba(255,255,255,0.15)',
                color: '#e2e8f0',
                padding: '0.2rem 0.55rem',
                borderRadius: '0.4rem',
                fontSize: '0.72rem',
                cursor: 'pointer'
              }}
            >
              Limpiar
            </button>
          </div>
        )}
        
        {filteredGastos.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
            <AlertCircle size={48} style={{ margin: '0 auto 1rem', opacity: 0.5 }} />
            <p>No hay gastos registrados para este mes/filtro.<br/>Enviá un mensaje por Telegram para empezar.</p>
          </div>
        ) : (
          <div className="expense-list">
            <AnimatePresence>
            {filteredGastos.map(g => (
              <motion.div 
                layout="position"
                initial={{ opacity: 0, y: 20, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95, y: -20 }}
                transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                className="expense-item" 
                key={g.id}
              >
                <div className="expense-info">
                    <div className="expense-desc">
                      {g.descripcion} {g.metodo_pago === 'Tarjeta_Credito' && <span title="Tarjeta de Crédito" style={{fontSize:'0.8rem'}}>💳</span>}
                    </div>
                    <span 
                    className="expense-cat"
                    style={{ 
                      cursor: 'pointer', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '4px',
                      background: categoryFilter !== 'Todas' && g.categoria === categoryFilter ? 'rgba(139, 92, 246, 0.2)' : 'rgba(255,255,255,0.05)',
                      border: categoryFilter !== 'Todas' && g.categoria === categoryFilter ? '1px solid rgba(139, 92, 246, 0.4)' : '1px solid transparent'
                    }}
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
                    title="Haz clic para filtrar por esta categoría/subcategoría"
                  >
                    {g.categoria.replace(/_/g, ' ')} 
                    {g.subcategoria && g.subcategoria !== 'Otros' && <span style={{ opacity: 0.7, fontSize: '0.7rem' }}> - {g.subcategoria.replace(/_/g, ' ')}</span>}
                    {categoryFilter !== 'Todas' && g.categoria === categoryFilter && <Filter size={10} />}
                  </span>
                </div>
                
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                  <div className="expense-amount">
                    <span>${parseFloat(g.monto).toLocaleString('es-AR', { maximumFractionDigits: 0 })}</span>
                    <span className="expense-date">{new Date(g.fecha).toLocaleDateString('es-AR', { month: 'short', day: 'numeric' })}</span>
                  </div>
                  <div className="actions">
                    <button className="icon-btn edit" onClick={() => setEditingGasto(g)} title="Editar o Eliminar Gasto">
                      <Pencil size={18} />
                    </button>
                  </div>
                </div>
              </motion.div>
            ))}
            </AnimatePresence>
          </div>
        )}
      </motion.div>

      {/* Evolución Últimos 6 Meses */}
      <motion.div
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 24, delay: 0.25 }}
        className="glass-card evolution-section"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div className="card-title" style={{ marginBottom: 0 }}>
            <BarChart3 size={16} color="#14b8a6" />
            Evolución Últimos 6 Meses
          </div>
          {hoveredMonth ? (
            <div style={{ fontSize: '0.76rem', color: '#e2e8f0', background: 'rgba(20, 184, 166, 0.14)', border: '1px solid rgba(20, 184, 166, 0.3)', padding: '0.25rem 0.65rem', borderRadius: '999px' }}>
              <b>{hoveredMonth.label} {hoveredMonth.year}:</b> ${hoveredMonth.total.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
              <span style={{ color: 'var(--text-muted)', marginLeft: '0.4rem' }}>
                (💵 ${hoveredMonth.total_debito.toLocaleString('es-AR', { maximumFractionDigits: 0 })} • 💳 ${hoveredMonth.total_tarjeta.toLocaleString('es-AR', { maximumFractionDigits: 0 })} • {hoveredMonth.count} reg.)
              </span>
            </div>
          ) : (
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Hacé clic en un mes para verlo</div>
          )}
        </div>

        {monthSeries.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            Cargando evolución mensual...
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${monthSeries.length}, 1fr)`, gap: '0.75rem', alignItems: 'end', height: '190px', paddingTop: '1.25rem' }}>
            {monthSeries.map((item) => {
              const isSelected = item.year === selectedYear && item.month === selectedMonth;
              const pct = Math.max(item.total > 0 ? 8 : 3, Math.round((item.total / maxMonthTotal) * 100));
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
                  <div style={{ fontSize: '0.68rem', color: isSelected ? '#c4b5fd' : 'var(--text-muted)', fontWeight: isSelected ? 700 : 500 }}>
                    {item.total > 0 ? `$${item.total >= 1000 ? `${Math.round(item.total / 1000)}k` : Math.round(item.total)}` : '$0'}
                  </div>
                  <div style={{ width: '100%', maxWidth: '46px', height: '125px', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', background: 'rgba(255,255,255,0.03)', borderRadius: '0.55rem', padding: '3px' }}>
                    <div
                      style={{
                        width: '100%',
                        height: `${pct}%`,
                        borderRadius: '0.4rem',
                        background: isSelected
                          ? 'linear-gradient(180deg, #a78bfa 0%, #7c3aed 100%)'
                          : 'linear-gradient(180deg, #2dd4bf 0%, #0d9488 100%)',
                        boxShadow: isSelected ? '0 0 14px rgba(139, 92, 246, 0.5)' : 'none',
                        transition: 'all 0.3s ease'
                      }}
                    />
                  </div>
                  <div style={{ fontSize: '0.75rem', fontWeight: isSelected ? 700 : 500, color: isSelected ? '#fff' : 'var(--text-muted)' }}>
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
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 24, delay: 0.3 }}
        className="glass-card budget-section"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.5rem' }}>
          <div className="card-title" style={{ marginBottom: 0 }}>
            <Target size={16} color="#8b5cf6" />
            Presupuestos
          </div>
          <button
            type="button"
            className="secondary"
            onClick={onOpenBudgets}
            style={{ padding: '0.32rem 0.65rem', fontSize: '0.73rem' }}
          >
            Configurar
          </button>
        </div>

        {sortedBudgets.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '1.5rem 0.5rem', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
            <p style={{ marginBottom: '0.85rem' }}>Todavía no definiste topes mensuales. Configuralos para recibir alertas al 80% y 100% por Telegram.</p>
            <button type="button" className="primary" onClick={onOpenBudgets} style={{ fontSize: '0.78rem', padding: '0.45rem 0.9rem' }}>
              Crear Presupuestos
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', maxHeight: '220px', overflowY: 'auto', paddingRight: '0.2rem' }}>
            {sortedBudgets.map(b => {
              const spent = b.categoria === '__GLOBAL__' ? totalMes : (categoryTotalsMap[b.categoria] || 0);
              const limit = parseFloat(b.monto_limite) || 1;
              const pct = (spent / limit) * 100;
              const barColor = pct >= 100 ? '#ef4444' : (pct >= 80 ? '#f59e0b' : '#22c55e');

              return (
                <div key={b.categoria}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: '0.3rem', gap: '0.5rem' }}>
                    <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {getCatLabel(b.categoria)}
                    </span>
                    <span style={{ color: barColor, fontWeight: 700, flexShrink: 0 }}>
                      {Math.round(pct)}%
                    </span>
                  </div>
                  <div style={{ width: '100%', height: '8px', background: 'rgba(255,255,255,0.08)', borderRadius: '999px', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.min(100, pct)}%`,
                        height: '100%',
                        background: barColor,
                        borderRadius: '999px',
                        transition: 'width 0.4s ease'
                      }}
                    />
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.25rem', display: 'flex', justifyContent: 'space-between' }}>
                    <span>${spent.toLocaleString('es-AR', { maximumFractionDigits: 0 })}</span>
                    <span>Tope: ${limit.toLocaleString('es-AR', { maximumFractionDigits: 0 })}</span>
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
