import { useState } from 'react';
import {
  Send,
  CreditCard,
  Plane,
  RefreshCw,
  ChevronRight,
  Copy,
  Unlink,
  Wallet,
  CheckCircle2,
  KeyRound,
  AlertCircle
} from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE } from '../config';
import { getCurrencyMeta } from '../services/currencyService';
import { getExpenseVisual, formatRelativeExpenseDate } from '../utils/expenseVisuals';

export default function ConexionesView({
  currentUser,
  setCurrentUser,
  tarjetas = [],
  gastos = [],
  travelConfig,
  onOpenTravelMode,
  onOpenTarjetas,
  onRefreshData,
  isRefreshing,
  setEditingGasto
}) {
  const [showWebhookPanel, setShowWebhookPanel] = useState(false);
  const [linkCodeData, setLinkCodeData] = useState(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [regeneratingWebhook, setRegeneratingWebhook] = useState(false);

  const connectedCount =
    (currentUser?.telegram_linked ? 1 : 0) +
    (currentUser?.webhook_token ? 1 : 0) +
    (tarjetas.length > 0 ? 1 : 0) +
    (travelConfig?.enabled ? 1 : 0);

  const travelMeta = getCurrencyMeta(travelConfig?.currency || 'BRL');
  const recentMoves = gastos.slice(0, 5);

  const copyText = (txt, label = 'Copiado') => {
    if (!txt) return;
    navigator.clipboard?.writeText(txt).then(() => toast.success(label)).catch(() => {});
  };

  const handleGenerateTelegramCode = async () => {
    setGeneratingCode(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/telegram-link-code`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setLinkCodeData(data);
        toast.success('Código generado');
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

  return (
    <div className="ios-view-stack">
      {/* 1. Sincronización automática */}
      <section className="ios-card">
        <div className="ios-card-head">
          <div>
            <h2 className="ios-section-title">Sincronización automática</h2>
            <p className="ios-section-sub">Tus integraciones de cobro y registro automático</p>
          </div>
          <span className="conn-count-pill tabular-nums">
            {connectedCount} {connectedCount === 1 ? 'activa' : 'activas'}
          </span>
        </div>

        <div className="conn-grid-3">
          <button
            type="button"
            className={`conn-tile ${showWebhookPanel ? 'selected' : ''}`}
            onClick={() => setShowWebhookPanel(prev => !prev)}
          >
            <div className="conn-tile-top">
              <span className="conn-tile-icon" style={{ background: 'rgba(14, 165, 233, 0.14)', color: '#0284C7' }}>
                <Wallet size={17} />
              </span>
              {currentUser?.webhook_token && <RefreshCw size={13} className="conn-sync-dot" />}
            </div>
            <div className="conn-tile-name">Ualá / Apple Pay</div>
            <div className="conn-tile-sub">
              {currentUser?.webhook_token ? 'Webhook personal' : 'Sin token'}
            </div>
          </button>

          <button
            type="button"
            className="conn-tile"
            onClick={() => onOpenTarjetas && onOpenTarjetas()}
          >
            <div className="conn-tile-top">
              <span className="conn-tile-icon" style={{ background: 'rgba(94, 106, 210, 0.14)', color: 'var(--primary)' }}>
                <CreditCard size={17} />
              </span>
              {tarjetas.length > 0 && <RefreshCw size={13} className="conn-sync-dot" />}
            </div>
            <div className="conn-tile-name">Tarjetas</div>
            <div className="conn-tile-sub tabular-nums">
              {tarjetas.length} {tarjetas.length === 1 ? 'tarjeta' : 'tarjetas'}
            </div>
          </button>

          <button
            type="button"
            className="conn-tile"
            onClick={() => onOpenTravelMode && onOpenTravelMode()}
          >
            <div className="conn-tile-top">
              <span className="conn-tile-icon" style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#10B981' }}>
                {travelConfig?.enabled ? (
                  <span style={{ fontSize: '1rem', lineHeight: 1 }}>{travelMeta.flag}</span>
                ) : (
                  <Plane size={17} />
                )}
              </span>
              {travelConfig?.enabled && <RefreshCw size={13} className="conn-sync-dot" />}
            </div>
            <div className="conn-tile-name">Modo Viaje</div>
            <div className="conn-tile-sub">
              {travelConfig?.enabled ? `${travelMeta.flag} ${travelConfig.wallet}` : 'Inactivo'}
            </div>
          </button>
        </div>

        {showWebhookPanel && (
          <div className="conn-webhook-drawer">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.45rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-main)' }}>
                <KeyRound size={13} color="var(--primary)" /> Header <code>x-webhook-secret</code>
              </div>
              <button
                type="button"
                className="secondary"
                style={{ height: '28px', padding: '0 0.55rem', fontSize: '0.72rem' }}
                onClick={handleRegenerateWebhook}
                disabled={regeneratingWebhook}
              >
                <RefreshCw size={11} className={regeneratingWebhook ? 'spin' : ''} /> Regenerar
              </button>
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
              Pegá este secreto en Google Apps Script (Ualá / Gmail) o Atajos de iPhone (Apple Pay).
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
              <input
                type="text"
                readOnly
                value={currentUser?.webhook_token || 'No disponible'}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: '36px',
                  padding: '0 0.65rem',
                  borderRadius: '8px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-main)',
                  fontSize: '0.75rem',
                  fontFamily: 'monospace'
                }}
              />
              <button
                type="button"
                className="secondary"
                style={{ height: '36px', fontSize: '0.75rem' }}
                onClick={() => copyText(currentUser?.webhook_token, 'Token webhook copiado')}
              >
                <Copy size={13} /> Copiar
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 2. Featured Telegram Bot Card */}
      <section className={`conn-telegram-card ${currentUser?.telegram_linked ? 'linked' : ''}`}>
        <div className="conn-telegram-top">
          <div className="conn-telegram-badge">
            <Send size={20} color="#FFFFFF" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <span className="conn-telegram-title">Telegram Bot</span>
              {currentUser?.telegram_linked && (
                <CheckCircle2 size={15} color="#10B981" />
              )}
            </div>
            <div className="conn-telegram-handle">@GastosMBot</div>
            <div className={`conn-telegram-status ${currentUser?.telegram_linked ? 'active' : ''}`}>
              {currentUser?.telegram_linked ? 'Activo & Vinculado' : 'Sin vincular'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.35rem', flexShrink: 0 }}>
            <button
              type="button"
              className="secondary"
              style={{ height: '34px', padding: '0 0.7rem', fontSize: '0.75rem' }}
              onClick={handleGenerateTelegramCode}
              disabled={generatingCode}
            >
              {generatingCode ? 'Generando...' : (currentUser?.telegram_linked ? 'Re-vincular' : 'Vincular')}
            </button>
            {currentUser?.telegram_linked && (
              <button
                type="button"
                className="icon-btn"
                onClick={handleUnlinkTelegram}
                title="Desvincular Telegram"
              >
                <Unlink size={15} color="var(--danger)" />
              </button>
            )}
          </div>
        </div>

        <div className="conn-telegram-example">
          <Send size={13} style={{ flexShrink: 0, color: '#38BDF8' }} />
          <span>
            Enviale: <b>"Cena $12.000"</b>, un audio o PDF → Se anota al instante
          </span>
        </div>

        {linkCodeData && (
          <div className="conn-code-box">
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', minWidth: 0 }}>
              Mandale a <b>@GastosMBot</b> ({linkCodeData.expiresInMinutes} min):{' '}
              <code className="conn-code-cmd">{linkCodeData.command}</code>
            </div>
            <button
              type="button"
              className="primary"
              style={{ height: '32px', padding: '0 0.7rem', fontSize: '0.74rem' }}
              onClick={() => copyText(linkCodeData.command, 'Comando copiado')}
            >
              <Copy size={12} /> Copiar
            </button>
          </div>
        )}
      </section>

      {/* 3. Últimos registros */}
      <section className="ios-card">
        <div className="ios-card-head" style={{ marginBottom: '0.6rem' }}>
          <h2 className="ios-section-title">Últimos registros recientes</h2>
          <span className="tabular-nums" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            {recentMoves.length} últimos
          </span>
        </div>

        {recentMoves.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '1.6rem 0.75rem', color: 'var(--text-muted)' }}>
            <AlertCircle size={26} style={{ margin: '0 auto 0.5rem', opacity: 0.45 }} />
            <div style={{ fontSize: '0.8rem' }}>Todavía no hay registros en este mes.</div>
          </div>
        ) : (
          <div className="ios-movement-list">
            {recentMoves.map(g => {
              const visual = getExpenseVisual(g);
              const Icon = visual.Icon;
              const isForeign = g.moneda_origen && g.moneda_origen !== 'ARS';
              return (
                <button
                  key={g.id}
                  type="button"
                  className="ios-movement-row"
                  onClick={() => setEditingGasto && setEditingGasto(g)}
                >
                  <div className="ios-movement-icon" style={{ background: visual.bg, color: visual.color }}>
                    <Icon size={17} />
                  </div>
                  <div className="ios-movement-info">
                    <div className="ios-movement-title-line">
                      <span className="ios-movement-title">{g.descripcion}</span>
                      {isForeign && (
                        <span className="expense-flag-badge">{getCurrencyMeta(g.moneda_origen).flag}</span>
                      )}
                    </div>
                    <div className="ios-movement-sub">
                      {(g.categoria || 'Otros').replace(/_/g, ' ')}
                      {g.subcategoria && g.subcategoria !== 'Otros' ? ` · ${g.subcategoria.replace(/_/g, ' ')}` : ''}
                    </div>
                  </div>
                  <div className="ios-movement-right tabular-nums">
                    <div className="ios-movement-amount">
                      -${parseFloat(g.monto || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                    </div>
                    <div className="ios-movement-date">
                      {formatRelativeExpenseDate(g.fecha)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <button
          type="button"
          className="ios-add-cta-btn"
          style={{ marginTop: '0.85rem' }}
          onClick={() => onRefreshData && onRefreshData(true)}
          disabled={isRefreshing}
        >
          <RefreshCw size={15} className={isRefreshing ? 'spin' : ''} />
          <span>{isRefreshing ? 'Sincronizando...' : 'Actualizar sincronización'}</span>
          <ChevronRight size={15} style={{ marginLeft: 'auto', opacity: 0.6 }} />
        </button>
      </section>
    </div>
  );
}
