import {
  Check,
  ChevronRight,
  FolderTree,
  Target,
  Plane,
  Sparkles,
  FileText,
  Bell,
  Download,
  RefreshCw,
  KeyRound,
  Users,
  Lock,
  Palette
} from 'lucide-react';
import { getCurrencyMeta } from '../services/currencyService';
import UserAvatar, { AVATAR_CATALOG, resolveUserAvatarId } from './UserAvatar';

const THEME_CARDS = [
  {
    id: 'pure-light',
    label: 'Claro Neutro',
    sub: 'Blanco iOS',
    bg: '#F8F9FA',
    card: '#FFFFFF',
    accent: '#111827',
    border: '#ECEEF2'
  },
  {
    id: 'zinc-dark',
    label: 'Dark Carbón',
    sub: 'Negro Carbón',
    bg: '#09090B',
    card: '#141417',
    accent: '#10B981',
    border: 'rgba(255,255,255,0.12)'
  },
  {
    id: 'rose-pastel',
    label: 'Rosa Pastel',
    sub: 'Suave Luli',
    bg: '#FDF2F4',
    card: '#FFFFFF',
    accent: '#DB5A8E',
    border: '#F5D0D6'
  },
  {
    id: 'forest-gold',
    label: 'Bosque & Oro',
    sub: 'Private Bank',
    bg: '#07110E',
    card: '#0D1B17',
    accent: '#D6B472',
    border: 'rgba(214, 180, 114, 0.28)'
  }
];

export default function AjustesView({
  currentUser,
  activeTheme,
  onChangeTheme,
  onChangeAvatar,
  travelConfig,
  onOpenConfigTab,
  onOpenBudgets,
  onOpenTravelMode,
  onOpenAi,
  onOpenScan,
  onOpenReminders,
  onExportCsv,
  onRefreshData,
  isRefreshing,
  onLockSession,
  pushActive = false,
  onOpenPushSettings
}) {
  const displayName = currentUser?.display_name || currentUser?.username || 'Mi Cuenta';
  const activeAvatarId = resolveUserAvatarId(currentUser);
  const isAdmin = currentUser?.role === 'admin';
  const travelMeta = getCurrencyMeta(travelConfig?.currency || 'BRL');

  return (
    <div className="ios-view-stack">
      {/* Perfil + Memoji 3D */}
      <section className="ios-card">
        <div className="ios-profile-card" style={{ padding: 0, border: 'none', background: 'transparent', boxShadow: 'none' }}>
          <UserAvatar user={currentUser} size={56} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-main)' }}>
                {displayName}
              </h2>
              {isAdmin && (
                <span className="ios-mini-pill">Admin</span>
              )}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
              @{currentUser?.username || 'usuario'} · {currentUser?.telegram_linked ? 'Telegram vinculado' : 'Telegram sin vincular'}
            </div>
          </div>
        </div>

        <div className="avatar-picker-section">
          <div className="avatar-picker-header">
            <span>Tu Memoji 3D</span>
            <span style={{ color: 'var(--text-muted)' }}>Tocá para cambiar</span>
          </div>
          <div className="avatar-picker-row no-scrollbar">
            {AVATAR_CATALOG.map(av => {
              const isSelected = activeAvatarId === av.id;
              return (
                <button
                  key={av.id}
                  type="button"
                  className={`avatar-pick-btn ${isSelected ? 'active' : ''}`}
                  onClick={() => onChangeAvatar && onChangeAvatar(av.id)}
                  title={av.label}
                >
                  <img src={av.src} alt={av.label} className="avatar-pick-img" />
                  <span className="avatar-pick-label">{av.label}</span>
                  {isSelected && (
                    <span className="avatar-pick-check">
                      <Check size={9} strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Apariencia - 3 Temas */}
      <section className="ios-card">
        <div className="ios-card-head" style={{ marginBottom: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Palette size={15} color="var(--primary)" />
            <h2 className="ios-section-title">Apariencia</h2>
          </div>
          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>4 estilos iOS</span>
        </div>

        <div className="ios-theme-grid-3">
          {THEME_CARDS.map(t => {
            const isSelected = activeTheme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                className={`ios-theme-card ${isSelected ? 'active' : ''}`}
                onClick={() => onChangeTheme && onChangeTheme(t.id)}
              >
                <div
                  className="ios-theme-preview"
                  style={{ background: t.bg, borderColor: t.border }}
                >
                  <div
                    className="ios-theme-preview-card"
                    style={{ background: t.card, borderColor: t.border }}
                  >
                    <span className="ios-theme-dot" style={{ background: t.accent }} />
                    <span className="ios-theme-line" style={{ background: t.accent, opacity: 0.25 }} />
                  </div>
                  {isSelected && (
                    <span className="ios-theme-check" style={{ background: t.accent }}>
                      <Check size={10} color={t.id === 'forest-gold' ? '#07110E' : '#FFFFFF'} strokeWidth={3} />
                    </span>
                  )}
                </div>
                <div className="ios-theme-name">{t.label}</div>
                <div className="ios-theme-sub">{t.sub}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Herramientas */}
      <section className="ios-settings-section">
        <div className="ios-settings-label">Herramientas</div>
        <div className="ios-settings-group">
          <button type="button" className="ios-settings-row" onClick={() => onOpenConfigTab && onOpenConfigTab('categorias')}>
            <span className="ios-settings-icon" style={{ background: 'rgba(94, 106, 210, 0.13)', color: 'var(--primary)' }}>
              <FolderTree size={16} />
            </span>
            <span className="ios-settings-title">Categorías y Subcategorías</span>
            <ChevronRight size={16} className="ios-settings-chevron" />
          </button>

          <button type="button" className="ios-settings-row" onClick={() => onOpenBudgets && onOpenBudgets()}>
            <span className="ios-settings-icon" style={{ background: 'rgba(16, 185, 129, 0.13)', color: '#10B981' }}>
              <Target size={16} />
            </span>
            <span className="ios-settings-title">Presupuestos mensuales</span>
            <ChevronRight size={16} className="ios-settings-chevron" />
          </button>

          <button type="button" className="ios-settings-row" onClick={() => onOpenTravelMode && onOpenTravelMode()}>
            <span className="ios-settings-icon" style={{ background: 'rgba(14, 165, 233, 0.13)', color: '#0284C7' }}>
              <Plane size={16} />
            </span>
            <span className="ios-settings-title">Modo Viaje (PIX / Monedas)</span>
            {travelConfig?.enabled && (
              <span className="ios-row-badge">{travelMeta.flag} {travelConfig.wallet}</span>
            )}
            <ChevronRight size={16} className="ios-settings-chevron" />
          </button>

          <button type="button" className="ios-settings-row" onClick={() => onOpenAi && onOpenAi()}>
            <span className="ios-settings-icon" style={{ background: 'rgba(168, 85, 247, 0.13)', color: '#9333EA' }}>
              <Sparkles size={16} />
            </span>
            <span className="ios-settings-title">Análisis IA del mes</span>
            <ChevronRight size={16} className="ios-settings-chevron" />
          </button>

          <button type="button" className="ios-settings-row" onClick={() => onOpenScan && onOpenScan()}>
            <span className="ios-settings-icon" style={{ background: 'rgba(249, 115, 22, 0.13)', color: '#EA580C' }}>
              <FileText size={16} />
            </span>
            <span className="ios-settings-title">Escanear Resumen PDF / Foto</span>
            <ChevronRight size={16} className="ios-settings-chevron" />
          </button>

          <button type="button" className="ios-settings-row" onClick={() => onOpenReminders && onOpenReminders()}>
            <span className="ios-settings-icon" style={{ background: 'rgba(245, 158, 11, 0.13)', color: '#D97706' }}>
              <Bell size={16} />
            </span>
            <span className="ios-settings-title">Recordatorios por Telegram</span>
            <ChevronRight size={16} className="ios-settings-chevron" />
          </button>

          <button type="button" className="ios-settings-row" onClick={() => onOpenPushSettings && onOpenPushSettings()}>
            <span className="ios-settings-icon" style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#10B981' }}>
              <Bell size={16} />
            </span>
            <span className="ios-settings-title">Notificaciones Push (iPhone)</span>
            {pushActive && (
              <span className="ios-row-badge">Activas</span>
            )}
            <ChevronRight size={16} className="ios-settings-chevron" />
          </button>

          <button type="button" className="ios-settings-row" onClick={() => onExportCsv && onExportCsv()}>
            <span className="ios-settings-icon" style={{ background: 'rgba(59, 130, 246, 0.13)', color: '#2563EB' }}>
              <Download size={16} />
            </span>
            <span className="ios-settings-title">Exportar gastos en CSV</span>
            <ChevronRight size={16} className="ios-settings-chevron" />
          </button>

          <button type="button" className="ios-settings-row" onClick={() => onRefreshData && onRefreshData(true)} disabled={isRefreshing}>
            <span className="ios-settings-icon" style={{ background: 'rgba(113, 113, 122, 0.13)', color: 'var(--text-secondary)' }}>
              <RefreshCw size={16} className={isRefreshing ? 'spin' : ''} />
            </span>
            <span className="ios-settings-title">{isRefreshing ? 'Actualizando...' : 'Actualizar datos'}</span>
            <ChevronRight size={16} className="ios-settings-chevron" />
          </button>
        </div>
      </section>

      {/* Cuenta y Seguridad */}
      <section className="ios-settings-section">
        <div className="ios-settings-label">Cuenta y Seguridad</div>
        <div className="ios-settings-group">
          <button type="button" className="ios-settings-row" onClick={() => onOpenConfigTab && onOpenConfigTab('cuenta')}>
            <span className="ios-settings-icon" style={{ background: 'rgba(94, 106, 210, 0.13)', color: 'var(--primary)' }}>
              <KeyRound size={16} />
            </span>
            <span className="ios-settings-title">PIN de acceso y Cuenta</span>
            <ChevronRight size={16} className="ios-settings-chevron" />
          </button>

          {isAdmin && (
            <button type="button" className="ios-settings-row" onClick={() => onOpenConfigTab && onOpenConfigTab('usuarios')}>
              <span className="ios-settings-icon" style={{ background: 'rgba(219, 90, 142, 0.14)', color: '#DB5A8E' }}>
                <Users size={16} />
              </span>
              <span className="ios-settings-title">Administrar Usuarios</span>
              <ChevronRight size={16} className="ios-settings-chevron" />
            </button>
          )}

          {onLockSession && (
            <button type="button" className="ios-settings-row danger" onClick={onLockSession}>
              <span className="ios-settings-icon" style={{ background: 'rgba(239, 68, 68, 0.12)', color: 'var(--danger)' }}>
                <Lock size={16} />
              </span>
              <span className="ios-settings-title">Bloquear sesión</span>
              <ChevronRight size={16} className="ios-settings-chevron" />
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
