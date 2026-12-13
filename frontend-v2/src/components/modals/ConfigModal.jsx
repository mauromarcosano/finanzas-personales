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
  Lock,
  Palette,
  Send,
  Copy,
  RefreshCw,
  Users,
  Shield,
  KeyRound,
  Unlink
} from 'lucide-react';
import { STORAGE_TOKEN_KEY } from '../../apiInterceptor';
import BottomSheet from '../BottomSheet';

const THEME_ORDER = ['zinc-dark', 'pure-light', 'rose-pastel', 'forest-gold'];
const THEME_LABELS = {
  'zinc-dark': 'Dark Carbón',
  'pure-light': 'Claro Neutro',
  'rose-pastel': 'Rosa Pastel',
  'forest-gold': 'Bosque & Oro'
};

export default function ConfigModal({
  isOpen,
  onClose,
  categorias,
  setCategorias,
  currentUser,
  setCurrentUser,
  initialTab = 'categorias',
  mpStatus,
  onRefreshMpStatus,
  onRefreshData
}) {
  const [activeTab, setActiveTab] = useState(initialTab || 'categorias');

  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);
  const [localCats, setLocalCats] = useState(() => JSON.parse(JSON.stringify(categorias || [])));
  const [selectedCatId, setSelectedCatId] = useState(() => (categorias && categorias.length > 0 ? categorias[0].id : null));
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Categorías editing
  const [isEditingCat, setIsEditingCat] = useState(false);
  const [catDraftLabel, setCatDraftLabel] = useState('');
  const [isCreatingCat, setIsCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [newSubcatName, setNewSubcatName] = useState('');
  const [editingSubId, setEditingSubId] = useState(null);
  const [subDraftLabel, setSubDraftLabel] = useState('');

  // Cuenta / Tema / Telegram / Webhook / PIN
  const [showPinChange, setShowPinChange] = useState(false);
  const [newPinVal, setNewPinVal] = useState('');
  const [linkCodeData, setLinkCodeData] = useState(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [regeneratingWebhook, setRegeneratingWebhook] = useState(false);

  // Admin: Usuarios
  const [usersList, setUsersList] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [newUserDisplay, setNewUserDisplay] = useState('');
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserPin, setNewUserPin] = useState('');
  const [newUserTheme, setNewUserTheme] = useState('rose-pastel');
  const [creatingUser, setCreatingUser] = useState(false);
  const [resetPinUserId, setResetPinUserId] = useState(null);
  const [resetPinValue, setResetPinValue] = useState('');

  const editCatInputRef = useRef(null);
  const newCatInputRef = useRef(null);
  const newSubcatInputRef = useRef(null);
  const editSubcatInputRef = useRef(null);

  const isAdmin = currentUser?.role === 'admin';
  const currentTheme = currentUser?.theme || 'zinc-dark';

  const fetchUsers = async () => {
    if (!isAdmin) return;
    setLoadingUsers(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/users`);
      if (res.ok) {
        setUsersList(await res.json());
      }
    } catch (e) {
      console.error('Error cargando usuarios:', e);
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (isOpen && activeTab === 'usuarios' && isAdmin) {
      fetchUsers();
    }
  }, [isOpen, activeTab, isAdmin]);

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

  if (!isOpen) return null;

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
      const res = await fetch(`${API_BASE}/api/auth/change`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: newPinVal.trim() })
      });
      const data = await res.json();
      if (res.ok) {
        localStorage.setItem(STORAGE_TOKEN_KEY, data.token);
        setShowPinChange(false);
        setNewPinVal('');
        toast.success('PIN actualizado correctamente');
      } else {
        toast.error(data.error || 'Error al guardar el PIN');
      }
    } catch (e) {
      toast.error('Error de red');
    }
  };

  const handleChangeTheme = async (theme) => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/theme`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme })
      });
      if (res.ok) {
        if (setCurrentUser) {
          setCurrentUser(prev => prev ? { ...prev, theme } : { theme });
        }
        toast.success(`Tema ${THEME_LABELS[theme] || theme} aplicado`);
      } else {
        toast.error('No se pudo actualizar el tema');
      }
    } catch (e) {
      toast.error('Error de conexión');
    }
  };

  const handleGenerateTelegramCode = async () => {
    setGeneratingCode(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/telegram-link-code`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setLinkCodeData(data);
      } else {
        toast.error(data.error || 'Error generando código');
      }
    } catch (e) {
      toast.error('Error de conexión');
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleUnlinkTelegram = async () => {
    if (!window.confirm('¿Desvincular Telegram de tu cuenta?')) return;
    try {
      const res = await fetch(`${API_BASE}/api/auth/telegram-link`, { method: 'DELETE' });
      if (res.ok) {
        if (setCurrentUser) setCurrentUser(prev => prev ? { ...prev, telegram_linked: false } : prev);
        setLinkCodeData(null);
        toast.success('Telegram desvinculado');
      }
    } catch (e) {
      toast.error('Error desvinculando Telegram');
    }
  };

  const handleRegenerateWebhook = async () => {
    if (!window.confirm('¿Regenerar tu token de webhook? El token anterior dejará de funcionar en Apps Script / Atajos.')) return;
    setRegeneratingWebhook(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/regenerate-webhook-token`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.webhook_token) {
        if (setCurrentUser) setCurrentUser(prev => prev ? { ...prev, webhook_token: data.webhook_token } : prev);
        toast.success('Token regenerado');
      }
    } catch (e) {
      toast.error('Error regenerando token');
    } finally {
      setRegeneratingWebhook(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    const cleanUsername = newUserUsername.trim().toLowerCase();
    if (!cleanUsername || newUserPin.trim().length < 4) {
      toast.error('Ingresá usuario válido y PIN de al menos 4 caracteres.');
      return;
    }

    setCreatingUser(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanUsername,
          display_name: newUserDisplay.trim() || cleanUsername,
          pin: newUserPin.trim(),
          theme: newUserTheme
        })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Usuario "${data.display_name}" creado`);
        setNewUserDisplay('');
        setNewUserUsername('');
        setNewUserPin('');
        setNewUserTheme('rose-pastel');
        await fetchUsers();
      } else {
        toast.error(data.error || 'Error creando usuario');
      }
    } catch (e) {
      toast.error('Error de conexión');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleToggleUserTheme = async (u) => {
    const currentIdx = THEME_ORDER.indexOf(u.theme || 'zinc-dark');
    const nextTheme = THEME_ORDER[(currentIdx + 1) % THEME_ORDER.length];
    try {
      const res = await fetch(`${API_BASE}/api/auth/users/${u.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme: nextTheme })
      });
      if (res.ok) {
        setUsersList(prev => prev.map(x => x.id === u.id ? { ...x, theme: nextTheme } : x));
        if (currentUser && Number(u.id) === Number(currentUser.id) && setCurrentUser) {
          setCurrentUser(prev => ({ ...prev, theme: nextTheme }));
        }
        toast.success(`Tema de ${u.display_name} cambiado a ${THEME_LABELS[nextTheme] || nextTheme}`);
      }
    } catch (e) {
      toast.error('Error cambiando tema del usuario');
    }
  };

  const handleResetUserPin = async (u) => {
    if (!resetPinValue || resetPinValue.trim().length < 4) {
      toast.error('Mínimo 4 caracteres');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/auth/users/${u.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: resetPinValue.trim() })
      });
      if (res.ok) {
        setResetPinUserId(null);
        setResetPinValue('');
        toast.success(`PIN de ${u.display_name} actualizado`);
      } else {
        const d = await res.json().catch(() => null);
        toast.error(d?.error || 'Error actualizando PIN');
      }
    } catch (e) {
      toast.error('Error de conexión');
    }
  };

  const handleDeleteUser = async (u) => {
    if (!window.confirm(`¿Eliminar al usuario "${u.display_name}" (@${u.username}) y todos sus datos? Esta acción no se puede deshacer.`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/auth/users/${u.id}`, { method: 'DELETE' });
      if (res.ok) {
        setUsersList(prev => prev.filter(x => x.id !== u.id));
        toast.success('Usuario eliminado');
      } else {
        const d = await res.json().catch(() => null);
        toast.error(d?.error || 'No se pudo eliminar');
      }
    } catch (e) {
      toast.error('Error de conexión');
    }
  };

  const copyText = (txt, label = 'Copiado') => {
    if (!txt) return;
    navigator.clipboard?.writeText(txt).then(() => toast.success(label)).catch(() => {});
  };

  const totalCategorias = localCats.length;
  const totalSubcategorias = localCats.reduce((acc, c) => acc + (c.subcategorias?.length || 0), 0);

  return (
    <BottomSheet onClose={onClose} className="config-modal-card-2col">
        {/* Header con Tabs */}
        <div className="config-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
            <div className="config-icon-badge">
              {activeTab === 'categorias' && <FolderTree size={16} />}
              {activeTab === 'cuenta' && <Palette size={16} />}
              {activeTab === 'usuarios' && <Users size={16} />}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <h2 style={{ fontSize: '1rem', fontWeight: 600, margin: 0, color: 'var(--text-main)' }}>
                  Configuración
                </h2>
                {saving && <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Guardando...</span>}
                {saveSuccess && <span style={{ fontSize: '0.72rem', color: 'var(--success)' }}>Guardado</span>}
              </div>
              <div className="tabular-nums" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                {activeTab === 'categorias' && `${totalCategorias} categorías · ${totalSubcategorias} subcategorías`}
                {activeTab === 'cuenta' && `${currentUser?.display_name || 'Mi cuenta'} (@${currentUser?.username || 'usuario'})`}
                {activeTab === 'usuarios' && 'Administración de cuentas y temas por defecto'}
              </div>
            </div>
          </div>

          <div className="config-header-tabs-wrap" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <div className="segmented-control" role="tablist">
              <button
                type="button"
                className={`segmented-btn ${activeTab === 'categorias' ? 'active' : ''}`}
                onClick={() => setActiveTab('categorias')}
              >
                Categorías
              </button>
              <button
                type="button"
                className={`segmented-btn ${activeTab === 'cuenta' ? 'active' : ''}`}
                onClick={() => setActiveTab('cuenta')}
              >
                Cuenta y Tema
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className={`segmented-btn ${activeTab === 'usuarios' ? 'active' : ''}`}
                  onClick={() => setActiveTab('usuarios')}
                >
                  Usuarios
                </button>
              )}
            </div>

            <button className="icon-btn compact" onClick={onClose} title="Cerrar">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* TAB 1: CATEGORÍAS */}
        {activeTab === 'categorias' && (
          <div className="config-master-detail-body">
            {/* Mobile Horizontal Category Pill Selector */}
            <div className="mobile-only config-mobile-cats">
              <div className="config-mobile-cat-pills">
                {localCats.map(cat => {
                  const isActive = selectedCatId === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      className={`config-mobile-cat-pill ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedCatId(cat.id);
                        setIsEditingCat(false);
                        setIsConfirmingDelete(false);
                      }}
                    >
                      <span>{cat.label}</span>
                      <span className="tabular-nums" style={{ opacity: isActive ? 0.85 : 0.65, fontSize: '0.7rem' }}>
                        {cat.subcategorias?.length || 0}
                      </span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="config-mobile-cat-pill add"
                  onClick={() => setIsCreatingCat(prev => !prev)}
                >
                  <Plus size={13} />
                  <span>Nueva</span>
                </button>
              </div>

              {isCreatingCat && (
                <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                  <input
                    ref={newCatInputRef}
                    placeholder="Nombre de la nueva categoría..."
                    value={newCatName}
                    onChange={e => setNewCatName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleAddCat();
                      if (e.key === 'Escape') setIsCreatingCat(false);
                    }}
                    className="config-add-subcat-input"
                  />
                  <button type="button" className="cat-tool-btn success" onClick={handleAddCat} title="Crear">
                    <Check size={16} />
                  </button>
                  <button type="button" className="cat-tool-btn" onClick={() => { setIsCreatingCat(false); setNewCatName(''); }} title="Cancelar">
                    <X size={16} />
                  </button>
                </div>
              )}
            </div>

            <div className="config-sidebar">
              <div className="config-sidebar-search">
                <Search size={13} color="var(--text-muted)" style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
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
                    style={{ position: 'absolute', right: '0.45rem', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}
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
                            style={{ height: '32px', padding: '0 0.65rem', fontSize: '0.9rem', width: '210px', fontWeight: 500, background: 'var(--bg-elevated)', border: '1px solid var(--border-hover)', borderRadius: '6px', color: 'var(--text-main)', outline: 'none' }}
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
                          <span style={{ fontSize: '0.74rem', color: 'var(--danger)' }}>¿Eliminar?</span>
                          <button
                            type="button"
                            onClick={handleDeleteCat}
                            style={{ background: 'rgba(239,68,68,0.18)', border: '1px solid rgba(239,68,68,0.4)', color: '#F87171', borderRadius: '6px', fontSize: '0.72rem', padding: '0.2rem 0.5rem', cursor: 'pointer', fontWeight: 500 }}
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
                              <div key={sub.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', background: 'var(--bg-elevated)', border: '1px solid var(--border-hover)', padding: '0.18rem 0.45rem', borderRadius: '999px' }}>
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
        )}

        {/* TAB 2: CUENTA, TEMA E INTEGRACIONES */}
        {activeTab === 'cuenta' && (
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.1rem', paddingRight: '0.25rem' }}>
            {/* Apariencia / Tema */}
            <div>
              <div className="card-title" style={{ marginBottom: '0.55rem' }}>
                <Palette size={13} /> Tema visual del dashboard
              </div>
              <div className="theme-choice-grid">
                <button
                  type="button"
                  className={`theme-choice-card ${currentTheme === 'pure-light' ? 'active' : ''}`}
                  onClick={() => handleChangeTheme('pure-light')}
                >
                  <div>
                    <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>Claro Neutro</div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Blanco iOS minimalista</div>
                  </div>
                  <div className="theme-swatch-row">
                    <span className="theme-swatch" style={{ background: '#F8F9FA' }} />
                    <span className="theme-swatch" style={{ background: '#FFFFFF' }} />
                    <span className="theme-swatch" style={{ background: '#111827' }} />
                  </div>
                </button>

                <button
                  type="button"
                  className={`theme-choice-card ${currentTheme === 'zinc-dark' ? 'active' : ''}`}
                  onClick={() => handleChangeTheme('zinc-dark')}
                >
                  <div>
                    <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>Dark Carbón</div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Negro & esmeralda</div>
                  </div>
                  <div className="theme-swatch-row">
                    <span className="theme-swatch" style={{ background: '#09090B' }} />
                    <span className="theme-swatch" style={{ background: '#141417' }} />
                    <span className="theme-swatch" style={{ background: '#10B981' }} />
                  </div>
                </button>

                <button
                  type="button"
                  className={`theme-choice-card ${currentTheme === 'rose-pastel' ? 'active' : ''}`}
                  onClick={() => handleChangeTheme('rose-pastel')}
                >
                  <div>
                    <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>Rosa Pastel</div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Suave, claro y luminoso</div>
                  </div>
                  <div className="theme-swatch-row">
                    <span className="theme-swatch" style={{ background: '#FDF2F4' }} />
                    <span className="theme-swatch" style={{ background: '#DB5A8E' }} />
                    <span className="theme-swatch" style={{ background: '#FFFFFF' }} />
                  </div>
                </button>

                <button
                  type="button"
                  className={`theme-choice-card ${currentTheme === 'forest-gold' ? 'active' : ''}`}
                  onClick={() => handleChangeTheme('forest-gold')}
                >
                  <div>
                    <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>Bosque & Oro</div>
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>Verde profundo & oro champagne</div>
                  </div>
                  <div className="theme-swatch-row">
                    <span className="theme-swatch" style={{ background: '#07110E' }} />
                    <span className="theme-swatch" style={{ background: '#0D1B17' }} />
                    <span className="theme-swatch" style={{ background: '#D6B472' }} />
                  </div>
                </button>
              </div>
            </div>

            {/* Telegram */}
            <div style={{ padding: '0.9rem 1rem', borderRadius: '10px', background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <Send size={14} color="var(--primary)" /> Telegram (@GastosMBot)
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                    {currentUser?.telegram_linked
                      ? 'Conectado — tus mensajes, fotos y alertas llegan directo a esta cuenta.'
                      : 'Sin vincular — generá un código y enviáselo al bot por Telegram.'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.45rem' }}>
                  <button
                    type="button"
                    className="secondary"
                    style={{ height: '31px', fontSize: '0.76rem' }}
                    onClick={handleGenerateTelegramCode}
                    disabled={generatingCode}
                  >
                    {generatingCode ? 'Generando...' : (currentUser?.telegram_linked ? 'Re-vincular' : 'Generar código')}
                  </button>
                  {currentUser?.telegram_linked && (
                    <button
                      type="button"
                      className="danger-ghost"
                      style={{ height: '31px', fontSize: '0.76rem' }}
                      onClick={handleUnlinkTelegram}
                    >
                      <Unlink size={13} /> Desvincular
                    </button>
                  )}
                </div>
              </div>

              {linkCodeData && (
                <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    Mandale este comando a <b>@GastosMBot</b> (vence en {linkCodeData.expiresInMinutes} min):{' '}
                    <code style={{ padding: '0.18rem 0.45rem', borderRadius: '5px', background: 'var(--bg-surface)', border: '1px solid var(--border-color)', fontWeight: 600, color: 'var(--text-main)' }}>
                      {linkCodeData.command}
                    </code>
                  </div>
                  <button
                    type="button"
                    className="secondary"
                    style={{ height: '28px', padding: '0 0.6rem', fontSize: '0.74rem' }}
                    onClick={() => copyText(linkCodeData.command, 'Comando copiado')}
                  >
                    <Copy size={12} /> Copiar
                  </button>
                </div>
              )}
            </div>

            {/* Mercado Pago (OAuth 2.0) */}
            <div style={{ padding: '0.9rem 1rem', borderRadius: '10px', background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    Mercado Pago (OAuth)
                    {mpStatus?.connected && (
                      <span className="conn-connected-pill">Conectado</span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                    {mpStatus?.connected
                      ? `${mpStatus.integration?.mp_email || mpStatus.integration?.mp_nickname || 'Cuenta vinculada'}`
                      : 'Importá automáticamente tus pagos con QR y transferencias salientes.'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  {mpStatus?.connected ? (
                    <>
                      <button
                        type="button"
                        className="secondary"
                        style={{ height: '31px', fontSize: '0.76rem' }}
                        onClick={async () => {
                          const r = await fetch(`${API_BASE}/api/mercadopago/sync`, { method: 'POST' });
                          const d = await r.json().catch(() => ({}));
                          if (r.ok) {
                            toast.success(d.importedCount > 0 ? `${d.importedCount} gastos importados` : 'Todo al día');
                            if (onRefreshMpStatus) onRefreshMpStatus();
                            if (onRefreshData) onRefreshData();
                          } else {
                            toast.error(d.error || 'Error sincronizando');
                          }
                        }}
                      >
                        <RefreshCw size={12} /> Sincronizar
                      </button>
                      <button
                        type="button"
                        className="danger-ghost"
                        style={{ height: '31px', fontSize: '0.76rem' }}
                        onClick={async () => {
                          if (!window.confirm('¿Desvincular Mercado Pago?')) return;
                          const r = await fetch(`${API_BASE}/api/mercadopago/disconnect`, { method: 'DELETE' });
                          if (r.ok) {
                            toast.success('Mercado Pago desvinculado');
                            if (onRefreshMpStatus) onRefreshMpStatus();
                          }
                        }}
                      >
                        <Unlink size={13} /> Desvincular
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="secondary"
                      style={{ height: '31px', fontSize: '0.76rem' }}
                      onClick={async () => {
                        const r = await fetch(`${API_BASE}/api/mercadopago/authorize`);
                        const d = await r.json().catch(() => ({}));
                        if (d.configured && d.authUrl) {
                          window.location.href = d.authUrl;
                        } else {
                          toast.info(d.message || 'Faltan configurar MP_CLIENT_ID y MP_CLIENT_SECRET en el servidor.');
                        }
                      }}
                    >
                      Vincular Mercado Pago
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Webhook Ualá / Gmail personal */}
            <div style={{ padding: '0.9rem 1rem', borderRadius: '10px', background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.55rem' }}>
                <div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>Webhook automático personal (Ualá / Apple Pay)</div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    Usá este <code>x-webhook-secret</code> en Google Apps Script o Atajos para que tus pagos entren a tu cuenta.
                  </div>
                </div>
                <button
                  type="button"
                  className="secondary"
                  style={{ height: '30px', fontSize: '0.74rem' }}
                  onClick={handleRegenerateWebhook}
                  disabled={regeneratingWebhook}
                >
                  <RefreshCw size={12} className={regeneratingWebhook ? 'spin' : ''} /> Regenerar
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input
                  type="text"
                  readOnly
                  value={currentUser?.webhook_token || 'No disponible'}
                  style={{ flex: 1, height: '32px', padding: '0 0.65rem', borderRadius: '6px', background: 'var(--bg-surface)', border: '1px solid var(--border-color)', color: 'var(--text-main)', fontSize: '0.76rem', fontFamily: 'monospace' }}
                />
                <button
                  type="button"
                  className="secondary"
                  style={{ height: '32px', fontSize: '0.74rem' }}
                  onClick={() => copyText(currentUser?.webhook_token, 'Token webhook copiado')}
                >
                  <Copy size={12} /> Copiar
                </button>
              </div>
            </div>

            {/* Seguridad / PIN */}
            <div className="config-security-footer" style={{ marginTop: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                <Lock size={14} color="var(--text-muted)" />
                <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-main)' }}>Mi PIN de Acceso</span>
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
                <button type="button" className="secondary" style={{ height: '30px', fontSize: '0.76rem' }} onClick={() => setShowPinChange(true)}>
                  Cambiar PIN
                </button>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: ADMIN USUARIOS */}
        {activeTab === 'usuarios' && isAdmin && (
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem', paddingRight: '0.25rem' }}>
            {/* Form Nuevo Usuario */}
            <form
              onSubmit={handleCreateUser}
              style={{ padding: '0.9rem 1rem', borderRadius: '10px', background: 'var(--bg-elevated)', border: '1px solid var(--border-color)' }}
            >
              <div className="card-title" style={{ marginBottom: '0.7rem' }}>
                <Plus size={13} /> Crear nuevo usuario
              </div>

              <div className="form-grid-2" style={{ gap: '0.65rem' }}>
                <div className="form-group" style={{ marginBottom: '0.5rem' }}>
                  <label>Nombre</label>
                  <input
                    type="text"
                    placeholder="Ej: Luli"
                    value={newUserDisplay}
                    onChange={e => setNewUserDisplay(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group" style={{ marginBottom: '0.5rem' }}>
                  <label>Usuario (para iniciar sesión)</label>
                  <input
                    type="text"
                    placeholder="Ej: luli"
                    value={newUserUsername}
                    onChange={e => setNewUserUsername(e.target.value)}
                    autoCapitalize="none"
                    required
                  />
                </div>
              </div>

              <div className="form-grid-2" style={{ gap: '0.65rem', alignItems: 'end' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>PIN inicial (min. 4)</label>
                  <input
                    type="password"
                    placeholder="Ej: 1234"
                    value={newUserPin}
                    onChange={e => setNewUserPin(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Tema por defecto</label>
                  <select value={newUserTheme} onChange={e => setNewUserTheme(e.target.value)}>
                    <option value="rose-pastel">Rosa Pastel</option>
                    <option value="pure-light">Blanco Claro</option>
                    <option value="zinc-dark">Zinc Dark</option>
                    <option value="forest-gold">Bosque & Oro</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.75rem' }}>
                <button type="submit" className="primary" style={{ height: '32px' }} disabled={creatingUser}>
                  <Plus size={14} /> {creatingUser ? 'Creando...' : 'Crear Usuario'}
                </button>
              </div>
            </form>

            {/* Lista de usuarios */}
            <div>
              <div className="card-title" style={{ marginBottom: '0.5rem' }}>
                Usuarios activos ({usersList.length})
              </div>
              {loadingUsers ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '1rem 0' }}>Cargando usuarios...</div>
              ) : (
                <div className="expense-table">
                  {usersList.map(u => {
                    const isSelf = currentUser && Number(u.id) === Number(currentUser.id);
                    return (
                      <div key={u.id} style={{ padding: '0.65rem 0.25rem', borderBottom: '1px solid var(--border-subtle)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-main)' }}>{u.display_name}</span>
                              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>@{u.username}</span>
                              {u.role === 'admin' && (
                                <span className="expense-row-pill">
                                  <Shield size={10} /> Admin
                                </span>
                              )}
                              <span className="expense-row-pill">
                                {u.telegram_linked ? 'Telegram vinculado' : 'Sin Telegram'}
                              </span>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="secondary"
                              style={{ height: '28px', padding: '0 0.55rem', fontSize: '0.73rem' }}
                              onClick={() => handleToggleUserTheme(u)}
                              title="Cambiar tema visual de este usuario"
                            >
                              <Palette size={12} /> {THEME_LABELS[u.theme] || 'Zinc Dark'}
                            </button>

                            <button
                              type="button"
                              className="secondary"
                              style={{ height: '28px', padding: '0 0.55rem', fontSize: '0.73rem' }}
                              onClick={() => {
                                setResetPinUserId(resetPinUserId === u.id ? null : u.id);
                                setResetPinValue('');
                              }}
                              title="Cambiar PIN de este usuario"
                            >
                              <KeyRound size={12} /> PIN
                            </button>

                            {!isSelf && (
                              <button
                                type="button"
                                className="icon-btn compact"
                                onClick={() => handleDeleteUser(u)}
                                title="Eliminar usuario"
                                style={{ color: 'var(--danger)' }}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>

                        {resetPinUserId === u.id && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.55rem' }}>
                            <input
                              type="password"
                              placeholder={`Nuevo PIN para ${u.display_name}...`}
                              value={resetPinValue}
                              onChange={e => setResetPinValue(e.target.value)}
                              style={{ height: '30px', flex: 1, maxWidth: '220px', padding: '0 0.6rem', borderRadius: '6px', background: 'var(--bg-elevated)', border: '1px solid var(--border-color)', color: 'var(--text-main)', fontSize: '0.78rem' }}
                            />
                            <button type="button" className="primary" style={{ height: '30px', fontSize: '0.74rem' }} onClick={() => handleResetUserPin(u)}>
                              Guardar PIN
                            </button>
                            <button type="button" className="ghost" style={{ height: '30px', fontSize: '0.74rem' }} onClick={() => setResetPinUserId(null)}>
                              Cancelar
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
    </BottomSheet>
  );
}
