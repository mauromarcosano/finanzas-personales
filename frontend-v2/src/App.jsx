import { useState, useEffect, useMemo, useRef } from 'react';
import { Wallet, ChevronLeft, ChevronRight, Sparkles, Bell, FileText, Settings, Lock, RefreshCw, Plus, MoreHorizontal, LayoutDashboard, CreditCard, Download, Plane } from 'lucide-react';
import { toast } from 'sonner';
import './index.css';

import Dashboard from './components/Dashboard';
import TarjetasBandeja from './components/TarjetasBandeja';
import CreateModal from './components/modals/CreateModal';
import EditModal from './components/modals/EditModal';
import AiModal from './components/modals/AiModal';
import ReminderModal from './components/modals/ReminderModal';
import ScanResumenModal from './components/modals/ScanResumenModal';
import ConfigModal from './components/modals/ConfigModal';
import BudgetModal from './components/modals/BudgetModal';
import TravelModeModal from './components/modals/TravelModeModal';
import AuthLockScreen, { getIsAuthenticated, logoutUser } from './components/AuthLockScreen';

import { API_BASE } from './config';
import {
  loadTravelConfig,
  saveTravelConfigLocal,
  getCachedTravelRates,
  fetchTravelRates,
  getCurrencyMeta
} from './services/currencyService';

const API_URL = `${API_BASE}/api/gastos`;

function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(() => getIsAuthenticated());
  const [currentUser, setCurrentUser] = useState(null);
  const [gastos, setGastos] = useState([]);
  const [editingGasto, setEditingGasto] = useState(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [isReminderModalOpen, setIsReminderModalOpen] = useState(false);
  const [isScanModalOpen, setIsScanModalOpen] = useState(false);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [categoryFilter, setCategoryFilter] = useState('Todas');
  const [subCategoryFilter, setSubCategoryFilter] = useState('Todas');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('Todos');
  const [currentTab, setCurrentTab] = useState('dashboard');
  const [cuotasPendientes, setCuotasPendientes] = useState([]);
  const [suscripciones, setSuscripciones] = useState([]);
  const [tarjetas, setTarjetas] = useState([]);
  const [categoriasConfig, setCategoriasConfig] = useState([]);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [isTravelModalOpen, setIsTravelModalOpen] = useState(false);
  const [travelConfig, setTravelConfig] = useState(() => loadTravelConfig());
  const [travelRates, setTravelRates] = useState(() => getCachedTravelRates());
  const [refreshingRates, setRefreshingRates] = useState(false);
  const [monthlyStats, setMonthlyStats] = useState(null);
  const [presupuestos, setPresupuestos] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('date_desc');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [actionSheetDragY, setActionSheetDragY] = useState(0);
  const [isDraggingActionSheet, setIsDraggingActionSheet] = useState(false);
  const actionSheetDragRef = useRef({ active: false, startY: 0, startTime: 0 });
  const actionSheetDragYRef = useRef(0);
  const lastFetchRef = useRef(0);

  useEffect(() => {
    actionSheetDragYRef.current = actionSheetDragY;
  }, [actionSheetDragY]);

  const closeActionSheet = () => {
    setActionSheetDragY(0);
    setIsDraggingActionSheet(false);
    actionSheetDragRef.current.active = false;
    setIsMobileMenuOpen(false);
  };

  const handleActionSheetPointerDown = (e) => {
    if (e.button && e.button !== 0) return;
    actionSheetDragRef.current = { active: true, startY: e.clientY, startTime: Date.now() };
    setIsDraggingActionSheet(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (_) {}
  };

  const handleActionSheetPointerMove = (e) => {
    if (!actionSheetDragRef.current.active) return;
    setActionSheetDragY(Math.max(0, e.clientY - actionSheetDragRef.current.startY));
  };

  const handleActionSheetPointerUp = () => {
    if (!actionSheetDragRef.current.active) return;
    const dy = actionSheetDragYRef.current;
    const elapsed = Math.max(1, Date.now() - actionSheetDragRef.current.startTime);
    const velocity = dy / elapsed;
    actionSheetDragRef.current.active = false;
    setIsDraggingActionSheet(false);
    if (dy > 80 || (dy > 35 && velocity > 0.45)) {
      closeActionSheet();
    } else {
      setActionSheetDragY(0);
    }
  };

  const fetchMonthlyStats = async (targetDate = currentDate) => {
    try {
      const month = targetDate.getMonth() + 1;
      const year = targetDate.getFullYear();
      const res = await fetch(`${API_URL}/stats/monthly?months=6&month=${month}&year=${year}`);
      if (res.ok) {
        setMonthlyStats(await res.json());
      }
    } catch (error) {
      console.error('Error fetching monthly stats:', error);
    }
  };

  const fetchPresupuestos = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/presupuestos`);
      if (res.ok) {
        setPresupuestos(await res.json());
      }
    } catch (error) {
      console.error('Error fetching presupuestos:', error);
    }
  };

  const fetchCuotas = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/cuotas`);
      if (res.ok) {
        const data = await res.json();
        setCuotasPendientes(data);
      }
    } catch (error) {
      console.error('Error fetching cuotas:', error);
    }
  };

  const fetchSuscripciones = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/suscripciones`);
      if (res.ok) {
        setSuscripciones(await res.json());
      }
    } catch (error) {
      console.error('Error fetching suscripciones:', error);
    }
  };

  const fetchTarjetas = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/tarjetas`);
      if (res.ok) {
        setTarjetas(await res.json());
      }
    } catch (error) {
      console.error('Error fetching tarjetas:', error);
    }
  };

  const fetchCurrentUser = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/me`);
      if (res.ok) {
        const user = await res.json();
        setCurrentUser(user);
        if (user?.travel_config) {
          setTravelConfig(saveTravelConfigLocal(user.travel_config));
        }
      }
    } catch (error) {
      console.error('Error fetching user profile:', error);
    }
  };

  const refreshTravelRates = async (force = false) => {
    setRefreshingRates(true);
    try {
      const next = await fetchTravelRates(force);
      setTravelRates(next);
      return next;
    } finally {
      setRefreshingRates(false);
    }
  };

  const handleSaveTravelConfig = async (nextConfig) => {
    const savedLocal = saveTravelConfigLocal(nextConfig);
    setTravelConfig(savedLocal);
    try {
      const res = await fetch(`${API_BASE}/api/auth/travel-mode`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(savedLocal)
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.travel_config) {
          setTravelConfig(saveTravelConfigLocal(data.travel_config));
        }
      }
    } catch (_) {}
    toast.success(
      savedLocal.enabled
        ? `Modo Viaje activado (${getCurrencyMeta(savedLocal.currency).flag} ${savedLocal.wallet})`
        : 'Modo Viaje desactivado'
    );
  };

  const activeTheme = currentUser?.theme || localStorage.getItem('billetera_theme') || 'zinc-dark';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', activeTheme);
    localStorage.setItem('billetera_theme', activeTheme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        activeTheme === 'rose-pastel'
          ? '#FFF7F9'
          : activeTheme === 'pure-light'
            ? '#F7F7F8'
            : '#09090B'
      );
    }
  }, [activeTheme]);

  const fetchGastos = async (targetDate = currentDate) => {
    try {
      const month = targetDate.getMonth() + 1;
      const year = targetDate.getFullYear();
      const res = await fetch(`${API_URL}?month=${month}&year=${year}`);
      if (res.ok) {
        const data = await res.json();
        setGastos(data);
      }
    } catch (error) {
      console.error('Error fetching gastos:', error);
    }
  };

  const fetchCategoriasConfig = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/categorias`);
      if (res.ok) {
        setCategoriasConfig(await res.json());
      }
    } catch (error) {
      console.error('Error fetching categorias:', error);
    }
  };

  const refreshAllData = async (manual = false, targetDate = currentDate) => {
    if (manual) setIsRefreshing(true);
    try {
      await Promise.all([
        fetchGastos(targetDate),
        fetchCuotas(),
        fetchSuscripciones(),
        fetchTarjetas(),
        fetchMonthlyStats(targetDate),
        fetchPresupuestos()
      ]);
      lastFetchRef.current = Date.now();
      if (manual) toast.success('Datos actualizados');
    } finally {
      if (manual) setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated) return;
    fetchCurrentUser();
    refreshAllData(false, currentDate);
    fetchCategoriasConfig();
    refreshTravelRates(false);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchRef.current > 10000) {
        refreshAllData(false, currentDate);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshAllData(false, currentDate);
      }
    }, 60000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(interval);
    };
  }, [currentDate, isAuthenticated]);

  const displayGastos = useMemo(() => {
    return gastos;
  }, [gastos]);

  const { totalMes, totalTarjeta, chartData, mayorGasto, uniqueCategories, uniqueSubCategories, categoryTotalsMap } = useMemo(() => {
    const categoryTotals = {};
    let total = 0;
    let totalTC = 0;
    let maxGasto = null;
    const cats = new Set();
    const subCats = new Set();
    
    displayGastos.forEach(g => {
      const cat = g.categoria || 'Otros';
      const subcat = g.subcategoria || 'Otros';
      const monto = parseFloat(g.monto) || 0;
      
      if (!maxGasto || monto > parseFloat(maxGasto.monto)) {
        maxGasto = g;
      }
      
      total += monto;
      if (g.metodo_pago === 'Tarjeta_Credito') {
        totalTC += monto;
      }

      categoryTotals[cat] = (categoryTotals[cat] || 0) + monto;
      cats.add(cat);
      if (categoryFilter === 'Todas' || cat === categoryFilter) {
        subCats.add(subcat);
      }
    });

    const chartTotal = total || 1;
    let currentOffset = 0;
    const colors = activeTheme === 'rose-pastel'
      ? ['#DB5A8E', '#C084FC', '#F48B94', '#F59E9B', '#A78BFA', '#67B8A8', '#7DA7E8', '#E9A8C9', '#D88FA8', '#B8A0B0']
      : activeTheme === 'pure-light'
        ? ['#4F46E5', '#2563EB', '#0D9488', '#D97706', '#E11D48', '#7C3AED', '#059669', '#0284C7', '#64748B', '#EA580C']
        : ['#5E6AD2', '#3B82F6', '#14B8A6', '#94A3B8', '#D97757', '#A78BFA', '#64748B', '#4ADE80', '#D4A72C', '#71717A'];
    
    const sortedCategories = Object.entries(categoryTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([name, value], index) => {
        const cleanName = name.replace(/_/g, ' ');
        return { name: cleanName, value, color: colors[index % colors.length], filterKey: name };
      });

    const slices = sortedCategories.map(slice => {
      const pct = (slice.value / chartTotal) * 100;
      const offset = currentOffset;
      currentOffset -= pct;
      return { ...slice, pct, offset };
    });

    return { 
      totalMes: total, 
      totalTarjeta: totalTC,
      chartData: slices, 
      mayorGasto: maxGasto,
      uniqueCategories: Array.from(cats).sort(),
      uniqueSubCategories: Array.from(subCats).sort(),
      categoryTotalsMap: categoryTotals
    };
  }, [displayGastos, categoryFilter, activeTheme]);

  const handleSaveCreate = async (e, isSuscripcion) => {
    e.preventDefault();
    if (isSuscripcion) {
      await fetchSuscripciones();
      toast.success('Suscripción guardada');
      setIsCreating(false);
      return;
    }
    
    try {
      const formData = new FormData(e.target);
      const rawTarjetaId = formData.get('tarjeta_id');
      const rawFirstDue = formData.get('fecha_primer_vencimiento');
      const rawMonedaOrigen = formData.get('moneda_origen');
      const rawMontoOrigen = formData.get('monto_origen');
      const rawCotiz = formData.get('cotizacion_aplicada');
      const rawBilletera = formData.get('billetera_viaje');
      const newGasto = {
        descripcion: formData.get('descripcion'),
        monto: parseFloat(formData.get('monto')),
        categoria: formData.get('categoria'),
        subcategoria: formData.get('subcategoria') || 'Otros',
        metodo_pago: formData.get('metodo_pago') || 'Debito_Efectivo',
        cuotas: parseInt(formData.get('cuotas'), 10) || 1,
        cuota_actual: parseInt(formData.get('cuota_actual'), 10) || 1,
        monto_tipo: formData.get('monto_tipo') || 'por_cuota',
        fecha: formData.get('fecha') || undefined,
        tarjeta_id: rawTarjetaId ? parseInt(rawTarjetaId, 10) : undefined,
        fecha_primer_vencimiento: rawFirstDue || undefined,
        moneda_origen: rawMonedaOrigen || 'ARS',
        monto_origen: rawMontoOrigen ? parseFloat(rawMontoOrigen) : undefined,
        cotizacion_aplicada: rawCotiz ? parseFloat(rawCotiz) : undefined,
        billetera_viaje: rawBilletera || undefined
      };

      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newGasto)
      });
      
      if (res.ok) {
        const result = await res.json();
        if (result.cuotas) {
           fetchCuotas();
           setCurrentTab('tarjetas');
           if (!rawFirstDue) {
             toast.warning('Compra guardada · Configurá el vencimiento de esta tarjeta en Tarjetas');
           } else {
             toast.success('Compra en cuotas agregada');
           }
        } else {
           setGastos(prev => [result, ...prev]);
           fetchMonthlyStats(currentDate);
           toast.success('Gasto registrado');
        }
        setIsCreating(false);
      } else {
        toast.error('Error al guardar el gasto');
      }
    } catch (error) {
      console.error('Error creating:', error);
      toast.error('Error de conexión al guardar');
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    try {
      const formData = new FormData(e.target);
      const rawTarjetaId = formData.get('tarjeta_id');
      const mPago = formData.get('metodo_pago') || 'Debito_Efectivo';
      const updatedGasto = {
        descripcion: formData.get('descripcion'),
        monto: parseFloat(formData.get('monto')),
        categoria: formData.get('categoria'),
        subcategoria: formData.get('subcategoria') || 'Otros',
        metodo_pago: mPago,
        fecha: formData.get('fecha') || undefined,
        tarjeta_id: mPago === 'Tarjeta_Credito' && rawTarjetaId ? parseInt(rawTarjetaId, 10) : null
      };

      const res = await fetch(`${API_URL}/${editingGasto.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedGasto)
      });
      
      if (res.ok) {
        const result = await res.json();
        setGastos(prev => prev.map(g => g.id === result.id ? result : g));
        fetchMonthlyStats(currentDate);
        setEditingGasto(null);
        toast.success('Gasto actualizado');
      } else {
        toast.error('Error al actualizar el gasto');
      }
    } catch (error) {
      console.error('Error updating:', error);
      toast.error('Error de conexión al actualizar');
    }
  };

  const liquidarCuota = async (id) => {
    try {
      const res = await fetch(`${API_BASE}/api/cuotas/${id}/pagar`, { method: 'POST' });
      if (res.ok) {
        fetchCuotas();
      } else {
        const err = await res.json();
        alert('Error: ' + err.error);
      }
    } catch (error) {
      console.error('Error liquidando cuota:', error);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('¿Estás seguro de que querés borrar este gasto?')) return false;
    try {
      const res = await fetch(`${API_URL}/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setGastos(prev => prev.filter(g => g.id !== id));
        fetchMonthlyStats(currentDate);
        toast.success('Gasto eliminado');
        return true;
      } else {
        toast.error('Error al eliminar el gasto');
        return false;
      }
    } catch (error) {
      console.error('Error deleting:', error);
      toast.error('Error de conexión al eliminar');
      return false;
    }
  };

  const handleExportCsv = async () => {
    try {
      const month = currentDate.getMonth() + 1;
      const year = currentDate.getFullYear();
      const res = await fetch(`${API_URL}/export/csv?month=${month}&year=${year}`);
      if (!res.ok) {
        toast.error('Error al exportar CSV');
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gastos_${String(month).padStart(2, '0')}_${year}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success('CSV descargado');
    } catch (error) {
      console.error('Error exporting CSV:', error);
      toast.error('Error de conexión al exportar CSV');
    }
  };

  const prevMonth = () => setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  const nextMonth = () => setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  
  const monthName = currentDate.toLocaleDateString('es-AR', { month: 'long' });
  const capitalizedMonth = monthName.charAt(0).toUpperCase() + monthName.slice(1);
  const shortMonthRaw = currentDate.toLocaleDateString('es-AR', { month: 'short' }).replace('.', '');
  const shortMonth = shortMonthRaw.charAt(0).toUpperCase() + shortMonthRaw.slice(1);

  const normText = (str) => (str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  const filteredGastos = useMemo(() => {
    const q = normText(searchQuery.trim());
    const list = displayGastos.filter(g => {
      const matchCat = categoryFilter === 'Todas' || (g.categoria || '') === categoryFilter;
      const matchSubCat = subCategoryFilter === 'Todas' || (g.subcategoria || '') === subCategoryFilter;
      const matchPayment = paymentMethodFilter === 'Todos' || (g.metodo_pago || 'Debito_Efectivo') === paymentMethodFilter;
      if (!matchCat || !matchSubCat || !matchPayment) return false;
      if (!q) return true;
      const haystack = normText(`${g.descripcion || ''} ${(g.categoria || '').replace(/_/g, ' ')} ${(g.subcategoria || '').replace(/_/g, ' ')}`);
      return haystack.includes(q);
    });

    if (sortBy === 'amount_desc') {
      return [...list].sort((a, b) => parseFloat(b.monto) - parseFloat(a.monto));
    }
    if (sortBy === 'amount_asc') {
      return [...list].sort((a, b) => parseFloat(a.monto) - parseFloat(b.monto));
    }
    return list;
  }, [displayGastos, categoryFilter, subCategoryFilter, paymentMethodFilter, searchQuery, sortBy]);

  const filteredSubtotal = useMemo(() => {
    return filteredGastos.reduce((acc, g) => acc + (parseFloat(g.monto) || 0), 0);
  }, [filteredGastos]);

  const hasActiveFilters = categoryFilter !== 'Todas' || subCategoryFilter !== 'Todas' || paymentMethodFilter !== 'Todos' || searchQuery.trim() !== '';

  const handleSelectMonth = (year, month) => {
    setCurrentDate(new Date(year, month - 1, 1));
  };

  const handleClearFilters = () => {
    setCategoryFilter('Todas');
    setSubCategoryFilter('Todas');
    setPaymentMethodFilter('Todos');
    setSearchQuery('');
  };

  return (
    <div className="dashboard-container">
      <header className="app-header">
        <div className="app-header-left">
          <div className="brand-mark">
            <Wallet size={16} />
          </div>
          <h1 className="desktop-only">Mi Billetera Virtual</h1>
          <h1 className="mobile-only">Mis Finanzas</h1>
          {currentUser && (
            <span className="user-header-pill" title={`Sesión de @${currentUser.username}`}>
              {currentUser.display_name || currentUser.username}
            </span>
          )}
          {travelConfig.enabled && (
            <button
              type="button"
              className="travel-header-pill"
              onClick={() => {
                refreshTravelRates(false);
                setIsTravelModalOpen(true);
              }}
              title="Configurar Modo Viaje"
            >
              <span>{getCurrencyMeta(travelConfig.currency).flag}</span>
              <span className="desktop-only">Modo Viaje · {travelConfig.wallet}</span>
              <span className="mobile-only">{travelConfig.wallet}</span>
            </button>
          )}
        </div>

        <div className="segmented-control header-segmented" role="tablist" aria-label="Vista principal">
          <button
            type="button"
            className={`segmented-btn ${currentTab === 'dashboard' ? 'active' : ''}`}
            onClick={() => setCurrentTab('dashboard')}
          >
            Dashboard
          </button>
          <button
            type="button"
            className={`segmented-btn ${currentTab === 'tarjetas' ? 'active' : ''}`}
            onClick={() => {
              setCurrentTab('tarjetas');
              fetchCuotas();
            }}
          >
            Tarjetas
          </button>
        </div>

        <div className="app-header-actions">
          <div className="month-picker">
            <button
              type="button"
              className="icon-btn compact"
              onClick={prevMonth}
              title="Mes anterior"
            >
              <ChevronLeft size={15} />
            </button>
            <div className="month-picker-label">
              <span className="desktop-only">{capitalizedMonth}</span>
              <span className="mobile-only">{shortMonth}</span>{' '}
              <span style={{ color: 'var(--text-muted)' }}>{currentDate.getFullYear()}</span>
            </div>
            <button
              type="button"
              className="icon-btn compact"
              onClick={nextMonth}
              title="Mes siguiente"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <button
            type="button"
            className="primary desktop-only"
            onClick={() => setIsCreating(true)}
          >
            <Plus size={15} />
            <span>Nuevo Gasto</span>
          </button>

          <button
            type="button"
            className="icon-btn mobile-only mobile-menu-trigger"
            onClick={() => setIsMobileMenuOpen(true)}
            title="Más opciones"
            aria-label="Menú de opciones"
          >
            <MoreHorizontal size={18} />
          </button>

          <div className="header-tools">
            <button
              type="button"
              className={`icon-btn ${travelConfig.enabled ? 'travel-tool-active' : ''}`}
              onClick={() => {
                refreshTravelRates(false);
                setIsTravelModalOpen(true);
              }}
              title="Modo Viaje"
            >
              <Plane size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setIsAiModalOpen(true)}
              title="Análisis IA"
            >
              <Sparkles size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setIsScanModalOpen(true)}
              title="Escanear Resumen (PDF / Imagen)"
            >
              <FileText size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setIsReminderModalOpen(true)}
              title="Recordatorio por Telegram"
            >
              <Bell size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => refreshAllData(true)}
              title="Actualizar datos"
              disabled={isRefreshing}
            >
              <RefreshCw size={16} className={isRefreshing ? 'spin' : ''} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setIsConfigModalOpen(true)}
              title="Configuración y Categorías"
            >
              <Settings size={16} />
            </button>
            {getIsAuthenticated() && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  logoutUser();
                  setIsAuthenticated(false);
                }}
                title="Bloquear sesión"
              >
                <Lock size={16} />
              </button>
            )}
          </div>
        </div>
      </header>

      {currentTab === 'tarjetas' && (
        <TarjetasBandeja 
          cuotasPendientes={cuotasPendientes}
          fetchCuotas={fetchCuotas}
          liquidarCuota={liquidarCuota}
          setIsCreating={setIsCreating}
          currentDate={currentDate}
          suscripciones={suscripciones}
          fetchSuscripciones={fetchSuscripciones}
          tarjetas={tarjetas}
          fetchTarjetas={fetchTarjetas}
          categoriasConfig={categoriasConfig}
        />
      )}

      {currentTab === 'dashboard' && (
        <Dashboard 
          totalMes={totalMes}
          totalTarjeta={totalTarjeta}
          mayorGasto={mayorGasto}
          chartData={chartData}
          uniqueCategories={uniqueCategories}
          uniqueSubCategories={uniqueSubCategories}
          categoryFilter={categoryFilter}
          setCategoryFilter={setCategoryFilter}
          subCategoryFilter={subCategoryFilter}
          setSubCategoryFilter={setSubCategoryFilter}
          paymentMethodFilter={paymentMethodFilter}
          setPaymentMethodFilter={setPaymentMethodFilter}
          filteredGastos={filteredGastos}
          setIsCreating={setIsCreating}
          setEditingGasto={setEditingGasto}
          handleDelete={handleDelete}
          handleExportCsv={handleExportCsv}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          sortBy={sortBy}
          setSortBy={setSortBy}
          filteredSubtotal={filteredSubtotal}
          hasActiveFilters={hasActiveFilters}
          handleClearFilters={handleClearFilters}
          monthlyStats={monthlyStats}
          selectedYear={currentDate.getFullYear()}
          selectedMonth={currentDate.getMonth() + 1}
          onSelectMonth={handleSelectMonth}
          presupuestos={presupuestos}
          categoryTotalsMap={categoryTotalsMap}
          categoriasConfig={categoriasConfig}
          onOpenBudgets={() => setIsBudgetModalOpen(true)}
          onOpenTarjetas={() => {
            setCurrentTab('tarjetas');
            fetchCuotas();
          }}
        />
      )}

      <nav className="mobile-bottom-nav mobile-only" aria-label="Navegación principal móvil">
        <button
          type="button"
          className={`mobile-nav-item ${currentTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => setCurrentTab('dashboard')}
        >
          <LayoutDashboard size={20} />
          <span>Dashboard</span>
        </button>

        <button
          type="button"
          className="mobile-fab-btn"
          onClick={() => setIsCreating(true)}
          aria-label="Nuevo Gasto"
          title="Nuevo Gasto"
        >
          <Plus size={22} strokeWidth={2.5} />
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${currentTab === 'tarjetas' ? 'active' : ''}`}
          onClick={() => {
            setCurrentTab('tarjetas');
            fetchCuotas();
          }}
        >
          <CreditCard size={20} />
          <span>Tarjetas</span>
        </button>
      </nav>

      {isMobileMenuOpen && (
        <div
          className="action-sheet-overlay mobile-only"
          onClick={closeActionSheet}
          role="dialog"
          aria-modal="true"
          aria-label="Herramientas"
          style={{
            opacity: Math.max(0.2, 1 - actionSheetDragY / 340),
            transition: isDraggingActionSheet ? 'none' : 'opacity 0.18s ease'
          }}
        >
          <div
            className="action-sheet-container"
            onClick={e => e.stopPropagation()}
            style={{
              transform: actionSheetDragY > 0 ? `translateY(${actionSheetDragY}px)` : undefined,
              transition: isDraggingActionSheet ? 'none' : 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
            }}
          >
            <div className="action-sheet-group">
              <div
                className="sheet-drag-handle mobile-only"
                style={{ margin: 0, padding: '0.5rem 0 0.25rem' }}
                onPointerDown={handleActionSheetPointerDown}
                onPointerMove={handleActionSheetPointerMove}
                onPointerUp={handleActionSheetPointerUp}
                onPointerCancel={handleActionSheetPointerUp}
                role="button"
                tabIndex={-1}
                aria-label="Deslizar hacia abajo para cerrar"
              >
                <span className="sheet-drag-pill" />
              </div>
              <button
                type="button"
                className="action-sheet-item"
                onClick={() => {
                  closeActionSheet();
                  refreshTravelRates(false);
                  setIsTravelModalOpen(true);
                }}
              >
                <Plane size={18} />
                <span>Modo Viaje</span>
                {travelConfig.enabled && (
                  <span className="action-sheet-badge">
                    {getCurrencyMeta(travelConfig.currency).flag} {travelConfig.wallet}
                  </span>
                )}
              </button>
              <button
                type="button"
                className="action-sheet-item"
                onClick={() => { closeActionSheet(); setIsAiModalOpen(true); }}
              >
                <Sparkles size={18} />
                <span>Análisis IA</span>
              </button>
              <button
                type="button"
                className="action-sheet-item"
                onClick={() => { closeActionSheet(); setIsScanModalOpen(true); }}
              >
                <FileText size={18} />
                <span>Escanear Resumen</span>
              </button>
              <button
                type="button"
                className="action-sheet-item"
                onClick={() => { closeActionSheet(); setIsReminderModalOpen(true); }}
              >
                <Bell size={18} />
                <span>Recordatorios</span>
              </button>
              <button
                type="button"
                className="action-sheet-item"
                onClick={() => { closeActionSheet(); handleExportCsv(); }}
              >
                <Download size={18} />
                <span>Exportar CSV</span>
              </button>
              <button
                type="button"
                className="action-sheet-item"
                onClick={() => { closeActionSheet(); refreshAllData(true); }}
                disabled={isRefreshing}
              >
                <RefreshCw size={18} className={isRefreshing ? 'spin' : ''} />
                <span>Actualizar datos</span>
              </button>
              <button
                type="button"
                className="action-sheet-item"
                onClick={() => { closeActionSheet(); setIsConfigModalOpen(true); }}
              >
                <Settings size={18} />
                <span>Configuración y Categorías</span>
              </button>
              {getIsAuthenticated() && (
                <button
                  type="button"
                  className="action-sheet-item danger"
                  onClick={() => {
                    closeActionSheet();
                    logoutUser();
                    setIsAuthenticated(false);
                  }}
                >
                  <Lock size={18} />
                  <span>Bloquear sesión</span>
                </button>
              )}
            </div>

            <button
              type="button"
              className="action-sheet-cancel"
              onClick={closeActionSheet}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {isCreating && (
        <CreateModal 
          currentTab={currentTab} 
          setIsCreating={setIsCreating} 
          handleSaveCreate={handleSaveCreate} 
          categoriasConfig={categoriasConfig}
          tarjetas={tarjetas}
          fetchTarjetas={fetchTarjetas}
          travelConfig={travelConfig}
          travelRates={travelRates}
          onRefreshTravelRates={refreshTravelRates}
        />
      )}

      {editingGasto && (
        <EditModal 
          editingGasto={editingGasto} 
          setEditingGasto={setEditingGasto} 
          handleSaveEdit={handleSaveEdit}
          handleDelete={handleDelete}
          categoriasConfig={categoriasConfig}
          tarjetas={tarjetas}
          fetchTarjetas={fetchTarjetas}
        />
      )}

      <AiModal 
        isOpen={isAiModalOpen}
        onClose={() => setIsAiModalOpen(false)}
        monthName={`${capitalizedMonth} ${currentDate.getFullYear()}`}
        totalMes={totalMes}
        totalTarjeta={totalTarjeta}
        mayorGasto={mayorGasto}
        chartData={chartData}
        gastos={gastos}
      />

      <ReminderModal 
        isOpen={isReminderModalOpen}
        onClose={() => setIsReminderModalOpen(false)}
      />

      <ScanResumenModal 
        isOpen={isScanModalOpen}
        onClose={() => setIsScanModalOpen(false)}
        onImportSuccess={() => {
          fetchGastos();
          fetchCuotas();
          fetchMonthlyStats();
        }}
      />

      {isConfigModalOpen && (
        <ConfigModal
          isOpen={isConfigModalOpen}
          onClose={() => setIsConfigModalOpen(false)}
          categorias={categoriasConfig}
          setCategorias={setCategoriasConfig}
          currentUser={currentUser}
          setCurrentUser={setCurrentUser}
        />
      )}

      {isBudgetModalOpen && (
        <BudgetModal
          onClose={() => setIsBudgetModalOpen(false)}
          categoriasConfig={categoriasConfig}
          presupuestos={presupuestos}
          setPresupuestos={setPresupuestos}
          categoryTotalsMap={categoryTotalsMap}
          totalMes={totalMes}
        />
      )}

      <TravelModeModal
        isOpen={isTravelModalOpen}
        onClose={() => setIsTravelModalOpen(false)}
        travelConfig={travelConfig}
        travelRates={travelRates}
        onSave={handleSaveTravelConfig}
        onRefreshRates={refreshTravelRates}
        refreshingRates={refreshingRates}
      />

      {!isAuthenticated && (
        <AuthLockScreen
          onAuthenticated={(loggedUser) => {
            if (loggedUser) {
              setCurrentUser(loggedUser);
              if (loggedUser.travel_config) {
                setTravelConfig(saveTravelConfigLocal(loggedUser.travel_config));
              }
            }
            setIsAuthenticated(true);
          }}
        />
      )}
    </div>
  );
}

export default App;
