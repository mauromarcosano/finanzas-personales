import { API_BASE } from '../config';

const urlBase64ToUint8Array = (base64String) => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
};

export const getPushEnvironment = () => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isIOS: false, isStandalone: false, supportsPush: false, permission: 'default' };
  }

  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  const supportsPush =
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const permission = 'Notification' in window ? Notification.permission : 'unsupported';

  return { isIOS, isStandalone, supportsPush, permission };
};

export const registerPushServiceWorker = async () => {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return registration;
  } catch (err) {
    console.warn('[Push] No se pudo registrar /sw.js:', err.message);
    return null;
  }
};

export const getActiveBrowserSubscription = async () => {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return null;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js')
      || await navigator.serviceWorker.ready;
    if (!reg || !reg.pushManager) return null;
    return await reg.pushManager.getSubscription();
  } catch (_) {
    return null;
  }
};

export const fetchPushServerStatus = async () => {
  const res = await fetch(`${API_BASE}/api/push/status`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'No se pudo consultar el estado de notificaciones');
  }
  return res.json();
};

export const subscribeDeviceToPush = async () => {
  const env = getPushEnvironment();
  if (!env.supportsPush) {
    throw new Error(
      env.isIOS && !env.isStandalone
        ? 'Agregá la app a la pantalla de inicio de tu iPhone para activar las alertas.'
        : 'Este navegador no soporta notificaciones push.'
    );
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error('Permiso de notificaciones denegado en el dispositivo.');
  }

  const statusData = await fetchPushServerStatus();
  if (!statusData.publicKey) {
    throw new Error('El servidor no devolvió una clave VAPID válida.');
  }

  const reg = (await registerPushServiceWorker()) || (await navigator.serviceWorker.ready);
  if (!reg || !reg.pushManager) {
    throw new Error('Service Worker no disponible.');
  }
  await navigator.serviceWorker.ready;

  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(statusData.publicKey)
    });
  }

  const res = await fetch(`${API_BASE}/api/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: subscription.toJSON() })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'No se pudo registrar el dispositivo en el servidor.');
  }

  return { subscription, subscribedCount: data.subscribedCount };
};

export const unsubscribeDeviceFromPush = async () => {
  const subscription = await getActiveBrowserSubscription();
  const endpoint = subscription ? subscription.endpoint : null;

  if (subscription) {
    await subscription.unsubscribe().catch(() => {});
  }

  const res = await fetch(`${API_BASE}/api/push/subscribe`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'No se pudo desactivar las notificaciones.');
  }
  return data;
};

export const sendTestPushNotification = async () => {
  const res = await fetch(`${API_BASE}/api/push/test`, { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'No se pudo enviar la notificación de prueba.');
  }
  return data;
};

export const updateAppBadgeCount = (count) => {
  if (typeof navigator === 'undefined') return;
  try {
    const n = Number(count) || 0;
    if (n > 0 && typeof navigator.setAppBadge === 'function') {
      navigator.setAppBadge(n).catch(() => {});
    } else if (n === 0 && typeof navigator.clearAppBadge === 'function') {
      navigator.clearAppBadge().catch(() => {});
    }
  } catch (_) {}
};
