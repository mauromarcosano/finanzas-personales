import React, { useMemo, useState } from 'react';
import {
  FileText,
  Upload,
  Sparkles,
  CheckCircle2,
  X,
  RefreshCw,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Pencil,
  Calendar,
  Layers,
  Check
} from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE } from '../../config';
import BottomSheet from '../BottomSheet';
import BankBadge from '../BankBadge';

const API_URL = `${API_BASE}/api/ai`;

const FALLBACK_CATEGORIES = [
  { id: 'Supermercado_y_Alimentacion', label: 'Supermercado y Alimentación', subcategorias: [{ id: 'Compra_Fuerte_Mes', label: 'Compra Fuerte Mes' }, { id: 'Carniceria_Verduleria', label: 'Carnicería/Verdulería' }, { id: 'Panaderia', label: 'Panadería' }] },
  { id: 'Kiosco_y_Despensa', label: 'Kiosco y Despensa', subcategorias: [{ id: 'Antojos_y_Snacks', label: 'Antojos y Snacks' }, { id: 'Compras_de_Emergencia', label: 'Compras de Emergencia' }] },
  { id: 'Vivienda_y_Servicios', label: 'Vivienda y Servicios', subcategorias: [{ id: 'Luz_Agua_Gas', label: 'Luz/Agua/Gas' }, { id: 'Internet_y_Suscripciones', label: 'Internet y Suscripciones' }, { id: 'Arreglos_Casa', label: 'Arreglos Casa' }, { id: 'Equipamiento_Hogar', label: 'Equipamiento y Bazar' }] },
  { id: 'Transporte', label: 'Transporte', subcategorias: [{ id: 'Nafta', label: 'Nafta' }, { id: 'Repuestos_y_Peajes', label: 'Repuestos y Peajes' }, { id: 'Uber_y_Publico', label: 'Uber / Público' }] },
  { id: 'Ocio_y_Relaciones', label: 'Ocio y Relaciones', subcategorias: [{ id: 'Salidas_Pareja', label: 'Salidas Pareja' }, { id: 'Juntadas_Amigos', label: 'Juntadas Amigos' }, { id: 'Regalos', label: 'Regalos' }, { id: 'Delivery_y_Comida_Hecha', label: 'Delivery / Comida Hecha' }] },
  { id: 'Desarrollo_y_Trabajo', label: 'Desarrollo y Trabajo', subcategorias: [{ id: 'Herramientas_Trabajo', label: 'Herramientas de Trabajo' }, { id: 'Gimnasio', label: 'Gimnasio' }, { id: 'Salud_y_Farmacia', label: 'Salud y Farmacia' }, { id: 'Ropa', label: 'Ropa' }, { id: 'Otros', label: 'Otros' }] },
  { id: 'Ahorro_e_Inversiones', label: 'Ahorro e Inversiones', subcategorias: [{ id: 'Compra_Dolares', label: 'Compra Dólares' }, { id: 'Cripto_Inversiones', label: 'Cripto / Inversiones' }, { id: 'Ahorro_Fijo', label: 'Ahorro Fijo' }] },
  { id: 'Mascotas', label: 'Mascotas', subcategorias: [{ id: 'Alimento_Piedras', label: 'Alimento y Piedras' }, { id: 'Veterinario_Salud', label: 'Veterinario y Salud' }, { id: 'Accesorios_Juguetes', label: 'Accesorios / Juguetes' }] },
  { id: 'Otros', label: 'Otros', subcategorias: [{ id: 'Otros', label: 'Otros' }] }
];

const TAX_CATEGORY = {
  id: 'Impuestos_Cargos_Tarjeta',
  label: 'Impuestos / Cargos Tarjeta',
  subcategorias: [{ id: 'Impuestos_Tarjeta', label: 'Impuestos y Percepciones' }]
};

const formatArs = (num) => {
  const n = Number(num) || 0;
  return n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const formatUsd = (num) => {
  const n = Number(num) || 0;
  return n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const formatShortYmd = (ymd) => {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return '—';
  const [y, m, d] = ymd.slice(0, 10).split('-');
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const mLabel = months[Math.max(0, (parseInt(m, 10) || 1) - 1)];
  return `${parseInt(d, 10)} ${mLabel} ${y.slice(-2)}`;
};

const getItemTipoValue = (item) => {
  if (item.destino === 'debito') return 'debito';
  if (item.es_impuesto) return 'impuesto';
  if (item.tipo === 'cuota' || (parseInt(item.total_cuotas ?? item.cuotas, 10) || 1) > 1) return 'cuota';
  if (item.tipo === 'recurrente' || item.es_suscripcion || item.recurrente || item.destino === 'suscripcion') return 'recurrente';
  return 'unico';
};

const ScanResumenModal = ({ isOpen, onClose, onImportSuccess, tarjetas = [], categoriasConfig = [] }) => {
  const [selectedFile, setSelectedFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [errorInfo, setErrorInfo] = useState(null);
  const [showTechDetail, setShowTechDetail] = useState(false);
  const [activeFilter, setActiveFilter] = useState('todos');
  const [itemsToImport, setItemsToImport] = useState({});
  const [selectedTarjetaId, setSelectedTarjetaId] = useState('');
  const [updateCardDates, setUpdateCardDates] = useState(true);
  const [expandedItemId, setExpandedItemId] = useState(null);

  const allCategoryOptions = useMemo(() => {
    const base = Array.isArray(categoriasConfig) && categoriasConfig.length > 0
      ? categoriasConfig
      : FALLBACK_CATEGORIES;
    if (base.some(c => c.id === TAX_CATEGORY.id)) return base;
    return [...base, TAX_CATEGORY];
  }, [categoriasConfig]);

  const cardOptions = useMemo(() => {
    if (scanResult?.tarjetas_disponibles?.length > 0) return scanResult.tarjetas_disponibles;
    return tarjetas || [];
  }, [scanResult, tarjetas]);

  const itemCounts = useMemo(() => {
    const items = scanResult?.items || [];
    return {
      todos: items.length,
      nuevos: items.filter(i => !i.ya_registrado).length,
      registrados: items.filter(i => i.ya_registrado).length,
      cuotas: items.filter(i => getItemTipoValue(i) === 'cuota').length,
      recurrentes: items.filter(i => getItemTipoValue(i) === 'recurrente').length,
      impuestos: items.filter(i => i.es_impuesto).length
    };
  }, [scanResult]);

  const visibleItems = useMemo(() => {
    const items = scanResult?.items || [];
    switch (activeFilter) {
      case 'nuevos':
        return items.filter(i => !i.ya_registrado);
      case 'registrados':
        return items.filter(i => i.ya_registrado);
      case 'cuotas':
        return items.filter(i => getItemTipoValue(i) === 'cuota');
      case 'recurrentes':
        return items.filter(i => getItemTipoValue(i) === 'recurrente');
      case 'impuestos':
        return items.filter(i => i.es_impuesto);
      default:
        return items;
    }
  }, [scanResult, activeFilter]);

  const selectedStats = useMemo(() => {
    const items = scanResult?.items || [];
    let count = 0;
    let ars = 0;
    let usd = 0;
    let taxesArs = 0;

    for (const item of items) {
      if (!itemsToImport[item.id]) continue;
      count += 1;
      const amt = parseFloat(item.monto) || 0;
      if (item.moneda === 'USD') {
        usd += amt;
      } else {
        ars += amt;
        if (item.es_impuesto) taxesArs += amt;
      }
    }

    return {
      count,
      ars: Math.round(ars * 100) / 100,
      usd: Math.round(usd * 100) / 100,
      taxesArs: Math.round(taxesArs * 100) / 100
    };
  }, [scanResult, itemsToImport]);

  if (!isOpen) return null;

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    const isPdfByExt = /\.pdf$/i.test(file.name || '');
    if (!validTypes.includes(file.type) && !isPdfByExt) {
      setErrorInfo({
        message: 'Formato de archivo no soportado.',
        hint: 'Subí el PDF original del resumen o una captura/foto en PNG, JPG o WEBP.',
        reason_code: 'UNSUPPORTED_FORMAT',
        httpStatus: 400,
        technical_detail: `MIME recibido: "${file.type || 'desconocido'}" (${file.name})`
      });
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setErrorInfo({
        message: 'El archivo supera el máximo permitido de 15 MB.',
        hint: 'Usá el PDF descargado del homebanking o reducí la resolución de la foto.',
        reason_code: 'FILE_TOO_LARGE',
        httpStatus: 413,
        technical_detail: `Tamaño detectado: ${(file.size / 1024 / 1024).toFixed(2)} MB`
      });
      return;
    }

    setErrorInfo(null);
    setShowTechDetail(false);
    setSelectedFile(file);
  };

  const handleScan = async () => {
    if (!selectedFile) return;
    setLoading(true);
    setErrorInfo(null);
    setShowTechDetail(false);

    const reader = new FileReader();
    reader.onload = async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 95000);

      try {
        const fileBase64 = reader.result;
        const mimeType = selectedFile.type || (/\.pdf$/i.test(selectedFile.name || '') ? 'application/pdf' : 'image/jpeg');
        const res = await fetch(`${API_URL}/scan-resumen`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ fileBase64, mimeType })
        });

        const payload = await res.json().catch(() => null);
        if (!res.ok) {
          throw {
            isStructured: true,
            httpStatus: res.status,
            message: payload?.error || `Error del servidor (HTTP ${res.status})`,
            hint: payload?.hint || 'Podés reintentar el análisis con el mismo archivo.',
            reason_code: payload?.reason_code || `HTTP_${res.status}`,
            technical_detail: payload?.technical_detail || payload?.details || JSON.stringify(payload || {})
          };
        }

        setScanResult(payload);
        setActiveFilter('todos');
        setExpandedItemId(null);

        const defaultCardId =
          payload.detected_tarjeta_id ||
          payload.tarjetas_disponibles?.[0]?.id ||
          tarjetas?.[0]?.id ||
          '';
        setSelectedTarjetaId(defaultCardId ? String(defaultCardId) : '');
        setUpdateCardDates(Boolean(payload.cierre_actual || payload.vencimiento));

        const initialChecked = {};
        (payload.items || []).forEach(item => {
          initialChecked[item.id] = !item.ya_registrado;
        });
        setItemsToImport(initialChecked);
      } catch (err) {
        console.error('Error al escanear:', err);
        if (err?.name === 'AbortError') {
          setErrorInfo({
            message: 'La IA tardó demasiado en responder (Timeout).',
            hint: 'El servidor en Render o el análisis del PDF superó los 95 segundos. Probá reintentar ahora que el backend está activo.',
            reason_code: 'CLIENT_TIMEOUT',
            httpStatus: 504,
            technical_detail: err.message || 'AbortError después de 75s'
          });
        } else if (err?.isStructured) {
          setErrorInfo({
            message: err.message,
            hint: err.hint,
            reason_code: err.reason_code,
            httpStatus: err.httpStatus,
            technical_detail: err.technical_detail
          });
        } else {
          setErrorInfo({
            message: 'Error de conexión con el servidor en Render.',
            hint: 'Verificá tu conexión a internet o si el backend se está despertando, y volvé a intentar.',
            reason_code: 'NETWORK_ERROR',
            httpStatus: 0,
            technical_detail: err?.message || 'Fetch network failure'
          });
        }
      } finally {
        clearTimeout(timeoutId);
        setLoading(false);
      }
    };

    reader.onerror = () => {
      setErrorInfo({
        message: 'No se pudo leer el archivo desde tu dispositivo.',
        hint: 'Intentá seleccionarlo nuevamente.',
        reason_code: 'LOCAL_READ_ERROR',
        httpStatus: 0,
        technical_detail: reader.error?.message || 'FileReader failed'
      });
      setLoading(false);
    };

    reader.readAsDataURL(selectedFile);
  };

  const handleToggleItem = (itemId) => {
    setItemsToImport(prev => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  const handleSelectOnlyNew = () => {
    const next = {};
    (scanResult?.items || []).forEach(item => {
      next[item.id] = !item.ya_registrado;
    });
    setItemsToImport(next);
  };

  const handleClearAll = () => {
    setItemsToImport({});
  };

  const handleItemPatch = (itemId, patch) => {
    setScanResult(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map(item => (item.id === itemId ? { ...item, ...patch } : item))
      };
    });
  };

  const handleTipoChange = (item, nextTipo) => {
    if (nextTipo === 'cuota') {
      const nextTotal = Math.max(2, parseInt(item.total_cuotas ?? item.cuotas, 10) || 3);
      const nextCurr = Math.min(nextTotal, Math.max(1, parseInt(item.cuota_actual, 10) || 1));
      handleItemPatch(item.id, {
        tipo: 'cuota',
        destino: 'tarjeta',
        es_suscripcion: false,
        recurrente: false,
        es_impuesto: false,
        cuotas: nextTotal,
        total_cuotas: nextTotal,
        cuota_actual: nextCurr,
        monto_tipo: 'cuota'
      });
    } else if (nextTipo === 'recurrente') {
      handleItemPatch(item.id, {
        tipo: 'recurrente',
        destino: 'suscripcion',
        es_suscripcion: true,
        recurrente: true,
        es_impuesto: false,
        cuotas: 1,
        total_cuotas: 1,
        cuota_actual: 1
      });
    } else if (nextTipo === 'impuesto') {
      handleItemPatch(item.id, {
        tipo: 'impuesto',
        destino: 'tarjeta',
        es_suscripcion: false,
        recurrente: false,
        es_impuesto: true,
        cuotas: 1,
        total_cuotas: 1,
        cuota_actual: 1,
        categoria: TAX_CATEGORY.id,
        subcategoria: TAX_CATEGORY.subcategorias[0].id
      });
    } else if (nextTipo === 'debito') {
      handleItemPatch(item.id, {
        tipo: 'unico',
        destino: 'debito',
        es_suscripcion: false,
        recurrente: false,
        es_impuesto: false,
        cuotas: 1,
        total_cuotas: 1,
        cuota_actual: 1
      });
    } else {
      handleItemPatch(item.id, {
        tipo: 'unico',
        destino: 'tarjeta',
        es_suscripcion: false,
        recurrente: false,
        es_impuesto: false,
        cuotas: 1,
        total_cuotas: 1,
        cuota_actual: 1
      });
    }
  };

  const handleCategoryChange = (itemId, nextCatId) => {
    const catObj = allCategoryOptions.find(c => c.id === nextCatId);
    const firstSub = catObj?.subcategorias?.[0]?.id || 'Otros';
    handleItemPatch(itemId, {
      categoria: nextCatId,
      subcategoria: firstSub
    });
  };

  const handleExecuteImport = async () => {
    if (!scanResult) return;
    const selectedList = (scanResult.items || []).filter(item => itemsToImport[item.id]);

    if (selectedList.length === 0) {
      toast.error('Seleccioná al menos 1 movimiento para importar.');
      return;
    }

    setImporting(true);
    try {
      const res = await fetch(`${API_URL}/import-scanned-gastos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: selectedList,
          periodo: scanResult.periodo,
          tarjeta_id: selectedTarjetaId ? parseInt(selectedTarjetaId, 10) : null,
          update_card_dates: Boolean(updateCardDates && selectedTarjetaId),
          card_dates: {
            fecha_cierre: scanResult.cierre_actual,
            fecha_vencimiento: scanResult.vencimiento
          },
          vencimiento_resumen: scanResult.vencimiento
        })
      });

      const resultData = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(
          resultData.cardUpdated
            ? `${resultData.message} Fechas de tarjeta actualizadas.`
            : (resultData.message || 'Movimientos importados')
        );
        if (onImportSuccess) await onImportSuccess();
        onClose();
      } else {
        toast.error(resultData.details || resultData.error || 'Error al importar los gastos');
      }
    } catch (err) {
      console.error('Error al importar:', err);
      toast.error('Error de conexión al confirmar la importación.');
    } finally {
      setImporting(false);
    }
  };

  const filterChips = [
    { id: 'todos', label: `Todos (${itemCounts.todos})` },
    { id: 'nuevos', label: `Nuevos (${itemCounts.nuevos})` },
    { id: 'registrados', label: `Ya anotados (${itemCounts.registrados})` },
    { id: 'cuotas', label: `Cuotas (${itemCounts.cuotas})` },
    { id: 'recurrentes', label: `Recurrentes (${itemCounts.recurrentes})` },
    { id: 'impuestos', label: `Impuestos (${itemCounts.impuestos})` }
  ];

  return (
    <BottomSheet
      onClose={onClose}
      className="scan-modal-sheet"
      style={{ maxWidth: scanResult ? '880px' : '540px' }}
    >
      {/* Modal Header */}
      <div className="scan-modal-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
          <span className="scan-header-icon">
            <FileText size={16} />
          </span>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: '1.02rem', fontWeight: 700, margin: 0, color: 'var(--text-main)' }}>
              {scanResult ? 'Control de Resumen' : 'Escáner de Resúmenes IA'}
            </h2>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              {scanResult
                ? 'Revisá, editá y destildá gastos antes de guardar'
                : 'Subí tu PDF o captura; nada se guarda sin tu confirmación'}
            </div>
          </div>
        </div>
        <button type="button" className="icon-btn compact" onClick={onClose} aria-label="Cerrar">
          <X size={16} />
        </button>
      </div>

      {/* Upload + Error Diagnostic Screen */}
      {!scanResult && !loading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div
            className="scan-dropzone"
            onClick={() => document.getElementById('resumen_file_input')?.click()}
          >
            <input
              type="file"
              id="resumen_file_input"
              accept=".pdf,application/pdf,image/png,image/jpeg,image/jpg,image/webp"
              style={{ display: 'none' }}
              onChange={handleFileSelect}
            />

            <div className="scan-dropzone-icon">
              <Upload size={22} />
            </div>

            {selectedFile ? (
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-main)', wordBreak: 'break-word' }}>
                  {selectedFile.name}
                </div>
                <div className="tabular-nums" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                  {(selectedFile.size / 1024 / 1024).toFixed(2)} MB · {(selectedFile.type || 'PDF').replace('application/', '').replace('image/', '').toUpperCase()}
                </div>
              </div>
            ) : (
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-main)' }}>
                  Seleccioná tu resumen o factura
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                  PDF del homebanking, foto o captura (máx. 15 MB)
                </div>
              </div>
            )}
          </div>

          {errorInfo && (
            <div className="scan-error-card">
              <div className="scan-error-top">
                <AlertTriangle size={18} style={{ color: 'var(--danger)', flexShrink: 0, marginTop: '2px' }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-main)' }}>
                    {errorInfo.message}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '0.2rem', lineHeight: 1.4 }}>
                    {errorInfo.hint}
                  </div>
                </div>
              </div>

              <div className="scan-error-actions">
                {selectedFile && (
                  <button
                    type="button"
                    className="primary"
                    style={{ height: '38px', fontSize: '0.8rem' }}
                    onClick={handleScan}
                  >
                    <RefreshCw size={14} /> Reintentar análisis
                  </button>
                )}
                <button
                  type="button"
                  className="ghost"
                  style={{ height: '36px', fontSize: '0.74rem' }}
                  onClick={() => setShowTechDetail(prev => !prev)}
                >
                  {showTechDetail ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  <span>Ver detalle técnico</span>
                </button>
              </div>

              {showTechDetail && (
                <pre className="scan-error-tech">
                  {`Código: ${errorInfo.reason_code || 'ERROR'} · HTTP: ${errorInfo.httpStatus ?? '—'}\n${errorInfo.technical_detail || errorInfo.message}`}
                </pre>
              )}
            </div>
          )}

          <div className="modal-actions">
            <button type="button" className="secondary" onClick={onClose}>
              Cancelar
            </button>
            <button
              type="button"
              className="primary"
              disabled={!selectedFile}
              onClick={handleScan}
            >
              <Sparkles size={14} /> Analizar resumen
            </button>
          </div>
        </div>
      )}

      {/* Loading State */}
      {loading && (
        <div className="ai-loading-container">
          <div className="ai-spinner">
            <RefreshCw size={24} className="spin" style={{ color: 'var(--primary)' }} />
          </div>
          <div className="ai-loading-text">
            <h4>Auditando resumen con IA...</h4>
            <p>
              Extrayendo cuotas, consumos en ARS/USD, suscripciones e impuestos y cruzando con tu historial (±5%).
            </p>
          </div>
        </div>
      )}

      {/* Staging / Control Screen */}
      {scanResult && !loading && (
        <div className="scan-staging-wrap">
          {/* Executive Summary Card */}
          <div className="scan-exec-card">
            <div className="scan-exec-top">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
                <BankBadge banco={scanResult.banco_slug || 'otra'} size={30} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                    Tarjeta detectada · {scanResult.periodo || 'Resumen'}
                  </div>
                  <div style={{ fontSize: '0.94rem', fontWeight: 700, color: 'var(--text-main)' }}>
                    {scanResult.banco_tarjeta || 'Tarjeta de Crédito'}
                    {scanResult.ultimos_4 ? ` · •••• ${scanResult.ultimos_4}` : ''}
                  </div>
                </div>
              </div>

              {scanResult.cuadra_exacto ? (
                <span className="scan-match-ok">
                  <CheckCircle2 size={12} /> Cuadra exacto
                </span>
              ) : (
                <span className="scan-match-warn tabular-nums">
                  <AlertTriangle size={12} /> Dif. ${formatArs(Math.abs(scanResult.diferencia_ars || 0))}
                </span>
              )}
            </div>

            {/* Card Link + Closing/Due Dates */}
            <div className="scan-card-binding">
              <div className="scan-card-select-wrap">
                <label className="scan-mini-label">Vincular con tarjeta:</label>
                <select
                  value={selectedTarjetaId}
                  onChange={(e) => setSelectedTarjetaId(e.target.value)}
                  className="scan-select-16"
                >
                  {cardOptions.length === 0 && <option value="">Tarjeta principal</option>}
                  {cardOptions.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.nombre}{t.es_default ? ' (Principal)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {(scanResult.cierre_actual || scanResult.vencimiento) && (
                <label className="scan-dates-toggle">
                  <input
                    type="checkbox"
                    checked={updateCardDates}
                    onChange={(e) => setUpdateCardDates(e.target.checked)}
                    style={{ width: '17px', height: '17px', accentColor: 'var(--primary)', flexShrink: 0 }}
                  />
                  <span>
                    Actualizar cierre (<strong>{formatShortYmd(scanResult.cierre_actual)}</strong>) y vencimiento (<strong>{formatShortYmd(scanResult.vencimiento)}</strong>)
                  </span>
                </label>
              )}

              {(scanResult.proximo_cierre || scanResult.proximo_vencimiento) && (
                <div className="scan-next-dates tabular-nums">
                  <Calendar size={12} />
                  <span>
                    Próx. cierre: <strong>{formatShortYmd(scanResult.proximo_cierre)}</strong> · Próx. vto: <strong>{formatShortYmd(scanResult.proximo_vencimiento)}</strong>
                  </span>
                </div>
              )}
            </div>

            {/* Dual Totals Grid */}
            <div className="scan-totals-grid tabular-nums">
              <div className="scan-total-box">
                <div className="scan-total-label">Total del Resumen</div>
                <div className="scan-total-value">
                  ${formatArs(scanResult.total_resumen_ars || scanResult.total_calculado_ars)}
                  {(scanResult.total_resumen_usd > 0 || scanResult.total_calculado_usd > 0) && (
                    <span className="scan-total-usd">
                      + U$S {formatUsd(scanResult.total_resumen_usd || scanResult.total_calculado_usd)}
                    </span>
                  )}
                </div>
                <div className="scan-total-sub">
                  Consumos ${formatArs(scanResult.subtotal_consumos_ars)} · Impuestos ${formatArs(scanResult.subtotal_impuestos_ars)}
                </div>
              </div>

              <div className="scan-total-box highlight">
                <div className="scan-total-label">Seleccionado a Importar</div>
                <div className="scan-total-value">
                  ${formatArs(selectedStats.ars)}
                  {selectedStats.usd > 0 && (
                    <span className="scan-total-usd">+ U$S {formatUsd(selectedStats.usd)}</span>
                  )}
                </div>
                <div className="scan-total-sub">
                  {selectedStats.count} de {itemCounts.todos} ítems ({itemCounts.registrados} matcheados ±5%)
                </div>
              </div>
            </div>
          </div>

          {/* Filter Pills + Quick Actions */}
          <div className="scan-toolbar">
            <div className="scan-filter-bar no-scrollbar">
              {filterChips.map(chip => (
                <button
                  key={chip.id}
                  type="button"
                  className={`scan-filter-chip ${activeFilter === chip.id ? 'active' : ''}`}
                  onClick={() => setActiveFilter(chip.id)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
            <div className="scan-quick-actions">
              <button type="button" className="scan-link-btn" onClick={handleSelectOnlyNew}>
                Solo nuevos
              </button>
              <button type="button" className="scan-link-btn" onClick={handleClearAll}>
                Destildar todo
              </button>
            </div>
          </div>

          {/* Scrollable List of Detected Items */}
          <div className="scan-items-list">
            {visibleItems.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                No hay movimientos en este filtro.
              </div>
            ) : (
              visibleItems.map(item => {
                const isChecked = Boolean(itemsToImport[item.id]);
                const isExpanded = expandedItemId === item.id;
                const tipoVal = getItemTipoValue(item);
                const isUsd = item.moneda === 'USD';
                const catObj = allCategoryOptions.find(c => c.id === item.categoria);
                const subOptions = catObj?.subcategorias?.length > 0
                  ? catObj.subcategorias
                  : [{ id: 'Otros', label: 'Otros' }];

                return (
                  <div
                    key={item.id}
                    className={`scan-item-row ${isChecked ? 'checked' : 'unchecked'} ${isExpanded ? 'expanded' : ''}`}
                  >
                    <div className="scan-item-main">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isChecked}
                        aria-label={`Incluir ${item.descripcion}`}
                        className={`scan-checkbox ${isChecked ? 'checked' : ''}`}
                        onClick={() => handleToggleItem(item.id)}
                      >
                        {isChecked && <Check size={13} strokeWidth={3} />}
                      </button>

                      <div
                        className="scan-item-info"
                        onClick={() => setExpandedItemId(isExpanded ? null : item.id)}
                      >
                        <div className="scan-item-title-row">
                          <span className="scan-item-title">{item.descripcion || item.descripcion_resumen}</span>
                        </div>

                        <div className="scan-item-sub-row">
                          <span className="tabular-nums">{formatShortYmd(item.fecha)}</span>
                          <span>·</span>
                          <span className="scan-raw-desc" title={item.descripcion_resumen}>
                            {item.descripcion_resumen}
                          </span>
                        </div>

                        <div className="scan-badges-row">
                          {tipoVal === 'cuota' && (
                            <span className="scan-badge cuota tabular-nums">
                              <Layers size={10} /> Cuota {item.cuota_actual}/{item.total_cuotas || item.cuotas}
                            </span>
                          )}
                          {tipoVal === 'recurrente' && (
                            <span className="scan-badge recurrente">Recurrente</span>
                          )}
                          {tipoVal === 'impuesto' && (
                            <span className="scan-badge impuesto">Impuesto</span>
                          )}
                          {tipoVal === 'unico' && (
                            <span className="scan-badge unico">1 Pago</span>
                          )}
                          {tipoVal === 'debito' && (
                            <span className="scan-badge unico">Directo</span>
                          )}
                          {isUsd && (
                            <span className="scan-badge usd">USD</span>
                          )}
                          {item.ya_registrado && (
                            <span className="scan-badge matched">
                              Ya anotado{item.coincidencia_detalle?.diff_pct > 0 ? ` (±${item.coincidencia_detalle.diff_pct}%)` : ''}
                              {item.coincidencia_con ? ` · ${item.coincidencia_con}` : ''}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="scan-item-right">
                        <div className="scan-item-amount tabular-nums">
                          {isUsd ? `U$S ${formatUsd(item.monto)}` : `$${formatArs(item.monto)}`}
                        </div>
                        <button
                          type="button"
                          className="icon-btn compact"
                          style={{ width: '28px', height: '28px' }}
                          onClick={() => setExpandedItemId(isExpanded ? null : item.id)}
                          aria-label="Editar ítem"
                        >
                          <Pencil size={12} />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="scan-item-editor">
                        <div className="scan-editor-grid">
                          <div className="scan-editor-field">
                            <label>Descripción limpia</label>
                            <input
                              type="text"
                              value={item.descripcion}
                              onChange={(e) => handleItemPatch(item.id, { descripcion: e.target.value })}
                              placeholder="Nombre legible"
                            />
                          </div>

                          <div className="scan-editor-field">
                            <label>
                              {tipoVal === 'cuota' ? `Valor de la cuota (${item.moneda})` : `Monto (${item.moneda})`}
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={item.monto}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                const safeVal = Number.isFinite(val) ? val : 0;
                                handleItemPatch(item.id, {
                                  monto: safeVal,
                                  monto_usd: isUsd ? safeVal : null
                                });
                              }}
                            />
                          </div>

                          <div className="scan-editor-field">
                            <label>Tipo de movimiento</label>
                            <select
                              value={tipoVal}
                              onChange={(e) => handleTipoChange(item, e.target.value)}
                            >
                              <option value="unico">1 Pago (Tarjeta)</option>
                              <option value="cuota">Cuotas (X/Y)</option>
                              <option value="recurrente">Recurrente (Suscripción)</option>
                              <option value="impuesto">Impuesto / Cargo Tarjeta</option>
                              <option value="debito">Gasto directo (sin cuotas)</option>
                            </select>
                          </div>

                          {tipoVal === 'cuota' && (
                            <div className="scan-editor-cuotas-pair">
                              <div className="scan-editor-field">
                                <label>Cuota actual</label>
                                <input
                                  type="number"
                                  min="1"
                                  max="60"
                                  value={item.cuota_actual || 1}
                                  onChange={(e) => handleItemPatch(item.id, { cuota_actual: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                                />
                              </div>
                              <div className="scan-editor-field">
                                <label>Total cuotas</label>
                                <input
                                  type="number"
                                  min="2"
                                  max="60"
                                  value={item.total_cuotas || item.cuotas || 2}
                                  onChange={(e) => {
                                    const tot = Math.max(2, parseInt(e.target.value, 10) || 2);
                                    handleItemPatch(item.id, { cuotas: tot, total_cuotas: tot });
                                  }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="scan-editor-field">
                            <label>Categoría</label>
                            <select
                              value={item.categoria || 'Otros'}
                              onChange={(e) => handleCategoryChange(item.id, e.target.value)}
                            >
                              {allCategoryOptions.map(cat => (
                                <option key={cat.id} value={cat.id}>{cat.label}</option>
                              ))}
                            </select>
                          </div>

                          <div className="scan-editor-field">
                            <label>Subcategoría</label>
                            <select
                              value={item.subcategoria || 'Otros'}
                              onChange={(e) => handleItemPatch(item.id, { subcategoria: e.target.value })}
                            >
                              {subOptions.map(sub => (
                                <option key={sub.id} value={sub.id}>{sub.label}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Sticky Confirm Footer */}
          <div className="scan-sticky-footer">
            <button
              type="button"
              className="secondary"
              style={{ height: '42px', borderRadius: '11px' }}
              onClick={() => {
                setScanResult(null);
                setErrorInfo(null);
              }}
              disabled={importing}
            >
              Cambiar archivo
            </button>

            <button
              type="button"
              className="primary"
              style={{ flex: 1, height: '44px', borderRadius: '12px', fontWeight: 700 }}
              disabled={importing || selectedStats.count === 0}
              onClick={handleExecuteImport}
            >
              {importing ? <RefreshCw size={15} className="spin" /> : <CheckCircle2 size={15} />}
              <span>
                {importing
                  ? 'Importando...'
                  : `Confirmar e importar (${selectedStats.count} ${selectedStats.count === 1 ? 'gasto' : 'gastos'})`}
              </span>
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
};

export default ScanResumenModal;
