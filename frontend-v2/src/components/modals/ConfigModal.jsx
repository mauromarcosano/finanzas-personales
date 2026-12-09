import { useState, useMemo, useRef, useEffect } from 'react';
import { toast } from 'sonner';
import { API_BASE } from '../../config';
import {
  X,
  Plus,
  Trash2,
  Edit2,
  Check,
  Search,
  FolderTree,
  Tag,
  Lock
} from 'lucide-react';
import { STORAGE_TOKEN_KEY } from '../../apiInterceptor';

export default function ConfigModal({ isOpen, onClose, categorias, setCategorias }) {
  if (!isOpen) return null;

  const [localCats, setLocalCats] = useState(() => JSON.parse(JSON.stringify(categorias || [])));
  const [selectedCatId, setSelectedCatId] = useState(() => (categorias && categorias.length > 0 ? categorias[0].id : null));
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Seguridad / PIN
  const [pinActive, setPinActive] = useState(false);
  const [showPinChange, setShowPinChange] = useState(false);
  const [newPinVal, setNewPinVal] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const fetchPinStatus = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/auth/status`);
        const data = await res.json();
        setPinActive(data.isSetup);
      } catch (err) {
        console.error('Error fetching pin status', err);
      }
    };
    fetchPinStatus();
  }, [isOpen]);

  const [isEditingCat, setIsEditingCat] = useState(false);
  const [catDraftLabel, setCatDraftLabel] = useState('');
  const [isCreatingCat, setIsCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [newSubcatName, setNewSubcatName] = useState('');
  const [editingSubId, setEditingSubId] = useState(null);
  const [subDraftLabel, setSubDraftLabel] = useState('');

  const editCatInputRef = useRef(null);
  const newCatInputRef = useRef(null);
  const newSubcatInputRef = useRef(null);
  const editSubcatInputRef = useRef(null);

  useEffect(() => {
    if (isEditingCat && editCatInputRef.current) editCatInputRef.current.focus();
  }, [isEditingCat]);

  useEffect(() => {
    if (isCreatingCat && newCatInputRef.current) newCatInputRef.current.focus();
  }, [isCreatingCat]);

  useEffect(() => {
    if (editingSubId && editSubcatInputRef.current) editSubcatInputRef.current.focus();
  }, [editingSubId]);

  useEffect(() => {
    if (localCats.length > 0 && (!selectedCatId || !localCats.some(c => c.id === selectedCatId))) {
      setSelectedCatId(localCats[0].id);
    }
  }, [localCats, selectedCatId]);

  const saveConfig = async (newConfig) => {
    setSaving(true);
    setSaveSuccess(false);
    try {
      const res = await fetch(`${API_BASE}/api/categorias`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categorias: newConfig })
      });
      if (res.ok) {
        setCategorias(newConfig);
        setSaveSuccess(true);
        toast.success('Configuración guardada');
        setTimeout(() => setSaveSuccess(false), 1800);
      } else {
        toast.error('Error al guardar la configuración');
      }
    } catch (e) {
      console.error(e);
      toast.error('Error de conexión con el servidor');
    } finally {
      setSaving(false);
    }
  };

  const filteredCats = useMemo(() => {
    if (!searchTerm.trim()) return localCats;
    const q = searchTerm.toLowerCase();
    return localCats.filter(cat => {
      const matchCat = cat.label.toLowerCase().includes(q);
      const matchSub = cat.subcategorias.some(s => s.label.toLowerCase().includes(q));
      return matchCat || matchSub;
    });
  }, [localCats, searchTerm]);

  const selectedCat = useMemo(() => {
    return localCats.find(c => c.id === selectedCatId) || null;
  }, [localCats, selectedCatId]);

  const handleAddCat = () => {
    const clean = newCatName.trim();
    if (!clean) return;
    const id = clean
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]/g, '_')
      .replace(/_+/g, '_');

    if (localCats.some(c => c.id.toLowerCase() === id.toLowerCase())) {
      toast.error('Ya existe una categoría similar');
      return;
    }

    const newCat = { id, label: clean, subcategorias: [] };
    const newConfig = [...localCats, newCat];
    setLocalCats(newConfig);
    setSelectedCatId(id);
    setNewCatName('');
    setIsCreatingCat(false);
    saveConfig(newConfig);
  };

  const handleStartEditCat = () => {
    if (!selectedCat) return;
    setCatDraftLabel(selectedCat.label);
    setIsEditingCat(true);
  };

  const handleSaveEditCat = () => {
    const clean = catDraftLabel.trim();
    if (!clean || !selectedCat) {
      setIsEditingCat(false);
      return;
    }
    const newConfig = localCats.map(c => c.id === selectedCat.id ? { ...c, label: clean } : c);
    setLocalCats(newConfig);
    setIsEditingCat(false);
    saveConfig(newConfig);
  };

  const handleDeleteCat = () => {
    if (!selectedCat) return;
    const filtered = localCats.filter(c => c.id !== selectedCat.id);
    setLocalCats(filtered);
    setIsConfirmingDelete(false);
    setSelectedCatId(filtered.length > 0 ? filtered[0].id : null);
    saveConfig(filtered);
  };

  const handleAddSubcat = () => {
    const clean = newSubcatName.trim();
    if (!clean || !selectedCat) return;
    const id = clean
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]/g, '_')
      .replace(/_+/g, '_');

    const newConfig = localCats.map(c => {
      if (c.id === selectedCat.id) {
        return {
          ...c,
          subcategorias: [...c.subcategorias, { id, label: clean }]
        };
      }
      return c;
    });

    setLocalCats(newConfig);
    setNewSubcatName('');
    saveConfig(newConfig);
  };

  const handleStartEditSubcat = (sub) => {
    setEditingSubId(sub.id);
    setSubDraftLabel(sub.label);
  };

  const handleSaveEditSubcat = (subId) => {
    const clean = subDraftLabel.trim();
    if (!clean || !selectedCat) {
      setEditingSubId(null);
      return;
    }
    const newConfig = localCats.map(c => {
      if (c.id === selectedCat.id) {
        return {
          ...c,
          subcategorias: c.subcategorias.map(s => s.id === subId ? { ...s, label: clean } : s)
        };
      }
      return c;
    });
    setLocalCats(newConfig);
    setEditingSubId(null);
    saveConfig(newConfig);
  };

  const handleDeleteSubcat = (subId) => {
    if (!selectedCat) return;
    const newConfig = localCats.map(c => {
      if (c.id === selectedCat.id) {
        return {
          ...c,
          subcategorias: c.subcategorias.filter(s => s.id !== subId)
        };
      }
      return c;
    });
    setLocalCats(newConfig);
    saveConfig(newConfig);
  };

  const handleSavePin = async () => {
    if (newPinVal.trim().length < 4) {
      toast.error('El PIN debe tener al menos 4 caracteres.');
      return;
    }
    try {
      const endpoint = pinActive ? 'change' : 'setup';
      const res = await fetch(`${API_BASE}/api/auth/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: newPinVal.trim() })
      });
      const data = await res.json();
      if (res.ok) {
        localStorage.setItem(STORAGE_TOKEN_KEY, data.token);
        setPinActive(true);
        setShowPinChange(false);
        setNewPinVal('');
        toast.success('PIN guardado correctamente');
      } else {
        toast.error(data.error || 'Error al guardar el PIN');
      }
    } catch (e) {
      toast.error('Error de red');
    }
  };

  const totalCategorias = localCats.length;
  const totalSubcategorias = localCats.reduce((acc, c) => acc + (c.subcategorias?.length || 0), 0);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content config-modal-card-2col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="config-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
            <div className="config-icon-badge">
              <FolderTree size={16} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <h2 style={{ fontSize: '1rem', fontWeight: 600, margin: 0, color: 'var(--text-main)' }}>
                  Configuración de Categorías
                </h2>
                {saving && <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Guardando...</span>}
                {saveSuccess && <span style={{ fontSize: '0.72rem', color: '#4ADE80' }}>Guardado</span>}
              </div>
              <div className="tabular-nums" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                {totalCategorias} categorías · {totalSubcategorias} subcategorías
              </div>
            </div>
          </div>

          <button className="icon-btn compact" onClick={onClose} title="Cerrar">
            <X size={16} />
          </button>
        </div>

        {/* Master-Detail Body */}
        <div className="config-master-detail-body">
          {/* Sidebar */}
          <div className="config-sidebar">
            <div className="config-sidebar-search">
              <Search size={13} color="#71717A" style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
              <input
                type="text"
                placeholder="Buscar categoría..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  style={{ position: 'absolute', right: '0.45rem', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: '#71717A', cursor: 'pointer', display: 'flex' }}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="config-sidebar-list">
              {filteredCats.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '1.5rem 0.5rem', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                  Sin coincidencias
                </div>
              ) : (
                filteredCats.map(cat => {
                  const isActive = selectedCatId === cat.id;
                  return (
                    <div
                      key={cat.id}
                      className={`config-cat-item ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedCatId(cat.id);
                        setIsEditingCat(false);
                        setIsConfirmingDelete(false);
                      }}
                    >
                      <div className="config-cat-item-left">
                        <span className="config-cat-dot" />
                        <span className="config-cat-item-label" title={cat.label}>{cat.label}</span>
                      </div>
                      <span className="config-cat-item-count">{cat.subcategorias?.length || 0}</span>
                    </div>
                  );
                })
              )}
            </div>

            <div className="config-sidebar-footer">
              {isCreatingCat ? (
                <div style={{ display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
                  <input
                    ref={newCatInputRef}
                    placeholder="Nueva categoría..."
                    value={newCatName}
                    onChange={e => setNewCatName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleAddCat();
                      if (e.key === 'Escape') setIsCreatingCat(false);
                    }}
                    style={{ flex: 1, height: '32px', padding: '0 0.6rem', fontSize: '0.78rem', background: 'var(--bg-elevated)', border: '1px solid var(--border-color)', borderRadius: '6px', color: 'var(--text-main)', outline: 'none' }}
                  />
                  <button type="button" className="cat-tool-btn success" onClick={handleAddCat} title="Crear">
                    <Check size={14} />
                  </button>
                  <button type="button" className="cat-tool-btn" onClick={() => { setIsCreatingCat(false); setNewCatName(''); }} title="Cancelar">
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="config-new-cat-btn"
                  onClick={() => setIsCreatingCat(true)}
                >
                  <Plus size={14} />
                  <span>Nueva Categoría</span>
                </button>
              )}
            </div>
          </div>

          {/* Detail Panel */}
          <div className="config-detail">
            {selectedCat ? (
              <>
                <div className="config-detail-header">
                  <div className="config-detail-title-group">
                    <div className="config-detail-icon">
                      <Tag size={15} />
                    </div>

                    {isEditingCat ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flex: 1 }}>
                        <input
                          ref={editCatInputRef}
                          value={catDraftLabel}
                          onChange={e => setCatDraftLabel(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleSaveEditCat();
                            if (e.key === 'Escape') setIsEditingCat(false);
                          }}
                          style={{ height: '32px', padding: '0 0.65rem', fontSize: '0.9rem', width: '210px', fontWeight: 500, background: 'var(--bg-elevated)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '6px', color: 'var(--text-main)', outline: 'none' }}
                        />
                        <button type="button" className="cat-tool-btn success" onClick={handleSaveEditCat} title="Guardar">
                          <Check size={15} />
                        </button>
                        <button type="button" className="cat-tool-btn" onClick={() => setIsEditingCat(false)} title="Cancelar">
                          <X size={15} />
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minWidth: 0 }}>
                        <h3 className="config-detail-title" title={selectedCat.label}>
                          {selectedCat.label}
                        </h3>
                        <button type="button" className="cat-tool-btn" onClick={handleStartEditCat} title="Renombrar categoría">
                          <Edit2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="config-detail-actions">
                    {isConfirmingDelete ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <span style={{ fontSize: '0.74rem', color: '#F87171' }}>¿Eliminar?</span>
                        <button
                          type="button"
                          onClick={handleDeleteCat}
                          style={{ background: 'rgba(239,68,68,0.18)', border: '1px solid rgba(239,68,68,0.4)', color: '#FCA5A5', borderRadius: '6px', fontSize: '0.72rem', padding: '0.2rem 0.5rem', cursor: 'pointer', fontWeight: 500 }}
                        >
                          Sí
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsConfirmingDelete(false)}
                          style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-color)', color: 'var(--text-secondary)', borderRadius: '6px', fontSize: '0.72rem', padding: '0.2rem 0.5rem', cursor: 'pointer' }}
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="cat-tool-btn danger"
                        onClick={() => setIsConfirmingDelete(true)}
                        title="Eliminar categoría"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="config-detail-subcats-area">
                  <div className="card-title" style={{ marginBottom: '0.65rem' }}>
                    Subcategorías ({selectedCat.subcategorias?.length || 0})
                  </div>

                  {selectedCat.subcategorias?.length === 0 ? (
                    <div style={{ padding: '1.25rem 1rem', borderRadius: '8px', border: '1px solid var(--border-subtle)', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                      Sin subcategorías específicas.
                    </div>
                  ) : (
                    <div className="config-subcats-chips">
                      {selectedCat.subcategorias.map(sub => {
                        const isEditingThisSub = editingSubId === sub.id;

                        if (isEditingThisSub) {
                          return (
                            <div key={sub.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', background: 'var(--bg-elevated)', border: '1px solid rgba(255,255,255,0.25)', padding: '0.18rem 0.45rem', borderRadius: '999px' }}>
                              <input
                                ref={editSubcatInputRef}
                                value={subDraftLabel}
                                onChange={e => setSubDraftLabel(e.target.value)}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') handleSaveEditSubcat(sub.id);
                                  if (e.key === 'Escape') setEditingSubId(null);
                                }}
                                style={{ background: 'transparent', border: 'none', color: 'var(--text-main)', fontSize: '0.78rem', outline: 'none', width: '115px' }}
                              />
                              <button type="button" className="cat-tool-btn success" style={{ padding: '0.1rem' }} onClick={() => handleSaveEditSubcat(sub.id)}>
                                <Check size={12} />
                              </button>
                              <button type="button" className="cat-tool-btn" style={{ padding: '0.1rem' }} onClick={() => setEditingSubId(null)}>
                                <X size={12} />
                              </button>
                            </div>
                          );
                        }

                        return (
                          <div key={sub.id} className="config-subcat-chip">
                            <span>{sub.label}</span>
                            <button
                              type="button"
                              className="config-subcat-chip-btn edit"
                              onClick={() => handleStartEditSubcat(sub)}
                              title="Renombrar"
                            >
                              <Edit2 size={11} />
                            </button>
                            <button
                              type="button"
                              className="config-subcat-chip-btn"
                              onClick={() => handleDeleteSubcat(sub.id)}
                              title="Eliminar"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="config-add-subcat-bar">
                  <input
                    ref={newSubcatInputRef}
                    className="config-add-subcat-input"
                    placeholder={`Agregar subcategoría a "${selectedCat.label}"...`}
                    value={newSubcatName}
                    onChange={e => setNewSubcatName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleAddSubcat();
                    }}
                  />
                  <button
                    type="button"
                    className="secondary"
                    onClick={handleAddSubcat}
                    disabled={!newSubcatName.trim() || saving}
                  >
                    <Plus size={14} /> Agregar
                  </button>
                </div>
              </>
            ) : (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                <Tag size={24} style={{ opacity: 0.4, marginBottom: '0.5rem' }} />
                <p style={{ margin: 0, fontSize: '0.84rem' }}>Seleccioná una categoría para editar.</p>
              </div>
            )}
          </div>
        </div>

        {/* Footer discreto: Seguridad y PIN */}
        <div className="config-security-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Lock size={14} color="#71717A" />
            <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-main)' }}>Seguridad y PIN</span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              · {pinActive ? 'Activo' : 'Sin PIN'}
            </span>
          </div>

          {showPinChange ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <input
                type="password"
                placeholder="Nuevo PIN (min. 4)..."
                value={newPinVal}
                onChange={e => setNewPinVal(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleSavePin();
                  if (e.key === 'Escape') setShowPinChange(false);
                }}
                style={{
                  height: '32px',
                  width: '170px',
                  padding: '0 0.65rem',
                  borderRadius: '6px',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-main)',
                  fontSize: '0.8rem',
                  outline: 'none'
                }}
              />
              <button type="button" className="primary" style={{ height: '32px' }} onClick={handleSavePin}>
                Guardar
              </button>
              <button type="button" className="ghost" style={{ height: '32px' }} onClick={() => setShowPinChange(false)}>
                Cancelar
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              {pinActive ? (
                <>
                  <button type="button" className="secondary" style={{ height: '30px', fontSize: '0.76rem' }} onClick={() => setShowPinChange(true)}>
                    Cambiar PIN
                  </button>
                  <button
                    type="button"
                    className="danger-ghost"
                    style={{ height: '30px', fontSize: '0.76rem' }}
                    onClick={async () => {
                      try {
                        const res = await fetch(`${API_BASE}/api/auth/remove`, { method: 'POST' });
                        if (res.ok) {
                          setPinActive(false);
                          setShowPinChange(false);
                          localStorage.removeItem(STORAGE_TOKEN_KEY);
                          toast.success('PIN eliminado');
                        }
                      } catch (e) {
                        toast.error('Error eliminando PIN');
                      }
                    }}
                  >
                    Eliminar PIN
                  </button>
                </>
              ) : (
                <button type="button" className="secondary" style={{ height: '30px', fontSize: '0.76rem' }} onClick={() => setShowPinChange(true)}>
                  Activar PIN
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
