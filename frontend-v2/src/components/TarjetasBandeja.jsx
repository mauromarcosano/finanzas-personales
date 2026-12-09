import React, { useState, useMemo, useEffect } from 'react';
import {
  CreditCard,
  Plus,
  Calendar,
  Clock,
  CheckCircle2,
  Trash2,
  Zap,
  Pencil,
  ChevronDown,
  ChevronUp,
  X,
  Layers,
  AlertTriangle
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactCountUp from 'react-countup';
const CountUp = ReactCountUp.default || ReactCountUp;
import confetti from 'canvas-confetti';
import { toast } from 'sonner';
import { API_BASE } from '../config';
import BankBadge, { BANKS_CATALOG } from './BankBadge';
import CardSelector from './CardSelector';
import BottomSheet from './BottomSheet';

const API_URL = `${API_BASE}/api`;

const SHORT_MONTHS_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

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

const getCuotaYearMonth = (cuota) => {
  if (cuota.fecha_vencimiento && /^\d{4}-\d{2}-\d{2}/.test(String(cuota.fecha_vencimiento))) {
    const [y, m] = String(cuota.fecha_vencimiento).slice(0, 10).split('-').map(Number);
    return { year: y, month: m - 1 };
  }
  const fc = parseLocalDate(cuota.fecha_compra);
  const offset = (cuota.numero_cuota || 1) - (cuota.cuota_inicial || 1);
  const targetDate = new Date(fc.getFullYear(), fc.getMonth() + offset, 15);
  return { year: targetDate.getFullYear(), month: targetDate.getMonth() };
};

const formatDateShort = (dateVal) => {
  if (!dateVal) return '—';
  const dt = parseLocalDate(dateVal);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
};

const formatYmdFull = (ymd) => {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(String(ymd))) return 'No configurado';
  const [y, m, d] = String(ymd).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};

const getCardClosureStatus = (fechaCierre) => {
  if (!fechaCierre) return null;
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  const [y, m, d] = String(fechaCierre).slice(0, 10).split('-').map(Number);
  const cierreDate = new Date(y, m - 1, d);
  const days = Math.floor((cierreDate - t) / (1000 * 60 * 60 * 24));
  return { days, isClosed: days < 0, cierreDate };
};

const TarjetasBandeja = ({
  cuotasPendientes,
  fetchCuotas,
  setIsCreating,
  currentDate,
  suscripciones = [],
  fetchSuscripciones,
  tarjetas = [],
  fetchTarjetas,
  categoriasConfig = []
}) => {
  const [selectedCardFilter, setSelectedCardFilter] = useState('todas');
  const [projectionMonths, setProjectionMonths] = useState(6);
  const [expandedProjMonthKey, setExpandedProjMonthKey] = useState(null);
  const [expandedCompraIds, setExpandedCompraIds] = useState({});
  const [isLiquidating, setIsLiquidating] = useState(false);

  // Modales locales
  const [editingItem, setEditingItem] = useState(null);
  const [managingCardsModal, setManagingCardsModal] = useState(false);
  const [cardForm, setCardForm] = useState(null);
  const [savingCard, setSavingCard] = useState(false);

  useEffect(() => {
    if (fetchSuscripciones) fetchSuscripciones();
    if (fetchTarjetas) fetchTarjetas();
  }, []);

  const selectedYear = currentDate ? currentDate.getFullYear() : new Date().getFullYear();
  const selectedMonth = currentDate ? currentDate.getMonth() : new Date().getMonth();
  const today = new Date();
  const isCurrentCalendarMonth = (selectedYear === today.getFullYear() && selectedMonth === today.getMonth());

  const defaultCard = useMemo(
    () => tarjetas.find(t => t.es_default) || tarjetas[0] || null,
    [tarjetas]
  );

  const selectedCardObj = useMemo(() => {
    if (selectedCardFilter === 'todas') return null;
    return tarjetas.find(t => String(t.id) === String(selectedCardFilter)) || null;
  }, [tarjetas, selectedCardFilter]);

  const cardById = useMemo(() => {
    const map = new Map();
    tarjetas.forEach(t => map.set(String(t.id), t));
    return map;
  }, [tarjetas]);

  const resolveCardMeta = (item) => {
    const card = item.tarjeta_id ? cardById.get(String(item.tarjeta_id)) : null;
    return {
      id: item.tarjeta_id || card?.id || defaultCard?.id || null,
      nombre: item.tarjeta_nombre || card?.nombre || defaultCard?.nombre || 'Tarjeta',
      banco: item.tarjeta_banco || card?.banco || defaultCard?.banco || 'otra'
    };
  };

  // Agrupamos todas las cuotas por compra_id para el Plan Completo de Cuotas y edición completa
  const comprasMap = useMemo(() => {
    const map = new Map();
    cuotasPendientes.forEach((c) => {
      if (!map.has(c.compra_id)) {
        map.set(c.compra_id, {
          compra_id: c.compra_id,
          descripcion: c.descripcion,
          monto_total: parseFloat(c.monto_total || 0),
          cuotas_totales: parseInt(c.cuotas_totales, 10) || 1,
          cuota_inicial: parseInt(c.cuota_inicial, 10) || 1,
          categoria: c.categoria || 'Otros',
          subcategoria: c.subcategoria || 'Otros',
          fecha_compra: c.fecha_compra,
          fecha_compra_ymd: c.fecha_compra_ymd || (c.fecha_compra ? String(c.fecha_compra).slice(0, 10) : ''),
          tarjeta_id: c.tarjeta_id,
          tarjeta_nombre: c.tarjeta_nombre,
          tarjeta_banco: c.tarjeta_banco,
          cuotas: []
        });
      }
      map.get(c.compra_id).cuotas.push(c);
    });
    for (const comp of map.values()) {
      comp.cuotas.sort((a, b) => a.numero_cuota - b.numero_cuota);
    }
    return map;
  }, [cuotasPendientes]);

  // Cuotas del mes seleccionado (con fallback para mes calendario actual a cuota pendiente más baja)
  const getActiveCuotasForMonth = (targetY, targetM, cardFilterId = 'todas') => {
    const byCompra = {};
    const filteredList = cuotasPendientes.filter(c => {
      if (c.estado !== 'Pendiente') return false;
      if (cardFilterId !== 'todas' && String(c.tarjeta_id) !== String(cardFilterId)) return false;
      return true;
    });

    filteredList.forEach(c => {
      const ym = getCuotaYearMonth(c);
      if (ym.year === targetY && ym.month === targetM) {
        byCompra[c.compra_id] = c;
      }
    });

    if (targetY === today.getFullYear() && targetM === today.getMonth()) {
      filteredList.forEach(c => {
        if (!byCompra[c.compra_id]) {
          const pendingForCompra = filteredList.filter(x => x.compra_id === c.compra_id);
          if (pendingForCompra.length > 0) {
            byCompra[c.compra_id] = pendingForCompra.reduce(
              (min, cur) => (cur.numero_cuota < min.numero_cuota ? cur : min),
              pendingForCompra[0]
            );
          }
        }
      });
    }

    return Object.values(byCompra);
  };

  const cuotasActivas = useMemo(
    () => getActiveCuotasForMonth(selectedYear, selectedMonth, selectedCardFilter),
    [cuotasPendientes, selectedYear, selectedMonth, selectedCardFilter]
  );

  const suscripcionesFiltradas = useMemo(() => {
    if (selectedCardFilter === 'todas') return suscripciones;
    return suscripciones.filter(s => String(s.tarjeta_id) === String(selectedCardFilter));
  }, [suscripciones, selectedCardFilter]);

  const totalCuotas = cuotasActivas.reduce((acc, c) => acc + parseFloat(c.monto || 0), 0);
  const totalSuscripciones = suscripcionesFiltradas.reduce((acc, s) => acc + parseFloat(s.monto || 0), 0);
  const totalResumen = totalCuotas + totalSuscripciones;

  // Detectar tarjetas sin vencimiento configurado que tienen consumos/suscripciones pendientes
  const { cardsMissingDue, missingDueCount } = useMemo(() => {
    const visibleCards = selectedCardFilter === 'todas'
      ? tarjetas
      : tarjetas.filter(t => String(t.id) === String(selectedCardFilter));

    const pendingNoDueCompras = new Set();
    const pendingByCard = new Map();
    cuotasPendientes.forEach(c => {
      if (c.estado !== 'Pendiente') return;
      const tid = String(c.tarjeta_id || defaultCard?.id || '');
      if (!tid) return;
      pendingByCard.set(tid, (pendingByCard.get(tid) || 0) + 1);
      const cardDue = cardById.get(tid)?.fecha_vencimiento;
      if (!c.fecha_vencimiento && !cardDue) {
        pendingNoDueCompras.add(c.compra_id);
      }
    });
    suscripciones.forEach(s => {
      const tid = String(s.tarjeta_id || defaultCard?.id || '');
      if (tid) pendingByCard.set(tid, (pendingByCard.get(tid) || 0) + 1);
    });

    const missing = visibleCards.filter(t => !t.fecha_vencimiento && (pendingByCard.get(String(t.id)) || 0) > 0);
    return { cardsMissingDue: missing, missingDueCount: pendingNoDueCompras.size };
  }, [tarjetas, selectedCardFilter, cuotasPendientes, suscripciones, defaultCard, cardById]);

  // Totales del mes actual por tarjeta (para pills y breakdown)
  const perCardTotals = useMemo(() => {
    const map = new Map();
    tarjetas.forEach(t => map.set(String(t.id), 0));

    const allActiveMonth = getActiveCuotasForMonth(selectedYear, selectedMonth, 'todas');
    allActiveMonth.forEach(c => {
      const key = String(c.tarjeta_id || defaultCard?.id || '');
      map.set(key, (map.get(key) || 0) + (parseFloat(c.monto) || 0));
    });
    suscripciones.forEach(s => {
      const key = String(s.tarjeta_id || defaultCard?.id || '');
      map.set(key, (map.get(key) || 0) + (parseFloat(s.monto) || 0));
    });
    return map;
  }, [tarjetas, cuotasPendientes, suscripciones, selectedYear, selectedMonth, defaultCard]);

  // Proyección de próximos N meses (6 o 12) con detalle y breakdown por tarjeta
  const proyeccionMeses = useMemo(() => {
    const months = [];
    for (let offset = 0; offset < projectionMonths; offset++) {
      const ref = new Date(selectedYear, selectedMonth + offset, 1);
      const y = ref.getFullYear();
      const m = ref.getMonth();
      const label = `${SHORT_MONTHS_ES[m]} ${String(y).slice(-2)}`;

      const cuotasMesItems = [];
      const perCardMes = new Map();
      let cuotasMesSum = 0;

      // Para offset === 0 (si es mes calendario actual), respetamos getActiveCuotasForMonth para coincidir con el resumen
      const monthItems = offset === 0
        ? cuotasActivas
        : cuotasPendientes.filter(c => {
            if (c.estado !== 'Pendiente') return false;
            if (selectedCardFilter !== 'todas' && String(c.tarjeta_id) !== String(selectedCardFilter)) return false;
            const ym = getCuotaYearMonth(c);
            return ym.year === y && ym.month === m;
          });

      monthItems.forEach(c => {
        const val = parseFloat(c.monto) || 0;
        cuotasMesSum += val;
        cuotasMesItems.push(c);
        const cardKey = String(c.tarjeta_id || defaultCard?.id || '');
        perCardMes.set(cardKey, (perCardMes.get(cardKey) || 0) + val);
      });

      suscripcionesFiltradas.forEach(s => {
        const cardKey = String(s.tarjeta_id || defaultCard?.id || '');
        perCardMes.set(cardKey, (perCardMes.get(cardKey) || 0) + (parseFloat(s.monto) || 0));
      });

      const byCard = [];
      for (const [cid, amt] of perCardMes.entries()) {
        if (amt <= 0) continue;
        const cardObj = cardById.get(cid);
        if (cardObj) {
          byCard.push({ id: cardObj.id, nombre: cardObj.nombre, banco: cardObj.banco, total: amt });
        }
      }

      months.push({
        key: `${y}-${m}`,
        year: y,
        month: m,
        label,
        cuotas: cuotasMesSum,
        suscripciones: totalSuscripciones,
        total: cuotasMesSum + totalSuscripciones,
        cuotasItems: cuotasMesItems,
        byCard
      });
    }
    return months;
  }, [
    projectionMonths,
    selectedYear,
    selectedMonth,
    cuotasActivas,
    cuotasPendientes,
    selectedCardFilter,
    suscripcionesFiltradas,
    totalSuscripciones,
    cardById,
    defaultCard
  ]);

  const maxProyeccion = Math.max(1, ...proyeccionMeses.map(p => p.total));
  const expandedMonthData = useMemo(
    () => proyeccionMeses.find(p => p.key === expandedProjMonthKey) || null,
    [proyeccionMeses, expandedProjMonthKey]
  );

  // Plan completo: compras con al menos 1 cuota pendiente (filtradas por tarjeta seleccionada)
  const comprasActivasList = useMemo(() => {
    const list = [];
    for (const comp of comprasMap.values()) {
      if (selectedCardFilter !== 'todas' && String(comp.tarjeta_id) !== String(selectedCardFilter)) {
        continue;
      }
      const pending = comp.cuotas.filter(c => c.estado === 'Pendiente');
      if (pending.length === 0) continue;
      const paidCount = comp.cuotas.filter(c => c.estado === 'Pagada').length;
      const remainingTotal = pending.reduce((acc, c) => acc + parseFloat(c.monto || 0), 0);
      const lastPending = pending[pending.length - 1];
      const lastYm = getCuotaYearMonth(lastPending);
      list.push({
        ...comp,
        paidCount,
        pendingCount: pending.length,
        remainingTotal,
        nextCuota: pending[0],
        lastCuotaLabel: `${SHORT_MONTHS_ES[lastYm.month]} ${String(lastYm.year).slice(-2)}`
      });
    }
    return list.sort((a, b) => new Date(b.fecha_compra) - new Date(a.fecha_compra));
  }, [comprasMap, selectedCardFilter]);

  const activeBannerCard = selectedCardObj || defaultCard;
  const bannerClosure = getCardClosureStatus(activeBannerCard?.fecha_cierre);

  const isAlreadyPaid = useMemo(() => {
    if (!activeBannerCard?.fecha_cierre) return false;
    const [y, m] = String(activeBannerCard.fecha_cierre).slice(0, 10).split('-').map(Number);
    return selectedYear < y || (selectedYear === y && selectedMonth < (m - 1));
  }, [activeBannerCard, selectedYear, selectedMonth]);

  // --- Handlers ---
  const openEditCuota = (cuotaItem) => {
    const fullCompra = comprasMap.get(cuotaItem.compra_id);
    const base = fullCompra || cuotaItem;
    const initialNum = base.cuota_inicial || 1;
    const initialCuota = (base.cuotas || []).find(q => q.numero_cuota === initialNum) || cuotaItem;
    const dueStr = initialCuota.fecha_vencimiento
      ? String(initialCuota.fecha_vencimiento).slice(0, 10)
      : (cardById.get(String(base.tarjeta_id))?.fecha_vencimiento || '');

    setEditingItem({
      tipo: 'cuota',
      id: initialCuota.cuota_id || cuotaItem.cuota_id,
      compra_id: base.compra_id,
      descripcion: base.descripcion,
      monto: parseFloat(initialCuota.monto || cuotaItem.monto || base.monto_por_cuota || 0),
      monto_tipo: 'por_cuota',
      cuotas_totales: base.cuotas_totales || 1,
      cuota_inicial: initialNum,
      fecha_compra: base.fecha_compra_ymd || (base.fecha_compra ? String(base.fecha_compra).slice(0, 10) : new Date().toLocaleDateString('en-CA')),
      fecha_primer_vencimiento: dueStr || '',
      categoria: base.categoria || 'Otros',
      subcategoria: base.subcategoria || 'Otros',
      tarjeta_id: base.tarjeta_id ? String(base.tarjeta_id) : (defaultCard ? String(defaultCard.id) : '')
    });
  };

  const openEditSuscripcion = (sub) => {
    setEditingItem({
      tipo: 'suscripcion',
      id: sub.id,
      descripcion: sub.descripcion,
      monto: parseFloat(sub.monto || 0),
      categoria: sub.categoria || 'Vivienda_y_Servicios',
      subcategoria: sub.subcategoria || 'Internet_y_Suscripciones',
      tarjeta_id: sub.tarjeta_id ? String(sub.tarjeta_id) : (defaultCard ? String(defaultCard.id) : '')
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    try {
      if (editingItem.tipo === 'cuota') {
        const payload = {
          descripcion: editingItem.descripcion,
          monto: parseFloat(editingItem.monto),
          monto_tipo: editingItem.monto_tipo,
          cuotas_totales: parseInt(editingItem.cuotas_totales, 10) || 1,
          cuota_inicial: parseInt(editingItem.cuota_inicial, 10) || 1,
          fecha_compra: editingItem.fecha_compra || undefined,
          fecha_primer_vencimiento: editingItem.fecha_primer_vencimiento || undefined,
          categoria: editingItem.categoria || 'Otros',
          subcategoria: editingItem.subcategoria || 'Otros',
          tarjeta_id: editingItem.tarjeta_id ? parseInt(editingItem.tarjeta_id, 10) : null
        };
        const res = await fetch(`${API_URL}/cuotas/${editingItem.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          setEditingItem(null);
          await fetchCuotas();
          toast.success('Compra y cuotas actualizadas');
        } else {
          toast.error('No se pudo actualizar la compra');
        }
      } else {
        const payload = {
          descripcion: editingItem.descripcion,
          monto: parseFloat(editingItem.monto),
          categoria: editingItem.categoria,
          subcategoria: editingItem.subcategoria,
          tarjeta_id: editingItem.tarjeta_id ? parseInt(editingItem.tarjeta_id, 10) : null
        };
        const res = await fetch(`${API_URL}/suscripciones/${editingItem.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          setEditingItem(null);
          if (fetchSuscripciones) await fetchSuscripciones();
          toast.success('Suscripción actualizada');
        } else {
          toast.error('No se pudo actualizar la suscripción');
        }
      }
    } catch (err) {
      console.error(err);
      toast.error('Error de conexión al guardar cambios');
    }
  };

  const handleDeleteCuota = async (id) => {
    if (!window.confirm('¿Estás seguro de eliminar esta compra de tarjeta y todas sus cuotas?')) return;
    try {
      const res = await fetch(`${API_URL}/cuotas/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setEditingItem(null);
        await fetchCuotas();
        toast.success('Compra eliminada');
      }
    } catch (e) { console.error(e); }
  };

  const handleDeleteSuscripcion = async (id) => {
    if (!window.confirm('¿Eliminar esta suscripción recurrente?')) return;
    try {
      const res = await fetch(`${API_URL}/suscripciones/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setEditingItem(null);
        if (fetchSuscripciones) await fetchSuscripciones();
        toast.success('Suscripción eliminada');
      }
    } catch (e) { console.error(e); }
  };

  const handleToggleCuotaEstado = async (cuota) => {
    const nextEstado = cuota.estado === 'Pagada' ? 'Pendiente' : 'Pagada';
    try {
      const res = await fetch(`${API_URL}/cuotas/${cuota.cuota_id}/estado`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado: nextEstado })
      });
      if (res.ok) {
        await fetchCuotas();
        toast.success(`Cuota ${cuota.numero_cuota} marcada como ${nextEstado}`);
      } else {
        toast.error('No se pudo cambiar el estado de la cuota');
      }
    } catch (err) {
      console.error(err);
      toast.error('Error de conexión');
    }
  };

  const handleLiquidarMes = async () => {
    const targetName = selectedCardObj ? ` de ${selectedCardObj.nombre}` : ' de todas las tarjetas';
    if (!window.confirm(`¿Estás seguro que querés liquidar el resumen${targetName}? Se pasarán a Gastos y avanzarán las fechas al próximo mes.`)) return;
    setIsLiquidating(true);
    try {
      const cuotasIds = cuotasActivas.map(c => c.cuota_id);
      const res = await fetch(`${API_URL}/cuotas/liquidar_mes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cuotasIds,
          tarjeta_id: selectedCardObj ? selectedCardObj.id : undefined
        })
      });
      if (res.ok) {
        confetti({
          particleCount: 80,
          spread: 60,
          origin: { y: 0.6 },
          colors: ['#22c55e', '#5E6AD2', '#FAFAFA']
        });
        toast.success(`Resumen${targetName} liquidado.`);
        await Promise.all([
          fetchCuotas(),
          fetchTarjetas ? fetchTarjetas() : Promise.resolve()
        ]);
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

  const openCardEditor = (card = null) => {
    if (card) {
      setCardForm({
        id: card.id,
        nombre: card.nombre || '',
        banco: card.banco || 'otra',
        fecha_cierre: card.fecha_cierre || '',
        fecha_vencimiento: card.fecha_vencimiento || '',
        es_default: Boolean(card.es_default)
      });
    } else {
      setCardForm({
        id: null,
        nombre: '',
        banco: 'macro',
        fecha_cierre: defaultCard?.fecha_cierre || '',
        fecha_vencimiento: defaultCard?.fecha_vencimiento || '',
        es_default: tarjetas.length === 0
      });
    }
    setManagingCardsModal(true);
  };

  const handleSaveCard = async (e) => {
    e.preventDefault();
    if (!cardForm) return;
    const cleanName = (cardForm.nombre || '').trim();
    if (!cleanName) {
      toast.error('Escribí un nombre para la tarjeta');
      return;
    }

    const bankMeta = BANKS_CATALOG.find(b => b.id === cardForm.banco) || BANKS_CATALOG[BANKS_CATALOG.length - 1];
    const payload = {
      nombre: cleanName,
      banco: bankMeta.id,
      color: bankMeta.color,
      fecha_cierre: cardForm.fecha_cierre || null,
      fecha_vencimiento: cardForm.fecha_vencimiento || null,
      es_default: Boolean(cardForm.es_default)
    };

    setSavingCard(true);
    try {
      const url = cardForm.id ? `${API_URL}/tarjetas/${cardForm.id}` : `${API_URL}/tarjetas`;
      const method = cardForm.id ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        toast.success(cardForm.id ? 'Tarjeta actualizada' : 'Tarjeta agregada');
        if (fetchTarjetas) await fetchTarjetas();
        await fetchCuotas();
        setCardForm(null);
      } else {
        const err = await res.json().catch(() => null);
        toast.error(err?.error || 'Error guardando tarjeta');
      }
    } catch (err) {
      console.error(err);
      toast.error('Error de conexión al guardar tarjeta');
    } finally {
      setSavingCard(false);
    }
  };

  const handleDeleteCard = async (card) => {
    if (!window.confirm(`¿Eliminar la tarjeta "${card.nombre}"? Sus gastos previos seguirán guardados.`)) return;
    try {
      const res = await fetch(`${API_URL}/tarjetas/${card.id}`, { method: 'DELETE' });
      if (res.ok) {
        toast.success('Tarjeta eliminada');
        if (String(selectedCardFilter) === String(card.id)) {
          setSelectedCardFilter('todas');
        }
        if (fetchTarjetas) await fetchTarjetas();
        await fetchCuotas();
        setCardForm(null);
      } else {
        const err = await res.json().catch(() => null);
        toast.error(err?.error || 'No se pudo eliminar la tarjeta');
      }
    } catch (err) {
      console.error(err);
      toast.error('Error de conexión');
    }
  };

  return (
    <main style={{ marginTop: '1.5rem' }}>
      {/* Header del Centro de Tarjetas */}
      <div className="tarjetas-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '1rem', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '1.15rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
            <CreditCard size={18} color="var(--text-secondary)" /> Centro de Tarjetas y Cuotas
          </h2>
          <p className="tarjetas-subtitle" style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginTop: '0.2rem' }}>
            Gestioná tus tarjetas (Macro, Santander, Mercado Pago, etc.), cierres, vencimientos y proyección de cuotas.
          </p>
        </div>
        <div className="tarjetas-header-actions" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setCardForm(null);
              setManagingCardsModal(true);
            }}
          >
            <Calendar size={14} /> Gestionar Tarjetas ({tarjetas.length})
          </button>
          <button type="button" className="secondary" onClick={() => setIsCreating(true)}>
            <Plus size={14} /> Nueva Compra / Cuota
          </button>
        </div>
      </div>

      {/* Barra de Filtro por Tarjeta + Botón '+' */}
      <div className="card-filter-bar">
        <button
          type="button"
          className={`card-pill ${selectedCardFilter === 'todas' ? 'active' : ''}`}
          onClick={() => setSelectedCardFilter('todas')}
        >
          <Layers size={13} />
          <span>Todas</span>
          <span className="card-pill-amount">
            ${(Array.from(perCardTotals.values()).reduce((a, b) => a + b, 0)).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
          </span>
        </button>

        {tarjetas.map((t) => {
          const isSelected = String(selectedCardFilter) === String(t.id);
          const cardAmt = perCardTotals.get(String(t.id)) || 0;
          return (
            <button
              key={t.id}
              type="button"
              className={`card-pill ${isSelected ? 'active' : ''}`}
              onClick={() => setSelectedCardFilter(String(t.id))}
            >
              <BankBadge banco={t.banco} nombre={t.nombre} size={15} />
              <span>{t.nombre}</span>
              <span className="card-pill-amount">
                ${cardAmt.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          className="card-pill add-pill"
          onClick={() => openCardEditor(null)}
          title="Agregar nueva tarjeta"
        >
          <Plus size={13} />
          <span>Agregar tarjeta</span>
        </button>
      </div>

      {cardsMissingDue.length > 0 && (
        <div className="tarjetas-due-alert" role="alert">
          <div className="tarjetas-due-alert-left">
            <AlertTriangle size={16} />
            <div>
              <div className="tarjetas-due-alert-title">
                {cardsMissingDue.length === 1
                  ? `${cardsMissingDue[0].nombre} tiene consumos pero no tiene fecha de vencimiento`
                  : `${cardsMissingDue.map(c => c.nombre).join(', ')} tienen consumos sin fecha de vencimiento`}
              </div>
              <div className="tarjetas-due-alert-sub">
                {missingDueCount > 0
                  ? `${missingDueCount} ${missingDueCount === 1 ? 'compra no tiene' : 'compras no tienen'} fecha de vencimiento asignada. Configuralo una vez y se completa solo.`
                  : 'Configurá el próximo vencimiento para proyectar tus resúmenes en el mes correcto.'}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="secondary"
            onClick={() => openCardEditor(cardsMissingDue[0])}
          >
            Configurar vencimiento
          </button>
        </div>
      )}

      <div className="bento-grid" style={{ marginTop: 0 }}>
        {/* Resumen Banner */}
        <div className="glass-card" style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="tarjetas-summary-top" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem' }}>
                {selectedCardObj ? (
                  <BankBadge banco={selectedCardObj.banco} nombre={selectedCardObj.nombre} size={18} showName />
                ) : (
                  <span className="card-title">Todas las tarjetas · {activeBannerCard ? `Cierre ref. ${activeBannerCard.nombre}` : ''}</span>
                )}
              </div>

              {activeBannerCard ? (
                <div className="tabular-nums tarjetas-dates-grid" style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', flexWrap: 'wrap', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  <span className="tarjetas-date-cell" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-muted)' }}>
                      <Clock size={13} color="var(--text-secondary)" /> Cierre:
                    </span>
                    <b style={{ color: 'var(--text-main)' }}>{formatYmdFull(activeBannerCard.fecha_cierre)}</b>
                    {isCurrentCalendarMonth && bannerClosure && (
                      <span style={{ color: bannerClosure.isClosed ? 'var(--danger)' : 'var(--success)', fontSize: '0.74rem' }}>
                        ({bannerClosure.isClosed
                          ? 'ya cerró'
                          : bannerClosure.days === 0
                            ? 'cierra hoy'
                            : `en ${bannerClosure.days}d`})
                      </span>
                    )}
                  </span>
                  <span className="tarjetas-date-cell" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-muted)' }}>
                      <Calendar size={13} color="var(--text-secondary)" /> Vence:
                    </span>
                    <b style={{ color: 'var(--text-main)' }}>{formatYmdFull(activeBannerCard.fecha_vencimiento)}</b>
                  </span>
                  {selectedCardObj && (
                    <button
                      type="button"
                      className="ghost"
                      style={{ height: '24px', padding: '0 0.45rem', fontSize: '0.72rem' }}
                      onClick={() => openCardEditor(selectedCardObj)}
                    >
                      <Pencil size={11} /> Editar fechas
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Configurá una tarjeta para ver cierre y vencimiento</div>
              )}
            </div>

            <div className="tarjetas-summary-right" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
              <div className="tarjetas-total-block" style={{ textAlign: 'right' }}>
                <div className="card-title" style={{ justifyContent: 'flex-end' }}>
                  {selectedCardObj ? `Total ${selectedCardObj.nombre}` : 'Total proyectado del mes'}
                </div>
                <div className="tabular-nums" style={{ fontSize: '1.85rem', fontWeight: 600, letterSpacing: '-0.03em', color: 'var(--text-main)', marginTop: '0.15rem' }}>
                  $<CountUp end={totalResumen} duration={0.7} separator="." />
                </div>
              </div>

              {isCurrentCalendarMonth && !isAlreadyPaid && (
                <button
                  type="button"
                  className="primary tarjetas-pay-btn"
                  style={{ height: '38px', padding: '0 1.15rem' }}
                  onClick={handleLiquidarMes}
                  disabled={isLiquidating}
                >
                  {isLiquidating ? <CheckCircle2 size={16} className="spin" /> : <Zap size={16} />}
                  {isLiquidating ? 'Liquidando...' : (selectedCardObj ? `Pagar ${selectedCardObj.nombre}` : 'Pagar Resumen')}
                </button>
              )}

              {(isAlreadyPaid || (!isCurrentCalendarMonth && selectedMonth < today.getMonth() && selectedYear <= today.getFullYear())) && (
                <div style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem', color: 'var(--success)', background: 'rgba(34, 197, 94, 0.12)', borderRadius: '999px', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <CheckCircle2 size={14} /> Período Cerrado
                </div>
              )}
            </div>
          </div>

          {/* Mini desglose por tarjeta cuando se visualizan Todas */}
          {selectedCardFilter === 'todas' && tarjetas.length > 1 && (
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '0.6rem',
              paddingTop: '0.8rem',
              borderTop: '1px solid var(--border-subtle)'
            }}>
              {tarjetas.map((t) => {
                const amt = perCardTotals.get(String(t.id)) || 0;
                return (
                  <div
                    key={t.id}
                    onClick={() => setSelectedCardFilter(String(t.id))}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      padding: '0.5rem 0.7rem',
                      borderRadius: '8px',
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', minWidth: 0 }}>
                      <BankBadge banco={t.banco} nombre={t.nombre} size={15} showName />
                      <span className="tabular-nums" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                        Cierre {t.fecha_cierre ? formatDateShort(t.fecha_cierre) : '—'} · Vence {t.fecha_vencimiento ? formatDateShort(t.fecha_vencimiento) : '—'}
                      </span>
                    </div>
                    <span className="tabular-nums" style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-main)' }}>
                      ${amt.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Lista de Cuotas / Compras del mes */}
        <div className="glass-card list-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
            <div className="card-title">Compras del mes (cuotas / 1 pago)</div>
            <span className="tabular-nums" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              {cuotasActivas.length} ítem{cuotasActivas.length === 1 ? '' : 's'}
            </span>
          </div>

          {cuotasActivas.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              No tenés consumos en cuotas para este mes{selectedCardObj ? ` en ${selectedCardObj.nombre}` : ''}.
            </div>
          ) : (
            <div className="expense-table">
              <AnimatePresence initial={false}>
                {cuotasActivas.map(c => {
                  const cardMeta = resolveCardMeta(c);
                  const dueDate = c.fecha_vencimiento || cardById.get(String(cardMeta.id))?.fecha_vencimiento;
                  return (
                    <motion.div
                      layout="position"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="expense-row"
                      key={c.cuota_id}
                    >
                      <div className="expense-row-left">
                        <BankBadge banco={cardMeta.banco} nombre={cardMeta.nombre} size={18} />
                        <span className="expense-row-title">{c.descripcion}</span>
                        {c.cuotas_totales > 1 && (
                          <span className="expense-row-pill tabular-nums">
                            Cuota {c.numero_cuota}/{c.cuotas_totales}
                          </span>
                        )}
                        <span className="expense-row-pill" style={{ cursor: 'default' }}>
                          {(c.categoria || 'Otros').replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="expense-row-right">
                        <span className="expense-row-date tabular-nums" title="Compra / Vencimiento" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          Compra {formatDateShort(c.fecha_compra)}
                          {dueDate ? ` · Vence ${formatDateShort(dueDate)}` : (
                            <button
                              type="button"
                              className="due-missing-badge"
                              onClick={() => openCardEditor(cardById.get(String(cardMeta.id)) || null)}
                              title="Configurar vencimiento de la tarjeta"
                            >
                              Sin vencimiento
                            </button>
                          )}
                        </span>
                        <span className="expense-row-amount">
                          ${parseFloat(c.monto).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                        </span>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn compact"
                            onClick={() => openEditCuota(c)}
                            title="Editar compra, tarjeta, cuotas o fechas"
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
        </div>

        {/* Lista de Suscripciones fijas */}
        <div className="glass-card chart-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
            <div className="card-title">Suscripciones fijas</div>
            <span className="tabular-nums" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              ${totalSuscripciones.toLocaleString('es-AR', { maximumFractionDigits: 0 })}/mes
            </span>
          </div>

          {suscripcionesFiltradas.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              Sin suscripciones{selectedCardObj ? ` en ${selectedCardObj.nombre}` : ''}.
            </div>
          ) : (
            <div className="expense-table">
              {suscripcionesFiltradas.map(s => {
                const cardMeta = resolveCardMeta(s);
                return (
                  <div className="expense-row" key={s.id}>
                    <div className="expense-row-left">
                      <BankBadge banco={cardMeta.banco} nombre={cardMeta.nombre} size={17} />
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
                          onClick={() => openEditSuscripcion(s)}
                          title="Editar o eliminar suscripción"
                        >
                          <Pencil size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Proyección próximos 6 / 12 meses (click para expandir detalle) */}
        <div className="glass-card" style={{ gridColumn: '1 / -1' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <div className="card-title">Proyección próximos meses</div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                Tocá un mes para ver el detalle exacto de cuotas y suscripciones que vencen ese período.
              </div>
            </div>
            <div className="segmented-control" role="group" aria-label="Horizonte de proyección">
              <button
                type="button"
                className={`segmented-btn ${projectionMonths === 6 ? 'active' : ''}`}
                onClick={() => setProjectionMonths(6)}
              >
                6 meses
              </button>
              <button
                type="button"
                className={`segmented-btn ${projectionMonths === 12 ? 'active' : ''}`}
                onClick={() => setProjectionMonths(12)}
              >
                12 meses
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '0.75rem' }}>
            {proyeccionMeses.map((p, idx) => {
              const barPct = Math.max(p.total > 0 ? 8 : 0, Math.round((p.total / maxProyeccion) * 100));
              const isExpanded = expandedProjMonthKey === p.key;
              return (
                <button
                  type="button"
                  key={p.key}
                  onClick={() => setExpandedProjMonthKey(isExpanded ? null : p.key)}
                  style={{
                    textAlign: 'left',
                    padding: '0.8rem 0.9rem',
                    borderRadius: '8px',
                    background: isExpanded ? 'rgba(94, 106, 210, 0.12)' : 'var(--bg-elevated)',
                    border: isExpanded
                      ? '1px solid rgba(94, 106, 210, 0.7)'
                      : (idx === 0 ? '1px solid rgba(94, 106, 210, 0.4)' : '1px solid var(--border-subtle)'),
                    cursor: 'pointer',
                    color: 'inherit',
                    transition: 'border-color 0.15s ease, background-color 0.15s ease'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.74rem', fontWeight: 600, color: idx === 0 || isExpanded ? '#C7D2FE' : 'var(--text-secondary)' }}>
                      {p.label}
                    </span>
                    <span className="tabular-nums" style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>
                      {p.cuotasItems.length} cta{p.cuotasItems.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="tabular-nums" style={{ fontSize: '1.1rem', fontWeight: 600, margin: '0.25rem 0', color: 'var(--text-main)' }}>
                    ${p.total.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                  </div>
                  <div style={{ width: '100%', height: '3px', background: 'rgba(255,255,255,0.07)', borderRadius: '999px', overflow: 'hidden', marginBottom: '0.4rem' }}>
                    <div style={{ width: `${barPct}%`, height: '100%', background: idx === 0 ? '#5E6AD2' : '#52525B', borderRadius: '999px' }} />
                  </div>
                  <div className="tabular-nums" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                    Cuotas ${p.cuotas.toLocaleString('es-AR', { maximumFractionDigits: 0 })} · Suscr ${p.suscripciones.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                  </div>

                  {selectedCardFilter === 'todas' && p.byCard.length > 0 && (
                    <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.45rem' }}>
                      {p.byCard.map(bc => (
                        <span key={bc.id} className="tabular-nums" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.67rem', color: 'var(--text-secondary)' }}>
                          <BankBadge banco={bc.banco} nombre={bc.nombre} size={12} />
                          ${bc.total.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {expandedMonthData && (
            <div style={{ marginTop: '1rem', paddingTop: '0.9rem', borderTop: '1px solid var(--border-subtle)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-main)' }}>
                  Detalle proyectado para {expandedMonthData.label}
                </span>
                <button type="button" className="ghost" style={{ height: '26px', padding: '0 0.5rem', fontSize: '0.72rem' }} onClick={() => setExpandedProjMonthKey(null)}>
                  <X size={13} /> Cerrar
                </button>
              </div>
              {expandedMonthData.cuotasItems.length === 0 && suscripcionesFiltradas.length === 0 ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '0.5rem 0' }}>
                  Sin cuotas ni suscripciones en este mes.
                </div>
              ) : (
                <div className="expense-table">
                  {expandedMonthData.cuotasItems.map(c => {
                    const cardMeta = resolveCardMeta(c);
                    return (
                      <div className="expense-row" key={`proj-${c.cuota_id}`}>
                        <div className="expense-row-left">
                          <BankBadge banco={cardMeta.banco} nombre={cardMeta.nombre} size={16} />
                          <span className="expense-row-title">{c.descripcion}</span>
                          <span className="expense-row-pill tabular-nums">Cuota {c.numero_cuota}/{c.cuotas_totales}</span>
                        </div>
                        <div className="expense-row-right">
                          <span className="expense-row-date tabular-nums" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                            {(c.fecha_vencimiento || cardById.get(String(cardMeta.id))?.fecha_vencimiento)
                              ? `Vence ${formatDateShort(c.fecha_vencimiento || cardById.get(String(cardMeta.id))?.fecha_vencimiento)}`
                              : (
                                <button
                                  type="button"
                                  className="due-missing-badge"
                                  onClick={() => openCardEditor(cardById.get(String(cardMeta.id)) || null)}
                                >
                                  Sin vencimiento
                                </button>
                              )}
                          </span>
                          <span className="expense-row-amount">${parseFloat(c.monto).toLocaleString('es-AR', { maximumFractionDigits: 0 })}</span>
                          <button type="button" className="icon-btn compact" onClick={() => openEditCuota(c)} title="Editar compra">
                            <Pencil size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {suscripcionesFiltradas.map(s => {
                    const cardMeta = resolveCardMeta(s);
                    return (
                      <div className="expense-row" key={`proj-sub-${s.id}`}>
                        <div className="expense-row-left">
                          <BankBadge banco={cardMeta.banco} nombre={cardMeta.nombre} size={16} />
                          <span className="expense-row-title">{s.descripcion}</span>
                          <span className="expense-row-pill">Suscripción</span>
                        </div>
                        <div className="expense-row-right">
                          <span className="expense-row-amount">${parseFloat(s.monto).toLocaleString('es-AR', { maximumFractionDigits: 0 })}</span>
                          <button type="button" className="icon-btn compact" onClick={() => openEditSuscripcion(s)} title="Editar suscripción">
                            <Pencil size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Plan Completo de Compras en Cuotas (todas las cuotas, pagadas y pendientes, para corregir discrepancias) */}
        <div className="glass-card" style={{ gridColumn: '1 / -1' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <div className="card-title">Plan completo de cuotas activas ({comprasActivasList.length})</div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                Tocá "Ver cuotas" para marcar o desmarcar cuotas pagadas, o usá el lápiz para corregir tarjeta, fecha de compra o montos.
              </div>
            </div>
          </div>

          {comprasActivasList.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '1.75rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              No hay compras con cuotas pendientes.
            </div>
          ) : (
            <div className="expense-table">
              {comprasActivasList.map(comp => {
                const cardMeta = resolveCardMeta(comp);
                const isExp = Boolean(expandedCompraIds[comp.compra_id]);
                const pct = Math.round((comp.paidCount / Math.max(1, comp.cuotas_totales)) * 100);
                return (
                  <div key={comp.compra_id} style={{ borderBottom: '1px solid var(--border-subtle)', padding: '0.7rem 0.25rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0, flex: '1 1 260px' }}>
                        <BankBadge banco={cardMeta.banco} nombre={cardMeta.nombre} size={18} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '0.88rem', fontWeight: 500, color: 'var(--text-main)' }}>
                            {comp.descripcion}
                          </div>
                          <div className="tabular-nums" style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                            Compra {formatDateShort(comp.fecha_compra)} · {comp.paidCount}/{comp.cuotas_totales} pagadas · Termina {comp.lastCuotaLabel}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
                        <div style={{ width: '90px' }}>
                          <div style={{ width: '100%', height: '4px', background: 'rgba(255,255,255,0.08)', borderRadius: '999px', overflow: 'hidden' }}>
                            <div style={{ width: `${pct}%`, height: '100%', background: '#22C55E', borderRadius: '999px' }} />
                          </div>
                          <div className="tabular-nums" style={{ fontSize: '0.67rem', color: 'var(--text-muted)', marginTop: '0.2rem', textAlign: 'right' }}>
                            Restan ${comp.remainingTotal.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                          </div>
                        </div>

                        <button
                          type="button"
                          className="secondary"
                          style={{ height: '28px', padding: '0 0.6rem', fontSize: '0.73rem' }}
                          onClick={() => setExpandedCompraIds(prev => ({ ...prev, [comp.compra_id]: !prev[comp.compra_id] }))}
                        >
                          {isExp ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          {isExp ? 'Ocultar' : `Ver cuotas (${comp.cuotas.length})`}
                        </button>

                        <button
                          type="button"
                          className="icon-btn compact"
                          onClick={() => openEditCuota(comp.nextCuota || comp.cuotas[0])}
                          title="Editar compra completa"
                        >
                          <Pencil size={14} />
                        </button>
                      </div>
                    </div>

                    {isExp && (
                      <div className="cuota-chips-grid">
                        {comp.cuotas.map(ct => {
                          const ym = getCuotaYearMonth(ct);
                          const isPaid = ct.estado === 'Pagada';
                          const isCurrent = ym.year === selectedYear && ym.month === selectedMonth;
                          return (
                            <button
                              key={ct.cuota_id}
                              type="button"
                              className={`cuota-chip ${isPaid ? 'paid' : 'pending'} ${isCurrent && !isPaid ? 'current-month' : ''}`}
                              onClick={() => handleToggleCuotaEstado(ct)}
                              title={`Clic para cambiar a ${isPaid ? 'Pendiente' : 'Pagada'}`}
                            >
                              <span>{isPaid ? '✓' : '○'} {ct.numero_cuota}/{comp.cuotas_totales}</span>
                              <span style={{ color: 'var(--text-muted)' }}>· {SHORT_MONTHS_ES[ym.month]}</span>
                              <span>${parseFloat(ct.monto).toLocaleString('es-AR', { maximumFractionDigits: 0 })}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Modal: Gestionar / Agregar / Editar Tarjetas */}
      {managingCardsModal && (
        <BottomSheet onClose={() => setManagingCardsModal(false)} style={{ maxWidth: '560px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 600, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CreditCard size={16} color="#A1A1AA" /> {cardForm ? (cardForm.id ? 'Editar Tarjeta' : 'Nueva Tarjeta') : 'Mis Tarjetas'}
              </h2>
              <button type="button" className="icon-btn compact" onClick={() => setManagingCardsModal(false)}>
                <X size={16} />
              </button>
            </div>

            {!cardForm ? (
              <>
                <div className="expense-table" style={{ marginBottom: '1rem' }}>
                  {tarjetas.map(t => (
                    <div className="expense-row" key={t.id}>
                      <div className="expense-row-left">
                        <BankBadge banco={t.banco} nombre={t.nombre} size={20} />
                        <div>
                          <div style={{ fontSize: '0.88rem', fontWeight: 500, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            {t.nombre}
                            {t.es_default && <span className="expense-row-pill">Principal</span>}
                          </div>
                          <div className="tabular-nums" style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                            Cierre: {formatYmdFull(t.fecha_cierre)} · Vence: {formatYmdFull(t.fecha_vencimiento)}
                          </div>
                        </div>
                      </div>
                      <div className="expense-row-right">
                        <button type="button" className="icon-btn compact" onClick={() => openCardEditor(t)} title="Editar tarjeta">
                          <Pencil size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="modal-actions" style={{ justifyContent: 'space-between' }}>
                  <button type="button" className="secondary" onClick={() => setManagingCardsModal(false)}>Cerrar</button>
                  <button type="button" className="primary" onClick={() => openCardEditor(null)}>
                    <Plus size={14} /> Agregar Tarjeta
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={handleSaveCard}>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label>Nombre de la tarjeta</label>
                    <input
                      type="text"
                      value={cardForm.nombre}
                      onChange={e => setCardForm(prev => ({ ...prev, nombre: e.target.value }))}
                      placeholder="Ej: Visa Macro, Santander Black, Mercado Pago"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Banco / Emisor</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <BankBadge banco={cardForm.banco} size={24} />
                      <select
                        value={cardForm.banco}
                        onChange={e => setCardForm(prev => ({ ...prev, banco: e.target.value }))}
                      >
                        {BANKS_CATALOG.map(b => (
                          <option key={b.id} value={b.id}>{b.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="form-group">
                    <label>Próxima Fecha de Cierre</label>
                    <input
                      type="date"
                      className="tabular-nums"
                      value={cardForm.fecha_cierre}
                      onChange={e => setCardForm(prev => ({ ...prev, fecha_cierre: e.target.value }))}
                    />
                  </div>
                  <div className="form-group">
                    <label>Próxima Fecha de Vencimiento</label>
                    <input
                      type="date"
                      className="tabular-nums"
                      value={cardForm.fecha_vencimiento}
                      onChange={e => setCardForm(prev => ({ ...prev, fecha_vencimiento: e.target.value }))}
                    />
                  </div>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', color: 'var(--text-secondary)', cursor: 'pointer', marginBottom: '1rem' }}>
                  <input
                    type="checkbox"
                    checked={cardForm.es_default}
                    onChange={e => setCardForm(prev => ({ ...prev, es_default: e.target.checked }))}
                    style={{ accentColor: '#5E6AD2' }}
                  />
                  Usar como tarjeta principal por defecto
                </label>

                <div className="modal-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    {cardForm.id && tarjetas.length > 1 && (
                      <button type="button" className="danger-ghost" onClick={() => handleDeleteCard(cardForm)}>
                        <Trash2 size={14} /> Eliminar
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button type="button" className="secondary" onClick={() => setCardForm(null)}>Volver</button>
                    <button type="submit" className="primary" disabled={savingCard}>
                      {savingCard ? 'Guardando...' : 'Guardar'}
                    </button>
                  </div>
                </div>
              </form>
            )}
        </BottomSheet>
      )}

      {/* Modal: Editor Completo de Compra/Cuotas o Suscripción */}
      {editingItem && (
        <BottomSheet onClose={() => setEditingItem(null)} style={{ maxWidth: editingItem.tipo === 'cuota' ? '560px' : '460px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.1rem' }}>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 600, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Pencil size={16} color="#A1A1AA" /> Editar {editingItem.tipo === 'cuota' ? 'Compra en Tarjeta' : 'Suscripción'}
              </h2>
              <button type="button" className="icon-btn compact" onClick={() => setEditingItem(null)}>
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit}>
              <CardSelector
                tarjetas={tarjetas}
                selectedTarjetaId={editingItem.tarjeta_id}
                onSelectTarjeta={(id) => setEditingItem(prev => ({ ...prev, tarjeta_id: id }))}
                onCardCreated={fetchTarjetas}
                label="Tarjeta usada"
              />

              <div className="form-grid-2">
                <div className="form-group">
                  <label>Descripción</label>
                  <input
                    type="text"
                    value={editingItem.descripcion}
                    onChange={e => setEditingItem(prev => ({ ...prev, descripcion: e.target.value }))}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>
                    {editingItem.tipo === 'cuota' && editingItem.cuotas_totales > 1
                      ? (editingItem.monto_tipo === 'total' ? 'Monto Total ($)' : 'Monto por Cuota ($)')
                      : 'Monto ($)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    className="tabular-nums"
                    value={editingItem.monto}
                    onChange={e => setEditingItem(prev => ({ ...prev, monto: e.target.value }))}
                    required
                  />
                </div>
              </div>

              {editingItem.tipo === 'cuota' && (
                <>
                  {parseInt(editingItem.cuotas_totales, 10) > 1 && (
                    <div style={{ display: 'flex', gap: '1rem', marginBottom: '0.85rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                        <input
                          type="radio"
                          checked={editingItem.monto_tipo !== 'total'}
                          onChange={() => setEditingItem(prev => ({ ...prev, monto_tipo: 'por_cuota' }))}
                          style={{ accentColor: '#5E6AD2' }}
                        />
                        Monto por cuota
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                        <input
                          type="radio"
                          checked={editingItem.monto_tipo === 'total'}
                          onChange={() => setEditingItem(prev => ({ ...prev, monto_tipo: 'total' }))}
                          style={{ accentColor: '#5E6AD2' }}
                        />
                        Monto total de la compra
                      </label>
                    </div>
                  )}

                  <div className="form-grid-2">
                    <div className="form-group">
                      <label>Total de cuotas</label>
                      <input
                        type="number"
                        min="1"
                        max="48"
                        className="tabular-nums"
                        value={editingItem.cuotas_totales}
                        onChange={e => setEditingItem(prev => ({ ...prev, cuotas_totales: parseInt(e.target.value, 10) || 1 }))}
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label>Cuota inicial / actual</label>
                      <input
                        type="number"
                        min="1"
                        max="48"
                        className="tabular-nums"
                        value={editingItem.cuota_inicial}
                        onChange={e => setEditingItem(prev => ({ ...prev, cuota_inicial: parseInt(e.target.value, 10) || 1 }))}
                        required
                      />
                    </div>
                  </div>

                  <div className="form-grid-2">
                    <div className="form-group">
                      <label>Fecha de compra</label>
                      <input
                        type="date"
                        className="tabular-nums"
                        value={editingItem.fecha_compra}
                        onChange={e => setEditingItem(prev => ({ ...prev, fecha_compra: e.target.value }))}
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label>Vencimiento de cuota actual</label>
                      <input
                        type="date"
                        className="tabular-nums"
                        value={editingItem.fecha_primer_vencimiento}
                        onChange={e => setEditingItem(prev => ({ ...prev, fecha_primer_vencimiento: e.target.value }))}
                      />
                    </div>
                  </div>
                </>
              )}

              {categoriasConfig.length > 0 && (
                <div className="form-grid-2">
                  <div className="form-group">
                    <label>Categoría</label>
                    <select
                      value={editingItem.categoria}
                      onChange={e => setEditingItem(prev => ({ ...prev, categoria: e.target.value, subcategoria: 'Otros' }))}
                    >
                      {categoriasConfig.map(cat => (
                        <option key={cat.id} value={cat.id}>{cat.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Subcategoría</label>
                    <select
                      value={editingItem.subcategoria || 'Otros'}
                      onChange={e => setEditingItem(prev => ({ ...prev, subcategoria: e.target.value }))}
                    >
                      {(() => {
                        const catData = categoriasConfig.find(c => c.id === editingItem.categoria);
                        if (!catData || !catData.subcategorias.length) {
                          return <option value="Otros">Otros</option>;
                        }
                        return catData.subcategorias.map(sub => (
                          <option key={sub.id} value={sub.id}>{sub.label}</option>
                        ));
                      })()}
                    </select>
                  </div>
                </div>
              )}

              <div className="modal-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <button
                  type="button"
                  className="danger-ghost"
                  onClick={() => {
                    if (editingItem.tipo === 'cuota') {
                      handleDeleteCuota(editingItem.id);
                    } else {
                      handleDeleteSuscripcion(editingItem.id);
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
        </BottomSheet>
      )}
    </main>
  );
};

export default TarjetasBandeja;
