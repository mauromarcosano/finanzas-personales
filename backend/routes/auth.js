const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const {
  ALLOWED_THEMES,
  ALLOWED_AVATARS,
  generateWebhookToken,
  seedNewUserDefaults
} = require('../services/users.service');
const {
  isWhatsAppConfigured,
  normalizeWhatsappPhone
} = require('../services/whatsappCloud.service');

const JWT_SECRET = process.env.JWT_SECRET || (
  (process.env.TELEGRAM_BOT_TOKEN || process.env.DATABASE_URL)
    ? crypto.createHash('sha256').update('finanzas_jwt_v1:' + (process.env.TELEGRAM_BOT_TOKEN || process.env.DATABASE_URL)).digest('hex')
    : 'local_dev_only_secret'
);
if (!process.env.JWT_SECRET) {
  console.warn('⚠️ JWT_SECRET no definida en variables de entorno; usando secreto derivado de entorno.');
}

let onUsersOrRemindersChanged = null;
const setOnUsersChanged = (fn) => {
  onUsersOrRemindersChanged = fn;
};
const notifyUsersChanged = () => {
  if (onUsersOrRemindersChanged) {
    Promise.resolve(onUsersOrRemindersChanged()).catch(() => {});
  }
};

// Rate limiter en memoria para intentos fallidos de PIN
const MAX_LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginAttempts = new Map();

const pruneStaleAttempts = (now) => {
  if (loginAttempts.size <= 200) return;
  for (const [key, entry] of loginAttempts.entries()) {
    if (now - entry.firstAttemptAt > LOGIN_WINDOW_MS) {
      loginAttempts.delete(key);
    }
  }
};

const signUserToken = (user) => {
  return jwt.sign(
    {
      authenticated: true,
      userId: user.id,
      username: user.username,
      role: user.role || 'user'
    },
    JWT_SECRET,
    { expiresIn: '365d' }
  );
};

const serializeUser = (user) => ({
  id: user.id,
  username: user.username,
  display_name: user.display_name,
  role: user.role,
  theme: user.theme || 'zinc-dark',
  avatar: user.avatar || null,
  whatsapp_phone: user.whatsapp_phone || null,
  travel_config: user.travel_config || null,
  telegram_linked: Boolean(user.telegram_chat_id),
  webhook_token: user.webhook_token || null,
  created_at: user.created_at
});

// Obtener estado de auth (si ya existen usuarios configurados)
router.get('/status', async (req, res) => {
  try {
    const result = await pool.query('SELECT COUNT(*)::int AS total FROM users;');
    const isSetup = (result.rows[0]?.total || 0) > 0;
    return res.json({ isSetup, multiUser: true });
  } catch (error) {
    console.error('Error al obtener estado de auth:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Configurar primer usuario admin si aún no hay usuarios
router.post('/setup', async (req, res) => {
  const { pin, username = 'mauro', display_name = 'Mauro', theme = 'zinc-dark' } = req.body || {};
  if (!pin || String(pin).trim().length < 4) {
    return res.status(400).json({ error: 'El PIN debe tener al menos 4 caracteres.' });
  }

  const cleanUsername = String(username || 'mauro').toLowerCase().trim();
  if (!/^[a-z0-9._-]{2,32}$/.test(cleanUsername)) {
    return res.status(400).json({ error: 'Usuario inválido (2 a 32 caracteres: letras, números, punto o guión).' });
  }
  const cleanTheme = ALLOWED_THEMES.has(theme) ? theme : 'zinc-dark';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const countRes = await client.query('SELECT COUNT(*)::int AS total FROM users;');
    if ((countRes.rows[0]?.total || 0) > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Ya existe un usuario administrador configurado.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(String(pin).trim(), salt);
    const webhookToken = generateWebhookToken();

    const insertRes = await client.query(
      `INSERT INTO users (username, display_name, pin_hash, role, theme, webhook_token)
       VALUES ($1, $2, $3, 'admin', $4, $5)
       RETURNING id, username, display_name, role, theme, telegram_chat_id, webhook_token, created_at;`,
      [cleanUsername, (display_name || cleanUsername).trim(), hash, cleanTheme, webhookToken]
    );
    const user = insertRes.rows[0];
    await seedNewUserDefaults(client, user.id);
    await client.query('COMMIT');
    notifyUsersChanged();

    const token = signUserToken(user);
    res.json({ success: true, token, user: serializeUser(user) });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error al configurar usuario inicial:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  } finally {
    client.release();
  }
});

// Iniciar sesión con Usuario + PIN
router.post('/login', async (req, res) => {
  const { username, pin } = req.body || {};
  if (!pin) {
    return res.status(400).json({ error: 'PIN requerido.' });
  }

  const clientKey = req.ip || 'unknown';
  const now = Date.now();
  pruneStaleAttempts(now);
  const existing = loginAttempts.get(clientKey);
  if (existing && now - existing.firstAttemptAt <= LOGIN_WINDOW_MS && existing.count >= MAX_LOGIN_ATTEMPTS) {
    return res.status(429).json({ error: 'Demasiados intentos fallidos. Esperá unos minutos e intentá de nuevo.' });
  }

  try {
    const cleanUser = typeof username === 'string' ? username.toLowerCase().trim() : '';
    const result = cleanUser
      ? await pool.query('SELECT * FROM users WHERE LOWER(username) = $1 LIMIT 1;', [cleanUser])
      : await pool.query('SELECT * FROM users ORDER BY id ASC LIMIT 1;');

    if (result.rows.length === 0) {
      const current = (existing && now - existing.firstAttemptAt <= LOGIN_WINDOW_MS)
        ? { count: existing.count + 1, firstAttemptAt: existing.firstAttemptAt }
        : { count: 1, firstAttemptAt: now };
      loginAttempts.set(clientKey, current);
      return res.status(401).json({ error: 'Usuario o PIN incorrecto.' });
    }

    const user = result.rows[0];
    const isMatch = await bcrypt.compare(String(pin), user.pin_hash);

    if (!isMatch) {
      const current = (existing && now - existing.firstAttemptAt <= LOGIN_WINDOW_MS)
        ? { count: existing.count + 1, firstAttemptAt: existing.firstAttemptAt }
        : { count: 1, firstAttemptAt: now };
      loginAttempts.set(clientKey, current);
      return res.status(401).json({ error: 'Usuario o PIN incorrecto.' });
    }

    loginAttempts.delete(clientKey);
    const token = signUserToken(user);
    res.json({ success: true, token, user: serializeUser(user) });
  } catch (error) {
    console.error('Error en login:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Obtener perfil del usuario autenticado
router.get('/me', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, username, display_name, role, theme, avatar, whatsapp_phone, travel_config, telegram_chat_id, webhook_token, created_at FROM users WHERE id = $1;',
      [req.userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    res.json(serializeUser(result.rows[0]));
  } catch (error) {
    console.error('Error obteniendo perfil:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Cambiar tema visual del usuario actual
router.put('/theme', async (req, res) => {
  const { theme } = req.body || {};
  if (!ALLOWED_THEMES.has(theme)) {
    return res.status(400).json({ error: 'Tema inválido.' });
  }
  try {
    const result = await pool.query(
      'UPDATE users SET theme = $1 WHERE id = $2 RETURNING theme;',
      [theme, req.userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    res.json({ success: true, theme: result.rows[0].theme });
  } catch (error) {
    console.error('Error actualizando tema:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Cambiar avatar Memoji 3D del usuario actual
router.put('/avatar', async (req, res) => {
  const { avatar } = req.body || {};
  if (!ALLOWED_AVATARS.has(avatar)) {
    return res.status(400).json({ error: 'Avatar inválido.' });
  }
  try {
    const result = await pool.query(
      'UPDATE users SET avatar = $1 WHERE id = $2 RETURNING avatar;',
      [avatar, req.userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    res.json({ success: true, avatar: result.rows[0].avatar });
  } catch (error) {
    console.error('Error actualizando avatar:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Estado de configuración de Meta WhatsApp Cloud API (sin exponer secretos)
router.get('/whatsapp-status', (req, res) => {
  const cfg = isWhatsAppConfigured();
  const backendUrl = (process.env.BACKEND_URL || 'https://finanzas-personales-ynr1.onrender.com').replace(/\/+$/, '');
  res.json({
    configured: cfg.configured,
    webhookReady: cfg.webhookReady,
    missing: cfg.missing,
    webhookUrl: `${backendUrl}/api/webhooks/whatsapp`
  });
});

// Vincular o desvincular el número de WhatsApp del usuario actual
router.put('/whatsapp', async (req, res) => {
  const rawPhone = req.body?.whatsapp_phone;
  const isClearing = rawPhone === null || rawPhone === undefined || String(rawPhone).trim() === '';
  let cleanPhone = null;

  if (!isClearing) {
    cleanPhone = normalizeWhatsappPhone(rawPhone);
    if (!cleanPhone) {
      return res.status(400).json({
        error: 'Número de WhatsApp inválido. Ingresá código de país + área + número (ej: 5493415551234).'
      });
    }
  }

  try {
    const result = await pool.query(
      'UPDATE users SET whatsapp_phone = $1 WHERE id = $2 RETURNING whatsapp_phone;',
      [cleanPhone, req.userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    res.json({ success: true, whatsapp_phone: result.rows[0].whatsapp_phone || null });
  } catch (error) {
    console.error('Error actualizando WhatsApp:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Guardar configuración de Modo Viaje del usuario actual
router.put('/travel-mode', async (req, res) => {
  const { enabled = false, currency = 'BRL', wallet = 'ARQ', startDate = '', endDate = '' } = req.body || {};
  const allowedCurrencies = new Set(['BRL', 'USD', 'EUR']);
  const cleanCurrency = allowedCurrencies.has(String(currency).toUpperCase())
    ? String(currency).toUpperCase()
    : 'BRL';
  const cleanWallet = typeof wallet === 'string' && wallet.trim() ? wallet.trim().slice(0, 60) : 'ARQ';
  const cleanStart = typeof startDate === 'string' ? startDate.trim().slice(0, 10) : '';
  const cleanEnd = typeof endDate === 'string' ? endDate.trim().slice(0, 10) : '';

  const payload = {
    enabled: Boolean(enabled),
    currency: cleanCurrency,
    wallet: cleanWallet,
    startDate: cleanStart,
    endDate: cleanEnd
  };

  try {
    const result = await pool.query(
      'UPDATE users SET travel_config = $1::jsonb WHERE id = $2 RETURNING travel_config;',
      [JSON.stringify(payload), req.userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    res.json({ success: true, travel_config: result.rows[0].travel_config });
  } catch (error) {
    console.error('Error guardando Modo Viaje:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Cambiar PIN del usuario autenticado
router.post('/change', async (req, res) => {
  const { pin } = req.body || {};
  if (!pin || String(pin).trim().length < 4) {
    return res.status(400).json({ error: 'El PIN debe tener al menos 4 caracteres.' });
  }

  try {
    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(String(pin).trim(), salt);

    const upd = await pool.query(
      'UPDATE users SET pin_hash = $1 WHERE id = $2 RETURNING id, username, role;',
      [hash, req.userId]
    );
    if (upd.rows.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    const token = signUserToken(upd.rows[0]);
    res.json({ success: true, token });
  } catch (error) {
    console.error('Error al cambiar PIN:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Generar código temporal de 6 dígitos para vincular Telegram con /vincular <codigo>
router.post('/telegram-link-code', async (req, res) => {
  try {
    await pool.query('DELETE FROM telegram_link_codes WHERE user_id = $1 OR expires_at <= CURRENT_TIMESTAMP;', [req.userId]);
    const code = String(crypto.randomInt(100000, 999999));
    await pool.query(
      `INSERT INTO telegram_link_codes (code, user_id, expires_at)
       VALUES ($1, $2, CURRENT_TIMESTAMP + INTERVAL '15 minutes');`,
      [code, req.userId]
    );
    res.json({
      success: true,
      code,
      expiresInMinutes: 15,
      command: `/vincular ${code}`
    });
  } catch (error) {
    console.error('Error generando código de vinculación Telegram:', error);
    res.status(500).json({ error: 'No se pudo generar el código' });
  }
});

// Desvincular Telegram de la cuenta actual
router.delete('/telegram-link', async (req, res) => {
  try {
    await pool.query('UPDATE users SET telegram_chat_id = NULL WHERE id = $1;', [req.userId]);
    notifyUsersChanged();
    res.json({ success: true });
  } catch (error) {
    console.error('Error desvinculando Telegram:', error);
    res.status(500).json({ error: 'No se pudo desvincular Telegram' });
  }
});

// Regenerar token personal del webhook de Ualá / Gmail
router.post('/regenerate-webhook-token', async (req, res) => {
  try {
    const newToken = generateWebhookToken();
    const upd = await pool.query(
      'UPDATE users SET webhook_token = $1 WHERE id = $2 RETURNING webhook_token;',
      [newToken, req.userId]
    );
    if (upd.rows.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    res.json({ success: true, webhook_token: upd.rows[0].webhook_token });
  } catch (error) {
    console.error('Error regenerando webhook token:', error);
    res.status(500).json({ error: 'No se pudo regenerar el token' });
  }
});

// --- RUTAS DE ADMINISTRACIÓN DE USUARIOS (solo role === 'admin') ---
const requireAdmin = (req, res, next) => {
  if (req.userRole !== 'admin') {
    return res.status(403).json({ error: 'Acceso restringido a administradores.' });
  }
  next();
};

router.get('/users', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, username, display_name, role, theme, avatar, whatsapp_phone, (telegram_chat_id IS NOT NULL) AS telegram_linked, created_at
       FROM users
       ORDER BY id ASC;`
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error listando usuarios:', error);
    res.status(500).json({ error: 'Error al listar usuarios' });
  }
});

router.post('/users', requireAdmin, async (req, res) => {
  const { username, display_name, pin, theme = 'zinc-dark', role = 'user' } = req.body || {};
  const cleanUsername = typeof username === 'string' ? username.toLowerCase().trim() : '';
  const cleanDisplay = typeof display_name === 'string' && display_name.trim() ? display_name.trim() : cleanUsername;

  if (!/^[a-z0-9._-]{2,32}$/.test(cleanUsername)) {
    return res.status(400).json({ error: 'El usuario debe tener 2-32 caracteres (letras minúsculas, números, . _ -).' });
  }
  if (!pin || String(pin).trim().length < 4) {
    return res.status(400).json({ error: 'El PIN debe tener al menos 4 caracteres.' });
  }

  const cleanTheme = ALLOWED_THEMES.has(theme) ? theme : 'zinc-dark';
  const cleanRole = role === 'admin' ? 'admin' : 'user';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const dup = await client.query('SELECT id FROM users WHERE LOWER(username) = $1;', [cleanUsername]);
    if (dup.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Ese nombre de usuario ya existe.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(String(pin).trim(), salt);
    const webhookToken = generateWebhookToken();

    const insertRes = await client.query(
      `INSERT INTO users (username, display_name, pin_hash, role, theme, webhook_token)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, username, display_name, role, theme, (telegram_chat_id IS NOT NULL) AS telegram_linked, webhook_token, created_at;`,
      [cleanUsername, cleanDisplay, hash, cleanRole, cleanTheme, webhookToken]
    );
    const created = insertRes.rows[0];
    await seedNewUserDefaults(client, created.id);
    await client.query('COMMIT');
    notifyUsersChanged();

    res.status(201).json(created);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error creando usuario:', error);
    res.status(500).json({ error: 'Error interno al crear usuario' });
  } finally {
    client.release();
  }
});

router.put('/users/:id', requireAdmin, async (req, res) => {
  const targetId = parseInt(req.params.id, 10);
  const { display_name, theme, role, pin, whatsapp_phone } = req.body || {};

  try {
    const existingRes = await pool.query('SELECT * FROM users WHERE id = $1;', [targetId]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    const existing = existingRes.rows[0];

    const nextDisplay = typeof display_name === 'string' && display_name.trim() ? display_name.trim() : existing.display_name;
    const nextTheme = theme !== undefined && ALLOWED_THEMES.has(theme) ? theme : existing.theme;
    const nextRole = role !== undefined ? (role === 'admin' ? 'admin' : 'user') : existing.role;
    const nextPhone = whatsapp_phone !== undefined
      ? (String(whatsapp_phone || '').trim() ? normalizeWhatsappPhone(whatsapp_phone) : null)
      : existing.whatsapp_phone;

    let nextPinHash = existing.pin_hash;
    if (pin !== undefined && pin !== null && String(pin).trim() !== '') {
      if (String(pin).trim().length < 4) {
        return res.status(400).json({ error: 'El PIN debe tener al menos 4 caracteres.' });
      }
      const salt = await bcrypt.genSalt(10);
      nextPinHash = await bcrypt.hash(String(pin).trim(), salt);
    }

    const upd = await pool.query(
      `UPDATE users
       SET display_name = $1, theme = $2, role = $3, pin_hash = $4, whatsapp_phone = $5
       WHERE id = $6
       RETURNING id, username, display_name, role, theme, avatar, whatsapp_phone, (telegram_chat_id IS NOT NULL) AS telegram_linked, created_at;`,
      [nextDisplay, nextTheme, nextRole, nextPinHash, nextPhone, targetId]
    );
    res.json(upd.rows[0]);
  } catch (error) {
    console.error('Error actualizando usuario:', error);
    res.status(500).json({ error: 'Error interno al actualizar usuario' });
  }
});

router.delete('/users/:id', requireAdmin, async (req, res) => {
  const targetId = parseInt(req.params.id, 10);
  if (targetId === Number(req.userId)) {
    return res.status(400).json({ error: 'No podés eliminar tu propia cuenta activa.' });
  }

  try {
    const del = await pool.query('DELETE FROM users WHERE id = $1 RETURNING id;', [targetId]);
    if (del.rows.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    notifyUsersChanged();
    res.json({ success: true });
  } catch (error) {
    console.error('Error eliminando usuario:', error);
    res.status(500).json({ error: 'Error interno al eliminar usuario' });
  }
});

module.exports = { router, JWT_SECRET, setOnUsersChanged };
