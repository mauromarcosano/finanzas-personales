import { useState, useEffect } from 'react';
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
  AlertCircle,
  AlertTriangle,
  ExternalLink,
  MessageCircle,
  Bell,
  Share,
  PlusSquare
} from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE, MP_CONFIG } from '../config';
import { getCurrencyMeta, formatShortTravelAmount } from '../services/currencyService';
import { getExpenseVisual, formatRelativeExpenseDate, formatCompactRelativeDate } from '../utils/expenseVisuals';
import {
  getPushEnvironment,
  getActiveBrowserSubscription,
  fetchPushServerStatus,
  subscribeDeviceToPush,
  unsubscribeDeviceFromPush,
  sendTestPushNotification
} from '../services/pushService';
import BankBadge from './BankBadge';

export default function ConexionesView({
  currentUser,
  setCurrentUser,
  tarjetas = [],
  gastos = [],
  travelConfig,
  mpStatus,
  onRefreshMpStatus,
  onOpenTravelMode,
  onOpenTarjetas,
  onRefreshData,
  isRefreshing,
  setEditingGasto,
  onPushStatusChange
}) {
  const [showWebhookPanel, setShowWebhookPanel] = useState(false);
  const [linkCodeData, setLinkCodeData] = useState(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [regeneratingWebhook, setRegeneratingWebhook] = useState(false);
  const [mpBusy, setMpBusy] = useState(false);
  const [mpSyncing, setMpSyncing] = useState(false);
  const [mpConfigWarning, setMpConfigWarning] = useState(null);
  const [showTokenPanel, setShowTokenPanel] = useState(false);
  const [mpAccessToken, setMpAccessToken] = useState('');
  const [connectingToken, setConnectingToken] = useState(false);
  const [waPhoneInput, setWaPhoneInput] = useState(currentUser?.whatsapp_phone || '');
  const [waSaving, setWaSaving] = useState(false);
  const [waStatus, setWaStatus] = useState(null);
  const [pushEnv, setPushEnv] = useState(() => getPushEnvironment());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushServerCount, setPushServerCount] = useState(0);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushTesting, setPushTesting] = useState(false);

  const refreshPushState = async () => {
    const env = getPushEnvironment();
    setPushEnv(env);
    try {
      const sub = await getActiveBrowserSubscription();
      const hasSub = Boolean(sub);
      setPushSubscribed(hasSub);
      const srv = await fetchPushServerStatus().catch(() => null);
      if (srv) setPushServerCount(srv.subscribedCount || 0);
      if (onPushStatusChange) onPushStatusChange(hasSub || (srv?.subscribedCount || 0) > 0);
    } catch (_) {}
  };

  useEffect(() => {
    refreshPushState();
  }, []);

  useEffect(() => {
    setWaPhoneInput(currentUser?.whatsapp_phone || '');
  }, [currentUser?.whatsapp_phone]);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/api/auth/whatsapp-status`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (active && d) setWaStatus(d);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const connectedCount =
    (pushSubscribed || pushServerCount > 0 ? 1 : 0) +
    (currentUser?.telegram_linked ? 1 : 0) +
    (currentUser?.whatsapp_phone ? 1 : 0) +
    (currentUser?.webhook_token ? 1 : 0) +
    (mpStatus?.connected ? 1 : 0) +
    (tarjetas.length > 0 ? 1 : 0) +
    (travelConfig?.enabled ? 1 : 0);

  const travelMeta = getCurrencyMeta(travelConfig?.currency || 'BRL');
  const recentMoves = gastos.slice(0, 5);

  const copyText = (txt, label = 'Copiado') => {
    if (!txt) return;
    navigator.clipboard?.writeText(txt).then(() => toast.success(label)).catch(() => {});
  };

  const handleLinkMercadoPago = async () => {
    setMpBusy(true);
    setMpConfigWarning(null);
    try {
      const res = await fetch(`${API_BASE}/api/mercadopago/authorize`);
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(data.error || 'No se pudo iniciar la vinculación con Mercado Pago');
        return;
      }

      if (!data.configured || !data.authUrl) {
        setMpConfigWarning({
          message: data.message || 'Falta configurar MP_CLIENT_ID y MP_CLIENT_SECRET.',
          missing: data.missing || ['MP_CLIENT_ID', 'MP_CLIENT_SECRET'],
          redirectUri: data.redirectUri || MP_CONFIG.redirectUri
        });
        return;
      }

      window.location.href = data.authUrl;
    } catch (e) {
      toast.error('Error de conexión con el servidor');
    } finally {
      setMpBusy(false);
    }
  };

  const handleSyncMercadoPago = async () => {
    setMpSyncing(true);
    try {
      const res = await fetch(`${API_BASE}/api/mercadopago/sync`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Error sincronizando Mercado Pago');
        return;
      }
      if (data.importedCount > 0) {
        toast.success(`${data.importedCount} ${data.importedCount === 1 ? 'gasto importado' : 'gastos importados'} de Mercado Pago`);
      } else {
        toast.success('Todo al día · Sin movimientos nuevos en Mercado Pago');
      }
      if (onRefreshMpStatus) await onRefreshMpStatus();
      if (onRefreshData) await onRefreshData();
    } catch (e) {
      toast.error('Error de conexión al sincronizar');
    } finally {
      setMpSyncing(false);
    }
  };

  const handleDisconnectMercadoPago = async () => {
    if (!window.confirm('¿Desvincular tu cuenta de Mercado Pago? Tus gastos ya importados se mantienen.')) return;
    setMpBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/mercadopago/disconnect`, { method: 'DELETE' });
      if (res.ok) {
        toast.success('Mercado Pago desvinculado');
        setMpConfigWarning(null);
        setShowTokenPanel(false);
        if (onRefreshMpStatus) await onRefreshMpStatus();
      } else {
        toast.error('No se pudo desvincular Mercado Pago');
      }
    } catch (e) {
      toast.error('Error de conexión');
    } finally {
      setMpBusy(false);
    }
  };

  const handleConnectMpToken = async (e) => {
    e.preventDefault();
    const token = mpAccessToken.trim();
    if (!token) return;
    setConnectingToken(true);
    try {
      const res = await fetch(`${API_BASE}/api/mercadopago/connect-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: token })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'No se pudo conectar con ese Access Token');
        return;
      }
      setMpAccessToken('');
      setShowTokenPanel(false);
      toast.success('Mercado Pago conectado');
      if (onRefreshMpStatus) await onRefreshMpStatus();
      if (onRefreshData) await onRefreshData();
    } catch (err) {
      toast.error('Error de conexión con el servidor');
    } finally {
      setConnectingToken(false);
    }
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

  const handleSaveWhatsApp = async (e) => {
    e.preventDefault();
    const cleaned = waPhoneInput.trim();
    setWaSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/whatsapp`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ whatsapp_phone: cleaned || null })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'No se pudo guardar tu WhatsApp');
        return;
      }
      if (setCurrentUser) {
        setCurrentUser(prev => prev ? { ...prev, whatsapp_phone: data.whatsapp_phone } : prev);
      }
      toast.success(data.whatsapp_phone ? 'WhatsApp vinculado' : 'WhatsApp desvinculado');
    } catch (_) {
      toast.error('Error de conexión con el servidor');
    } finally {
      setWaSaving(false);
    }
  };

  const handleUnlinkWhatsApp = async () => {
    if (!window.confirm('¿Desvincular tu número de WhatsApp?')) return;
    setWaSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/whatsapp`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ whatsapp_phone: null })
      });
      if (res.ok) {
        setWaPhoneInput('');
        if (setCurrentUser) setCurrentUser(prev => prev ? { ...prev, whatsapp_phone: null } : prev);
        toast.success('WhatsApp desvinculado');
      }
    } catch (_) {
      toast.error('Error desvinculando WhatsApp');
    } finally {
      setWaSaving(false);
    }
  };

  const handleEnablePush = async () => {
    setPushBusy(true);
    try {
      const res = await subscribeDeviceToPush();
      setPushSubscribed(true);
      setPushServerCount(res.subscribedCount || 1);
      setPushEnv(getPushEnvironment());
      if (onPushStatusChange) onPushStatusChange(true);
      toast.success('¡Alertas activadas en este dispositivo!');
    } catch (err) {
      setPushEnv(getPushEnvironment());
      toast.error(err.message || 'No se pudieron activar las alertas');
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setPushBusy(true);
    try {
      const res = await unsubscribeDeviceFromPush();
      setPushSubscribed(false);
      setPushServerCount(res.subscribedCount || 0);
      if (onPushStatusChange) onPushStatusChange((res.subscribedCount || 0) > 0);
      toast.success('Alertas desactivadas en este dispositivo');
    } catch (err) {
      toast.error(err.message || 'No se pudo desactivar');
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    setPushTesting(true);
    try {
      const res = await sendTestPushNotification();
      if (res.ok) {
        toast.success('Notificación de prueba enviada');
      } else {
        toast.error('No hay dispositivos activos que reciban alertas todavía');
      }
    } catch (err) {
      toast.error(err.message || 'Error enviando notificación de prueba');
    } finally {
      setPushTesting(false);
    }
  };

  const mpInfo = mpStatus?.integration || null;
  const mpLastSyncLabel = mpInfo?.last_sync_at
    ? new Date(mpInfo.last_sync_at).toLocaleString('es-AR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      })
    : 'Nunca sincronizado';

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

        <div className="conn-grid-4">
          <button
            type="button"
            className="conn-tile"
            onClick={mpStatus?.connected ? handleSyncMercadoPago : handleLinkMercadoPago}
          >
            <div className="conn-tile-top">
              <span className="conn-tile-icon" style={{ background: 'rgba(0, 158, 227, 0.14)', color: '#009EE3' }}>
                <BankBadge banco="mercadopago" size={20} />
              </span>
              {mpStatus?.connected && <RefreshCw size={13} className={`conn-sync-dot ${mpSyncing ? 'spin' : ''}`} />}
            </div>
            <div className="conn-tile-name">Mercado Pago</div>
            <div className="conn-tile-sub">
              {mpStatus?.connected ? (mpStatus.authMode === 'token' ? 'Token activo' : 'OAuth activo') : 'Sin vincular'}
            </div>
          </button>

          <button
            type="button"
            className={`conn-tile ${showWebhookPanel ? 'selected' : ''}`}
            onClick={() => setShowWebhookPanel(prev => !prev)}
          >
            <div className="conn-tile-top">
              <span className="conn-tile-icon" style={{ background: 'rgba(238, 49, 88, 0.14)', color: '#EE3158' }}>
                <BankBadge banco="uala" size={22} />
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
              Pegá este secreto en Google Apps Script (Ualá / ARQ Gmail) o Atajos de iPhone (Apple Pay).
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', marginBottom: '0.55rem', fontSize: '0.68rem', color: 'var(--text-secondary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                <span><b>ARQ:</b></span>
                <code className="conn-code-cmd" style={{ fontSize: '0.66rem', wordBreak: 'break-all' }}>{API_BASE}/api/webhooks/arq</code>
                <button type="button" className="secondary" style={{ height: '22px', padding: '0 0.45rem', fontSize: '0.66rem' }} onClick={() => copyText(`${API_BASE}/api/webhooks/arq`, 'URL ARQ copiada')}>
                  Copiar
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                <span><b>Ualá:</b></span>
                <code className="conn-code-cmd" style={{ fontSize: '0.66rem', wordBreak: 'break-all' }}>{API_BASE}/api/webhooks/uala</code>
                <button type="button" className="secondary" style={{ height: '22px', padding: '0 0.45rem', fontSize: '0.66rem' }} onClick={() => copyText(`${API_BASE}/api/webhooks/uala`, 'URL Ualá copiada')}>
                  Copiar
                </button>
              </div>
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

      {/* 1b. Notificaciones iPhone (Web Push PWA) */}
      <section className={`conn-mp-card conn-push-card ${pushSubscribed || pushServerCount > 0 ? 'linked' : ''}`}>
        <div className="conn-mp-top">
          <div className="conn-push-badge">
            <Bell size={21} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <span className="conn-mp-title">Notificaciones iPhone (Push)</span>
              {(pushSubscribed || pushServerCount > 0) && (
                <span className="conn-connected-pill">Activas</span>
              )}
            </div>
            <div className="conn-mp-meta">
              {pushSubscribed
                ? 'Te avisamos apenas entra un gasto de ARQ o Ualá para ordenarlo en 1 toque'
                : 'Recibí alertas en tu pantalla bloqueada sin Telegram, sin Meta y sin dejar la PC prendida'}
            </div>
          </div>
        </div>

        {pushEnv.isIOS && !pushEnv.isStandalone ? (
          <div className="conn-mp-notice">
            <div style={{ fontWeight: 600, fontSize: '0.78rem', marginBottom: '0.35rem', color: 'var(--text-main)' }}>
              2 pasos para activar alertas en tu iPhone:
            </div>
            <div style={{ fontSize: '0.74rem', lineHeight: 1.5, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <Share size={13} style={{ flexShrink: 0 }} /> 1. Tocá el botón <b>Compartir</b> en Safari
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <PlusSquare size={13} style={{ flexShrink: 0 }} /> 2. Elegí <b>Agregar a pantalla de inicio</b> y abrí la app desde ahí
              </span>
            </div>
          </div>
        ) : pushEnv.permission === 'denied' ? (
          <div className="conn-mp-notice">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600, fontSize: '0.78rem', marginBottom: '0.2rem' }}>
              <AlertTriangle size={14} /> Permiso bloqueado en el dispositivo
            </div>
            <div style={{ fontSize: '0.73rem', lineHeight: 1.45, color: 'var(--text-secondary)' }}>
              Andá a <b>Configuración de iPhone → Notificaciones → Mi Billetera</b> y activá &ldquo;Permitir notificaciones&rdquo;.
            </div>
          </div>
        ) : pushSubscribed ? (
          <div className="conn-mp-actions">
            <button
              type="button"
              className="primary"
              style={{ flex: 1, height: '40px', borderRadius: '11px' }}
              onClick={handleTestPush}
              disabled={pushTesting || pushBusy}
            >
              <Bell size={14} />
              <span>{pushTesting ? 'Enviando...' : 'Enviar prueba'}</span>
            </button>
            <button
              type="button"
              className="danger-ghost"
              style={{ height: '40px', borderRadius: '11px' }}
              onClick={handleDisablePush}
              disabled={pushBusy || pushTesting}
            >
              <span>Desactivar</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="primary"
            style={{ width: '100%', height: '42px', borderRadius: '11px' }}
            onClick={handleEnablePush}
            disabled={pushBusy || !pushEnv.supportsPush}
          >
            <Bell size={15} />
            <span>
              {pushBusy
                ? 'Activando alertas...'
                : (pushEnv.supportsPush ? 'Activar alertas en este celular' : 'No compatible en este navegador')}
            </span>
          </button>
        )}
      </section>

      {/* 2. Featured Mercado Pago OAuth Card */}
      <section className={`conn-mp-card ${mpStatus?.connected ? 'linked' : ''}`}>
        <div className="conn-mp-top">
          <div className="conn-mp-badge">
            <BankBadge banco="mercadopago" size={26} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <span className="conn-mp-title">Mercado Pago</span>
              {mpStatus?.connected && (
                <span className="conn-connected-pill">
                  <CheckCircle2 size={12} /> Conectado
                </span>
              )}
            </div>
            {mpStatus?.connected ? (
              <div className="conn-mp-meta">
                <span>{mpInfo?.mp_email || mpInfo?.mp_nickname || `ID ${mpInfo?.mp_user_id}`}</span>
                <span style={{ color: 'var(--text-muted)' }}> · Sync: {mpLastSyncLabel}</span>
              </div>
            ) : (
              <div className="conn-mp-meta">
                Importá automáticamente tus pagos con QR y transferencias salientes
              </div>
            )}
          </div>
        </div>

        {mpStatus?.connected ? (
          <div className="conn-mp-actions">
            <button
              type="button"
              className="primary"
              style={{ flex: 1, height: '40px', borderRadius: '11px' }}
              onClick={handleSyncMercadoPago}
              disabled={mpSyncing || mpBusy}
            >
              <RefreshCw size={14} className={mpSyncing ? 'spin' : ''} />
              <span>{mpSyncing ? 'Sincronizando...' : 'Sincronizar ahora'}</span>
            </button>
            <button
              type="button"
              className="danger-ghost"
              style={{ height: '40px', borderRadius: '11px' }}
              onClick={handleDisconnectMercadoPago}
              disabled={mpBusy || mpSyncing}
            >
              <Unlink size={14} />
              <span>Desvincular</span>
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <button
              type="button"
              className="primary"
              style={{ width: '100%', height: '42px', borderRadius: '11px' }}
              onClick={handleLinkMercadoPago}
              disabled={mpBusy}
            >
              <ExternalLink size={15} />
              <span>{mpBusy ? 'Preparando autorización...' : 'Vincular Mercado Pago'}</span>
            </button>

            <button
              type="button"
              className="secondary"
              style={{
                width: '100%',
                minHeight: '36px',
                borderRadius: '10px',
                fontSize: '0.76rem',
                justifyContent: 'center'
              }}
              onClick={() => setShowTokenPanel(prev => !prev)}
            >
              <KeyRound size={13} />
              <span>¿Error al vincular o sos dueño de la app? Conectar con Access Token</span>
            </button>

            {showTokenPanel && (
              <div className="conn-webhook-drawer" style={{ marginTop: '0.1rem' }}>
                <div style={{ fontSize: '0.74rem', lineHeight: 1.45, color: 'var(--text-secondary)', marginBottom: '0.55rem' }}>
                  En Mercado Pago Developers → Tus integraciones → tu app → <strong>Credenciales de producción</strong>, copiá el <strong>Access Token</strong> (<code>APP_USR-...</code>).
                </div>
                <form onSubmit={handleConnectMpToken} style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', marginBottom: '0.65rem' }}>
                  <input
                    type="password"
                    value={mpAccessToken}
                    onChange={(e) => setMpAccessToken(e.target.value)}
                    placeholder="APP_USR-..."
                    autoComplete="off"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      height: '42px',
                      padding: '0 0.75rem',
                      borderRadius: '10px',
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-main)',
                      fontSize: '16px',
                      fontFamily: 'monospace'
                    }}
                  />
                  <button
                    type="submit"
                    className="primary"
                    style={{ height: '42px', borderRadius: '10px', padding: '0 0.9rem', flexShrink: 0 }}
                    disabled={connectingToken || !mpAccessToken.trim()}
                  >
                    {connectingToken ? 'Conectando...' : 'Conectar'}
                  </button>
                </form>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', borderTop: '1px solid var(--border-color)', paddingTop: '0.5rem' }}>
                  <div style={{ marginBottom: '0.3rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <span>Redirect URI configurada:</span>
                    {mpStatus?.clientIdPreview && (
                      <span className="tabular-nums">App ID: <code>{mpStatus.clientIdPreview}</code></span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <code className="conn-code-cmd" style={{ fontSize: '0.68rem', wordBreak: 'break-all', flex: 1, minWidth: 0 }}>
                      {mpStatus?.redirectUri || MP_CONFIG.redirectUri}
                    </code>
                    <button
                      type="button"
                      className="secondary"
                      style={{ height: '28px', padding: '0 0.55rem', fontSize: '0.7rem' }}
                      onClick={() => copyText(mpStatus?.redirectUri || MP_CONFIG.redirectUri, 'Redirect URI copiada')}
                    >
                      <Copy size={11} /> Copiar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {mpConfigWarning && (
              <div className="conn-mp-notice">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                  <AlertTriangle size={14} /> Faltan credenciales de Mercado Pago
                </div>
                <div style={{ fontSize: '0.73rem', lineHeight: 1.4, color: 'var(--text-secondary)' }}>
                  Cargá en Render las variables <code>{(mpConfigWarning.missing || []).join(', ')}</code> y configurá en tu app de Mercado Pago Developers la URL de redirección:
                  <div style={{ marginTop: '0.35rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <code className="conn-code-cmd" style={{ fontSize: '0.68rem', wordBreak: 'break-all' }}>
                      {mpConfigWarning.redirectUri}
                    </code>
                    <button
                      type="button"
                      className="secondary"
                      style={{ height: '26px', padding: '0 0.5rem', fontSize: '0.7rem' }}
                      onClick={() => copyText(mpConfigWarning.redirectUri, 'Callback URL copiada')}
                    >
                      <Copy size={11} /> Copiar
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3. Featured Telegram Bot Card */}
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

      {/* 3b. WhatsApp Bot Card (Ideal para usuarios sin Telegram) */}
      <section className={`conn-mp-card ${currentUser?.whatsapp_phone ? 'linked' : ''}`}>
        <div className="conn-mp-top">
          <div
            className="conn-mp-badge"
            style={{ background: 'rgba(37, 211, 102, 0.14)', borderColor: 'rgba(37, 211, 102, 0.34)', color: '#25D366' }}
          >
            <MessageCircle size={22} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <span className="conn-mp-title">WhatsApp Bot</span>
              {currentUser?.whatsapp_phone && (
                <span className="conn-connected-pill">Conectado</span>
              )}
            </div>
            <div className="conn-mp-meta">
              {currentUser?.whatsapp_phone
                ? `Número vinculado: +${currentUser.whatsapp_phone} · Tocá "Categorizar" en el mensaje para editar`
                : 'Recibí tus gastos de ARQ y Ualá por WhatsApp y categorizalos respondiendo'}
            </div>
          </div>
          {currentUser?.whatsapp_phone && (
            <button
              type="button"
              className="icon-btn"
              onClick={handleUnlinkWhatsApp}
              disabled={waSaving}
              title="Desvincular WhatsApp"
            >
              <Unlink size={15} color="var(--danger)" />
            </button>
          )}
        </div>

        <form onSubmit={handleSaveWhatsApp} style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
          <input
            type="tel"
            value={waPhoneInput}
            onChange={(e) => setWaPhoneInput(e.target.value)}
            placeholder="Ej: 5493415551234"
            style={{
              flex: 1,
              minWidth: 0,
              height: '42px',
              padding: '0 0.75rem',
              borderRadius: '10px',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-color)',
              color: 'var(--text-main)',
              fontSize: '16px'
            }}
          />
          <button
            type="submit"
            className="primary"
            style={{ height: '42px', borderRadius: '10px', padding: '0 0.9rem', flexShrink: 0 }}
            disabled={waSaving}
          >
            {waSaving ? 'Guardando...' : 'Guardar'}
          </button>
        </form>

        {waStatus && !waStatus.configured && (
          <div className="conn-mp-notice">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600, marginBottom: '0.2rem' }}>
              <AlertTriangle size={14} /> Falta activar Meta WhatsApp Cloud API en Render
            </div>
            <div style={{ fontSize: '0.72rem', lineHeight: 1.4, color: 'var(--text-secondary)' }}>
              Cargá en Render: <code>{(waStatus.missing || []).join(', ')}</code> y usá como Webhook URL:
              <div style={{ marginTop: '0.3rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                <code className="conn-code-cmd" style={{ fontSize: '0.67rem', wordBreak: 'break-all' }}>
                  {waStatus.webhookUrl}
                </code>
                <button
                  type="button"
                  className="secondary"
                  style={{ height: '26px', padding: '0 0.5rem', fontSize: '0.7rem' }}
                  onClick={() => copyText(waStatus.webhookUrl, 'Webhook URL copiada')}
                >
                  <Copy size={11} /> Copiar
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 4. Últimos registros */}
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
              const shortTravelAmt = isForeign ? formatShortTravelAmount(g) : null;
              return (
                <button
                  key={g.id}
                  type="button"
                  className="ios-movement-row"
                  onClick={() => setEditingGasto && setEditingGasto(g)}
                >
                  <div className="ios-movement-icon" style={{ background: visual.bg, color: visual.color }}>
                    <Icon size={18} />
                  </div>
                  <div className="ios-movement-body">
                    <div className="ios-movement-top-row">
                      <div className="ios-movement-title-wrap">
                        <span className="ios-movement-title">{g.descripcion}</span>
                      </div>
                      <div className="ios-movement-amount tabular-nums">
                        -${parseFloat(g.monto || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                      </div>
                    </div>
                    <div className="ios-movement-bottom-row">
                      <div className="ios-movement-sub">
                        {(g.origen === 'mercadopago' || g.metodo_pago === 'Mercado Pago') && (
                          <BankBadge banco="mercadopago" nombre="Mercado Pago" size={13} />
                        )}
                        <span className="ios-movement-cat-text">
                          {(g.categoria || 'Otros').replace(/_/g, ' ')}
                          <span className="desktop-only">
                            {g.subcategoria && g.subcategoria !== 'Otros' ? ` · ${g.subcategoria.replace(/_/g, ' ')}` : ''}
                          </span>
                        </span>
                      </div>
                      <div className="ios-movement-meta tabular-nums">
                        {isForeign && shortTravelAmt ? (
                          <span className="ios-movement-foreign-inline">
                            <span className="expense-flag-badge">{getCurrencyMeta(g.moneda_origen).flag}</span>
                            <span>{shortTravelAmt}</span>
                            <span className="meta-dot">·</span>
                            <span className="mobile-only">{formatCompactRelativeDate(g.fecha)}</span>
                            <span className="desktop-only">{formatRelativeExpenseDate(g.fecha)}</span>
                          </span>
                        ) : (
                          <>
                            <span className="mobile-only">{formatCompactRelativeDate(g.fecha)}</span>
                            <span className="desktop-only">{formatRelativeExpenseDate(g.fecha)}</span>
                          </>
                        )}
                      </div>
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
