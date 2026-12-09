import React, { useState, useEffect, useMemo } from 'react';
import { CreditCard, Plus, Calendar, Clock, CheckCircle2, Trash2, Zap, Pencil } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactCountUp from 'react-countup';
const CountUp = ReactCountUp.default || ReactCountUp;
import confetti from 'canvas-confetti';
import { toast } from 'sonner';
import { API_BASE } from '../config';

const API_URL = `${API_BASE}/api`;

const TarjetasBandeja = ({ cuotasPendientes, fetchCuotas, setIsCreating, currentDate, suscripciones = [], fetchSuscripciones }) => {
  const [config, setConfig] = useState({ fecha_cierre: '', fecha_vencimiento: '' });
  const [isConfiguring, setIsConfiguring] = useState(false);
  const [isLiquidating, setIsLiquidating] = useState(false);
  const [editingItem, setEditingItem] = useState(null);

  useEffect(() => {
    fetchConfig();
    if (fetchSuscripciones) fetchSuscripciones();
  }, []);

  const fetchConfig = async () => {
    try {
      const res = await fetch(`${API_URL}/tarjeta_config`);
      if (res.ok) {
        setConfig(await res.json());
      }
    } catch (e) { console.error(e); }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const updated = {
      fecha_cierre: formData.get('fecha_cierre'),
      fecha_vencimiento: formData.get('fecha_vencimiento')
    };
    try {
      const res = await fetch(`${API_URL}/tarjeta_config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated)
      });
      if (res.ok) {
        const data = await res.json();
        setConfig({
          fecha_cierre: data.fecha_cierre || updated.fecha_cierre,
          fecha_vencimiento: data.fecha_vencimiento || updated.fecha_vencimiento
        });
        setIsConfiguring(false);
        toast.success('Fechas de tarjeta actualizadas');
      } else {
        toast.error('Error al guardar fechas de tarjeta');
      }
    } catch (err) {
      console.error(err);
      toast.error('Error de conexión al guardar fechas');
    }
  };

  const handleDeleteSuscripcion = async (id) => {
    if (!window.confirm('¿Eliminar esta suscripción recurrente?')) return;
    try {
      const res = await fetch(`${API_URL}/suscripciones/${id}`, { method: 'DELETE' });
      if (res.ok) {
        if (fetchSuscripciones) fetchSuscripciones();
        toast.success('Suscripción eliminada');
      }
    } catch (e) { console.error(e); }
  };

  const handleDeleteCuota = async (id) => {
    if (!window.confirm('¿Estás seguro de eliminar esta compra de tarjeta y todas sus cuotas?')) return;
    try {
      const res = await fetch(`${API_URL}/cuotas/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setEditingItem(null);
        fetchCuotas();
        toast.success('Compra eliminada');
      }
    } catch (e) { console.error(e); }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const data = {
      descripcion: formData.get('descripcion'),
      monto: parseFloat(formData.get('monto'))
    };

    try {
      const endpoint = editingItem.tipo === 'cuota' ? `${API_URL}/cuotas/${editingItem.id}` : `${API_URL}/suscripciones/${editingItem.id}`;
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      if (res.ok) {
        setEditingItem(null);
        if (editingItem.tipo === 'cuota') fetchCuotas();
        else if (fetchSuscripciones) fetchSuscripciones();
        toast.success('Actualizado');
      }
    } catch (err) { console.error(err); }
  };

  const handleLiquidarMes = async () => {
    if (!window.confirm('¿Estás seguro que querés liquidar todo el resumen actual? Se moverán a Gastos y se generarán las próximas cuotas.')) return;
    setIsLiquidating(true);
    try {
      const cuotasIds = cuotasActivas.map(c => c.cuota_id);
      const res = await fetch(`${API_URL}/cuotas/liquidar_mes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cuotasIds })
      });
      if (res.ok) {
        confetti({
          particleCount: 80,
          spread: 60,
          origin: { y: 0.6 },
          colors: ['#22c55e', '#5E6AD2', '#FAFAFA']
        });
        toast.success('Resumen liquidado. Las fechas de cierre se adelantaron al próximo mes.');
        fetchCuotas();
        fetchConfig();
      } else {
        toast.error('Error liquidando resumen');
      }
    } catch (e) {
      console.error(e);
      toast.error('Error de conexión');
    } finally {
      setIsLiquidating(false);
    }
  };

  const selectedYear = currentDate ? currentDate.getFullYear() : new Date().getFullYear();
  const selectedMonth = currentDate ? currentDate.getMonth() : new Date().getMonth();

  const parseLocalDate = (dateVal) => {
    if (!dateVal) return new Date();
    if (dateVal instanceof Date) return dateVal;
    const dateStr = String(dateVal);
    if (/^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
      const parts = dateStr.split(/[-T :]/);
      return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 12, 0, 0);
    }
    return new Date(dateStr);
  };

  const getCuotaYearMonth = (fechaCompraStr, numeroCuota, cuotaInicial = 1) => {
    const fc = parseLocalDate(fechaCompraStr);
    const offset = numeroCuota - (cuotaInicial || 1);
    const targetDate = new Date(fc.getFullYear(), fc.getMonth() + offset, 15);
    return { year: targetDate.getFullYear(), month: targetDate.getMonth() };
  };

  const cuotasPorCompra = {};
  const today = new Date();
  const isCurrentCalendarMonth = (selectedYear === today.getFullYear() && selectedMonth === today.getMonth());

  cuotasPendientes.forEach(c => {
    if (c.estado !== 'Pendiente') return;
    const { year, month } = getCuotaYearMonth(c.fecha_compra, c.numero_cuota, c.cuota_inicial || 1);
    if (year === selectedYear && month === selectedMonth) {
      cuotasPorCompra[c.compra_id] = c;
    }
  });

  if (isCurrentCalendarMonth) {
    cuotasPendientes.forEach(c => {
      if (c.estado !== 'Pendiente') return;
      if (!cuotasPorCompra[c.compra_id]) {
        const pendingForThisCompra = cuotasPendientes.filter(x => x.compra_id === c.compra_id && x.estado === 'Pendiente');
        if (pendingForThisCompra.length > 0) {
          const lowestPending = pendingForThisCompra.reduce((min, cur) => cur.numero_cuota < min.numero_cuota ? cur : min, pendingForThisCompra[0]);
          cuotasPorCompra[c.compra_id] = lowestPending;
        }
      }
    });
  }

  const cuotasActivas = Object.values(cuotasPorCompra);
  const totalCuotas = cuotasActivas.reduce((acc, c) => acc + parseFloat(c.monto), 0);
  const totalSuscripciones = suscripciones.reduce((acc, s) => acc + parseFloat(s.monto), 0);
  const totalResumen = totalCuotas + totalSuscripciones;

  let daysToCierre = 0;
  let isClosed = false;
  let isAlreadyPaid = false;

  if (config.fecha_cierre) {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    const [y, m, d] = config.fecha_cierre.split('-');
    const cierreDate = new Date(y, m - 1, d);
    if (selectedYear < cierreDate.getFullYear() || (selectedYear === cierreDate.getFullYear() && selectedMonth < cierreDate.getMonth())) {
      isAlreadyPaid = true;
    }
    daysToCierre = Math.floor((cierreDate - t) / (1000 * 60 * 60 * 24));
    if (daysToCierre < 0) isClosed = true;
  }

  const proyeccion6Meses = useMemo(() => {
    const months = [];
    for (let offset = 0; offset < 6; offset++) {
      const ref = new Date(selectedYear, selectedMonth + offset, 1);
      const y = ref.getFullYear();
      const m = ref.getMonth();
      const labelRaw = ref.toLocaleDateString('es-AR', { month: 'short' });
      const label = labelRaw.charAt(0).toUpperCase() + labelRaw.slice(1).replace('.', '');

      let cuotasMes = 0;
      cuotasPendientes.forEach(c => {
        if (c.estado !== 'Pendiente') return;
        const ym = getCuotaYearMonth(c.fecha_compra, c.numero_cuota, c.cuota_inicial || 1);
        if (ym.year === y && ym.month === m) {
          cuotasMes += parseFloat(c.monto) || 0;
        }
      });

      months.push({
        key: `${y}-${m}`,
        label: `${label} ${String(y).slice(-2)}`,
        cuotas: cuotasMes,
        suscripciones: totalSuscripciones,
        total: cuotasMes + totalSuscripciones
      });
    }
    return months;
  }, [cuotasPendientes, totalSuscripciones, selectedYear, selectedMonth]);

  const maxProyeccion = Math.max(1, ...proyeccion6Meses.map(p => p.total));

  return (
    <main style={{ marginTop: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', gap: '1rem', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
            <CreditCard size={18} color="#A1A1AA" /> Centro de Tarjeta
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginTop: '0.2rem' }}>
            Cuotas, suscripciones fijas y proyección del resumen.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" className="secondary" onClick={() => setIsConfiguring(true)}>
            <Calendar size={14} /> Configurar Fechas
          </button>
          <button type="button" className="secondary" onClick={() => setIsCreating(true)}>
            <Plus size={14} /> Nueva Compra / Suscripción
          </button>
        </div>
      </div>

      <div className="bento-grid" style={{ marginTop: 0 }}>
        {/* Resumen Banner */}
        <div className="glass-card" style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          {isCurrentCalendarMonth ? (
            <div>
              <div className="tabular-nums" style={{ color: 'var(--text-muted)', fontSize: '0.78rem', marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Clock size={13} />
                Cierre: {config.fecha_cierre ? new Date(config.fecha_cierre + 'T00:00:00').toLocaleDateString('es-AR') : 'No configurado'}
              </div>
              <div style={{ fontSize: '1.05rem', fontWeight: 600, color: isClosed ? '#F87171' : 'var(--text-main)' }}>
                {isClosed ? 'El resumen ya cerró' : (daysToCierre === 0 ? 'Cierra hoy' : `Faltan ${daysToCierre} días para el cierre`)}
              </div>
            </div>
          ) : (
            <div>
              <div className="card-title">Proyección del período</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--text-main)', marginTop: '0.25rem' }}>
                Resumen de Tarjeta del Mes
              </div>
            </div>
          )}

          <div style={{ textAlign: 'right' }}>
            <div className="card-title" style={{ justifyContent: 'flex-end' }}>Total proyectado</div>
            <div className="tabular-nums" style={{ fontSize: '1.85rem', fontWeight: 600, letterSpacing: '-0.03em', color: 'var(--text-main)', marginTop: '0.2rem' }}>
              $<CountUp end={totalResumen} duration={0.9} separator="." />
            </div>
          </div>

          {isCurrentCalendarMonth && !isAlreadyPaid && (
            <button
              type="button"
              className="primary"
              style={{ height: '38px', padding: '0 1.15rem' }}
              onClick={handleLiquidarMes}
              disabled={isLiquidating}
            >
              {isLiquidating ? <CheckCircle2 size={16} className="spin" /> : <Zap size={16} />}
              {isLiquidating ? 'Liquidando...' : 'Pagar Resumen'}
            </button>
          )}

          {(isAlreadyPaid || (!isCurrentCalendarMonth && selectedMonth < today.getMonth())) && (
            <div style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem', color: '#4ADE80', background: 'rgba(34, 197, 94, 0.12)', borderRadius: '999px', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <CheckCircle2 size={14} /> Resumen Pagado
            </div>
          )}
        </div>

        {/* Lista de Cuotas (Flat rows) */}
        <div className="glass-card list-section">
          <div className="card-title" style={{ marginBottom: '0.85rem' }}>Compras del mes (cuotas / 1 pago)</div>
          {cuotasActivas.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              No tenés consumos en cuotas para este mes.
            </div>
          ) : (
            <div className="expense-table">
              <AnimatePresence initial={false}>
                {cuotasActivas.map(c => (
                  <motion.div
                    layout="position"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="expense-row"
                    key={c.cuota_id}
                  >
                    <div className="expense-row-left">
                      <span className="expense-row-title">{c.descripcion}</span>
                      {c.cuotas_totales > 1 && (
                        <span className="expense-row-pill tabular-nums">
                          Cuota {c.numero_cuota}/{c.cuotas_totales}
                        </span>
                      )}
                      <span className="expense-row-pill" style={{ cursor: 'default' }}>
                        {c.categoria.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="expense-row-right">
                      <span className="expense-row-date">
                        {new Date(c.fecha_compra).toLocaleDateString('es-AR', { month: 'short', day: 'numeric' })}
                      </span>
                      <span className="expense-row-amount">
                        ${parseFloat(c.monto).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                      </span>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="icon-btn compact"
                          onClick={() => setEditingItem({ id: c.cuota_id, tipo: 'cuota', descripcion: c.descripcion, monto: c.monto })}
                          title="Editar compra"
                        >
                          <Pencil size={14} />
                        </button>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>

        {/* Lista de Suscripciones (Flat rows) */}
        <div className="glass-card chart-section">
          <div className="card-title" style={{ marginBottom: '0.85rem' }}>Suscripciones fijas</div>
          {suscripciones.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              Sin suscripciones configuradas.
            </div>
          ) : (
            <div className="expense-table">
              {suscripciones.map(s => (
                <div className="expense-row" key={s.id}>
                  <div className="expense-row-left">
                    <span className="expense-row-title">{s.descripcion}</span>
                    {(s.moneda === 'USD' || s.monto_usd > 0) && (
                      <span className="expense-row-pill tabular-nums">
                        US$ {parseFloat(s.monto_usd || 0).toFixed(2)}
                      </span>
                    )}
                  </div>
                  <div className="expense-row-right">
                    <span className="expense-row-amount">
                      ${parseFloat(s.monto).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                    </span>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="icon-btn compact"
                        onClick={() => setEditingItem({ id: s.id, tipo: 'suscripcion', descripcion: s.descripcion, monto: s.monto })}
                        title="Editar o eliminar"
                      >
                        <Pencil size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Proyección próximos 6 meses */}
        <div className="glass-card" style={{ gridColumn: '1 / -1' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div className="card-title">Proyección de compromisos (próximos 6 meses)</div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              Cuotas pendientes + suscripciones fijas
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
            {proyeccion6Meses.map((p, idx) => {
              const barPct = Math.max(p.total > 0 ? 8 : 0, Math.round((p.total / maxProyeccion) * 100));
              return (
                <div
                  key={p.key}
                  style={{
                    padding: '0.8rem 0.9rem',
                    borderRadius: '8px',
                    background: 'var(--bg-elevated)',
                    border: idx === 0 ? '1px solid rgba(94, 106, 210, 0.45)' : '1px solid var(--border-subtle)'
                  }}
                >
                  <div style={{ fontSize: '0.74rem', fontWeight: 600, color: idx === 0 ? '#C7D2FE' : 'var(--text-secondary)' }}>{p.label}</div>
                  <div className="tabular-nums" style={{ fontSize: '1.1rem', fontWeight: 600, margin: '0.25rem 0', color: 'var(--text-main)' }}>
                    ${p.total.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                  </div>
                  <div style={{ width: '100%', height: '3px', background: 'rgba(255,255,255,0.07)', borderRadius: '999px', overflow: 'hidden', marginBottom: '0.4rem' }}>
                    <div style={{ width: `${barPct}%`, height: '100%', background: idx === 0 ? '#5E6AD2' : '#52525B', borderRadius: '999px' }} />
                  </div>
                  <div className="tabular-nums" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                    Cuotas ${p.cuotas.toLocaleString('es-AR', { maximumFractionDigits: 0 })} · Suscr ${p.suscripciones.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {isConfiguring && (
        <div className="modal-overlay" onClick={() => setIsConfiguring(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '420px' }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Calendar size={16} color="#A1A1AA" /> Fechas del Resumen
            </h2>
            <form onSubmit={handleSaveConfig}>
              <div className="form-group">
                <label>Fecha de Cierre</label>
                <input type="date" name="fecha_cierre" defaultValue={config.fecha_cierre} required />
              </div>
              <div className="form-group">
                <label>Fecha de Vencimiento (Pago)</label>
                <input type="date" name="fecha_vencimiento" defaultValue={config.fecha_vencimiento} required />
              </div>
              <div className="modal-actions">
                <button type="button" className="secondary" onClick={() => setIsConfiguring(false)}>Cancelar</button>
                <button type="submit" className="primary">Guardar</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingItem && (
        <div className="modal-overlay" onClick={() => setEditingItem(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '440px' }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Pencil size={16} color="#A1A1AA" /> Editar {editingItem.tipo === 'cuota' ? 'Compra' : 'Suscripción'}
            </h2>
            <form onSubmit={handleSaveEdit}>
              <div className="form-group">
                <label>Descripción</label>
                <input type="text" name="descripcion" defaultValue={editingItem.descripcion} required />
              </div>
              <div className="form-group">
                <label>Monto</label>
                <input type="number" step="0.01" name="monto" defaultValue={editingItem.monto} required />
              </div>
              <div className="modal-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <button
                  type="button"
                  className="danger-ghost"
                  onClick={() => {
                    if (editingItem.tipo === 'cuota') {
                      handleDeleteCuota(editingItem.id);
                    } else {
                      handleDeleteSuscripcion(editingItem.id);
                      setEditingItem(null);
                    }
                  }}
                >
                  <Trash2 size={14} /> Eliminar
                </button>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button type="button" className="secondary" onClick={() => setEditingItem(null)}>Cancelar</button>
                  <button type="submit" className="primary">Guardar</button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
};

export default TarjetasBandeja;
