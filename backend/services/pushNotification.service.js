const webPush = require('web-push');

const DEFAULT_SUBJECT = 'mailto:alertas@mibilletera.app';

const CURRENCY_META = {
  ARS: { flag: '🇦🇷', symbol: '$' },
  BRL: { flag: '🇧🇷', symbol: 'R$' },
  USD: { flag: '🇺🇸', symbol: 'US$' },
  EUR: { flag: '🇪🇺', symbol: '€' }
};

let cachedVapid = null;

/**
 * Loads VAPID keys from env or push_vapid_config table, auto-generating and persisting on first use.
 */
const ensureVapidConfig = async (pool) => {
  if (cachedVapid) {
    return cachedVapid;
  }

  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const envSubject = (process.env.VAPID_SUBJECT || DEFAULT_SUBJECT).trim() || DEFAULT_SUBJECT;

  if (envPub && envPriv) {
    webPush.setVapidDetails(envSubject, envPub, envPriv);
    cachedVapid = { publicKey: envPub, privateKey: envPriv, subject: envSubject };
    return cachedVapid;
  }

  if (!pool || typeof pool.query !== 'function') {
    throw new Error('Base de datos no disponible para inicializar VAPID');
  }

  let existingRes = await pool.query(
    'SELECT public_key, private_key, subject FROM push_vapid_config WHERE id = 1;'
  );

  if (!existingRes.rows || existingRes.rows.length === 0) {
    const generated = webPush.generateVAPIDKeys();
    await pool.query(
      `INSERT INTO push_vapid_config (id, public_key, private_key, subject)
       VALUES (1, $1, $2, $3)
       ON CONFLICT (id) DO NOTHING;`,
      [generated.publicKey, generated.privateKey, envSubject]
    );
    existingRes = await pool.query(
      'SELECT public_key, private_key, subject FROM push_vapid_config WHERE id = 1;'
    );
  }

  const row = existingRes.rows[0];
  if (!row || !row.public_key || !row.private_key) {
    throw new Error('No se pudieron inicializar las claves VAPID');
  }

  const subject = row.subject || envSubject;
  webPush.setVapidDetails(subject, row.public_key, row.private_key);
  cachedVapid = {
    publicKey: row.public_key,
    privateKey: row.private_key,
    subject
  };
  return cachedVapid;
};

/**
 * Resets cached VAPID keys (primarily for isolated tests).
 */
const resetVapidCache = () => {
  cachedVapid = null;
};

/**
 * Validates and upserts a browser PushSubscription scoped to the given userId.
 */
const savePushSubscription = async (pool, userId, subscription, userAgent = null) => {
  const endpoint = subscription && typeof subscription.endpoint === 'string'
    ? subscription.endpoint.trim()
    : '';
  const p256dh = subscription?.keys && typeof subscription.keys.p256dh === 'string'
    ? subscription.keys.p256dh.trim()
    : '';
  const auth = subscription?.keys && typeof subscription.keys.auth === 'string'
    ? subscription.keys.auth.trim()
    : '';

  if (!endpoint || !/^https:\/\/.+/i.test(endpoint)) {
    throw new Error('Endpoint de suscripción inválido');
  }
  if (!p256dh || !auth) {
    throw new Error('Claves de cifrado de la suscripción incompletas');
  }

  const cleanUa = userAgent ? String(userAgent).slice(0, 400) : null;

  await pool.query(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, updated_at)
     VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
     ON CONFLICT (endpoint) DO UPDATE
     SET user_id = EXCLUDED.user_id,
         p256dh = EXCLUDED.p256dh,
         auth = EXCLUDED.auth,
         user_agent = EXCLUDED.user_agent,
         updated_at = CURRENT_TIMESTAMP;`,
    [userId, endpoint, p256dh, auth, cleanUa]
  );

  const countRes = await pool.query(
    'SELECT COUNT(*)::int AS total FROM push_subscriptions WHERE user_id = $1;',
    [userId]
  );
  return { subscribedCount: countRes.rows[0]?.total || 0 };
};

/**
 * Removes a single subscription endpoint (or all subscriptions for userId if endpoint is omitted).
 */
const removePushSubscription = async (pool, userId, endpoint = null) => {
  const cleanEndpoint = typeof endpoint === 'string' && endpoint.trim() ? endpoint.trim() : null;
  if (cleanEndpoint) {
    await pool.query(
      'DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2;',
      [userId, cleanEndpoint]
    );
  } else {
    await pool.query('DELETE FROM push_subscriptions WHERE user_id = $1;', [userId]);
  }

  const countRes = await pool.query(
    'SELECT COUNT(*)::int AS total FROM push_subscriptions WHERE user_id = $1;',
    [userId]
  );
  return { subscribedCount: countRes.rows[0]?.total || 0 };
};

/**
 * Returns public VAPID key and active subscription count for a user.
 */
const getPushStatusForUser = async (pool, userId) => {
  const vapid = await ensureVapidConfig(pool);
  const countRes = await pool.query(
    'SELECT COUNT(*)::int AS total FROM push_subscriptions WHERE user_id = $1;',
    [userId]
  );
  return {
    supported: true,
    publicKey: vapid.publicKey,
    subscribedCount: countRes.rows[0]?.total || 0
  };
};

/**
 * Sends a Web Push notification payload to every active subscription of a user.
 * Automatically prunes expired (404 / 410) subscriptions.
 */
const sendPushToUser = async (pool, userId, payload = {}) => {
  if (!pool || typeof pool.query !== 'function' || !userId) {
    return { sent: 0, failed: 0, total: 0 };
  }

  try {
    const subsRes = await pool.query(
      'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1;',
      [userId]
    );
    const subs = subsRes.rows || [];
    if (subs.length === 0) {
      return { sent: 0, failed: 0, total: 0 };
    }

    await ensureVapidConfig(pool);
    const serialized = JSON.stringify(payload);

    const results = await Promise.allSettled(
      subs.map(async (row) => {
        const subObj = {
          endpoint: row.endpoint,
          keys: {
            p256dh: row.p256dh,
            auth: row.auth
          }
        };
        try {
          await webPush.sendNotification(subObj, serialized, {
            TTL: 86400,
            urgency: 'high'
          });
          return { ok: true, id: row.id };
        } catch (err) {
          const status = err?.statusCode;
          if (status === 404 || status === 410) {
            await pool.query('DELETE FROM push_subscriptions WHERE id = $1;', [row.id]).catch(() => {});
          }
          throw err;
        }
      })
    );

    let sent = 0;
    let failed = 0;
    for (const r of results) {
      if (r.status === 'fulfilled') sent += 1;
      else {
        failed += 1;
        console.warn('[WebPush] Error enviando push:', r.reason?.statusCode || '', r.reason?.message || r.reason);
      }
    }

    return { sent, failed, total: subs.length };
  } catch (err) {
    console.warn('[WebPush] Error general enviando notificación:', err.message);
    return { sent: 0, failed: 0, total: 0 };
  }
};

/**
 * Formats and dispatches a push alert for a newly captured automatic expense.
 */
const sendNewExpensePush = async (pool, userId, gasto, sourceLabel = 'Automático') => {
  if (!pool || !userId || !gasto) {
    return { sent: 0, failed: 0, total: 0 };
  }

  try {
    let pendingCount = 0;
    try {
      const cntRes = await pool.query(
        'SELECT COUNT(*)::int AS total FROM gastos WHERE user_id = $1 AND pendiente_revision = true;',
        [userId]
      );
      pendingCount = cntRes.rows[0]?.total || 0;
    } catch (_) {}

    const montoArs = Number(gasto.monto || 0);
    const arsFmt = `$${montoArs.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;
    const desc = String(gasto.descripcion || 'Gasto').trim().slice(0, 60);
    const isPending = Boolean(gasto.pendiente_revision);
    const suffix = isPending ? ' — Tocá para categorizar' : '';

    let amountPart = arsFmt;
    if (gasto.moneda_origen && gasto.moneda_origen !== 'ARS' && gasto.monto_origen) {
      const meta = CURRENCY_META[String(gasto.moneda_origen).toUpperCase()] || { flag: '🌍', symbol: gasto.moneda_origen };
      const origFmt = Number(gasto.monto_origen).toLocaleString('es-AR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
      amountPart = `${meta.flag} ${meta.symbol} ${origFmt} (${arsFmt})`;
    }

    const payload = {
      title: `💸 Nuevo gasto ${sourceLabel}`,
      body: `${amountPart} · ${desc}${suffix}`,
      icon: '/apple-touch-icon.png',
      badge: '/apple-touch-icon.png',
      tag: `gasto-${gasto.id}`,
      url: isPending
        ? `/?review_pending=1&gasto_id=${gasto.id}`
        : '/',
      gastoId: gasto.id,
      pendingCount
    };

    return await sendPushToUser(pool, userId, payload);
  } catch (err) {
    console.warn('[WebPush] Error preparando alerta de nuevo gasto:', err.message);
    return { sent: 0, failed: 0, total: 0 };
  }
};

module.exports = {
  ensureVapidConfig,
  resetVapidCache,
  savePushSubscription,
  removePushSubscription,
  getPushStatusForUser,
  sendPushToUser,
  sendNewExpensePush
};
