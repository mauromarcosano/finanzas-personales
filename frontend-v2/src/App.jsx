import { useState, useEffect, useMemo, useRef } from 'react';
import { Wallet, Bell, Plus, CreditCard, Link2, LayoutGrid } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import './index.css';

import Dashboard from './components/Dashboard';
import TarjetasBandeja from './components/TarjetasBandeja';
import ConexionesView from './components/ConexionesView';
import AjustesView from './components/AjustesView';
import UserAvatar from './components/UserAvatar';
import CreateModal from './components/modals/CreateModal';
import EditModal from './components/modals/EditModal';
import AiModal from './components/modals/AiModal';
import ReminderModal from './components/modals/ReminderModal';
import ScanResumenModal from './components/modals/ScanResumenModal';
import ConfigModal from './components/modals/ConfigModal';
import BudgetModal from './components/modals/BudgetModal';
import TravelModeModal from './components/modals/TravelModeModal';
import PendingReviewModal from './components/modals/PendingReviewModal';
import AuthLockScreen, { getIsAuthenticated, logoutUser } from './components/AuthLockScreen';

import { API_BASE } from './config';
import {
  registerPushServiceWorker,
  fetchPushServerStatus,
  getActiveBrowserSubscription,
  updateAppBadgeCount
} from './services/pushService';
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
  const [configInitialTab, setConfigInitialTab] = useState('categorias');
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
  const [mpStatus, setMpStatus] = useState({ loaded: false, configured: false, missing: [], connected: false, integration: null });
  const [pendingGastos, setPendingGastos] = useState([]);
  const [isPendingModalOpen, setIsPendingModalOpen] = useState(false);
  const [initialPendingGastoId, setInitialPendingGastoId] = useState(null);
  const [pushActive, setPushActive] = useState(false);
  const lastFetchRef = useRef(0);

  const openConfigTab = (tab = 'categorias') => {
    setConfigInitialTab(tab);
    setIsConfigModalOpen(true);
  };

  const handleChangeTheme = async (theme) => {
    localStorage.setItem('billetera_theme', theme);
    setCurrentUser(prev => (prev ? { ...prev, theme } : { theme }));
    try {
      const res = await fetch(`${API_BASE}/api/auth/theme`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme })
      });
      if (res.ok) {
        const labels = {
          'pure-light': 'Claro Neutro',
          'zinc-dark': 'Dark Carbón',
          'rose-pastel': 'Rosa Pastel',
          'forest-gold': 'Bosque & Oro'
        };
        toast.success(`Tema ${labels[theme] || theme} aplicado`);
      } else {
        toast.error('No se pudo guardar el tema en el servidor');
      }
    } catch (_) {
      toast.error('Error de conexión');
    }
  };

  const handleChangeAvatar = async (avatarId) => {
    const cleanUsername = String(currentUser?.username || '').toLowerCase().trim();
    if (cleanUsername) {
      try {
        localStorage.setItem(`billetera_avatar_${cleanUsername}`, avatarId);
      } catch (_) {}
    }
    setCurrentUser(prev => (prev ? { ...prev, avatar: avatarId } : { avatar: avatarId }));
    try {
      const res = await fetch(`${API_BASE}/api/auth/avatar`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatar: avatarId })
      });
      if (res.ok) {
        toast.success('Avatar 3D actualizado');
      } else {
        toast.error('No se pudo guardar el avatar en el servidor');
      }
    } catch (_) {
      toast.error('Error de conexión');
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
        if (user?.avatar && user?.username) {
          try {
            localStorage.setItem(`billetera_avatar_${String(user.username).toLowerCase().trim()}`, user.avatar);
          } catch (_) {}
        }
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
          ? '#FDF2F4'
          : activeTheme === 'pure-light'
            ? '#F8F9FA'
            : activeTheme === 'forest-gold'
              ? '#07110E'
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

  const fetchMpStatus = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/mercadopago/status`);
      if (res.ok) {
        const data = await res.json();
        setMpStatus({ loaded: true, ...data });
      }
    } catch (error) {
      console.error('Error fetching MP status:', error);
    }
  };

  const fetchPendingGastos = async () => {
    try {
      const res = await fetch(`${API_URL}/pending`);
      if (res.ok) {
        const data = await res.json();
        const items = Array.isArray(data?.items) ? data.items : [];
        setPendingGastos(items);
        updateAppBadgeCount(items.length);
        return items;
      }
    } catch (error) {
      console.error('Error fetching pending gastos:', error);
    }
    return [];
  };

  const openPendingReview = (gastoId = null) => {
    setInitialPendingGastoId(gastoId);
    setIsPendingModalOpen(true);
  };

  const handlePendingItemResolved = (resolvedGasto, action) => {
    setPendingGastos(prev => {
      const next = prev.filter(g => g.id !== resolvedGasto?.id);
      updateAppBadgeCount(next.length);
      return next;
    });
    if (action === 'delete' && resolvedGasto?.id) {
      setGastos(prev => prev.filter(g => g.id !== resolvedGasto.id));
    } else if (resolvedGasto?.id) {
      setGastos(prev => prev.map(g => g.id === resolvedGasto.id ? resolvedGasto : g));
    }
    fetchMonthlyStats(currentDate);
  };

  const refreshAllData = async (manual = false, targetDate = currentDate) => {
    if (manual) setIsRefreshing(true);
    try {
      await Promise.all([
        fetchGastos(targetDate),
        fetchPendingGastos(),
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
    fetchMpStatus();
    refreshTravelRates(false);
    registerPushServiceWorker();
    Promise.all([
      getActiveBrowserSubscription(),
      fetchPushServerStatus().catch(() => null)
    ]).then(([sub, srv]) => {
      setPushActive(Boolean(sub) || (srv?.subscribedCount || 0) > 0);
    }).catch(() => {});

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

  useEffect(() => {
    if (!isAuthenticated) return;
    const params = new URLSearchParams(window.location.search);
    const mpResult = params.get('mp_status');
    if (!mpResult) return;

    setCurrentTab('conexiones');
    if (mpResult === 'connected') {
      toast.success('¡Mercado Pago vinculado con éxito!');
      fetchMpStatus();
      refreshAllData(false, currentDate);
    } else if (mpResult === 'cancelled') {
      toast.info('Vinculación de Mercado Pago cancelada');
    } else if (mpResult === 'error') {
      toast.error(params.get('mp_reason') || 'Error al vincular Mercado Pago');
    }

    params.delete('mp_status');
    params.delete('mp_reason');
    const cleanSearch = params.toString();
    const nextUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('review_pending') === '1') {
      const gastoIdParam = params.get('gasto_id');
      setCurrentTab('dashboard');
      fetchPendingGastos().then((items) => {
        if (items.length > 0) {
          openPendingReview(gastoIdParam ? Number(gastoIdParam) : items[0].id);
        }
      });
      params.delete('review_pending');
      params.delete('gasto_id');
      const cleanSearch = params.toString();
      const nextUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const handleSwMessage = (event) => {
        if (event?.data?.type === 'OPEN_PENDING_REVIEW') {
          const targetId = event.data.gastoId ? Number(event.data.gastoId) : null;
          setCurrentTab('dashboard');
          fetchPendingGastos().then((items) => {
            if (items.length > 0) {
              openPendingReview(targetId || items[0].id);
            }
          });
        }
      };
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
      return () => {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      };
    }
  }, [isAuthenticated]);

  const displayGastos = useMemo(() => {
    return gastos;
  }, [gastos]);

  const { totalMes, totalTarjeta, foreignCount, chartData, mayorGasto, uniqueCategories, uniqueSubCategories, categoryTotalsMap } = useMemo(() => {
    const categoryTotals = {};
    let total = 0;
    let totalTC = 0;
    let foreignCnt = 0;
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
      if (g.moneda_origen && g.moneda_origen !== 'ARS') {
        foreignCnt += 1;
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
        : activeTheme === 'forest-gold'
          ? ['#D6B472', '#34D399', '#5FA8A0', '#C98A63', '#8BA89B', '#E6CA93', '#4E8275', '#B09A7A', '#6BB8A8', '#758A81']
          : ['#10B981', '#5E6AD2', '#3B82F6', '#94A3B8', '#D97757', '#A78BFA', '#64748B', '#4ADE80', '#D4A72C', '#71717A'];
    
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
      foreignCount: foreignCnt,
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
        setPendingGastos(prev => {
          const next = prev.filter(g => g.id !== result.id);
          updateAppBadgeCount(next.length);
          return next;
        });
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

  const PAGE_TITLES = {
    dashboard: 'Gastos',
    tarjetas: 'Tarjetas',
    conexiones: 'Conexiones',
    ajustes: 'Más'
  };
  const pageTitle = PAGE_TITLES[currentTab] || 'Gastos';
  const userDisplayName = currentUser?.display_name || currentUser?.username || 'Perfil';
  const userInitial = userDisplayName.charAt(0).toUpperCase();
  const connectedCount =
    (currentUser?.telegram_linked ? 1 : 0) +
    (currentUser?.webhook_token ? 1 : 0) +
    (mpStatus?.connected ? 1 : 0) +
    (tarjetas.length > 0 ? 1 : 0) +
    (travelConfig?.enabled ? 1 : 0);

  return (
    <>
      <div className="dashboard-container">
      <header className="app-header ios-header">
        <div className="app-header-left">
          <h1 className="ios-page-title">{pageTitle}</h1>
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
            Gastos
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
          <button
            type="button"
            className={`segmented-btn ${currentTab === 'conexiones' ? 'active' : ''}`}
            onClick={() => setCurrentTab('conexiones')}
          >
            Conexiones
          </button>
          <button
            type="button"
            className={`segmented-btn ${currentTab === 'ajustes' ? 'active' : ''}`}
            onClick={() => setCurrentTab('ajustes')}
          >
            Más
          </button>
        </div>

        <div className="app-header-actions">
          <button
            type="button"
            className="primary desktop-only"
            onClick={() => setIsCreating(true)}
          >
            <Plus size={15} />
            <span>Añadir gasto</span>
          </button>

          {currentTab === 'conexiones' && (
            <span className="conn-count-pill mobile-only tabular-nums">
              {connectedCount} {connectedCount === 1 ? 'activa' : 'activas'}
            </span>
          )}

          <button
            type="button"
            className="ios-avatar-btn"
            onClick={() => setCurrentTab('ajustes')}
            title={`Cuenta: ${userDisplayName} — Ajustes y Tema`}
          >
            <UserAvatar user={currentUser} size={32} />
            <span className="desktop-only ios-avatar-name">{userDisplayName}</span>
          </button>

          <button
            type="button"
            className="ios-bell-btn"
            onClick={() => setIsReminderModalOpen(true)}
            title="Recordatorios por Telegram"
            aria-label="Recordatorios"
          >
            <Bell size={18} />
          </button>
        </div>
      </header>

      <AnimatePresence mode="wait">
        <motion.div
          key={currentTab}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.19, ease: [0.22, 1, 0.36, 1] }}
        >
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
              foreignCount={foreignCount}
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
              capitalizedMonth={capitalizedMonth}
              shortMonth={shortMonth}
              onPrevMonth={prevMonth}
              onNextMonth={nextMonth}
              onSelectMonth={handleSelectMonth}
              presupuestos={presupuestos}
              categoryTotalsMap={categoryTotalsMap}
              categoriasConfig={categoriasConfig}
              onOpenBudgets={() => setIsBudgetModalOpen(true)}
              onOpenTarjetas={() => {
                setCurrentTab('tarjetas');
                fetchCuotas();
              }}
              pendingGastos={pendingGastos}
              onOpenPendingReview={openPendingReview}
            />
          )}

          {currentTab === 'conexiones' && (
            <ConexionesView
              currentUser={currentUser}
              setCurrentUser={setCurrentUser}
              tarjetas={tarjetas}
              gastos={displayGastos}
              travelConfig={travelConfig}
              mpStatus={mpStatus}
              onRefreshMpStatus={fetchMpStatus}
              onOpenTravelMode={() => {
                refreshTravelRates(false);
                setIsTravelModalOpen(true);
              }}
              onOpenTarjetas={() => {
                setCurrentTab('tarjetas');
                fetchCuotas();
              }}
              onRefreshData={() => refreshAllData(true)}
              isRefreshing={isRefreshing}
              setEditingGasto={setEditingGasto}
              onPushStatusChange={setPushActive}
            />
          )}

          {currentTab === 'ajustes' && (
            <AjustesView
              currentUser={currentUser}
              activeTheme={activeTheme}
              onChangeTheme={handleChangeTheme}
              onChangeAvatar={handleChangeAvatar}
              travelConfig={travelConfig}
              onOpenConfigTab={openConfigTab}
              onOpenBudgets={() => setIsBudgetModalOpen(true)}
              onOpenTravelMode={() => {
                refreshTravelRates(false);
                setIsTravelModalOpen(true);
              }}
              onOpenAi={() => setIsAiModalOpen(true)}
              onOpenScan={() => setIsScanModalOpen(true)}
              onOpenReminders={() => setIsReminderModalOpen(true)}
              onExportCsv={handleExportCsv}
              onRefreshData={() => refreshAllData(true)}
              isRefreshing={isRefreshing}
              onLockSession={getIsAuthenticated() ? () => {
                logoutUser();
                setIsAuthenticated(false);
              } : null}
              pushActive={pushActive}
              onOpenPushSettings={() => setCurrentTab('conexiones')}
            />
          )}
        </motion.div>
      </AnimatePresence>
      </div>

      <nav className="mobile-bottom-nav mobile-only" aria-label="Navegación principal móvil">
        <button
          type="button"
          className={`mobile-nav-item ${currentTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => setCurrentTab('dashboard')}
        >
          <span style={{ position: 'relative', display: 'inline-flex' }}>
            <Wallet size={20} />
            {pendingGastos.length > 0 && <span className="mobile-nav-dot" aria-hidden="true" />}
          </span>
          <span>Gastos</span>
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

        <button
          type="button"
          className="mobile-fab-btn"
          onClick={() => setIsCreating(true)}
          aria-label="Añadir gasto"
          title="Añadir gasto"
        >
          <Plus size={22} strokeWidth={2.5} />
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${currentTab === 'conexiones' ? 'active' : ''}`}
          onClick={() => setCurrentTab('conexiones')}
        >
          <Link2 size={20} />
          <span>Conexiones</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${currentTab === 'ajustes' ? 'active' : ''}`}
          onClick={() => setCurrentTab('ajustes')}
        >
          <LayoutGrid size={20} />
          <span>Más</span>
        </button>
      </nav>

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
        tarjetas={tarjetas}
        categoriasConfig={categoriasConfig}
        onImportSuccess={() => refreshAllData(false)}
      />

      {isConfigModalOpen && (
        <ConfigModal
          isOpen={isConfigModalOpen}
          onClose={() => setIsConfigModalOpen(false)}
          categorias={categoriasConfig}
          setCategorias={setCategoriasConfig}
          currentUser={currentUser}
          setCurrentUser={setCurrentUser}
          initialTab={configInitialTab}
          mpStatus={mpStatus}
          onRefreshMpStatus={fetchMpStatus}
          onRefreshData={() => refreshAllData(false)}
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

      <PendingReviewModal
        isOpen={isPendingModalOpen}
        onClose={() => {
          setIsPendingModalOpen(false);
          setInitialPendingGastoId(null);
        }}
        pendingGastos={pendingGastos}
        initialGastoId={initialPendingGastoId}
        categoriasConfig={categoriasConfig}
        onItemResolved={handlePendingItemResolved}
        onDeleteGasto={handleDelete}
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
    </>
  );
}

export default App;
