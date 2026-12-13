const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { findMatchingRule } = require('../services/rules.service');
const { DEFAULT_CATEGORIES } = require('../services/users.service');
const { classifyExpenseCategory } = require('./webhooks');

const router = express.Router();

let deps = {
  pool: null,
  jwtSecret: null,
  appendGastoToSheets: null,
  onGastoCreated: null,
  ensureDBReady: null
};

const setMpDependencies = (newDeps = {}) => {
  deps = { ...deps, ...newDeps };
};

const isPlaceholder = (val) =>
  !val || /^(TU_|YOUR_|PLACEHOLDER|CAMBIAR|CHANGE_ME|XXXX)/i.test(String(val).trim());

const getMpConfig = () => {
  const clientId = (process.env.MP_CLIENT_ID || '').trim();
  const clientSecret = (process.env.MP_CLIENT_SECRET || '').trim();
  const backendUrl = (process.env.BACKEND_URL || 'https://finanzas-personales-ynr1.onrender.com').replace(/\/+$/, '');
  const redirectUri = (process.env.MP_REDIRECT_URI || `${backendUrl}/api/mercadopago/callback`).trim();
  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
  const authBaseUrl = (process.env.MP_AUTH_BASE_URL || 'https://auth.mercadopago.com.ar/authorization').trim();
  const usePkce = String(process.env.MP_USE_PKCE || '').trim().toLowerCase() === 'true';
  const clientIdPreview = clientId.length > 6 ? `${clientId.slice(0, 4)}…${clientId.slice(-3)}` : clientId;

  const missing = [];
  if (isPlaceholder(clientId)) missing.push('MP_CLIENT_ID');
  if (isPlaceholder(clientSecret)) missing.push('MP_CLIENT_SECRET');

  return {
    clientId,
    clientSecret,
    redirectUri,
    frontendUrl,
    authBaseUrl,
    usePkce,
    clientIdPreview,
    missing,
    configured: missing.length === 0
  };
};

const IGNORED_MP_OP_TYPES = new Set([
  'account_fund',
  'money_in',
  'investment',
  'cashback',
  'refund',
  'payout_received',
  'recurring_payment_incoming'
]);

/**
 * Strict filter ensuring only approved outgoing expenses paid by the linked MP user are imported.
 */
const isOutgoingMpExpense = (payment, mpUserId) => {
  if (!payment || payment.status !== 'approved') return false;
  const amount = Number(payment.transaction_amount);
  if (!Number.isFinite(amount) || amount <= 0) return false;

  const opType = String(payment.operation_type || '').toLowerCase();
  if (IGNORED_MP_OP_TYPES.has(opType)) return false;

  const myId = mpUserId !== undefined && mpUserId !== null ? String(mpUserId) : '';
  if (!myId) return false;

  const payerId = payment.payer?.id !== undefined && payment.payer?.id !== null
    ? String(payment.payer.id)
    : '';
  const collectorId = payment.collector_id !== undefined && payment.collector_id !== null
    ? String(payment.collector_id)
    : '';

  if (payerId !== myId) return false;
  if (collectorId && collectorId === myId) return false;

  return true;
};

const buildMpDescription = (payment) => {
  const raw =
    payment?.point_of_interaction?.business_info?.branch ||
    payment?.additional_info?.items?.[0]?.title ||
    payment?.description ||
    payment?.statement_descriptor ||
    '';
  const clean = String(raw).replace(/\s+/g, ' ').trim();
  if (clean) return clean.slice(0, 120);

  const opType = String(payment?.operation_type || '').toLowerCase();
  if (opType.includes('transfer')) return 'Transferencia Mercado Pago';
  if (opType.includes('pos') || opType.includes('qr')) return 'Pago QR Mercado Pago';
  return 'Pago Mercado Pago';
};

const resolveCategoryForUser = async (pool, userId, description) => {
  let cats = DEFAULT_CATEGORIES;
  try {
    const catRes = await pool.query('SELECT config FROM categorias_config WHERE user_id = $1 LIMIT 1;', [userId]);
    if (Array.isArray(catRes.rows[0]?.config) && catRes.rows[0].config.length > 0) {
      cats = catRes.rows[0].config;
    }
  } catch (_) {}

  let categoria = 'Otros';
  let subcategoria = 'Otros';

  const matchedRule = await findMatchingRule(pool, description, description, userId);
  if (matchedRule) {
    categoria = matchedRule.categoria || 'Otros';
    subcategoria = matchedRule.subcategoria || 'Otros';
  } else {
    const heuristic = classifyExpenseCategory(description);
    categoria = heuristic.categoria || 'Otros';
    subcategoria = heuristic.subcategoria || 'Otros';
  }

  let matchedCat = cats.find(c => c.id === categoria);
  if (!matchedCat) {
    matchedCat = cats.find(c => c.id === 'Otros') || cats[0] || { id: 'Otros', subcategorias: [] };
    categoria = matchedCat.id;
  }

  const validSubs = Array.isArray(matchedCat.subcategorias) ? matchedCat.subcategorias : [];
  if (validSubs.length > 0 && !validSubs.some(s => s.id === subcategoria)) {
    const otrosSub = validSubs.find(s => s.id === 'Otros');
    subcategoria = otrosSub ? otrosSub.id : 'Otros';
  }

  return { categoria, subcategoria };
};

const exchangeOAuthToken = async (params) => {
  const res = await fetch('https://api.mercadopago.com/oauth/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const errMsg = data?.message || data?.error_description || data?.error || `HTTP ${res.status}`;
    throw new Error(`Error OAuth Mercado Pago: ${errMsg}`);
  }
  return data;
};

const refreshTokenIfNeeded = async (pool, integration, cfg) => {
  if (!integration.refresh_token || !String(integration.refresh_token).trim()) {
    return integration;
  }

  const expiresAtMs = new Date(integration.expires_at).getTime();
  if (Number.isFinite(expiresAtMs) && expiresAtMs - Date.now() > 10 * 60 * 1000) {
    return integration;
  }

  if (!cfg.configured) {
    throw new Error(`Faltan configurar ${cfg.missing.join(', ')} para renovar el token OAuth.`);
  }

  const refreshed = await exchangeOAuthToken({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: integration.refresh_token
  });

  const expiresInSec = Number(refreshed.expires_in) || 21600;
  const nextExpiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();

  const upd = await pool.query(
    `UPDATE mp_integrations
     SET access_token = $1,
         refresh_token = $2,
         expires_at = $3,
         updated_at = CURRENT_TIMESTAMP
     WHERE user_id = $4
     RETURNING *;`,
    [refreshed.access_token, refreshed.refresh_token || integration.refresh_token, nextExpiresAt, integration.user_id]
  );

  return upd.rows[0] || {
    ...integration,
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token || integration.refresh_token,
    expires_at: nextExpiresAt
  };
};

const fetchMpPayments = async (accessToken, url) => {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json'
    }
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
};

const syncIntegrationRow = async (pool, integrationRow, cfg) => {
  const fresh = await refreshTokenIfNeeded(pool, integrationRow, cfg);

  const primaryUrl = `https://api.mercadopago.com/v1/payments/search?payer.id=${encodeURIComponent(fresh.mp_user_id)}&status=approved&sort=date_created&criteria=desc&limit=30`;
  const fallbackUrl = 'https://api.mercadopago.com/v1/payments/search?sort=date_created&criteria=desc&limit=30';

  let searchResp = await fetchMpPayments(fresh.access_token, primaryUrl);
  let results = searchResp.ok && Array.isArray(searchResp.data?.results) ? searchResp.data.results : [];

  if (!searchResp.ok || results.length === 0) {
    const fallbackResp = await fetchMpPayments(fresh.access_token, fallbackUrl);
    if (fallbackResp.ok) {
      searchResp = fallbackResp;
      results = Array.isArray(fallbackResp.data?.results) ? fallbackResp.data.results : [];
    } else if (!searchResp.ok) {
      searchResp = fallbackResp;
    }
  }

  if (!searchResp.ok) {
    const errMsg = searchResp.data?.message || searchResp.data?.error || `HTTP ${searchResp.status}`;
    throw new Error(`Error consultando pagos de Mercado Pago: ${errMsg}`);
  }

  const outgoing = results.filter(p => isOutgoingMpExpense(p, fresh.mp_user_id));

  let userMeta = { telegram_chat_id: 0, google_sheet_id: null };
  try {
    const uRes = await pool.query('SELECT telegram_chat_id, google_sheet_id FROM users WHERE id = $1 LIMIT 1;', [fresh.user_id]);
    if (uRes.rows[0]) userMeta = uRes.rows[0];
  } catch (_) {}

  let importedCount = 0;
  let skippedCount = 0;

  for (const p of outgoing) {
    const externalId = `mp_${p.id}`;
    const monto = Number(Number(p.transaction_amount).toFixed(2));
    const descripcion = buildMpDescription(p);
    const { categoria, subcategoria } = await resolveCategoryForUser(pool, fresh.user_id, descripcion);
    const fechaIso = p.date_approved || p.date_created || new Date().toISOString();
    const currencyId = String(p.currency_id || 'ARS').toUpperCase().slice(0, 10);

    const ins = await pool.query(
      `INSERT INTO gastos (user_id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, fecha, moneda_origen, external_id, origen)
       VALUES ($1, $2, $3, $4, $5, $6, 'Mercado Pago', ($7::timestamptz AT TIME ZONE 'UTC'), $8, $9, 'mercadopago')
       ON CONFLICT (external_id) DO NOTHING
       RETURNING *;`,
      [
        fresh.user_id,
        userMeta.telegram_chat_id || 0,
        monto,
        descripcion,
        categoria,
        subcategoria,
        fechaIso,
        currencyId,
        externalId
      ]
    );

    if (ins.rows.length > 0) {
      importedCount += 1;
      const inserted = ins.rows[0];
      if (deps.appendGastoToSheets) deps.appendGastoToSheets(inserted, userMeta.google_sheet_id || null);
      if (deps.onGastoCreated) deps.onGastoCreated(fresh.user_id, inserted.categoria);
    } else {
      skippedCount += 1;
    }
  }

  const updSync = await pool.query(
    'UPDATE mp_integrations SET last_sync_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE user_id = $1 RETURNING last_sync_at;',
    [fresh.user_id]
  );

  return {
    userId: fresh.user_id,
    importedCount,
    skippedCount,
    totalFetched: results.length,
    outgoingMatched: outgoing.length,
    last_sync_at: updSync.rows[0]?.last_sync_at || new Date().toISOString()
  };
};

const syncAllMercadoPagoIntegrations = async () => {
  const cfg = getMpConfig();
  if (!deps.pool) {
    return { configured: cfg.configured, syncedUsers: 0, importedTotal: 0 };
  }
  if (deps.ensureDBReady) await deps.ensureDBReady();

  const allRes = await deps.pool.query('SELECT * FROM mp_integrations ORDER BY user_id ASC;');
  let importedTotal = 0;
  const results = [];

  for (const row of allRes.rows) {
    const isOAuthRow = Boolean(row.refresh_token && String(row.refresh_token).trim());
    if (isOAuthRow && !cfg.configured) {
      results.push({ ok: false, userId: row.user_id, error: 'OAuth sin configurar en entorno' });
      continue;
    }
    try {
      const r = await syncIntegrationRow(deps.pool, row, cfg);
      importedTotal += r.importedCount;
      results.push({ ok: true, ...r });
    } catch (err) {
      console.warn(`[MP Sync] Error user_id=${row.user_id}:`, err.message);
      results.push({ ok: false, userId: row.user_id, error: err.message });
    }
  }

  return {
    configured: cfg.configured,
    syncedUsers: allRes.rows.length,
    importedTotal,
    results
  };
};

// GET /api/mercadopago/status
router.get('/status', async (req, res) => {
  try {
    if (deps.ensureDBReady) await deps.ensureDBReady();
    const cfg = getMpConfig();
    const rowRes = await deps.pool.query(
      `SELECT id, user_id, mp_user_id, mp_nickname, mp_email, expires_at, last_sync_at, created_at,
              (COALESCE(refresh_token, '') <> '') AS has_refresh_token
       FROM mp_integrations
       WHERE user_id = $1
       LIMIT 1;`,
      [req.userId]
    );
    const rawIntegration = rowRes.rows[0] || null;
    const authMode = rawIntegration ? (rawIntegration.has_refresh_token ? 'oauth' : 'token') : null;
    const integration = rawIntegration
      ? {
          id: rawIntegration.id,
          user_id: rawIntegration.user_id,
          mp_user_id: rawIntegration.mp_user_id,
          mp_nickname: rawIntegration.mp_nickname,
          mp_email: rawIntegration.mp_email,
          expires_at: rawIntegration.expires_at,
          last_sync_at: rawIntegration.last_sync_at,
          created_at: rawIntegration.created_at
        }
      : null;
    res.json({
      configured: cfg.configured,
      missing: cfg.missing,
      redirectUri: cfg.redirectUri,
      authBaseUrl: cfg.authBaseUrl,
      usePkce: cfg.usePkce,
      clientIdPreview: cfg.configured ? cfg.clientIdPreview : null,
      connected: Boolean(integration),
      authMode,
      integration
    });
  } catch (err) {
    console.error('Error en GET /api/mercadopago/status:', err);
    res.status(500).json({ error: 'No se pudo verificar el estado de Mercado Pago' });
  }
});

// GET /api/mercadopago/authorize
router.get('/authorize', async (req, res) => {
  try {
    if (deps.ensureDBReady) await deps.ensureDBReady();
    const cfg = getMpConfig();
    if (!cfg.configured) {
      return res.json({
        configured: false,
        missing: cfg.missing,
        redirectUri: cfg.redirectUri,
        message: `Faltan configurar en el backend las credenciales: ${cfg.missing.join(', ')}.`
      });
    }

    await deps.pool.query('DELETE FROM mp_oauth_states WHERE expires_at < NOW();');

    const state = crypto.randomBytes(16).toString('hex');
    let codeVerifier = null;
    let codeChallenge = null;
    if (cfg.usePkce) {
      codeVerifier = crypto.randomBytes(48).toString('base64url');
      codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    }

    await deps.pool.query(
      `INSERT INTO mp_oauth_states (state, user_id, code_verifier, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '15 minutes');`,
      [state, req.userId, codeVerifier]
    );

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      response_type: 'code',
      platform_id: 'mp',
      state,
      redirect_uri: cfg.redirectUri
    });

    if (cfg.usePkce && codeChallenge) {
      params.set('code_challenge', codeChallenge);
      params.set('code_challenge_method', 'S256');
    }

    res.json({
      configured: true,
      authUrl: `${cfg.authBaseUrl}?${params.toString()}`,
      redirectUri: cfg.redirectUri,
      usePkce: cfg.usePkce
    });
  } catch (err) {
    console.error('Error en GET /api/mercadopago/authorize:', err);
    res.status(500).json({ error: 'No se pudo generar la URL de autorización de Mercado Pago' });
  }
});

// GET /api/mercadopago/callback (ruta pública validada con state en DB o JWT fallback)
router.get('/callback', async (req, res) => {
  const cfg = getMpConfig();
  const buildRedirect = (params) => {
    const qs = new URLSearchParams(params).toString();
    return `${cfg.frontendUrl}${cfg.frontendUrl.includes('?') ? '&' : '?'}${qs}`;
  };

  try {
    if (deps.ensureDBReady) await deps.ensureDBReady();
    if (req.query.error) {
      return res.redirect(buildRedirect({ mp_status: 'cancelled' }));
    }

    const code = String(req.query.code || '').trim();
    const rawState = String(req.query.state || '').trim();
    if (!code || !rawState) {
      return res.redirect(buildRedirect({ mp_status: 'error', mp_reason: 'Faltan parámetros OAuth' }));
    }

    if (!cfg.configured) {
      return res.redirect(buildRedirect({ mp_status: 'error', mp_reason: 'Credenciales de Mercado Pago sin configurar' }));
    }

    let targetUserId = null;
    let codeVerifier = null;

    const stateRes = await deps.pool.query(
      `DELETE FROM mp_oauth_states
       WHERE state = $1 AND expires_at > NOW()
       RETURNING user_id, code_verifier;`,
      [rawState]
    );

    if (stateRes.rows.length > 0) {
      targetUserId = stateRes.rows[0].user_id;
      codeVerifier = stateRes.rows[0].code_verifier || null;
    } else if (rawState.includes('.') && deps.jwtSecret) {
      try {
        const decoded = jwt.verify(rawState, deps.jwtSecret);
        if (decoded && decoded.purpose === 'mp_oauth' && decoded.userId) {
          targetUserId = decoded.userId;
        }
      } catch (_) {}
    }

    if (!targetUserId) {
      return res.redirect(buildRedirect({ mp_status: 'error', mp_reason: 'Sesión OAuth vencida o inválida' }));
    }

    const tokenPayload = {
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: cfg.redirectUri
    };
    if (codeVerifier) {
      tokenPayload.code_verifier = codeVerifier;
    }

    const tokenData = await exchangeOAuthToken(tokenPayload);

    const meRes = await fetch('https://api.mercadopago.com/users/me', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/json'
      }
    });
    const meData = await meRes.json().catch(() => ({}));
    if (!meRes.ok || !meData.id) {
      throw new Error('No se pudo obtener el perfil de usuario en Mercado Pago');
    }

    const expiresInSec = Number(tokenData.expires_in) || 21600;
    const expiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();

    await deps.pool.query(
      `INSERT INTO mp_integrations (user_id, mp_user_id, mp_nickname, mp_email, access_token, refresh_token, expires_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id) DO UPDATE SET
         mp_user_id = EXCLUDED.mp_user_id,
         mp_nickname = EXCLUDED.mp_nickname,
         mp_email = EXCLUDED.mp_email,
         access_token = EXCLUDED.access_token,
         refresh_token = EXCLUDED.refresh_token,
         expires_at = EXCLUDED.expires_at,
         updated_at = CURRENT_TIMESTAMP;`,
      [
        targetUserId,
        Number(meData.id),
        meData.nickname || null,
        meData.email || null,
        tokenData.access_token,
        tokenData.refresh_token || '',
        expiresAt
      ]
    );

    return res.redirect(buildRedirect({ mp_status: 'connected' }));
  } catch (err) {
    console.error('Error en GET /api/mercadopago/callback:', err);
    return res.redirect(buildRedirect({ mp_status: 'error', mp_reason: err.message || 'Error al vincular' }));
  }
});

// POST /api/mercadopago/connect-token (conexión directa con Access Token de producción APP_USR-...)
router.post('/connect-token', async (req, res) => {
  try {
    if (deps.ensureDBReady) await deps.ensureDBReady();
    const accessToken = String(req.body?.accessToken || '').trim();

    if (!accessToken) {
      return res.status(400).json({ error: 'Ingresá tu Access Token de producción de Mercado Pago.' });
    }
    if (/^TEST-/i.test(accessToken)) {
      return res.status(400).json({
        error: 'Pegaste un token de prueba (TEST-...). Usá el Access Token de producción (APP_USR-...) desde Credenciales de producción.'
      });
    }

    const meRes = await fetch('https://api.mercadopago.com/users/me', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json'
      }
    });
    const meData = await meRes.json().catch(() => ({}));
    if (!meRes.ok || !meData.id) {
      return res.status(400).json({
        error: 'Mercado Pago rechazó ese token. Verificá que sea un Access Token de producción válido (APP_USR-...).'
      });
    }

    await deps.pool.query(
      `INSERT INTO mp_integrations (user_id, mp_user_id, mp_nickname, mp_email, access_token, refresh_token, expires_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, '', '2099-01-01T00:00:00.000Z', CURRENT_TIMESTAMP)
       ON CONFLICT (user_id) DO UPDATE SET
         mp_user_id = EXCLUDED.mp_user_id,
         mp_nickname = EXCLUDED.mp_nickname,
         mp_email = EXCLUDED.mp_email,
         access_token = EXCLUDED.access_token,
         refresh_token = '',
         expires_at = EXCLUDED.expires_at,
         updated_at = CURRENT_TIMESTAMP;`,
      [
        req.userId,
        Number(meData.id),
        meData.nickname || null,
        meData.email || null,
        accessToken
      ]
    );

    res.json({
      ok: true,
      connected: true,
      authMode: 'token',
      integration: {
        mp_user_id: Number(meData.id),
        mp_nickname: meData.nickname || null,
        mp_email: meData.email || null
      }
    });
  } catch (err) {
    console.error('Error en POST /api/mercadopago/connect-token:', err);
    res.status(500).json({ error: 'No se pudo validar o guardar el Access Token de Mercado Pago' });
  }
});

// POST /api/mercadopago/sync
router.post('/sync', async (req, res) => {
  try {
    if (deps.ensureDBReady) await deps.ensureDBReady();
    const cfg = getMpConfig();

    const intRes = await deps.pool.query('SELECT * FROM mp_integrations WHERE user_id = $1 LIMIT 1;', [req.userId]);
    if (intRes.rows.length === 0) {
      return res.status(404).json({ error: 'Tu cuenta de Mercado Pago no está vinculada.' });
    }

    const integrationRow = intRes.rows[0];
    const hasRefreshToken = Boolean(integrationRow.refresh_token && String(integrationRow.refresh_token).trim());
    if (hasRefreshToken && !cfg.configured) {
      return res.status(400).json({
        error: `Falta configurar ${cfg.missing.join(', ')} en las variables de entorno del backend.`,
        missing: cfg.missing
      });
    }

    const syncResult = await syncIntegrationRow(deps.pool, integrationRow, cfg);
    res.json({ ok: true, ...syncResult });
  } catch (err) {
    console.error('Error en POST /api/mercadopago/sync:', err);
    res.status(502).json({ error: err.message || 'Error sincronizando movimientos con Mercado Pago' });
  }
});

// POST /api/mercadopago/sync-all (cron / admin)
router.post('/sync-all', async (req, res) => {
  try {
    if (req.user && req.userRole !== 'admin') {
      return res.status(403).json({ error: 'Acceso restringido.' });
    }
    const summary = await syncAllMercadoPagoIntegrations();
    res.json({ ok: true, ...summary });
  } catch (err) {
    console.error('Error en POST /api/mercadopago/sync-all:', err);
    res.status(500).json({ error: 'Error ejecutando sincronización masiva de Mercado Pago' });
  }
});

// DELETE /api/mercadopago/disconnect
router.delete('/disconnect', async (req, res) => {
  try {
    if (deps.ensureDBReady) await deps.ensureDBReady();
    await deps.pool.query('DELETE FROM mp_integrations WHERE user_id = $1;', [req.userId]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Error en DELETE /api/mercadopago/disconnect:', err);
    res.status(500).json({ error: 'Error desvinculando Mercado Pago' });
  }
});

module.exports = {
  router,
  setMpDependencies,
  getMpConfig,
  isOutgoingMpExpense,
  syncAllMercadoPagoIntegrations
};
