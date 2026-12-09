import React, { useState } from 'react';
import { FileText, Upload, Sparkles, CheckCircle2, X, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE } from '../../config';

const API_URL = `${API_BASE}/api/ai`;

const ScanResumenModal = ({ isOpen, onClose, onImportSuccess }) => {
  const [selectedFile, setSelectedFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [error, setError] = useState(null);
  const [selectedTab, setSelectedTab] = useState('faltantes');
  const [itemsToImport, setItemsToImport] = useState({});

  if (!isOpen) return null;

  const handleFileSelect = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const validTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setError('Formato no soportado. Adjuntá un PDF o imagen (PNG, JPG, WEBP).');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setError('El archivo supera el máximo de 15 MB.');
      return;
    }

    setError(null);
    setSelectedFile(file);
  };

  const handleScan = async () => {
    if (!selectedFile) return;
    setLoading(true);
    setError(null);

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const fileBase64 = reader.result;
        const res = await fetch(`${API_URL}/scan-resumen`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileBase64,
            mimeType: selectedFile.type
          })
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          const msg = errData?.details || errData?.error || `Error del servidor (${res.status})`;
          throw new Error(msg);
        }

        const data = await res.json();
        setScanResult(data);

        const initialChecked = {};
        (data.items || []).forEach(item => {
          if (!item.ya_registrado) {
            initialChecked[item.id] = true;
          }
        });
        setItemsToImport(initialChecked);
      } catch (err) {
        console.error('Error al escanear:', err);
        setError(err.message || 'Error al procesar el documento con IA.');
      } finally {
        setLoading(false);
      }
    };
    reader.onerror = () => {
      setError('No se pudo leer el archivo local.');
      setLoading(false);
    };
    reader.readAsDataURL(selectedFile);
  };

  const handleToggleItem = (itemId) => {
    setItemsToImport(prev => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  const handleItemChange = (itemId, field, value) => {
    setScanResult(prev => {
      if (!prev) return prev;
      const updatedItems = prev.items.map(item => (item.id === itemId ? { ...item, [field]: value } : item));
      return { ...prev, items: updatedItems };
    });
  };

  const handleExecuteImport = async () => {
    if (!scanResult) return;
    const selectedList = scanResult.items.filter(item => itemsToImport[item.id]);

    if (selectedList.length === 0) {
      toast.error('Seleccioná al menos 1 consumo para importar.');
      return;
    }

    setImporting(true);
    try {
      const res = await fetch(`${API_URL}/import-scanned-gastos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: selectedList,
          periodo: scanResult.periodo
        })
      });

      if (res.ok) {
        const resultData = await res.json();
        toast.success(resultData.message || 'Consumos importados');
        if (onImportSuccess) onImportSuccess();
        onClose();
      } else {
        const errJson = await res.json();
        toast.error(`Error importando: ${errJson.error || 'Intentalo nuevamente'}`);
      }
    } catch (err) {
      console.error('Error al importar:', err);
      toast.error('Error de conexión al importar los gastos.');
    } finally {
      setImporting(false);
    }
  };

  const faltantes = scanResult ? scanResult.items.filter(i => !i.ya_registrado) : [];
  const registrados = scanResult ? scanResult.items.filter(i => i.ya_registrado) : [];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        onClick={e => e.stopPropagation()}
        style={{ maxWidth: scanResult ? '840px' : '540px' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <FileText size={17} color="#A1A1AA" />
            <div>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 600, margin: 0 }}>
                Escáner de Resúmenes
              </h2>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Procesá resúmenes en PDF o imagen y conciliá consumos
              </div>
            </div>
          </div>
          <button type="button" className="icon-btn compact" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {!scanResult && !loading && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div
              style={{
                border: '1px solid var(--border-color)',
                borderRadius: '10px',
                padding: '2.25rem 1.5rem',
                textAlign: 'center',
                background: 'var(--bg-elevated)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.65rem'
              }}
              onClick={() => document.getElementById('resumen_file_input').click()}
            >
              <input
                type="file"
                id="resumen_file_input"
                accept=".pdf,image/png,image/jpeg,image/jpg,image/webp"
                style={{ display: 'none' }}
                onChange={handleFileSelect}
              />

              <div style={{ padding: '0.75rem', borderRadius: '50%', background: 'var(--bg-surface)', border: '1px solid var(--border-color)' }}>
                <Upload size={22} color="#A1A1AA" />
              </div>

              {selectedFile ? (
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-main)' }}>{selectedFile.name}</div>
                  <div className="tabular-nums" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                    {(selectedFile.size / 1024 / 1024).toFixed(2)} MB · {selectedFile.type.replace('application/', '').replace('image/', '').toUpperCase()}
                  </div>
                </div>
              ) : (
                <div>
                  <div style={{ fontWeight: 500, fontSize: '0.9rem', color: 'var(--text-main)' }}>Seleccioná tu resumen o factura</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                    PDF del homebanking, foto o captura de pantalla
                  </div>
                </div>
              )}
            </div>

            {error && (
              <div style={{ padding: '0.65rem 0.85rem', background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.25)', borderRadius: '8px', color: '#F87171', fontSize: '0.8rem' }}>
                {error}
              </div>
            )}

            <div className="modal-actions">
              <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
              <button
                type="button"
                className="primary"
                disabled={!selectedFile}
                onClick={handleScan}
              >
                <Sparkles size={14} /> Escanear con IA
              </button>
            </div>
          </div>
        )}

        {loading && (
          <div className="ai-loading-container">
            <div className="ai-spinner">
              <RefreshCw size={24} color="#A1A1AA" className="spin" />
            </div>
            <div className="ai-loading-text">
              <h4>Procesando documento...</h4>
              <p>Extrayendo consumos, montos en USD, suscripciones y comparando con tu base (15–30s).</p>
            </div>
          </div>
        )}

        {scanResult && !loading && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-elevated)', border: '1px solid var(--border-color)', padding: '0.85rem 1rem', borderRadius: '8px', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{scanResult.banco_tarjeta || 'Resumen de Tarjeta'} · {scanResult.periodo}</div>
                <div className="tabular-nums" style={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem', marginTop: '0.15rem' }}>
                  <div style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-main)' }}>
                    ${(scanResult.total_resumen_ars || scanResult.total_resumen || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 })} ARS
                  </div>
                  {scanResult.total_resumen_usd > 0 && (
                    <div style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                      US$ {parseFloat(scanResult.total_resumen_usd).toFixed(2)}
                    </div>
                  )}
                </div>
              </div>

              <div className="tabular-nums" style={{ display: 'flex', gap: '1.25rem', fontSize: '0.78rem' }}>
                <div>
                  <div style={{ color: 'var(--text-muted)' }}>Ya registrados</div>
                  <div style={{ fontSize: '1rem', fontWeight: 600, color: '#4ADE80' }}>{registrados.length}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)' }}>Faltantes</div>
                  <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-main)' }}>{faltantes.length}</div>
                </div>
              </div>
            </div>

            <div className="segmented-control" style={{ alignSelf: 'flex-start' }}>
              <button
                type="button"
                className={`segmented-btn ${selectedTab === 'faltantes' ? 'active' : ''}`}
                onClick={() => setSelectedTab('faltantes')}
              >
                Faltantes ({faltantes.length})
              </button>
              <button
                type="button"
                className={`segmented-btn ${selectedTab === 'registrados' ? 'active' : ''}`}
                onClick={() => setSelectedTab('registrados')}
              >
                Ya registrados ({registrados.length})
              </button>
            </div>

            {selectedTab === 'faltantes' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', maxHeight: '360px', overflowY: 'auto', paddingRight: '0.2rem' }}>
                {faltantes.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    Todos los consumos del resumen ya están registrados.
                  </div>
                ) : (
                  faltantes.map(item => {
                    const isChecked = !!itemsToImport[item.id];
                    const isUsd = item.moneda === 'USD' || item.monto_usd > 0;
                    return (
                      <div
                        key={item.id}
                        style={{
                          background: isChecked ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                          border: isChecked ? '1px solid rgba(255,255,255,0.16)' : '1px solid var(--border-subtle)',
                          borderRadius: '8px',
                          padding: '0.75rem 0.9rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.55rem'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleToggleItem(item.id)}
                              style={{ width: '16px', height: '16px', accentColor: '#5E6AD2', cursor: 'pointer' }}
                            />
                            <span className="tabular-nums" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                              {item.fecha || scanResult.periodo || 'Sin fecha'}
                            </span>
                            <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                              {item.descripcion_resumen}
                            </span>
                            {item.es_suscripcion && (
                              <span className="expense-row-pill">Suscripción</span>
                            )}
                          </div>

                          <div className="tabular-nums" style={{ fontWeight: 600, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                            {isUsd && (
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                US$ {parseFloat(item.monto_usd || 0).toFixed(2)}
                              </span>
                            )}
                            <span>${parseFloat(item.monto).toLocaleString('es-AR', { maximumFractionDigits: 2 })}</span>
                            {item.cuotas > 1 && (
                              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                                ({item.cuota_actual}/{item.cuotas})
                              </span>
                            )}
                          </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr 1.5fr', gap: '0.5rem' }}>
                          <input
                            type="text"
                            value={item.descripcion}
                            onChange={e => handleItemChange(item.id, 'descripcion', e.target.value)}
                            placeholder="Nombre limpio"
                            className="filter-input"
                            style={{ paddingLeft: '0.65rem', height: '32px' }}
                          />

                          <select
                            value={item.destino || (item.es_suscripcion ? 'suscripcion' : 'tarjeta')}
                            onChange={e => handleItemChange(item.id, 'destino', e.target.value)}
                            className="filter-select"
                            style={{ height: '32px' }}
                          >
                            <option value="tarjeta">Tarjeta (Cuotas)</option>
                            <option value="suscripcion">Suscripción Fija</option>
                            <option value="debito">Débito / Efectivo</option>
                          </select>

                          <select
                            value={item.categoria}
                            onChange={e => handleItemChange(item.id, 'categoria', e.target.value)}
                            className="filter-select"
                            style={{ height: '32px' }}
                          >
                            <option value="Supermercado_y_Alimentacion">Supermercado y Alimentación</option>
                            <option value="Kiosco_y_Despensa">Kiosco y Despensa</option>
                            <option value="Vivienda_y_Servicios">Vivienda y Servicios</option>
                            <option value="Transporte">Transporte</option>
                            <option value="Ocio_y_Relaciones">Ocio y Relaciones</option>
                            <option value="Desarrollo_y_Trabajo">Desarrollo y Trabajo</option>
                            <option value="Otros">Otros</option>
                          </select>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {selectedTab === 'registrados' && (
              <div className="expense-table" style={{ maxHeight: '360px', overflowY: 'auto' }}>
                {registrados.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                    No se encontraron coincidencias previas.
                  </div>
                ) : (
                  registrados.map(item => (
                    <div className="expense-row" key={item.id}>
                      <div className="expense-row-left">
                        <CheckCircle2 size={14} color="#4ADE80" />
                        <span className="expense-row-title">{item.descripcion_resumen}</span>
                        <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                          → {item.coincidencia_con || item.descripcion}
                        </span>
                      </div>
                      <div className="expense-row-right">
                        <span className="expense-row-amount">
                          ${parseFloat(item.monto).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.5rem', paddingTop: '0.85rem', borderTop: '1px solid var(--border-subtle)' }}>
              <button type="button" className="secondary" onClick={() => setScanResult(null)}>
                Cargar otro archivo
              </button>

              <button
                type="button"
                className="primary"
                disabled={importing || Object.values(itemsToImport).filter(Boolean).length === 0}
                onClick={handleExecuteImport}
              >
                {importing ? <RefreshCw size={14} className="spin" /> : <CheckCircle2 size={14} />}
                {importing ? 'Importando...' : `Importar (${Object.values(itemsToImport).filter(Boolean).length})`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ScanResumenModal;
