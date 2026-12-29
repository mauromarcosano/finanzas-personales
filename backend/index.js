require('dotenv').config();
const crypto = require('crypto');
const TelegramBot = require('node-telegram-bot-api');
const { Pool } = require('pg');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const express = require('express'); 
const cors = require('cors');       
const bcrypt = require('bcryptjs');
const { appendGastoToSheets } = require('./googleSheets');
const {
  escapeHtml,
  extractRulePattern,
  saveRuleSuggestion,
  promoteSuggestionToRule
} = require('./services/rules.service');
const {
  DEFAULT_CATEGORIES,
  generateWebhookToken,
  getUserByChatId
} = require('./services/users.service');

// Configuración de variables de entorno
const token = process.env.TELEGRAM_BOT_TOKEN;
const geminiApiKey = process.env.GEMINI_API_KEY;

const USUARIOS_AUTORIZADOS = (process.env.TELEGRAM_ALLOWED_USERS || '')
  .split(',')
  .map(id => parseInt(id.trim(), 10))
  .filter(id => !isNaN(id));
const pool = require('./db');

const cron = require('node-cron');

// Crear la base de datos de gastos si no existe
const initDB = async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS gastos (
        id SERIAL PRIMARY KEY,
        chat_id BIGINT NOT NULL,
        monto DECIMAL(10, 2) NOT NULL,
        descripcion TEXT NOT NULL,
        categoria VARCHAR(100),
        subcategoria VARCHAR(100),
        metodo_pago VARCHAR(50) DEFAULT 'Debito_Efectivo',
        fecha TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    
    await pool.query(`
      CREATE TABLE IF NOT EXISTS compras_tarjeta (
        id SERIAL PRIMARY KEY,
        chat_id BIGINT NOT NULL,
        descripcion TEXT NOT NULL,
        monto_total DECIMAL(10, 2) NOT NULL,
        cuotas_totales INT NOT NULL DEFAULT 1,
        monto_por_cuota DECIMAL(10, 2) NOT NULL,
        categoria VARCHAR(100),
        subcategoria VARCHAR(100),
        cuota_inicial INT DEFAULT 1,
        fecha_compra TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    
    await pool.query(`ALTER TABLE compras_tarjeta ADD COLUMN IF NOT EXISTS cuota_inicial INT DEFAULT 1;`);
    
    await pool.query(`
      CREATE TABLE IF NOT EXISTS cuotas_tarjeta (
        id SERIAL PRIMARY KEY,
        compra_id INTEGER REFERENCES compras_tarjeta(id) ON DELETE CASCADE,
        numero_cuota INT NOT NULL,
        monto DECIMAL(10, 2) NOT NULL,
        estado VARCHAR(20) DEFAULT 'Pendiente',
        gasto_id INTEGER REFERENCES gastos(id) ON DELETE SET NULL,
        fecha_vencimiento TIMESTAMP
      );
    `);

    // Tabla de config, creada preservando datos si ya existe
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tarjeta_config (
        id SERIAL PRIMARY KEY,
        fecha_cierre DATE,
        fecha_vencimiento DATE
      );
    `);
    
    // Insertamos fechas default únicamente si la tabla está vacía
    await pool.query(`
      INSERT INTO tarjeta_config (fecha_cierre, fecha_vencimiento) 
      SELECT CURRENT_DATE + INTERVAL '15 days', CURRENT_DATE + INTERVAL '25 days'
      WHERE NOT EXISTS (SELECT 1 FROM tarjeta_config);
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS tarjetas (
        id SERIAL PRIMARY KEY,
        nombre VARCHAR(100) NOT NULL,
        banco VARCHAR(50) NOT NULL DEFAULT 'otra',
        color VARCHAR(20) DEFAULT '#5E6AD2',
        fecha_cierre DATE,
        fecha_vencimiento DATE,
        es_default BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Seed inicial de tarjetas solo si la tabla está vacía, preservando cierre/vencimiento de tarjeta_config
    const tarjetasCountRes = await pool.query('SELECT COUNT(*)::int AS total FROM tarjetas;');
    if ((tarjetasCountRes.rows[0]?.total || 0) === 0) {
      const cfgRes = await pool.query('SELECT fecha_cierre, fecha_vencimiento FROM tarjeta_config LIMIT 1;');
      const baseCierre = cfgRes.rows[0]?.fecha_cierre || null;
      const baseVenc = cfgRes.rows[0]?.fecha_vencimiento || null;
      await pool.query(
        `INSERT INTO tarjetas (nombre, banco, color, fecha_cierre, fecha_vencimiento, es_default) VALUES
          ('Banco Macro', 'macro', '#003B71', $1, $2, true),
          ('Santander', 'santander', '#EC0000', $1, $2, false),
          ('Mercado Pago', 'mercadopago', '#009EE3', $1, $2, false);`,
        [baseCierre, baseVenc]
      );
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS suscripciones (
        id SERIAL PRIMARY KEY,
        chat_id BIGINT NOT NULL,
        descripcion TEXT NOT NULL,
        monto DECIMAL(10, 2) NOT NULL,
        categoria VARCHAR(100),
        subcategoria VARCHAR(100),
        fecha_agregado TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS recordatorio_config (
        id INT DEFAULT 1,
        hora VARCHAR(5) DEFAULT '21:30',
        activo BOOLEAN DEFAULT true
      );
    `);
    const recCountPre = await pool.query('SELECT COUNT(*)::int AS total FROM recordatorio_config;');
    if ((recCountPre.rows[0]?.total || 0) === 0) {
      await pool.query(`INSERT INTO recordatorio_config (id, hora, activo) VALUES (1, '21:30', true);`);
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS telegram_users (
        chat_id BIGINT PRIMARY KEY,
        first_name TEXT,
        username TEXT,
        last_active TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS auth_config (
        id INT PRIMARY KEY DEFAULT 1,
        pin_hash TEXT
      );
    `);


    await pool.query('CREATE TABLE IF NOT EXISTS categorias_config (id INT DEFAULT 1, config JSONB NOT NULL);');
    const defaultCats = DEFAULT_CATEGORIES;
    const catCountPre = await pool.query('SELECT COUNT(*)::int AS total FROM categorias_config;');
    if ((catCountPre.rows[0]?.total || 0) === 0) {
      await pool.query('INSERT INTO categorias_config (id, config) VALUES (1, $1);', [JSON.stringify(defaultCats)]);
    }

    // --- TABLAS MULTI-USUARIO ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(60) UNIQUE NOT NULL,
        display_name VARCHAR(100) NOT NULL,
        pin_hash TEXT NOT NULL,
        role VARCHAR(20) NOT NULL DEFAULT 'user',
        theme VARCHAR(30) NOT NULL DEFAULT 'zinc-dark',
        telegram_chat_id BIGINT UNIQUE,
        webhook_token VARCHAR(128) UNIQUE NOT NULL,
        google_sheet_id TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS telegram_link_codes (
        code VARCHAR(16) PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Bootstrap automático del usuario administrador #1 conservando PIN, Telegram y Webhook actuales
    let adminUserId = 1;
    const usersCountRes = await pool.query('SELECT id FROM users ORDER BY id ASC LIMIT 1;');
    if (usersCountRes.rows.length === 0) {
      let existingPinHash = null;
      try {
        const authRes = await pool.query('SELECT pin_hash FROM auth_config WHERE id = 1;');
        existingPinHash = authRes.rows[0]?.pin_hash || null;
      } catch (e) {}
      if (!existingPinHash) {
        const salt = await bcrypt.genSalt(10);
        existingPinHash = await bcrypt.hash('1234', salt);
      }

      let existingChatId = USUARIOS_AUTORIZADOS[0] || null;
      if (!existingChatId) {
        try {
          const tgRes = await pool.query('SELECT chat_id FROM telegram_users WHERE chat_id IS NOT NULL AND chat_id != 0 ORDER BY last_active DESC LIMIT 1;');
          if (tgRes.rows.length > 0) existingChatId = tgRes.rows[0].chat_id;
        } catch (e) {}
      }

      const initialWebhookToken = (process.env.UALA_WEBHOOK_SECRET && process.env.UALA_WEBHOOK_SECRET.trim())
        ? process.env.UALA_WEBHOOK_SECRET.trim()
        : generateWebhookToken();

      const adminInsert = await pool.query(
        `INSERT INTO users (username, display_name, pin_hash, role, theme, telegram_chat_id, webhook_token, google_sheet_id)
         VALUES ('mauro', 'Mauro', $1, 'admin', 'zinc-dark', $2, $3, $4)
         RETURNING id;`,
        [existingPinHash, existingChatId, initialWebhookToken, process.env.GOOGLE_SHEETS_SPREADSHEET_ID || null]
      );
      adminUserId = adminInsert.rows[0].id;
      console.log(`👤 Usuario administrador inicial creado (id=${adminUserId}, username=mauro).`);
    } else {
      adminUserId = usersCountRes.rows[0].id;
    }

    // Limpiamos las tablas fallidas anteriores e impulsamos migraciones de esquema
    try {
      await pool.query(`ALTER TABLE gastos DROP COLUMN IF EXISTS resumen_id;`);
      await pool.query(`DROP TABLE IF EXISTS resumenes_tarjeta CASCADE;`);
      await pool.query(`ALTER TABLE gastos ADD COLUMN IF NOT EXISTS metodo_pago VARCHAR(50) DEFAULT 'Debito_Efectivo';`);
      await pool.query(`ALTER TABLE gastos ADD COLUMN IF NOT EXISTS moneda VARCHAR(10) DEFAULT 'ARS';`);
      await pool.query(`ALTER TABLE gastos ADD COLUMN IF NOT EXISTS monto_usd DECIMAL(10,2);`);
      await pool.query(`ALTER TABLE compras_tarjeta ADD COLUMN IF NOT EXISTS moneda VARCHAR(10) DEFAULT 'ARS';`);
      await pool.query(`ALTER TABLE compras_tarjeta ADD COLUMN IF NOT EXISTS monto_usd DECIMAL(10,2);`);
      await pool.query(`ALTER TABLE cuotas_tarjeta ADD COLUMN IF NOT EXISTS gasto_id INTEGER REFERENCES gastos(id) ON DELETE SET NULL;`);
      await pool.query(`ALTER TABLE cuotas_tarjeta ADD COLUMN IF NOT EXISTS fecha_vencimiento TIMESTAMP;`);
      await pool.query(`ALTER TABLE cuotas_tarjeta ADD COLUMN IF NOT EXISTS moneda VARCHAR(10) DEFAULT 'ARS';`);
      await pool.query(`ALTER TABLE cuotas_tarjeta ADD COLUMN IF NOT EXISTS monto_usd DECIMAL(10,2);`);
      await pool.query(`ALTER TABLE suscripciones ADD COLUMN IF NOT EXISTS moneda VARCHAR(10) DEFAULT 'ARS';`);
      await pool.query(`ALTER TABLE suscripciones ADD COLUMN IF NOT EXISTS monto_usd DECIMAL(10,2);`);
      await pool.query(`ALTER TABLE compras_tarjeta ADD COLUMN IF NOT EXISTS tarjeta_id INTEGER REFERENCES tarjetas(id) ON DELETE SET NULL;`);
      await pool.query(`ALTER TABLE suscripciones ADD COLUMN IF NOT EXISTS tarjeta_id INTEGER REFERENCES tarjetas(id) ON DELETE SET NULL;`);
      await pool.query(`ALTER TABLE gastos ADD COLUMN IF NOT EXISTS tarjeta_id INTEGER REFERENCES tarjetas(id) ON DELETE SET NULL;`);
      await pool.query(`ALTER TABLE gastos ADD COLUMN IF NOT EXISTS moneda_origen VARCHAR(10) DEFAULT 'ARS';`);
      await pool.query(`ALTER TABLE gastos ADD COLUMN IF NOT EXISTS monto_origen NUMERIC(12,2);`);
      await pool.query(`ALTER TABLE gastos ADD COLUMN IF NOT EXISTS cotizacion_aplicada NUMERIC(12,4);`);
      await pool.query(`ALTER TABLE gastos ADD COLUMN IF NOT EXISTS billetera_viaje VARCHAR(60);`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS travel_config JSONB;`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar VARCHAR(60);`);
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_phone VARCHAR(30);`);
      await pool.query(`
        UPDATE compras_tarjeta
        SET tarjeta_id = (SELECT id FROM tarjetas ORDER BY es_default DESC, id ASC LIMIT 1)
        WHERE tarjeta_id IS NULL;
      `);
      await pool.query(`
        UPDATE suscripciones
        SET tarjeta_id = (SELECT id FROM tarjetas ORDER BY es_default DESC, id ASC LIMIT 1)
        WHERE tarjeta_id IS NULL;
      `);
    } catch(e) {}

    await pool.query(`
      CREATE TABLE IF NOT EXISTS webhook_events (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        event_hash VARCHAR(128) NOT NULL,
        source VARCHAR(50) NOT NULL,
        raw_text TEXT,
        gasto_id INTEGER REFERENCES gastos(id) ON DELETE SET NULL,
        telegram_message_id BIGINT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await pool.query(`ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS telegram_message_id BIGINT;`);
    await pool.query(`ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS whatsapp_message_id VARCHAR(128);`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_pending_edits (
        phone VARCHAR(30) PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        gasto_id INTEGER NOT NULL REFERENCES gastos(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS telegram_pending_edits (
        chat_id BIGINT PRIMARY KEY,
        gasto_id INTEGER REFERENCES gastos(id) ON DELETE CASCADE,
        source_message_id BIGINT,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS presupuestos (
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        categoria VARCHAR(100) NOT NULL,
        monto_limite DECIMAL(12, 2) NOT NULL,
        alerta_80_mes VARCHAR(7),
        alerta_100_mes VARCHAR(7),
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS reglas_categorizacion (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        patron VARCHAR(150) NOT NULL,
        descripcion_override TEXT,
        categoria VARCHAR(100) NOT NULL,
        subcategoria VARCHAR(100) DEFAULT 'Otros',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS reglas_sugerencias (
        gasto_id INTEGER PRIMARY KEY REFERENCES gastos(id) ON DELETE CASCADE,
        patron VARCHAR(150) NOT NULL,
        descripcion TEXT,
        categoria VARCHAR(100) NOT NULL,
        subcategoria VARCHAR(100) DEFAULT 'Otros',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Migración idempotente de user_id e índices en todas las tablas existentes
    for (const tbl of ['gastos', 'tarjetas', 'compras_tarjeta', 'suscripciones', 'reglas_categorizacion', 'webhook_events']) {
      await pool.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;`);
      await pool.query(`UPDATE ${tbl} SET user_id = $1 WHERE user_id IS NULL;`, [adminUserId]);
    }
    await pool.query('CREATE INDEX IF NOT EXISTS idx_gastos_user_fecha ON gastos(user_id, fecha DESC);');

    // Ajustar constraints únicos por usuario en reglas_categorizacion y webhook_events
    await pool.query('ALTER TABLE reglas_categorizacion DROP CONSTRAINT IF EXISTS reglas_categorizacion_patron_key;');
    await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_reglas_user_patron ON reglas_categorizacion(user_id, patron);');
    await pool.query('ALTER TABLE webhook_events DROP CONSTRAINT IF EXISTS webhook_events_event_hash_key;');
    await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_webhook_events_user_hash ON webhook_events(user_id, event_hash);');

    // Migrar singletons categorias_config, recordatorio_config y presupuestos a clave por usuario
    await pool.query('ALTER TABLE categorias_config ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;');
    await pool.query('UPDATE categorias_config SET user_id = $1 WHERE user_id IS NULL;', [adminUserId]);
    await pool.query('ALTER TABLE categorias_config DROP CONSTRAINT IF EXISTS categorias_config_pkey;');
    await pool.query('ALTER TABLE categorias_config ALTER COLUMN id DROP NOT NULL;').catch(() => {});
    await pool.query('ALTER TABLE categorias_config ALTER COLUMN id DROP DEFAULT;').catch(() => {});
    await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_categorias_config_user_id ON categorias_config(user_id);');

    await pool.query('ALTER TABLE recordatorio_config ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;');
    await pool.query('UPDATE recordatorio_config SET user_id = $1 WHERE user_id IS NULL;', [adminUserId]);
    await pool.query('ALTER TABLE recordatorio_config DROP CONSTRAINT IF EXISTS recordatorio_config_pkey;');
    await pool.query('ALTER TABLE recordatorio_config ALTER COLUMN id DROP NOT NULL;').catch(() => {});
    await pool.query('ALTER TABLE recordatorio_config ALTER COLUMN id DROP DEFAULT;').catch(() => {});
    await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_recordatorio_config_user_id ON recordatorio_config(user_id);');

    await pool.query('ALTER TABLE presupuestos ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;');
    await pool.query('UPDATE presupuestos SET user_id = $1 WHERE user_id IS NULL;', [adminUserId]);
    await pool.query('ALTER TABLE presupuestos DROP CONSTRAINT IF EXISTS presupuestos_pkey;');
    await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_presupuestos_user_cat ON presupuestos(user_id, categoria);');

    // Mercado Pago OAuth integrations e idempotencia/origen en gastos
    await pool.query(`
      CREATE TABLE IF NOT EXISTS mp_integrations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        mp_user_id BIGINT NOT NULL,
        mp_nickname TEXT,
        mp_email TEXT,
        access_token TEXT NOT NULL,
        refresh_token TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        last_sync_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS mp_oauth_states (
        state VARCHAR(64) PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code_verifier TEXT,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await pool.query('ALTER TABLE gastos ADD COLUMN IF NOT EXISTS external_id TEXT;');
    await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_gastos_external_id ON gastos(external_id);');
    await pool.query("ALTER TABLE gastos ADD COLUMN IF NOT EXISTS origen VARCHAR(30) DEFAULT 'manual';");
    await pool.query('ALTER TABLE gastos ADD COLUMN IF NOT EXISTS pendiente_revision BOOLEAN NOT NULL DEFAULT false;');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_gastos_user_pendiente ON gastos(user_id, fecha DESC) WHERE pendiente_revision = true;');

    // Web Push (iOS PWA / Desktop) — claves VAPID auto-generadas y suscripciones por usuario
    await pool.query(`
      CREATE TABLE IF NOT EXISTS push_vapid_config (
        id INT PRIMARY KEY DEFAULT 1,
        public_key TEXT NOT NULL,
        private_key TEXT NOT NULL,
        subject TEXT NOT NULL DEFAULT 'mailto:alertas@mibilletera.app',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        user_agent TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await pool.query('CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS arq_conversions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ars_amount NUMERIC(14, 2) NOT NULL,
        usd_amount NUMERIC(14, 2) NOT NULL,
        event_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await pool.query('CREATE INDEX IF NOT EXISTS idx_arq_conv_user_time ON arq_conversions(user_id, event_at DESC);');

    dbReady = true;
    await refreshRemindersCache().catch(() => {});
    if (typeof repairBrokenArqGastos === 'function') {
      repairBrokenArqGastos(pool).catch(err => console.warn('[ARQ Repair] Background error:', err.message));
    }
    console.log('✅ Base de datos inicializada: esquema multi-usuario listo.');
  } catch (error) {
    dbReady = false;
    console.error('❌ Error al inicializar la base de datos:', error);
    throw error;
  }
};

let dbReady = false;
let initDbPromise = null;

const ensureDBReady = async () => {
  if (dbReady) return true;
  if (!initDbPromise) {
    initDbPromise = initDB().finally(() => {
      initDbPromise = null;
    });
  }
  await initDbPromise;
  return dbReady;
};

ensureDBReady().catch(() => {});

// --- 🌐 API EXPRESS (BACKEND PARA TU WEB) ---
const app = express();
app.set('trust proxy', 1);
app.use(cors()); // Fundamental para el dashboard Angular
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ limit: '25mb', extended: true }));
app.use(express.text({ type: 'text/plain', limit: '2mb' }));
// Rutas principales
const gastosRouter = require('./routes/gastos');
const cuotasRouter = require('./routes/cuotas');
const tarjetaConfigRouter = require('./routes/tarjeta_config');
const suscripcionesRouter = require('./routes/suscripciones');
const aiRouter = require('./routes/ai');
const categoriasRouter = require('./routes/categorias');
const tarjetasRouter = require('./routes/tarjetas');
const { router: recordatorioRouter, setSendTestNotification, setTriggerReminder, setOnReminderConfigChanged } = require('./routes/recordatorio');
const { router: authRouter, JWT_SECRET, setOnUsersChanged } = require('./routes/auth');
const { router: webhooksRouter, setUalaDependencies, classifyExpenseCategory, repairBrokenArqGastos } = require('./routes/webhooks');
const { router: presupuestosRouter, checkAndNotifyBudgets } = require('./routes/presupuestos');
const pushRouter = require('./routes/push');
const cotizacionesRouter = require('./routes/cotizaciones');
const { getCachedTravelRatesPayload, resolveTravelRate } = cotizacionesRouter;
const {
  router: mercadopagoRouter,
  setMpDependencies,
  getMpConfig,
  syncAllMercadoPagoIntegrations
} = require('./routes/mercadopago');
const jwt = require('jsonwebtoken');

let remindersCache = [];
const refreshRemindersCache = async () => {
  try {
    const res = await pool.query(`
      SELECT u.id AS user_id,
             u.telegram_chat_id AS chat_id,
             u.google_sheet_id,
             COALESCE(r.hora, '21:30') AS hora,
             COALESCE(r.activo, true) AS activo
      FROM users u
      LEFT JOIN recordatorio_config r ON r.user_id = u.id
      WHERE u.telegram_chat_id IS NOT NULL AND u.telegram_chat_id != 0;
    `);
    remindersCache = res.rows;
  } catch (err) {
    console.warn('Error refrescando caché de recordatorios:', err.message);
  }
};
setOnUsersChanged(refreshRemindersCache);
setOnReminderConfigChanged(refreshRemindersCache);

app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'API Mi Billetera Virtual activa 🚀' });
});

app.get('/health', async (req, res) => {
  const checkDb = req.query.db === '1' || req.query.db === 'true';
  if (!checkDb) {
    return res.status(200).json({
      status: 'ok',
      db: dbReady ? 'ready' : 'idle',
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString()
    });
  }

  try {
    await pool.query('SELECT 1');
    if (!dbReady) {
      await ensureDBReady();
    }
    return res.status(200).json({
      status: 'ok',
      db: 'connected',
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return res.status(503).json({
      status: 'degraded',
      db: 'disconnected',
      error: err.message,
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString()
    });
  }
});

const safeSecretMatch = (provided, expected) => {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const bufA = Buffer.from(provided, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const PUBLIC_AUTH_PATHS = new Set(['/auth/status', '/auth/login', '/auth/setup']);

// Rutas públicas de cotizaciones (sin acceso a BDD ni datos sensibles)
app.use('/api/cotizaciones', cotizacionesRouter);

// Middleware de autenticación global para /api/*
app.use('/api', (req, res, next) => {
  // Excluir rutas públicas: auth inicial, webhook de Telegram, webhooks externos y callback OAuth MP (validado con JWT state)
  if (
    PUBLIC_AUTH_PATHS.has(req.path) ||
    req.path === '/telegram-webhook' ||
    req.path === '/mercadopago/callback' ||
    req.path.startsWith('/webhooks/')
  ) {
    return next();
  }

  // Permitir ejecución de recordatorio o sync masivo MP mediante CRON_SECRET opcional
  if ((req.path === '/recordatorio/ejecutar' || req.path === '/mercadopago/sync-all') && process.env.CRON_SECRET) {
    const cronSecret = req.headers['x-cron-secret'] || (req.query && req.query.secret);
    if (typeof cronSecret === 'string' && safeSecretMatch(cronSecret.trim(), process.env.CRON_SECRET.trim())) {
      return next();
    }
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Acceso no autorizado. Token faltante.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded || !decoded.userId) {
      return res.status(401).json({ error: 'Sesión desactualizada. Iniciá sesión nuevamente.' });
    }
    req.user = decoded;
    req.userId = decoded.userId;
    req.userRole = decoded.role || 'user';
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token inválido o expirado.' });
  }
});

app.use('/api/auth', authRouter);
app.use('/api/gastos', gastosRouter);
app.use('/api/cuotas', cuotasRouter);
app.use('/api/tarjeta_config', tarjetaConfigRouter);
app.use('/api/tarjetas', tarjetasRouter);
app.use('/api/suscripciones', suscripcionesRouter);
app.use('/api/ai', aiRouter);
app.use('/api/categorias', categoriasRouter);
app.use('/api/recordatorio', recordatorioRouter);
app.use('/api/webhooks', webhooksRouter);
app.use('/api/presupuestos', presupuestosRouter);
app.use('/api/mercadopago', mercadopagoRouter);
app.use('/api/push', pushRouter);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✅ API escuchando en el puerto ${PORT} (Conectado con Dashboard Web)`);
});

// Inicializar WhatsApp Bot únicamente si se habilita explícitamente
if (process.env.ENABLE_WHATSAPP === 'true') {
  try {
    const { initWhatsAppBot } = require('./whatsapp.service');
    initWhatsAppBot();
  } catch (e) {
    console.error('❌ Error al inicializar el bot de WhatsApp:', e);
  }
}

// --- 🧠 INICIALIZAMOS LA IA DE GEMINI ---
const cleanGeminiKey = (geminiApiKey || '').replace(/['" ]/g, '');
const genAI = new GoogleGenerativeAI(cleanGeminiKey);
// Helper para asignar emojis temáticos a las categorías en Telegram
const getCategoryEmoji = (categoriaId) => {
  const text = (categoriaId || '').toLowerCase();
  if (text.includes('super') || text.includes('alimen') || text.includes('comida') || text.includes('panad')) return '🛒';
  if (text.includes('kios') || text.includes('despen') || text.includes('antoj') || text.includes('snack')) return '🍫';
  if (text.includes('vivien') || text.includes('servici') || text.includes('hogar') || text.includes('casa') || text.includes('luz')) return '🏠';
  if (text.includes('transp') || text.includes('auto') || text.includes('nafta') || text.includes('uber') || text.includes('moto')) return '🚗';
  if (text.includes('ocio') || text.includes('salida') || text.includes('amigo') || text.includes('boliche') || text.includes('juntad')) return '🍕';
  if (text.includes('desarr') || text.includes('trabaj') || text.includes('estudio') || text.includes('oficina') || text.includes('gimnasio') || text.includes('ropa')) return '💼';
  if (text.includes('ahorr') || text.includes('inver') || text.includes('dolar') || text.includes('cripto')) return '📈';
  if (text.includes('mascot') || text.includes('perro') || text.includes('gato') || text.includes('veterin')) return '🐾';
  if (text.includes('salud') || text.includes('farma') || text.includes('medic') || text.includes('doctor')) return '💊';
  if (text.includes('educa') || text.includes('curso') || text.includes('libro')) return '📚';
  if (text.includes('viaj') || text.includes('vuelo') || text.includes('turism') || text.includes('hotel')) return '✈️';
  if (text.includes('impuest') || text.includes('banc') || text.includes('tasa') || text.includes('afip')) return '🏛️';
  return '🏷️';
};

// Función para obtener el modelo de Gemini con las categorías actualizadas del usuario
const getGeminiModel = async (modelName = 'gemini-flash-lite-latest', userId = 1) => {
  let configCats = [];
  try {
    const res = await pool.query('SELECT config FROM categorias_config WHERE user_id = $1 LIMIT 1;', [userId]);
    if (res.rows.length > 0) {
      configCats = res.rows[0].config;
    } else {
      configCats = DEFAULT_CATEGORIES;
    }
  } catch (e) {
    console.error('Error fetching categories for Gemini:', e);
    configCats = DEFAULT_CATEGORIES;
  }

  const categoriesContext = configCats.map(c => {
    const subs = (c.subcategorias || []).map(s => s.id).join(', ');
    return `- ${c.id}: [${subs || 'Otros'}]`;
  }).join('\n');

  const hoyISO = new Date().toISOString().split('T')[0];

  const systemInstruction = `Sos un asistente financiero personal experto en Argentina. Tu único trabajo es extraer y estructurar gastos a partir de mensajes de texto o transcripciones de audio en español rioplatense.

FECHA ACTUAL DE REFERENCIA: ${hoyISO}

CATEGORÍAS Y SUBCATEGORÍAS DISPONIBLES (Elegí estrictamente de esta lista):
${categoriesContext}

REGLAS DE EXTRACCIÓN Y FORMATO:
1. 'gastos': DEVOLVÉ SIEMPRE UN ARRAY con los gastos detectados en el mensaje (puede ser 1 solo o una lista si el usuario anotó varios gastos juntos).
2. 'monto': número float positivo limpio, sin símbolos ($ / ARS) ni puntos de miles. Interpreta TODAS las formas y modismos argentinos:
   - Notación "k": "50k", "50 k", "50 K" -> 50000 | "1.5k", "1,5k" -> 1500 | "250k" -> 250000
   - Puntos de miles: "50.000", "50,000" -> 50000 (el punto es separador de miles en Argentina)
   - "mil": "50mil", "50 mil", "cincuenta mil" -> 50000 | "medio millón" -> 500000
   - Jerga "lucas" (1 luca = $1000): "50 lucas" -> 50000 | "1 luca" -> 1000 | "media luca" -> 500 | "2 lucas y media" -> 2500 | "10 lucas" -> 10000
   - Jerga "palos" (1 palo = $1.000.000): "1 palo" -> 1000000 | "2 palos" -> 2000000 | "un palo y medio" -> 1500000
   - Números en palabras: "cincuenta mil pesos" -> 50000 | "tres mil doscientos" -> 3200 | "veinte mil" -> 20000
   - Símbolos: "$50000", "$ 50.000", "50000$", "ARS 50000"
   - Posición libre: El monto puede estar al principio ("50k nafta"), al medio ("ayer gasté 50k en nafta") o al final ("nafta 50k", "arreglo caño de agua 50mil").
3. 'descripcion': texto conciso, limpio y con ortografía corregida (2 a 5 palabras).
   - Corregí errores tipográficos (ej: "Areglo" -> "Arreglo", "panaderia" -> "Panadería").
   - Capitalizá la primera letra.
   - Eliminá viñetas iniciales (- , • , *), artículos redundantes y verbos de relleno ("gasté", "pagué", "compré").
   - Conservá detalles útiles entre paréntesis si aportan contexto.
4. 'categoria' y 'subcategoria':
   - Elegí la categoría y subcategoría de la lista que mejor correspondan al gasto.
   - Plomería/arreglos/hogar/gas/luz/electricista -> Vivienda_y_Servicios -> Arreglos_Casa
   - Supermercado/alimentos grandes -> Supermercado_y_Alimentacion -> Compra_Fuerte_Mes
   - Carnicería/Verdulería/Panadería -> Supermercado_y_Alimentacion -> respectiva subcategoría
   - Kiosco/snacks/golosinas/antojos -> Kiosco_y_Despensa -> Antojos_y_Snacks
   - Salidas/bares/cenas/pareja/amigos/delivery -> Ocio_y_Relaciones
   - Nafta/combustible/peaje/uber -> Transporte
   - Si no hay match claro para la subcategoría, usá "Otros".
5. 'metodo_pago':
   - "Tarjeta_Credito": si menciona "tarjeta", "crédito", "tc", "visa", "master", o cuotas ("en 3 cuotas", "6 pagos").
   - "Debito_Efectivo": débito, transferencia, mercado pago, efectivo o si no especifica.
6. 'cuotas': número entero de cuotas (ej: 3, 6, 12). Si es en 1 pago o no especifica, poné 1.
7. 'monto_tipo': "por_cuota" (ej: "3 cuotas de 20k") o "total" (ej: "60k en 3 cuotas", o si cuotas es 1).
8. 'fecha': fecha del gasto en formato YYYY-MM-DD.
   - Si menciona "ayer", calculá la fecha del día anterior a la fecha de referencia.
   - Si menciona "anteayer", 2 días antes.
   - Si no menciona ninguna fecha, devolvé null (se asume hoy).
9. Si el mensaje NO contiene un gasto (saludos, preguntas, comandos), devolvé: {"error": "no_es_gasto"}

OUTPUT ESPERADO: JSON puro sin markdown, sin \`\`\`, con formato:
{
  "gastos": [
    {
      "monto": 50000,
      "descripcion": "Arreglo caño de agua",
      "categoria": "Vivienda_y_Servicios",
      "subcategoria": "Arreglos_Casa",
      "metodo_pago": "Debito_Efectivo",
      "cuotas": 1,
      "monto_tipo": "total",
      "fecha": null
    }
  ]
}`;

  return genAI.getGenerativeModel({
    model: modelName,
    systemInstruction,
    generationConfig: {
      responseMimeType: 'application/json'
    }
  });
};

// Modelo Gemini dedicado para correos ARQ (evita el esquema Telegram { gastos: [] } sin moneda_origen)
const getArqGeminiModel = async (modelName = 'gemini-2.5-flash', userId = 1) => {
  let configCats = [];
  try {
    const res = await pool.query('SELECT config FROM categorias_config WHERE user_id = $1 LIMIT 1;', [userId]);
    if (res.rows.length > 0) {
      configCats = res.rows[0].config;
    } else {
      configCats = DEFAULT_CATEGORIES;
    }
  } catch (e) {
    configCats = DEFAULT_CATEGORIES;
  }

  const categoriesContext = configCats.map(c => {
    const subs = (c.subcategorias || []).map(s => s.id).join(', ');
    return `- ${c.id}: [${subs || 'Otros'}]`;
  }).join('\n');

  const systemInstruction = `Sos un extractor financiero experto en correos automáticos de ARQ (antes DolarApp, Argentina).
Tu trabajo es analizar UN correo en español o inglés y devolver un único objeto JSON plano (NUNCA un array "gastos").
Elegí "categoria" y "subcategoria" estrictamente de esta lista:
${categoriesContext}
Devolvé únicamente JSON válido sin markdown.`;

  return genAI.getGenerativeModel({
    model: modelName,
    systemInstruction,
    generationConfig: {
      responseMimeType: 'application/json'
    }
  });
};

const MODEL_CANDIDATES = [
  'gemini-2.5-flash',
  'gemini-flash-latest'
];
const AUDIO_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

const parseGeminiJson = (rawText) => {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Respuesta vacía de Gemini');
  }
  const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    const startObj = cleaned.indexOf('{');
    const endObj = cleaned.lastIndexOf('}');
    const startArr = cleaned.indexOf('[');
    const endArr = cleaned.lastIndexOf(']');
    if (startArr !== -1 && endArr > startArr && (startObj === -1 || startArr < startObj)) {
      return JSON.parse(cleaned.slice(startArr, endArr + 1));
    }
    if (startObj !== -1 && endObj > startObj) {
      return JSON.parse(cleaned.slice(startObj, endObj + 1));
    }
    throw err;
  }
};

// Parser local de respaldo de máxima velocidad y resiliencia ante límites de cuota
const fallbackLocalParse = (rawText) => {
  if (!rawText || typeof rawText !== 'string') return null;

  const parseSingle = (lineText) => {
    let clean = lineText.replace(/^[-•*–—]+\s*/, '').trim();

    // Detección de fecha relativa
    let fecha = null;
    const hoy = new Date();
    if (/\bayer\b/i.test(clean)) {
      const ayer = new Date(hoy);
      ayer.setDate(ayer.getDate() - 1);
      fecha = ayer.toISOString().split('T')[0];
      clean = clean.replace(/\bayer\b/gi, '').trim();
    } else if (/\banteayer\b/i.test(clean)) {
      const ante = new Date(hoy);
      ante.setDate(ante.getDate() - 2);
      fecha = ante.toISOString().split('T')[0];
      clean = clean.replace(/\banteayer\b/gi, '').trim();
    }

    // Detección de cuotas y tarjeta
    let cuotas = 1;
    let metodo_pago = 'Debito_Efectivo';
    const cuotasMatch = clean.match(/(\d+)\s*(?:cuotas|pagos)/i);
    if (cuotasMatch) {
      cuotas = parseInt(cuotasMatch[1], 10);
      metodo_pago = 'Tarjeta_Credito';
      clean = clean.replace(/en\s*\d+\s*(?:cuotas|pagos)/gi, '').replace(/\d+\s*(?:cuotas|pagos)/gi, '').trim();
    }
    if (/\b(tc|tarjeta|visa|master|mastercard|credito|crédito)\b/i.test(clean)) {
      metodo_pago = 'Tarjeta_Credito';
      clean = clean.replace(/\b(con|en)?\s*(tc|tarjeta|visa|master|mastercard|credito|crédito)\b/gi, '').trim();
    }

    let monto = null;

    const bigNumMatch = clean.match(/\b(\d{1,3}(?:\.\d{3})+|\d{4,8})\b/);
    const kMatch = clean.match(/\b(\d+(?:[.,]\d+)?)\s*k\b/i);

    if (/media\s+luca/i.test(clean)) {
      monto = 500;
      clean = clean.replace(/media\s+luca/gi, '').trim();
    } else if (/(?:1|un)\s+palo\s+y\s+medio/i.test(clean)) {
      monto = 1500000;
      clean = clean.replace(/(?:1|un)\s+palo\s+y\s+medio/gi, '').trim();
    } else if (/(\d+(?:[.,]\d+)?)\s*palos?/i.test(clean)) {
      const m = clean.match(/(\d+(?:[.,]\d+)?)\s*palos?/i);
      monto = parseFloat(m[1].replace(',', '.')) * 1000000;
      clean = clean.replace(m[0], '').trim();
    } else if (/(\d+)\s*lucas?\s+y\s+media/i.test(clean)) {
      const m = clean.match(/(\d+)\s*lucas?\s+y\s+media/i);
      monto = parseInt(m[1], 10) * 1000 + 500;
      clean = clean.replace(m[0], '').trim();
    } else if (/(\d+(?:[.,]\d+)?)\s*lucas?/i.test(clean)) {
      const m = clean.match(/(\d+(?:[.,]\d+)?)\s*lucas?/i);
      monto = parseFloat(m[1].replace(',', '.')) * 1000;
      clean = clean.replace(m[0], '').trim();
    } else if (bigNumMatch && (!kMatch || parseFloat(bigNumMatch[1].replace(/\./g, '')) >= 1000)) {
      monto = parseFloat(bigNumMatch[1].replace(/\./g, ''));
      clean = clean.replace(bigNumMatch[0], '').trim();
    } else if (kMatch) {
      monto = parseFloat(kMatch[1].replace(',', '.')) * 1000;
      clean = clean.replace(kMatch[0], '').trim();
    } else if (/(\d+(?:[.,]\d+)?)\s*mil\b/i.test(clean)) {
      const m = clean.match(/(\d+(?:[.,]\d+)?)\s*mil\b/i);
      monto = parseFloat(m[1].replace(',', '.')) * 1000;
      clean = clean.replace(m[0], '').trim();
    } else if (/\$?\s*(\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?/i.test(clean)) {
      const m = clean.match(/\$?\s*(\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?/i);
      monto = parseFloat(m[1].replace(/\./g, ''));
      clean = clean.replace(m[0], '').trim();
    } else if (/\$?\s*(\d+(?:[.,]\d{1,2})?)/i.test(clean)) {
      const m = clean.match(/\$?\s*(\d+(?:[.,]\d{1,2})?)/i);
      monto = parseFloat(m[1].replace(',', '.'));
      clean = clean.replace(m[0], '').trim();
    }

    if (!monto || isNaN(monto) || monto <= 0) return null;

    let desc = clean
      .replace(/\b(gasté|gaste|pagué|pague|compré|compre|en|por)\b/gi, ' ')
      .replace(/[$,;:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    desc = desc.replace(/^areglo\b/i, 'Arreglo');
    if (!desc) desc = 'Gasto';
    desc = desc.charAt(0).toUpperCase() + desc.slice(1);

    const lower = (desc + ' ' + lineText).toLowerCase();
    let categoria = 'Otros';
    let subcategoria = 'Otros';

    if (/\b(caño|agua|plomero|gas|luz|electric|pintura|casa|hogar|arreglo|reparaci|albañil|ferreter)/.test(lower)) {
      categoria = 'Vivienda_y_Servicios';
      if (/\b(caño|plomero|arreglo|reparaci|albañil|ferreter|pintor)\b/.test(lower)) {
        subcategoria = 'Arreglos_Casa';
      } else if (/\b(luz|edenor|edesur|gas|metrogas|aysa)\b/.test(lower)) {
        subcategoria = 'Luz_Agua_Gas';
      } else if (/\b(internet|fibertel|telecentro|claro|flow|netflix|spotify)\b/.test(lower)) {
        subcategoria = 'Internet_y_Suscripciones';
      } else {
        subcategoria = 'Arreglos_Casa';
      }
    } else if (/\b(super|coto|dia|carrefour|chango|disco|vea|jumbo|almacen)\b/.test(lower)) {
      categoria = 'Supermercado_y_Alimentacion';
      subcategoria = 'Compra_Fuerte_Mes';
    } else if (/\b(carne|asado|pollo|carniceria|verduleria|fruta|verdura)\b/.test(lower)) {
      categoria = 'Supermercado_y_Alimentacion';
      subcategoria = 'Carniceria_Verduleria';
    } else if (/\b(pan|facturas|panaderia|medialunas)\b/.test(lower)) {
      categoria = 'Supermercado_y_Alimentacion';
      subcategoria = 'Panaderia';
    } else if (/\b(kiosco|golosina|alfajor|chocolate|snack|galletita|coca|papas)\b/.test(lower)) {
      categoria = 'Kiosco_y_Despensa';
      subcategoria = 'Antojos_y_Snacks';
    } else if (/\b(nafta|combustible|ypf|shell|axion|gnc|peaje|uber|cabify|taxi|remis|sube|colectivo)\b/.test(lower)) {
      categoria = 'Transporte';
      subcategoria = /\b(nafta|combustible|ypf|shell|axion|gnc)\b/.test(lower) ? 'Nafta' : (/\b(peaje|repuesto|taller)\b/.test(lower) ? 'Repuestos_y_Peajes' : 'Uber_y_Publico');
    } else if (/\b(cerveza|bar|birra|salida|cena|boliche|juntada|amigos|pareja|regalo|delivery|pizza|empanada|hamburguesa|sushi|pedidosya|rappi)\b/.test(lower)) {
      categoria = 'Ocio_y_Relaciones';
      subcategoria = /\b(delivery|pedidosya|rappi|pizza|empanada|hamburguesa|sushi)\b/.test(lower) ? 'Delivery_y_Comida_Hecha' : 'Salidas_Varias';
    } else if (/\b(farmacia|remedio|medicamento|medico|doctor|salud)\b/.test(lower)) {
      categoria = 'Desarrollo_y_Trabajo';
      subcategoria = 'Salud_y_Farmacia';
    } else if (/\b(gym|gimnasio|crossfit)\b/.test(lower)) {
      categoria = 'Desarrollo_y_Trabajo';
      subcategoria = 'Gimnasio';
    } else if (/\b(ropa|zapatilla|remera|pantalon|buzo|calzado)\b/.test(lower)) {
      categoria = 'Desarrollo_y_Trabajo';
      subcategoria = 'Ropa';
    } else if (/\b(perro|gato|mascota|veterinari|alimento perro|alimento gato|piedras)\b/.test(lower)) {
      categoria = 'Mascotas';
      subcategoria = /\b(veterinari|vacuna)\b/.test(lower) ? 'Veterinario_Salud' : 'Alimento_Piedras';
    }

    return {
      monto,
      descripcion: desc,
      categoria,
      subcategoria,
      metodo_pago,
      cuotas,
      monto_tipo: 'total',
      fecha
    };
  };

  const lines = rawText.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length > 1) {
    const items = [];
    for (const l of lines) {
      const parsed = parseSingle(l);
      if (parsed) items.push(parsed);
    }
    if (items.length > 0) return { gastos: items };
  }

  const single = parseSingle(rawText);
  return single ? { gastos: [single] } : null;
};



const RENDER_URL = process.env.RENDER_EXTERNAL_URL || process.env.WEBHOOK_URL;

let bot;
if (RENDER_URL) {
  const cleanUrl = RENDER_URL.replace(/\/$/, '');
  const webhookPath = `/api/telegram-webhook`;
  const fullWebhookUrl = `${cleanUrl}${webhookPath}`;

  bot = new TelegramBot(token);
  bot.setWebHook(fullWebhookUrl).then(() => {
    console.log(`🌐 Webhook de Telegram registrado exitosamente en: ${fullWebhookUrl}`);
  }).catch(err => {
    console.error('❌ Error registrando Webhook en Telegram:', err.message);
  });

  app.post(webhookPath, (req, res) => {
    bot.processUpdate(req.body);
    res.sendStatus(200);
  });
} else {
  bot = new TelegramBot(token, { polling: true });
  console.log('✅ Bot de Telegram inicializado localmente en modo Polling...');

  bot.on('polling_error', (err) => {
    if (err.code === 'ETELEGRAM' && err.message.includes('409 Conflict')) {
      console.warn('⚠️ AVISO: Conflicto 409 de Telegram: Hay otra terminal o proceso ejecutando el bot con este token en simultáneo.');
    } else {
      console.error('Telegram polling error:', err.message);
    }
  });
}

// Helper para generar y enviar el archivo CSV de gastos mensuales por Telegram
const enviarCSVGastosPorTelegram = async (userId, chatId, mes, anio) => {
  const query = `
    SELECT id, fecha, descripcion, categoria, subcategoria, metodo_pago, monto, moneda
    FROM gastos
    WHERE user_id = $1
    AND extract(month from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = $2
    AND extract(year from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = $3
    ORDER BY fecha ASC;
  `;
  const result = await pool.query(query, [userId, mes, anio]);

  const fechaRef = new Date(anio, mes - 1, 1);
  const nombreMes = new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(fechaRef);
  const mesCapitalizado = nombreMes.charAt(0).toUpperCase() + nombreMes.slice(1);

  if (result.rows.length === 0) {
    return bot.sendMessage(chatId, `No tenés gastos registrados en <b>${mesCapitalizado} ${anio}</b> para exportar.`, { parse_mode: 'HTML' });
  }

  // BOM UTF-8 (\uFEFF) y separador ";" para compatibilidad directa con Excel en español
  let csv = '\uFEFFFecha;Hora;Descripción;Categoría;Subcategoría;Método de Pago;Monto;Moneda\n';
  let totalMes = 0;

  result.rows.forEach(row => {
    const f = new Date(row.fecha);
    const fechaStr = f.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
    const horaStr = f.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' });
    const desc = `"${(row.descripcion || '').replace(/"/g, '""')}"`;
    const cat = `"${(row.categoria || '').replace(/_/g, ' ')}"`;
    const sub = `"${(row.subcategoria || '').replace(/_/g, ' ')}"`;
    const metodo = `"${(row.metodo_pago || 'Debito_Efectivo').replace(/_/g, ' ')}"`;
    const montoNum = parseFloat(row.monto || 0);
    totalMes += montoNum;
    const montoStr = montoNum.toFixed(2).replace('.', ',');
    const moneda = row.moneda || 'ARS';

    csv += `${fechaStr};${horaStr};${desc};${cat};${sub};${metodo};${montoStr};${moneda}\n`;
  });

  const buffer = Buffer.from(csv, 'utf-8');
  const filename = `gastos_${mesCapitalizado.toLowerCase()}_${anio}.csv`;

  return await bot.sendDocument(
    chatId,
    buffer,
    {
      caption: `📂 <b>Gastos de ${mesCapitalizado} ${anio}</b>\n• Registros: ${result.rows.length}\n• Total: $${totalMes.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      parse_mode: 'HTML'
    },
    {
      filename,
      contentType: 'text/csv'
    }
  );
};

// Helper para descargar archivos de Telegram (voz, fotos, PDF) como base64
const downloadTelegramFileBase64 = async (fileId) => {
  const fileLink = await bot.getFileLink(fileId);
  const fetchFn = typeof fetch !== 'undefined' ? fetch : (await import('node-fetch')).default;
  const response = await fetchFn(fileLink);
  if (!response.ok) {
    throw new Error(`Error descargando archivo de Telegram: HTTP ${response.status}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer).toString('base64');
};
const downloadTelegramVoiceBase64 = downloadTelegramFileBase64;

const normalizeAudioMime = (mimeType) =>
  String(mimeType || 'audio/ogg').split(';')[0].trim().toLowerCase() || 'audio/ogg';

const transcribeAudioWithGemini = async (base64Audio, rawMimeType = 'audio/ogg') => {
  const cleanMime = normalizeAudioMime(rawMimeType);
  try {
    const model = genAI.getGenerativeModel({ model: AUDIO_TRANSCRIBE_MODEL });
    const result = await model.generateContent([
      { inlineData: { mimeType: cleanMime, data: base64Audio } }
    ]);
    const transcript = (result.response.text() || '').trim();
    console.log(`🗣️ [Transcribe ${cleanMime}] -> "${transcript}"`);
    return { transcript, error: null };
  } catch (err) {
    console.warn(`[Transcribe ${cleanMime}] ${AUDIO_TRANSCRIBE_MODEL} falló:`, err.message);
    return { transcript: null, error: err.message };
  }
};

// Categoriza y limpia la descripción cuando el usuario aclara de qué fue un gasto o transferencia
const categorizarDetalleConIA = async (textoUsuario, gastoActual, voiceBase64 = null, userId = 1, voiceMimeType = 'audio/ogg') => {
  const cleanMime = normalizeAudioMime(voiceMimeType);
  let transcript = '';
  if (voiceBase64) {
    const tr = await transcribeAudioWithGemini(voiceBase64, cleanMime);
    transcript = tr.transcript || '';
  }
  const effectiveText = [textoUsuario, transcript].filter(Boolean).join(' ').trim();

  const prompt = `El usuario está aclarando o editando un gasto ya registrado en su base de datos.
Gasto actual: "${gastoActual.descripcion}" por $${parseFloat(gastoActual.monto || 0)}.
Aclaración del usuario: ${effectiveText ? `"${effectiveText}"` : '(ver audio adjunto)'}.

TU TAREA:
Devolvé ÚNICAMENTE un JSON válido (sin markdown ni \`\`\`) con:
- "descripcion": descripción corta, clara y prolija del gasto (2 a 5 palabras, primera letra en mayúscula, conservando contexto útil si había destinatario relevante).
- "categoria": elegida estrictamente de tus categorías disponibles.
- "subcategoria": elegida estrictamente de las subcategorías de esa categoría (o "Otros").

Formato exacto:
{"descripcion":"Asado con amigos","categoria":"Ocio_y_Relaciones","subcategoria":"Juntadas_Amigos"}`;

  for (const modelName of MODEL_CANDIDATES) {
    try {
      const model = await getGeminiModel(modelName, userId);
      const input = (voiceBase64 && !effectiveText)
        ? [{ inlineData: { mimeType: cleanMime, data: voiceBase64 } }, { text: prompt }]
        : prompt;
      const result = await model.generateContent(input);
      const parsed = parseGeminiJson(result.response.text());
      if (parsed && parsed.descripcion && parsed.categoria) {
        return {
          descripcion: String(parsed.descripcion).trim(),
          categoria: String(parsed.categoria).trim(),
          subcategoria: String(parsed.subcategoria || 'Otros').trim()
        };
      }
    } catch (err) {
      console.warn(`[Edición Gasto] Modelo ${modelName} falló:`, err.message);
    }
  }

  if (effectiveText) {
    const descripcion = effectiveText.charAt(0).toUpperCase() + effectiveText.slice(1);
    const { categoria, subcategoria } = classifyExpenseCategory(effectiveText);
    return { descripcion, categoria, subcategoria };
  }

  return null;
};

const actualizarTarjetaOriginalTelegram = async (chatId, sourceMessageId, gastoActualizado) => {
  if (!sourceMessageId) return;
  const montoNum = parseFloat(gastoActualizado.monto || 0);
  const emojiCat = getCategoryEmoji(gastoActualizado.categoria);
  const catLimpia = (gastoActualizado.categoria || 'Otros').replace(/_/g, ' ');
  const subLimpia = (gastoActualizado.subcategoria || 'Otros').replace(/_/g, ' ');
  const iconoPago = gastoActualizado.metodo_pago === 'Tarjeta_Credito'
    ? '💳 Tarjeta de Crédito (1 pago)'
    : '💵 Débito / Efectivo';

  const cardText = `✅ <b>Gasto actualizado</b>\n💰 <b>Monto:</b> $${montoNum.toLocaleString('es-AR', { maximumFractionDigits: 2 })}\n📝 <b>Detalle:</b> ${gastoActualizado.descripcion}\n📂 <b>Categoría:</b> ${emojiCat} ${catLimpia} → ${subLimpia}\n💳 <b>Medio:</b> ${iconoPago}`;

  await bot.editMessageText(cardText, {
    chat_id: chatId,
    message_id: sourceMessageId,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[
        { text: '✏️ Editar / Categorizar', callback_data: `edit_gasto_${gastoActualizado.id}` },
        { text: '🗑️ Deshacer', callback_data: `undo_gasto_${gastoActualizado.id}` }
      ]]
    }
  }).catch(() => {});
};

const aplicarEdicionGastoTelegram = async (userId, chatId, gastoId, textoUsuario, voiceBase64, sourceMessageId, voiceMimeType = 'audio/ogg') => {
  const existingRes = await pool.query('SELECT * FROM gastos WHERE id = $1 AND user_id = $2;', [gastoId, userId]);
  if (existingRes.rows.length === 0) {
    await pool.query('DELETE FROM telegram_pending_edits WHERE chat_id = $1;', [chatId]);
    return bot.sendMessage(chatId, '⚠️ Ese gasto ya no existe o fue eliminado.');
  }

  const gastoActual = existingRes.rows[0];
  bot.sendChatAction(chatId, 'typing');

  const categorizado = await categorizarDetalleConIA(textoUsuario, gastoActual, voiceBase64, userId, voiceMimeType);
  if (!categorizado) {
    return bot.sendMessage(chatId, '🤔 No pude entender el detalle. Escribime en texto de qué fue el gasto (ej: <code>Asado con amigos</code>).', { parse_mode: 'HTML' });
  }

  const updateRes = await pool.query(
    `UPDATE gastos SET descripcion = $1, categoria = $2, subcategoria = $3, pendiente_revision = false WHERE id = $4 AND user_id = $5 RETURNING *;`,
    [categorizado.descripcion, categorizado.categoria, categorizado.subcategoria, gastoId, userId]
  );
  const gastoActualizado = updateRes.rows[0];

  await pool.query('DELETE FROM telegram_pending_edits WHERE chat_id = $1;', [chatId]);
  await actualizarTarjetaOriginalTelegram(chatId, sourceMessageId, gastoActualizado);

  const emojiCat = getCategoryEmoji(gastoActualizado.categoria);
  const catLimpia = gastoActualizado.categoria.replace(/_/g, ' ');
  const subLimpia = (gastoActualizado.subcategoria || 'Otros').replace(/_/g, ' ');
  const montoNum = parseFloat(gastoActualizado.monto || 0);

  const patron = extractRulePattern(gastoActual.descripcion);
  let replyMarkup;
  if (patron) {
    await saveRuleSuggestion(pool, {
      gastoId,
      patron,
      descripcion: gastoActualizado.descripcion,
      categoria: gastoActualizado.categoria,
      subcategoria: gastoActualizado.subcategoria
    }).catch(() => {});
    replyMarkup = {
      inline_keyboard: [[
        { text: '🧠 Recordar para próximas veces', callback_data: `remember_rule_${gastoId}` }
      ]]
    };
  }

  return bot.sendMessage(
    chatId,
    `✅ <b>Gasto categorizado</b>\n📝 <b>Detalle:</b> ${escapeHtml(gastoActualizado.descripcion)}\n📂 <b>Categoría:</b> ${emojiCat} ${catLimpia} → ${subLimpia}\n💰 <b>Monto:</b> $${montoNum.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`,
    {
      parse_mode: 'HTML',
      ...(replyMarkup ? { reply_markup: replyMarkup } : {})
    }
  );
};

const TRAVEL_CURRENCY_META = {
  ARS: { flag: '🇦🇷', symbol: '$', label: 'Pesos' },
  BRL: { flag: '🇧🇷', symbol: 'R$', label: 'Reales' },
  USD: { flag: '🇺🇸', symbol: 'US$', label: 'Dólares' },
  EUR: { flag: '🇪🇺', symbol: '€', label: 'Euros' }
};

const detectTravelWalletFromText = (rawText = '', defaultWallet = 'ARQ') => {
  const t = String(rawText || '').toLowerCase();
  if (/\b(mercado\s*pago|mp)\b/.test(t)) return 'Mercado Pago';
  if (/\bcocos\b/.test(t)) return 'Cocos';
  if (/\bbelo\b/.test(t)) return 'Belo';
  if (/\blemon\b/.test(t)) return 'Lemon';
  if (/\bfiwind\b/.test(t)) return 'Fiwind';
  if (/\bprex\b/.test(t)) return 'Prex';
  if (/\befectivo\b/.test(t)) return 'Efectivo';
  if (/\b(tarjeta|credito|crédito|visa|master|tc)\b/.test(t)) return 'Tarjeta';
  if (/\barq\b/.test(t)) return 'ARQ';
  return defaultWallet || 'ARQ';
};

const resolveBotTravelConversion = async (item, userTravelConfig, rawText = '', ratesPayloadCache = null) => {
  const montoNum = parseFloat(item?.monto);
  if (!userTravelConfig || !userTravelConfig.enabled || !Number.isFinite(montoNum) || montoNum <= 0) {
    return {
      monedaOrigen: 'ARS',
      montoOrigen: null,
      cotizacionAplicada: null,
      billeteraViaje: null,
      montoArs: montoNum,
      isForeign: false,
      isCardWallet: false,
      ratesPayload: ratesPayloadCache
    };
  }

  const combinedCtx = `${rawText || ''} ${item?.descripcion || ''}`.trim();
  const explicitArs =
    String(item?.moneda || '').toUpperCase() === 'ARS' ||
    /\b(ars|pesos?\s+argentin[oa]s?)\b/i.test(combinedCtx);

  if (explicitArs) {
    return {
      monedaOrigen: 'ARS',
      montoOrigen: null,
      cotizacionAplicada: null,
      billeteraViaje: null,
      montoArs: montoNum,
      isForeign: false,
      isCardWallet: false,
      ratesPayload: ratesPayloadCache
    };
  }

  let monedaOrigen = String(item?.moneda || userTravelConfig.currency || 'BRL').toUpperCase();
  if (!['BRL', 'USD', 'EUR'].includes(monedaOrigen)) {
    monedaOrigen = String(userTravelConfig.currency || 'BRL').toUpperCase();
    if (!['BRL', 'USD', 'EUR'].includes(monedaOrigen)) monedaOrigen = 'BRL';
  }

  const billeteraViaje = detectTravelWalletFromText(combinedCtx, userTravelConfig.wallet || 'ARQ');
  const ratesPayload = ratesPayloadCache || await getCachedTravelRatesPayload(false);
  const rate = resolveTravelRate(ratesPayload, monedaOrigen, billeteraViaje);
  const montoOrigen = Number(montoNum.toFixed(2));
  const cotizacionAplicada = Number(rate.toFixed(2));
  const montoArs = Number((montoOrigen * cotizacionAplicada).toFixed(2));

  return {
    monedaOrigen,
    montoOrigen,
    cotizacionAplicada,
    billeteraViaje,
    montoArs,
    isForeign: true,
    isCardWallet: billeteraViaje === 'Tarjeta',
    ratesPayload
  };
};

const resolveTelegramUser = async (chatId) => {
  const numId = Number(chatId);
  if (!numId || Number.isNaN(numId)) return null;

  try {
    await ensureDBReady();
    const user = await getUserByChatId(pool, numId);
    if (user) return user;

    // Fallback inicial: si el chatId coincide con TELEGRAM_ALLOWED_USERS y el admin #1 aún no tiene Telegram vinculado, lo vincula automáticamente
    if (USUARIOS_AUTORIZADOS.includes(numId)) {
      const adminRes = await pool.query('SELECT id, telegram_chat_id FROM users ORDER BY id ASC LIMIT 1;');
      if (adminRes.rows.length > 0 && !adminRes.rows[0].telegram_chat_id) {
        const upd = await pool.query(
          `UPDATE users SET telegram_chat_id = $1 WHERE id = $2
           RETURNING id, username, display_name, role, theme, travel_config, telegram_chat_id, webhook_token, google_sheet_id;`,
          [numId, adminRes.rows[0].id]
        );
        await refreshRemindersCache().catch(() => {});
        return upd.rows[0] || null;
      }
    }
    return null;
  } catch (err) {
    console.error('Error resolviendo usuario de Telegram:', err.message);
    return null;
  }
};

bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text || '';
  const audioMsg = msg.voice || msg.audio || null;
  const photo = Array.isArray(msg.photo) && msg.photo.length > 0 ? msg.photo[msg.photo.length - 1] : null;
  const document = msg.document || null;
  const caption = (msg.caption || '').trim();

  // Comando de vinculación /vincular <codigo> (antes de validar sesión vinculada)
  if (text.trim().toLowerCase().startsWith('/vincular')) {
    try {
      await ensureDBReady();
      const parts = text.trim().split(/\s+/);
      const code = (parts[1] || '').trim();
      if (!code) {
        return bot.sendMessage(
          chatId,
          '🔗 Usá <code>/vincular CODIGO</code> con el código de 6 dígitos generado desde la web en <b>Configuración → Cuenta y Tema</b>.',
          { parse_mode: 'HTML' }
        );
      }

      const codeRes = await pool.query(
        'SELECT user_id FROM telegram_link_codes WHERE code = $1 AND expires_at > CURRENT_TIMESTAMP LIMIT 1;',
        [code]
      );
      if (codeRes.rows.length === 0) {
        return bot.sendMessage(
          chatId,
          '⚠️ El código es inválido o venció (duran 15 minutos). Generá uno nuevo desde la web.',
          { parse_mode: 'HTML' }
        );
      }

      const targetUserId = codeRes.rows[0].user_id;
      await pool.query('UPDATE users SET telegram_chat_id = NULL WHERE telegram_chat_id = $1 AND id != $2;', [chatId, targetUserId]);
      const linkedRes = await pool.query(
        'UPDATE users SET telegram_chat_id = $1 WHERE id = $2 RETURNING id, username, display_name;',
        [chatId, targetUserId]
      );
      await pool.query('DELETE FROM telegram_link_codes WHERE code = $1;', [code]);
      await refreshRemindersCache().catch(() => {});

      const linkedUser = linkedRes.rows[0];
      return bot.sendMessage(
        chatId,
        `✅ <b>¡Cuenta vinculada con éxito!</b>\n\nHola <b>${escapeHtml(linkedUser?.display_name || linkedUser?.username || 'Usuario')}</b>, ya podés mandarme tus gastos por texto, audio o foto de ticket y van a aparecer directo en tu billetera.\n\nMandá /start para ver todos los comandos.`,
        { parse_mode: 'HTML' }
      );
    } catch (linkErr) {
      console.error('Error en /vincular:', linkErr);
      return bot.sendMessage(chatId, '❌ Error al vincular tu cuenta. Probá generando otro código.');
    }
  }

  const tgUser = await resolveTelegramUser(chatId);
  if (!tgUser) {
    console.warn(`⛔ Acceso sin vincular en Telegram para chat_id=${chatId}`);
    return bot.sendMessage(
      chatId,
      '👋 <b>Tu Telegram todavía no está vinculado a ninguna cuenta.</b>\n\n1. Entrá a <b>Mi Billetera Virtual</b> en la web\n2. Abrí <b>Configuración → Cuenta y Tema</b>\n3. Tocá <b>Generar código</b> y mandame acá:\n<code>/vincular TU_CODIGO</code>',
      { parse_mode: 'HTML' }
    ).catch(() => {});
  }
  const userId = tgUser.id;

  if (chatId) {
    try {
      await pool.query(`
        INSERT INTO telegram_users (chat_id, first_name, username, last_active)
        VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
        ON CONFLICT (chat_id) DO UPDATE SET last_active = CURRENT_TIMESTAMP, first_name = COALESCE(EXCLUDED.first_name, telegram_users.first_name), username = COALESCE(EXCLUDED.username, telegram_users.username);
      `, [chatId, msg.from?.first_name || '', msg.from?.username || '']);
    } catch (e) {}
  }

  if (!text && !audioMsg && !photo && !document) return;
  console.log(
    `📩 [Telegram user=${tgUser.username} chat=${chatId}]:`,
    text
      ? `"${text}"`
      : photo
        ? `[Foto de ticket${caption ? `: "${caption}"` : ''}]`
        : document
          ? `[Documento ${document.mime_type || ''} "${document.file_name || ''}"${caption ? `: "${caption}"` : ''}]`
          : `[Audio ${audioMsg.mime_type || 'audio/ogg'}]`
  );

  if (text.startsWith('/start')) {
    return bot.sendMessage(
      chatId,
      `¡Hola <b>${escapeHtml(tgUser.display_name || tgUser.username)}</b>! Soy tu bot de gastos. Mandame un texto (ej: "Gasté 5000 en el kiosco"), un audio, una <b>foto de ticket</b> o un <b>PDF de comprobante</b> (ej: Ualá, transferencia, QR), y lo guardo al toque en tu cuenta.\n\n📌 <b>Comandos útiles:</b>\n• /resumen - Ver métricas del mes\n• /hoy - Ver gastos del día\n• /ultimos - Ver últimos 8 gastos (con edición rápida)\n• /sin_categorizar - Ver gastos pendientes en "Otros"\n• /tarjeta - Resumen proyectado del cierre de tarjeta\n• /reglas - Ver o borrar reglas automáticas\n• /exportar - Descargar gastos del mes en CSV (Excel)\n• /deshacer - Borrar el último gasto`,
      { parse_mode: 'HTML' }
    );
  }

  if (text.startsWith('/exportar')) {
    try {
      const partes = text.trim().split(/\s+/);
      let mes = new Date().getMonth() + 1;
      let anio = new Date().getFullYear();

      // Permite opcionalmente /exportar MM YYYY o /exportar MM/YYYY
      if (partes.length >= 2) {
        if (partes[1].includes('/') || partes[1].includes('-')) {
          const [m, y] = partes[1].split(/[\/\-]/).map(Number);
          if (m >= 1 && m <= 12) mes = m;
          if (y >= 2000 && y <= 2100) anio = y;
        } else {
          const m = parseInt(partes[1], 10);
          if (m >= 1 && m <= 12) mes = m;
          if (partes[2]) {
            const y = parseInt(partes[2], 10);
            if (y >= 2000 && y <= 2100) anio = y;
          }
        }
      }

      return await enviarCSVGastosPorTelegram(userId, chatId, mes, anio);
    } catch (error) {
      console.error('Error exportando gastos a CSV:', error);
      return bot.sendMessage(chatId, '❌ Hubo un error al generar el archivo CSV de tus gastos.');
    }
  }

  if (text.startsWith('/resumen')) {
    try {
      const query = `
        SELECT categoria, SUM(monto) as total
        FROM gastos
        WHERE user_id = $1
        AND extract(month from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = extract(month from (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires'))
        AND extract(year from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = extract(year from (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires'))
        GROUP BY categoria
        ORDER BY total DESC;
      `;
      const result = await pool.query(query, [userId]);

      const mesActual = new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(new Date());
      const mesCapitalizado = mesActual.charAt(0).toUpperCase() + mesActual.slice(1);

      if (result.rows.length === 0) {
        return bot.sendMessage(chatId, `No tenés gastos registrados en ${mesCapitalizado}.`);
      }

      let totalMes = 0;
      let mensaje = `📊 <b>Resumen de ${mesCapitalizado}:</b>\n\n`;

      result.rows.forEach(row => {
        const monto = parseFloat(row.total);
        totalMes += monto;
        const catLimpia = row.categoria.replace(/_/g, ' ');
        mensaje += `🔸 ${catLimpia}: $${monto.toFixed(2)}\n`;
      });

      mensaje += `\n💰 <b>Total gastado:</b> $${totalMes.toFixed(2)}`;

      return bot.sendMessage(chatId, mensaje, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '📥 Exportar mes en CSV', callback_data: 'export_csv_actual' }]
          ]
        }
      });
    } catch (error) {
      console.error('Error obteniendo el resumen:', error);
      return bot.sendMessage(chatId, 'Hubo un error al obtener tu resumen de gastos.');
    }
  }

  if (text.startsWith('/deshacer')) {
    try {
      const result = await pool.query(`
        DELETE FROM gastos
        WHERE id = (
          SELECT id FROM gastos
          WHERE user_id = $1
          ORDER BY fecha DESC
          LIMIT 1
        )
        RETURNING *;
      `, [userId]);

      if (result.rows.length === 0) {
        return bot.sendMessage(chatId, 'No encontré ningún gasto reciente para borrar.');
      }

      const gastoBorrado = result.rows[0];
      return bot.sendMessage(chatId, `🗑️ <b>Gasto eliminado:</b>\n$${gastoBorrado.monto} en ${escapeHtml(gastoBorrado.descripcion)}`, { parse_mode: 'HTML' });
    } catch (error) {
      console.error('Error al deshacer:', error);
      return bot.sendMessage(chatId, '❌ Hubo un error al intentar borrar el último gasto.');
    }
  }

  if (text.startsWith('/hoy')) {
    try {
      const query = `
        SELECT categoria, SUM(monto) as total
        FROM gastos
        WHERE user_id = $1
        AND (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
        GROUP BY categoria
        ORDER BY total DESC;
      `;
      const result = await pool.query(query, [userId]);

      if (result.rows.length === 0) {
        return bot.sendMessage(chatId, 'No tenés gastos registrados en el día de hoy.');
      }

      let totalHoy = 0;
      let mensaje = `☀️ <b>Gastos de Hoy:</b>\n\n`;

      result.rows.forEach(row => {
        const monto = parseFloat(row.total);
        totalHoy += monto;
        const catLimpia = row.categoria.replace(/_/g, ' ');
        mensaje += `🔸 ${catLimpia}: $${monto.toFixed(2)}\n`;
      });

      mensaje += `\n💰 <b>Total de hoy:</b> $${totalHoy.toFixed(2)}`;

      return bot.sendMessage(chatId, mensaje, { parse_mode: 'HTML' });
    } catch (error) {
      console.error('Error obteniendo gastos de hoy:', error);
      return bot.sendMessage(chatId, 'Hubo un error al obtener tus gastos de hoy.');
    }
  }

  if (text.startsWith('/cancelar')) {
    await pool.query('DELETE FROM telegram_pending_edits WHERE chat_id = $1;', [chatId]).catch(() => {});
    return bot.sendMessage(chatId, '✖️ Edición cancelada.');
  }

  if (text.startsWith('/sin_categorizar')) {
    try {
      const resSinCat = await pool.query(
        `SELECT id, monto, descripcion, fecha
         FROM gastos
         WHERE user_id = $1 AND categoria = 'Otros'
         ORDER BY fecha DESC
         LIMIT 10;`,
        [userId]
      );
      if (resSinCat.rows.length === 0) {
        return bot.sendMessage(chatId, '✅ <b>¡Todo limpio!</b> No tenés gastos sin categorizar.', { parse_mode: 'HTML' });
      }

      const lines = [];
      const keyboard = [];
      resSinCat.rows.forEach((g) => {
        const montoNum = parseFloat(g.monto || 0);
        const f = g.fecha
          ? new Date(g.fecha).toLocaleDateString('es-AR', {
              timeZone: 'America/Argentina/Buenos_Aires',
              day: '2-digit',
              month: '2-digit'
            })
          : '--/--';
        const desc = g.descripcion || 'Sin descripción';
        const shortDesc = desc.length > 28 ? `${desc.slice(0, 27)}…` : desc;
        lines.push(`• <code>${f}</code> · <b>$${montoNum.toLocaleString('es-AR', { maximumFractionDigits: 2 })}</b> · ${escapeHtml(desc)}`);
        keyboard.push([
          {
            text: `✏️ $${montoNum.toLocaleString('es-AR', { maximumFractionDigits: 0 })} · ${shortDesc}`,
            callback_data: `edit_gasto_${g.id}`
          }
        ]);
      });

      return bot.sendMessage(
        chatId,
        `🏷️ <b>Gastos sin categorizar (${resSinCat.rows.length}):</b>\n\n${lines.join('\n')}\n\n<i>Tocá uno para editarlo o categorizarlo rápido:</i>`,
        {
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: keyboard }
        }
      );
    } catch (error) {
      console.error('Error en /sin_categorizar:', error);
      return bot.sendMessage(chatId, '❌ Hubo un error al buscar tus gastos sin categorizar.');
    }
  }

  if (text.startsWith('/ultimos')) {
    try {
      const resUlt = await pool.query(
        `SELECT id, monto, descripcion, categoria, metodo_pago, fecha
         FROM gastos
         WHERE user_id = $1
         ORDER BY fecha DESC
         LIMIT 8;`,
        [userId]
      );
      if (resUlt.rows.length === 0) {
        return bot.sendMessage(chatId, 'No tenés gastos registrados todavía.');
      }

      const lines = [];
      const buttons = [];
      resUlt.rows.forEach((g) => {
        const montoNum = parseFloat(g.monto || 0);
        const f = g.fecha
          ? new Date(g.fecha).toLocaleDateString('es-AR', {
              timeZone: 'America/Argentina/Buenos_Aires',
              day: '2-digit',
              month: '2-digit'
            })
          : '--/--';
        const emoji = getCategoryEmoji(g.categoria);
        const catLimpia = (g.categoria || 'Otros').replace(/_/g, ' ');
        const iconoPago = g.metodo_pago === 'Tarjeta_Credito' ? '💳' : '💵';
        const desc = g.descripcion || 'Gasto';
        const shortDesc = desc.length > 16 ? `${desc.slice(0, 15)}…` : desc;
        lines.push(`• <code>${f}</code> ${emoji} <b>$${montoNum.toLocaleString('es-AR', { maximumFractionDigits: 0 })}</b> ${iconoPago} · ${escapeHtml(desc)} (<i>${catLimpia}</i>)`);
        buttons.push({
          text: `✏️ $${montoNum.toLocaleString('es-AR', { maximumFractionDigits: 0 })} ${shortDesc}`,
          callback_data: `edit_gasto_${g.id}`
        });
      });

      const keyboard = [];
      for (let i = 0; i < buttons.length; i += 2) {
        keyboard.push(buttons.slice(i, i + 2));
      }

      return bot.sendMessage(
        chatId,
        `🧾 <b>Últimos ${resUlt.rows.length} gastos:</b>\n\n${lines.join('\n')}`,
        {
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: keyboard }
        }
      );
    } catch (error) {
      console.error('Error en /ultimos:', error);
      return bot.sendMessage(chatId, '❌ Hubo un error al obtener tus últimos gastos.');
    }
  }

  if (text.startsWith('/tarjeta')) {
    try {
      const [tarjetasRes, cuotasRes, subsRes, onePayRes] = await Promise.all([
        pool.query("SELECT id, nombre, banco, TO_CHAR(fecha_cierre, 'YYYY-MM-DD') as fecha_cierre, TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento, es_default FROM tarjetas WHERE user_id = $1 ORDER BY es_default DESC, id ASC;", [userId]),
        pool.query(`
          SELECT DISTINCT ON (c.id) ct.id, ct.monto, ct.numero_cuota, c.descripcion, c.cuotas_totales, c.tarjeta_id, t.nombre as tarjeta_nombre
          FROM cuotas_tarjeta ct
          JOIN compras_tarjeta c ON ct.compra_id = c.id
          LEFT JOIN tarjetas t ON c.tarjeta_id = t.id
          WHERE ct.estado = 'Pendiente' AND c.user_id = $1
          ORDER BY c.id, ct.numero_cuota ASC;
        `, [userId]),
        pool.query(`
          SELECT s.id, s.descripcion, s.monto, s.tarjeta_id, t.nombre as tarjeta_nombre
          FROM suscripciones s
          LEFT JOIN tarjetas t ON s.tarjeta_id = t.id
          WHERE s.user_id = $1
          ORDER BY s.monto DESC;
        `, [userId]),
        pool.query(`
          SELECT COALESCE(SUM(monto), 0) as total, COUNT(*) as cantidad
          FROM gastos
          WHERE user_id = $1
            AND metodo_pago = 'Tarjeta_Credito'
            AND extract(month from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = extract(month from (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires'))
            AND extract(year from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = extract(year from (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires'));
        `, [userId])
      ]);

      let msgCard = `💳 <b>Resumen Proyectado de Tarjetas</b>\n\n`;
      const formatAR = (ymd) => {
        const [y, m, d] = ymd.split('-');
        return `${d}/${m}/${y}`;
      };

      const defaultCard = (tarjetasRes.rows || []).find(t => t.es_default) || tarjetasRes.rows?.[0];
      if (defaultCard && defaultCard.fecha_cierre) {
        const arTodayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
        const todayMs = new Date(`${arTodayStr}T00:00:00-03:00`).getTime();
        const cierreMs = new Date(`${defaultCard.fecha_cierre}T00:00:00-03:00`).getTime();
        const diffDays = Math.round((cierreMs - todayMs) / (1000 * 60 * 60 * 24));
        let diasTxt = '';
        if (!Number.isNaN(diffDays)) {
          if (diffDays > 0) diasTxt = ` (en ${diffDays} día${diffDays === 1 ? '' : 's'})`;
          else if (diffDays === 0) diasTxt = ' (¡cierra hoy!)';
          else diasTxt = ` (cerró hace ${Math.abs(diffDays)} día${Math.abs(diffDays) === 1 ? '' : 's'})`;
        }
        msgCard += `📅 <b>Cierre (${escapeHtml(defaultCard.nombre)}):</b> ${formatAR(defaultCard.fecha_cierre)}${diasTxt}\n`;
        if (defaultCard.fecha_vencimiento) {
          msgCard += `🗓️ <b>Vencimiento:</b> ${formatAR(defaultCard.fecha_vencimiento)}\n`;
        }
        msgCard += `\n`;
      }

      const cuotas = cuotasRes.rows || [];
      const subs = subsRes.rows || [];
      const totalPorTarjeta = new Map();
      for (const c of cuotas) {
        const key = c.tarjeta_nombre || defaultCard?.nombre || 'Tarjeta';
        totalPorTarjeta.set(key, (totalPorTarjeta.get(key) || 0) + parseFloat(c.monto || 0));
      }
      for (const s of subs) {
        const key = s.tarjeta_nombre || defaultCard?.nombre || 'Tarjeta';
        totalPorTarjeta.set(key, (totalPorTarjeta.get(key) || 0) + parseFloat(s.monto || 0));
      }
      if (totalPorTarjeta.size > 1) {
        msgCard += `🏦 <b>Por tarjeta:</b>\n`;
        for (const [cardName, cardSum] of totalPorTarjeta.entries()) {
          msgCard += `  • ${escapeHtml(cardName)}: $${cardSum.toLocaleString('es-AR', { maximumFractionDigits: 0 })}\n`;
        }
        msgCard += `\n`;
      }

      const totalCuotas = cuotas.reduce((acc, c) => acc + parseFloat(c.monto || 0), 0);
      msgCard += `🔢 <b>Cuotas activas (${cuotas.length}):</b> $${totalCuotas.toLocaleString('es-AR', { maximumFractionDigits: 2 })}\n`;
      cuotas.slice(0, 5).forEach((c) => {
        const tag = c.tarjeta_nombre ? ` [${escapeHtml(c.tarjeta_nombre)}]` : '';
        msgCard += `  • ${escapeHtml(c.descripcion)}${tag} (${c.numero_cuota}/${c.cuotas_totales}): $${parseFloat(c.monto || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 })}\n`;
      });
      if (cuotas.length > 5) {
        msgCard += `  • <i>...y ${cuotas.length - 5} cuota(s) más</i>\n`;
      }

      const totalSubs = subs.reduce((acc, s) => acc + parseFloat(s.monto || 0), 0);
      msgCard += `\n🔁 <b>Suscripciones (${subs.length}):</b> $${totalSubs.toLocaleString('es-AR', { maximumFractionDigits: 2 })}\n`;

      const totalProyectado = totalCuotas + totalSubs;
      msgCard += `\n💰 <b>Total próximo cierre (Cuotas + Subs):</b> $${totalProyectado.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;

      const onePayTotal = parseFloat(onePayRes.rows[0]?.total || 0);
      const onePayCount = parseInt(onePayRes.rows[0]?.cantidad || 0, 10);
      if (onePayCount > 0) {
        msgCard += `\n🧾 <b>Consumos en 1 pago este mes (${onePayCount}):</b> $${onePayTotal.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;
      }

      return bot.sendMessage(chatId, msgCard, { parse_mode: 'HTML' });
    } catch (error) {
      console.error('Error en /tarjeta:', error);
      return bot.sendMessage(chatId, '❌ Hubo un error al consultar el resumen de tu tarjeta.');
    }
  }

  if (text.startsWith('/reglas')) {
    try {
      const rulesRes = await pool.query(
        'SELECT id, patron, descripcion_override, categoria, subcategoria FROM reglas_categorizacion WHERE user_id = $1 ORDER BY id DESC LIMIT 20;',
        [userId]
      );
      if (rulesRes.rows.length === 0) {
        return bot.sendMessage(
          chatId,
          '🧠 <b>Todavía no tenés reglas automáticas.</b>\n\nCuando edites o categorices una transferencia o gasto de Ualá, tocá <i>"🧠 Recordar para próximas veces"</i> y las futuras operaciones iguales se categorizarán solas.',
          { parse_mode: 'HTML' }
        );
      }

      const lines = [];
      const keyboard = [];
      rulesRes.rows.forEach((r) => {
        const emoji = getCategoryEmoji(r.categoria);
        const catLimpia = (r.categoria || 'Otros').replace(/_/g, ' ');
        const subLimpia = (r.subcategoria || 'Otros').replace(/_/g, ' ');
        const overrideTxt = r.descripcion_override ? ` → <i>${escapeHtml(r.descripcion_override)}</i>` : '';
        const shortPatron = r.patron.length > 22 ? `${r.patron.slice(0, 21)}…` : r.patron;
        lines.push(`• <code>${escapeHtml(r.patron)}</code>${overrideTxt}\n  ${emoji} ${catLimpia} → ${subLimpia}`);
        keyboard.push([
          { text: `🗑️ Borrar "${shortPatron}"`, callback_data: `del_rule_${r.id}` }
        ]);
      });

      return bot.sendMessage(
        chatId,
        `🧠 <b>Reglas automáticas activas (${rulesRes.rows.length}):</b>\n\n${lines.join('\n\n')}`,
        {
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: keyboard }
        }
      );
    } catch (error) {
      console.error('Error en /reglas:', error);
      return bot.sendMessage(chatId, '❌ Hubo un error al obtener tus reglas automáticas.');
    }
  }

  // --- EDICIÓN / CATEGORIZACIÓN DE GASTO EXISTENTE (Reply al mensaje o botón "Editar / Categorizar") ---
  if (!text.startsWith('/') && (text || audioMsg)) {
    try {
      let targetEdit = null;

      if (msg.reply_to_message && msg.reply_to_message.message_id) {
        const replyRes = await pool.query(
          'SELECT gasto_id FROM webhook_events WHERE telegram_message_id = $1 AND user_id = $2 AND gasto_id IS NOT NULL LIMIT 1;',
          [msg.reply_to_message.message_id, userId]
        );
        if (replyRes.rows.length > 0) {
          targetEdit = {
            gasto_id: replyRes.rows[0].gasto_id,
            source_message_id: msg.reply_to_message.message_id
          };
        }
      }

      if (!targetEdit) {
        const pendingRes = await pool.query(
          `SELECT gasto_id, source_message_id
           FROM telegram_pending_edits
           WHERE chat_id = $1 AND updated_at > NOW() - INTERVAL '30 minutes'
           LIMIT 1;`,
          [chatId]
        );
        if (pendingRes.rows.length > 0) {
          targetEdit = pendingRes.rows[0];
        }
      }

      if (targetEdit) {
        let voiceBase64 = null;
        const audioMime = normalizeAudioMime(audioMsg?.mime_type);
        if (audioMsg) {
          bot.sendMessage(chatId, '🎙️ Procesando aclaración por audio...');
          voiceBase64 = await downloadTelegramVoiceBase64(audioMsg.file_id);
        }
        return await aplicarEdicionGastoTelegram(userId, chatId, targetEdit.gasto_id, text, voiceBase64, targetEdit.source_message_id, audioMime);
      }
    } catch (editErr) {
      console.error('Error aplicando edición de gasto:', editErr);
      return bot.sendMessage(chatId, '❌ Hubo un error al actualizar el gasto.');
    }
  }

  // --- LÓGICA DE REGISTRO DE GASTOS ---
  try {
    bot.sendChatAction(chatId, 'typing');

    const userTravelConfig = tgUser.travel_config && tgUser.travel_config.enabled ? tgUser.travel_config : null;
    const travelCurrency = (userTravelConfig?.currency || 'BRL').toUpperCase();
    const travelPromptHint = userTravelConfig
      ? ` MODO VIAJE ACTIVO (${travelCurrency}): el usuario está de viaje, así que preservá decimales (ej. 45.50 o "50 reales" -> monto: 50) y agregá "moneda": "${travelCurrency}" en cada gasto (usá "moneda": "ARS" SOLO si aclara explícitamente pesos argentinos / ARS).`
      : '';

    let data = null;
    let audioAiFailed = false;

    if (audioMsg) {
      await bot.sendMessage(chatId, '🎙️ Procesando audio...');
      const audioMime = normalizeAudioMime(audioMsg.mime_type);
      const base64Audio = await downloadTelegramFileBase64(audioMsg.file_id);

      // Stage 1: Transcripción dedicada + parseo de texto (evita 503 de audio multimodal en modelos Flash)
      const { transcript, error: transcribeErr } = await transcribeAudioWithGemini(base64Audio, audioMime);
      const combinedSpeech = [transcript, caption].filter(Boolean).join('. ').trim();

      if (combinedSpeech) {
        for (const modelName of MODEL_CANDIDATES) {
          try {
            const dynamicModel = await getGeminiModel(modelName, userId);
            const prompt = `Extrae los datos al JSON solicitado de esta transcripción de audio en español de Argentina: "${combinedSpeech}"${travelPromptHint}`;
            const geminiResult = await dynamicModel.generateContent(prompt);
            data = parseGeminiJson(geminiResult.response.text());
            if (data) {
              if (transcript) data.transcripcion = transcript;
              console.log(`✅ [Audio->Texto ${audioMime}] Procesado por ${modelName}:`, JSON.stringify(data));
              break;
            }
          } catch (err) {
            console.warn(`[Audio->Texto ${audioMime}] Modelo ${modelName} falló:`, err.message);
          }
        }

        if (!data || data.error || !Array.isArray(data.gastos) || data.gastos.length === 0) {
          const localFromSpeech = fallbackLocalParse(combinedSpeech);
          if (localFromSpeech) {
            data = { ...localFromSpeech, transcripcion: transcript || combinedSpeech };
            console.log('⚡ [Audio] Recuperado por parser local desde transcripción:', JSON.stringify(data));
          } else if (!data && transcript) {
            data = { error: 'no_es_gasto', transcripcion: transcript };
          }
        }
      } else {
        // Stage 2: Fallback multimodal directo si la transcripción falló o quedó vacía
        const audioPrompt = `Escuchá atentamente este audio en español rioplatense (Argentina)${caption ? `. Texto adjunto: "${caption}"` : ''}.${travelPromptHint}
Transcribí brevemente lo que dijo el usuario en "transcripcion" y extraé TODOS los gastos detectados en "gastos".
Recordá los modismos argentinos: "luca/lucas" = 1000 (ej. "5 lucas" = 5000, "diez lucas" = 10000), "palo" = 1000000, "k" = 1000, "mangos/pesos" = ARS.
Si no menciona ningún gasto o monto claro, devolvé {"transcripcion": "<lo que escuchaste>", "error": "no_es_gasto"}.
Devolvé ÚNICAMENTE JSON válido con esta estructura:
{
  "transcripcion": "gasté cinco mil pesos en el kiosco",
  "gastos": [
    {
      "monto": 5000,
      "descripcion": "Compra en kiosco",
      "categoria": "Kiosco_y_Despensa",
      "subcategoria": "Antojos_y_Snacks",
      "metodo_pago": "Debito_Efectivo",
      "cuotas": 1,
      "monto_tipo": "total",
      "fecha": null
    }
  ]
}`;

        let multimodalErrorCount = 0;
        for (const modelName of MODEL_CANDIDATES) {
          try {
            const dynamicModel = await getGeminiModel(modelName, userId);
            const geminiResult = await dynamicModel.generateContent([
              {
                inlineData: {
                  mimeType: audioMime,
                  data: base64Audio
                }
              },
              { text: audioPrompt }
            ]);
            data = parseGeminiJson(geminiResult.response.text());
            if (data) {
              console.log(`✅ [Audio ${audioMime}] Procesado por ${modelName}:`, JSON.stringify(data));
              break;
            }
          } catch (err) {
            multimodalErrorCount += 1;
            console.warn(`[Audio ${audioMime}] Modelo ${modelName} falló:`, err.message);
          }
        }

        if (data?.transcripcion && (!Array.isArray(data.gastos) || data.gastos.length === 0)) {
          const localFromSpeech = fallbackLocalParse(data.transcripcion);
          if (localFromSpeech) {
            data = { ...localFromSpeech, transcripcion: data.transcripcion };
            console.log('⚡ [Audio] Recuperado por parser local desde transcripción:', JSON.stringify(data));
          }
        }

        if (!data && transcribeErr && multimodalErrorCount === MODEL_CANDIDATES.length) {
          audioAiFailed = true;
        }
      }
    } else if (photo) {
      await bot.sendMessage(chatId, '🧾 Analizando ticket...');
      const base64Img = await downloadTelegramFileBase64(photo.file_id);
      const captionHint = caption ? ` Comentario del usuario sobre la foto: "${caption}".` : '';
      const photoPrompt = `Analizá esta foto de un ticket, factura, pago QR o comprobante de compra/transferencia en Argentina.${captionHint}${travelPromptHint}
Extraé el gasto al JSON solicitado usando el TOTAL FINAL abonado.
Reglas clave:
- Si el comprobante corresponde claramente a un INGRESO o transferencia RECIBIDA a favor del usuario (ej. "Recibiste", "Te transfirieron", "Transferencia recibida"), devolvé {"error":"es_ingreso"}.
- Si el ticket tiene fecha visible (en Argentina DD/MM/YYYY o DD/MM/YY), convertila a "YYYY-MM-DD" en el campo "fecha"; si no se ve o es de hoy, usá null.
- Usá el nombre real del comercio o destinatario en "descripcion" (2 a 5 palabras, primera letra en mayúscula).
- Elegí "categoria" y "subcategoria" estrictamente de tus categorías disponibles.
- Si menciona pago en cuotas con tarjeta de crédito, usá "metodo_pago": "Tarjeta_Credito" y el número en "cuotas"; si no, "Debito_Efectivo" y 1 cuota.
- Si es ilegible o no corresponde a un movimiento económico, devolvé {"error":"no_ticket"}.
Devolvé ÚNICAMENTE JSON válido en el formato { "gastos": [ { ... } ] }.`;

      for (const modelName of MODEL_CANDIDATES) {
        try {
          const dynamicModel = await getGeminiModel(modelName, userId);
          const geminiResult = await dynamicModel.generateContent([
            {
              inlineData: {
                mimeType: 'image/jpeg',
                data: base64Img
              }
            },
            { text: photoPrompt }
          ]);
          data = parseGeminiJson(geminiResult.response.text());
          if (data) {
            console.log(`✅ Ticket procesado por ${modelName}:`, JSON.stringify(data));
            break;
          }
        } catch (err) {
          console.warn(`[Foto Ticket] Modelo ${modelName} falló:`, err.message);
        }
      }
    } else if (document) {
      const docName = (document.file_name || '').toLowerCase();
      const rawMime = (document.mime_type || '').toLowerCase();
      const isPdf = rawMime === 'application/pdf' || docName.endsWith('.pdf');
      const isImgDoc = rawMime.startsWith('image/') || /\.(jpg|jpeg|png|webp|heic|heif)$/i.test(docName);

      if (!isPdf && !isImgDoc) {
        return bot.sendMessage(
          chatId,
          '📄 Solo puedo leer comprobantes en formato <b>PDF</b> o imagen (<b>JPG/PNG</b>).',
          { parse_mode: 'HTML' }
        );
      }

      if (document.file_size && document.file_size > 18 * 1024 * 1024) {
        return bot.sendMessage(chatId, '⚠️ El archivo es demasiado pesado (máximo 18 MB).');
      }

      const resolvedMime = isPdf ? 'application/pdf' : (rawMime.startsWith('image/') ? rawMime : 'image/jpeg');
      await bot.sendMessage(chatId, isPdf ? '📄 Analizando comprobante PDF...' : '🧾 Analizando comprobante...');
      const base64Doc = await downloadTelegramFileBase64(document.file_id);
      const captionHint = caption ? ` Comentario del usuario: "${caption}".` : '';
      const docPrompt = `Analizá este archivo ${isPdf ? 'PDF' : 'de imagen'} de un comprobante de pago, transferencia enviada, pago QR, ticket o factura en Argentina (por ejemplo Ualá, Mercado Pago, bancos argentinos).${captionHint}${travelPromptHint}
Extraé el gasto real al JSON solicitado usando el MONTO TOTAL abonado/transferido.
Reglas clave:
- Si el comprobante corresponde claramente a un INGRESO o transferencia RECIBIDA a favor del usuario ("Recibiste", "Te transfirieron", "Transferencia recibida", "Acreditación"), devolvé {"error":"es_ingreso"}.
- Atención al formato numérico argentino: "." separa miles y "," separa decimales (ej. "$7.000,00" -> 7000, "$12.500,50" -> 12500.5).
- Atención al formato de fechas en Argentina: SIEMPRE DD-MM-YYYY o DD/MM/YYYY (ej. "09-12-2026" o "09/12/2026" es 9 de diciembre = "2026-12-09", NUNCA 12 de septiembre). Si no tiene fecha visible o es de hoy, usá null.
- Usá en "descripcion" el nombre limpio del comercio o destinatario (ej: "Transferencia Lourdes Noceda", "Pago QR Kiosco Central", "Carrefour Express").
- Elegí "categoria" y "subcategoria" estrictamente de tus categorías disponibles (si es transferencia sin detalle claro, podés usar "Otros").
- Si menciona pago en cuotas con tarjeta de crédito, usá "metodo_pago": "Tarjeta_Credito" y el número en "cuotas"; para transferencias, QR o prepaga Ualá usá "Debito_Efectivo" y 1 cuota.
- Si es ilegible o no corresponde a un comprobante de gasto, devolvé {"error":"no_ticket"}.
Devolvé ÚNICAMENTE JSON válido en el formato { "gastos": [ { ... } ] }.`;

      for (const modelName of MODEL_CANDIDATES) {
        try {
          const dynamicModel = await getGeminiModel(modelName, userId);
          const geminiResult = await dynamicModel.generateContent([
            {
              inlineData: {
                mimeType: resolvedMime,
                data: base64Doc
              }
            },
            { text: docPrompt }
          ]);
          data = parseGeminiJson(geminiResult.response.text());
          if (data) {
            console.log(`✅ [Documento ${resolvedMime}] Procesado por ${modelName}:`, JSON.stringify(data));
            break;
          }
        } catch (err) {
          console.warn(`[Documento ${resolvedMime}] Modelo ${modelName} falló:`, err.message);
        }
      }
    } else {
      // Es texto: Intentamos con Gemini primero
      for (const modelName of MODEL_CANDIDATES) {
        try {
          const dynamicModel = await getGeminiModel(modelName, userId);
          const prompt = `Extrae los datos al JSON solicitado: "${text}"${travelPromptHint}`;
          const geminiResult = await dynamicModel.generateContent(prompt);
          data = parseGeminiJson(geminiResult.response.text());
          if (data) {
            console.log(`✅ Procesado con éxito por ${modelName}:`, JSON.stringify(data));
            break;
          }
        } catch (err) {
          console.warn(`[Texto] Modelo ${modelName} falló (${err.status || err.message}). Intentando alternativa...`);
        }
      }

      // Si Gemini falló por cuota (429) o error de red, activamos el parser local inteligente
      if (!data || data.error) {
        const localParsed = fallbackLocalParse(text);
        if (localParsed) {
          data = localParsed;
          console.log("⚡ Procesado mediante parser inteligente de respaldo:", JSON.stringify(data));
        }
      }
    }

    if (data?.error === 'es_ingreso') {
      return bot.sendMessage(
        chatId,
        'ℹ️ Ese comprobante corresponde a un <b>ingreso o transferencia recibida</b>, así que no lo anoté como gasto.',
        { parse_mode: 'HTML' }
      );
    }

    if (!data || data.error) {
      if (audioMsg) {
        if (audioAiFailed && !data?.transcripcion) {
          return bot.sendMessage(
            chatId,
            '⚠️ <b>El servicio de audio de IA está temporalmente saturado.</b>\n\n💡 <i>Probá de nuevo en unos segundos o mandame el gasto escrito (ej: <code>8000 almuerzo</code>).</i>',
            { parse_mode: 'HTML' }
          );
        }
        const heardHtml = data?.transcripcion
          ? `\n\n🗣️ <i>Escuché: "${escapeHtml(data.transcripcion)}"</i>`
          : '';
        return bot.sendMessage(
          chatId,
          `🎙️ <b>No pude detectar un gasto claro en ese audio.</b>${heardHtml}\n\n💡 <i>Probá decir el monto y el motivo, por ejemplo: "gasté 5000 en el kiosco" o "transferí 12 mil de comida".</i>`,
          { parse_mode: 'HTML' }
        );
      }
      if (document) {
        return bot.sendMessage(
          chatId,
          '📄 <b>No pude leer un gasto válido en ese archivo.</b>\n\n💡 <i>Asegurate de que sea un comprobante PDF o imagen legible con el monto, o agregale el monto en el comentario (ej: <code>7500 transferencia</code>).</i>',
          { parse_mode: 'HTML' }
        );
      }
      if (photo) {
        return bot.sendMessage(
          chatId,
          '🧾 <b>No pude leer el ticket con claridad.</b>\n\n💡 <i>Probá mandar una foto más nítida del total, o agregale el monto en el comentario de la foto (ej: <code>15400 supermercado</code>).</i>',
          { parse_mode: 'HTML' }
        );
      }
      return bot.sendMessage(chatId, '🤔 <b>No entendí eso como un gasto.</b>\n\n💡 <i>Podés escribir de forma simple, por ejemplo:</i>\n• <code>50000 arreglo caño de agua</code>\n• <code>50k nafta</code>\n• <code>3500 almuerzo</code>\n• <code>ayer 15k supermercado</code>', { parse_mode: 'HTML' });
    }

    const items = Array.isArray(data)
      ? data
      : (Array.isArray(data.gastos) ? data.gastos : (data.monto !== undefined ? [data] : []));

    if (items.length === 0) {
      return bot.sendMessage(chatId, '⚠️ <b>No pude identificar el monto en tu mensaje.</b>\n\n💡 <i>Asegurate de incluir el número (ej: <code>50k arreglo caño</code> o <code>50000 arreglo caño</code>).</i>', { parse_mode: 'HTML' });
    }

    const rawUserMessageText = [text, caption, data?.transcripcion].filter(Boolean).join(' ').trim();
    let cachedBotRates = null;

    // Caso A: Múltiples gastos detectados en un solo mensaje
    if (items.length > 1) {
      let totalBatch = 0;
      const insertedIds = [];
      const lines = [];

      for (const item of items) {
        const montoRaw = parseFloat(item.monto);
        if (isNaN(montoRaw) || montoRaw <= 0) continue;

        const conv = await resolveBotTravelConversion(item, userTravelConfig, rawUserMessageText, cachedBotRates);
        cachedBotRates = conv.ratesPayload;
        const montoNum = conv.montoArs;
        totalBatch += montoNum;

        const desc = (item.descripcion || 'Gasto').trim();
        const cat = item.categoria || 'Otros';
        const sub = item.subcategoria || 'Otros';
        let metodo = item.metodo_pago || 'Debito_Efectivo';
        if (conv.isForeign && conv.isCardWallet && metodo === 'Debito_Efectivo') {
          metodo = 'Tarjeta_Credito';
        }
        const fRaw = item.fecha || null;
        const f = (fRaw && /^\d{4}-\d{2}-\d{2}$/.test(String(fRaw).trim()))
          ? new Date(`${String(fRaw).trim()}T12:00:00-03:00`).toISOString()
          : fRaw;

        const q = `
          INSERT INTO gastos (user_id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, fecha, moneda_origen, monto_origen, cotizacion_aplicada, billetera_viaje, origen)
          VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE(($8::timestamptz AT TIME ZONE 'UTC'), CURRENT_TIMESTAMP), $9, $10, $11, $12, 'telegram')
          RETURNING *;
        `;
        const resIns = await pool.query(q, [
          userId,
          chatId,
          montoNum,
          desc,
          cat,
          sub,
          metodo,
          f,
          conv.monedaOrigen,
          conv.montoOrigen,
          conv.cotizacionAplicada,
          conv.billeteraViaje
        ]);
        const row = resIns.rows[0];
        insertedIds.push(row.id);
        appendGastoToSheets(row, tgUser.google_sheet_id || null);
        triggerBudgetCheck(userId, cat);

        const emoji = getCategoryEmoji(cat);
        const iconoPago = metodo === 'Tarjeta_Credito' ? '💳' : '💵';
        if (conv.isForeign) {
          const tMeta = TRAVEL_CURRENCY_META[conv.monedaOrigen] || { flag: '✈️', symbol: conv.monedaOrigen };
          lines.push(`• ${emoji} <b>${desc}:</b> ${tMeta.flag} ${tMeta.symbol} ${conv.montoOrigen.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (<b>$${montoNum.toLocaleString('es-AR', { maximumFractionDigits: 0 })} ARS</b>) ${iconoPago} (<i>${cat.replace(/_/g, ' ')}</i>)`);
        } else {
          lines.push(`• ${emoji} <b>${desc}:</b> $${montoNum.toLocaleString('es-AR', { maximumFractionDigits: 0 })} ${iconoPago} (<i>${cat.replace(/_/g, ' ')}</i>)`);
        }
      }

      const replyMsg = `✅ <b>${lines.length} gastos registrados con éxito:</b>\n\n${lines.join('\n')}\n\n💰 <b>Total sumado:</b> $${totalBatch.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;

      await bot.sendMessage(chatId, replyMsg, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🗑️ Deshacer todos', callback_data: `undo_batch_${insertedIds.join(',')}` }]
          ]
        }
      });
      return;
    }

    // Caso B: Un solo gasto
    const item = items[0];
    const montoRaw = parseFloat(item.monto);
    if (isNaN(montoRaw) || montoRaw <= 0) {
      return bot.sendMessage(chatId, '⚠️ No pude identificar el monto. Por favor sé más específico (ej: "50k arreglo caño").');
    }

    const conv = await resolveBotTravelConversion(item, userTravelConfig, rawUserMessageText, cachedBotRates);
    const montoNum = conv.montoArs;

    const descripcion = (item.descripcion || 'Sin descripción').trim();
    const categoria = item.categoria || 'Otros';
    const subcategoria = item.subcategoria || 'Otros';
    let metodo_pago = item.metodo_pago || 'Debito_Efectivo';
    if (conv.isForeign && conv.isCardWallet && metodo_pago === 'Debito_Efectivo') {
      metodo_pago = 'Tarjeta_Credito';
    }
    const cuotas = parseInt(item.cuotas) || 1;
    const fechaRaw = item.fecha || null;
    const fechaVal = (fechaRaw && /^\d{4}-\d{2}-\d{2}$/.test(String(fechaRaw).trim()))
      ? new Date(`${String(fechaRaw).trim()}T12:00:00-03:00`).toISOString()
      : fechaRaw;

    const emojiCat = getCategoryEmoji(categoria);
    const catLimpia = categoria.replace(/_/g, ' ');
    const subLimpia = subcategoria.replace(/_/g, ' ');

    let fechaTexto = '';
    if (fechaRaw) {
      const [y, m, d] = String(fechaRaw).slice(0, 10).split('-');
      if (y && m && d) {
        fechaTexto = `\n📅 <b>Fecha:</b> ${d}/${m}/${y}`;
      }
    }

    // Si es con Tarjeta de Crédito en cuotas
    if (metodo_pago === 'Tarjeta_Credito' && cuotas > 1) {
      let monto_total = montoNum;
      let monto_por_cuota = montoNum;

      if (item.monto_tipo === 'total') {
        monto_total = montoNum;
        monto_por_cuota = montoNum / cuotas;
      } else {
        monto_por_cuota = montoNum;
        monto_total = montoNum * cuotas;
      }

      const defCardRes = await pool.query('SELECT id FROM tarjetas WHERE user_id = $1 ORDER BY es_default DESC, id ASC LIMIT 1;', [userId]);
      const defTarjetaId = defCardRes.rows[0]?.id || null;

      const queryCompra = `
        INSERT INTO compras_tarjeta (user_id, chat_id, descripcion, monto_total, cuotas_totales, monto_por_cuota, categoria, subcategoria, fecha_compra, tarjeta_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE(($9::timestamptz AT TIME ZONE 'UTC'), CURRENT_TIMESTAMP), $10) RETURNING id;
      `;
      const resultCompra = await pool.query(queryCompra, [userId, chatId, descripcion, monto_total, cuotas, monto_por_cuota, categoria, subcategoria, fechaVal, defTarjetaId]);
      const compraId = resultCompra.rows[0].id;

      const cuotasPromises = [];
      for (let i = 1; i <= cuotas; i++) {
         cuotasPromises.push(pool.query(
           `INSERT INTO cuotas_tarjeta (compra_id, numero_cuota, monto, estado) VALUES ($1, $2, $3, 'Pendiente')`,
           [compraId, i, monto_por_cuota]
         ));
      }
      await Promise.all(cuotasPromises);

      const replyMsg = `✅ <b>Compra en Cuotas Registrada</b>\n💳 <b>Monto Total:</b> $${monto_total.toLocaleString('es-AR', { maximumFractionDigits: 0 })}\n🔢 <b>Plan:</b> ${cuotas} cuotas de $${monto_por_cuota.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n📝 <b>Detalle:</b> ${descripcion}\n📂 <b>Categoría:</b> ${emojiCat} ${catLimpia} → ${subLimpia}${fechaTexto}\n\n<i>Quedó en tu Bandeja de Tarjetas para liquidarla mes a mes.</i>`;

      await bot.sendMessage(chatId, replyMsg, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🗑️ Deshacer compra', callback_data: `undo_compra_${compraId}` }]
          ]
        }
      });
      return;
    }

    // Compra común (Débito/Efectivo o 1 cuota)
    let defTarjetaId = null;
    if (metodo_pago === 'Tarjeta_Credito') {
      const defCardRes = await pool.query('SELECT id FROM tarjetas WHERE user_id = $1 ORDER BY es_default DESC, id ASC LIMIT 1;', [userId]);
      defTarjetaId = defCardRes.rows[0]?.id || null;
    }

    const query = `
      INSERT INTO gastos (user_id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, fecha, tarjeta_id, moneda_origen, monto_origen, cotizacion_aplicada, billetera_viaje, origen)
      VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE(($8::timestamptz AT TIME ZONE 'UTC'), CURRENT_TIMESTAMP), $9, $10, $11, $12, $13, 'telegram')
      RETURNING *;
    `;
    const values = [
      userId,
      chatId,
      montoNum,
      descripcion,
      categoria,
      subcategoria,
      metodo_pago,
      fechaVal,
      defTarjetaId,
      conv.monedaOrigen,
      conv.montoOrigen,
      conv.cotizacionAplicada,
      conv.billeteraViaje
    ];
    const queryResult = await pool.query(query, values);
    const nuevoGasto = queryResult.rows[0];

    appendGastoToSheets(nuevoGasto, tgUser.google_sheet_id || null);
    triggerBudgetCheck(userId, categoria);

    const iconoPago = metodo_pago === 'Tarjeta_Credito' ? '💳 Tarjeta de Crédito (1 pago)' : '💵 Débito / Efectivo';
    let montoLinea = `💰 <b>Monto:</b> $${montoNum.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;
    if (conv.isForeign) {
      const tMeta = TRAVEL_CURRENCY_META[conv.monedaOrigen] || { flag: '✈️', symbol: conv.monedaOrigen };
      montoLinea = `💰 <b>Monto:</b> ${tMeta.flag} ${tMeta.symbol} ${conv.montoOrigen.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (<b>≈ $${montoNum.toLocaleString('es-AR', { maximumFractionDigits: 0 })} ARS</b>)\n💱 <b>Cotización:</b> ${conv.billeteraViaje} ($${conv.cotizacionAplicada.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`;
    }
    const replyMsg = `✅ <b>Gasto registrado</b>\n${montoLinea}\n📝 <b>Detalle:</b> ${descripcion}\n📂 <b>Categoría:</b> ${emojiCat} ${catLimpia} → ${subLimpia}\n💳 <b>Medio:</b> ${iconoPago}${fechaTexto}`;

    await bot.sendMessage(chatId, replyMsg, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[
          { text: '✏️ Editar / Categorizar', callback_data: `edit_gasto_${nuevoGasto.id}` },
          { text: '🗑️ Deshacer', callback_data: `undo_gasto_${nuevoGasto.id}` }
        ]]
      }
    });
  } catch (error) {
    console.error('Error procesando el gasto:', error);
    let detalle = 'Error inesperado procesando el registro.';
    if (error.code === '429' || (error.message && error.message.includes('429'))) {
      detalle = 'Límite de solicitudes de IA superado momentáneamente. Por favor probá en unos segundos.';
    } else if (error.message && error.message.includes('ECONNREFUSED')) {
      detalle = 'No se pudo conectar a la base de datos PostgreSQL.';
    } else if (error.message) {
      detalle = error.message;
    }
    bot.sendMessage(chatId, `❌ <b>No pude registrar el gasto:</b>\n<i>${detalle}</i>\n\n💡 <i>Formatos recomendados:</i>\n• <code>50000 arreglo caño de agua</code>\n• <code>50k nafta</code>`, { parse_mode: 'HTML' });
  }
});

// --- ⏰ LÓGICA DE RECORDATORIOS INTELIGENTES POR TELEGRAM ---
const enviarRecordatorioTelegram = async (targetUser, isTest = false) => {
  try {
    const targetChatId = typeof targetUser === 'object' ? Number(targetUser.chat_id) : Number(targetUser);
    const targetUserId = typeof targetUser === 'object' ? Number(targetUser.user_id || targetUser.id || 1) : null;
    if (!targetChatId || Number.isNaN(targetChatId)) return;

    const todayRes = targetUserId
      ? await pool.query(`
          SELECT COALESCE(SUM(monto), 0) as total, COUNT(id) as cantidad
          FROM gastos
          WHERE user_id = $1
          AND (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
        `, [targetUserId])
      : await pool.query(`
          SELECT COALESCE(SUM(monto), 0) as total, COUNT(id) as cantidad
          FROM gastos
          WHERE chat_id = $1
          AND (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
        `, [targetChatId]);

    const totalHoy = parseFloat(todayRes.rows[0].total || 0);
    const cantHoy = parseInt(todayRes.rows[0].cantidad || 0);

    let mensaje = isTest ? '🔔 <b>Prueba de Recordatorio Diario</b>\n\n' : '';
    let buttons = [];

    if (totalHoy > 0) {
      mensaje += `👋 <b>Recordatorio Diario de Gastos</b>\n\nHoy llevás registrados <b>$${totalHoy.toLocaleString('es-AR', { maximumFractionDigits: 0 })}</b> (${cantHoy} ${cantHoy === 1 ? 'gasto' : 'gastos'}).\n\n¿Te quedó algún gasto chico o en efectivo suelto por anotar antes de cerrar el día? 🌙`;
      buttons = [
        [{ text: '✅ Todo anotado por hoy', callback_data: 'rec_ok' }],
        [{ text: '📊 Ver gastos de hoy', callback_data: 'rec_ver_hoy' }]
      ];
    } else {
      mensaje += `👋 <b>Recordatorio Diario de Gastos</b>\n\nHoy no registraste ningún gasto.\n\n¿No tuviste consumos hoy o te olvidaste de anotarlos? Mandame un mensaje o audio rápido por acá 🎙️`;
      buttons = [
        [{ text: '🛒 Hoy gasté $0', callback_data: 'rec_cero' }],
        [{ text: '✅ Todo anotado por hoy', callback_data: 'rec_ok' }]
      ];
    }

    await bot.sendMessage(targetChatId, mensaje, {
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buttons }
    });
    console.log(`⏰ Recordatorio enviado con éxito a Telegram (${targetChatId})`);
  } catch (err) {
    console.error('Error al enviar el recordatorio:', err.message || err);
  }
};

// Helper para obtener chat_ids de usuarios vinculados
const obtenerChatIdsNotificaciones = async () => {
  try {
    const res = await pool.query('SELECT telegram_chat_id FROM users WHERE telegram_chat_id IS NOT NULL AND telegram_chat_id != 0;');
    const ids = res.rows.map(r => parseInt(r.telegram_chat_id, 10)).filter(id => !isNaN(id) && id !== 0);
    if (ids.length > 0) return ids;
  } catch (e) {}
  return USUARIOS_AUTORIZADOS.filter(id => id && id !== 0);
};

// Registrar handlers de la API de recordatorio
setSendTestNotification(async (userId = 1) => {
  const userRes = await pool.query(
    'SELECT id AS user_id, telegram_chat_id AS chat_id FROM users WHERE id = $1 LIMIT 1;',
    [userId]
  );
  const chatId = userRes.rows[0]?.chat_id ? Number(userRes.rows[0].chat_id) : null;
  if (!chatId) {
    throw new Error('Tu cuenta no tiene Telegram vinculado todavía. Generá un código en Configuración → Cuenta y Tema.');
  }
  await enviarRecordatorioTelegram({ user_id: userId, chat_id: chatId }, true);
});

setTriggerReminder(async (forced = false, scopedUserId = null) => {
  await ensureDBReady();
  await refreshRemindersCache();
  const targets = scopedUserId
    ? remindersCache.filter(r => Number(r.user_id) === Number(scopedUserId))
    : remindersCache;
  let sentCount = 0;
  for (const r of targets) {
    if (!r.activo && !forced) continue;
    await enviarRecordatorioTelegram(r, false);
    sentCount++;
  }
  return { count: sentCount, hora: targets[0]?.hora || '21:30', activo: targets.some(t => t.activo) };
});

const triggerBudgetCheck = (userId, categoria) => {
  pool.query('SELECT telegram_chat_id FROM users WHERE id = $1 LIMIT 1;', [userId || 1])
    .then(res => {
      const chatId = res.rows[0]?.telegram_chat_id ? Number(res.rows[0].telegram_chat_id) : null;
      if (!chatId) return;
      return checkAndNotifyBudgets({ pool, bot, chatIds: [chatId], userId: userId || 1, categoria, getCategoryEmoji });
    })
    .catch(err => console.warn('Error chequeando presupuestos:', err.message));
};

gastosRouter.setOnGastoCreated(triggerBudgetCheck);

setUalaDependencies({
  pool,
  getGeminiModel,
  getArqGeminiModel,
  modelCandidates: MODEL_CANDIDATES,
  getCategoryEmoji,
  appendGastoToSheets,
  obtenerChatIdsNotificaciones,
  getBot: () => bot,
  ensureDBReady,
  onGastoCreated: triggerBudgetCheck,
  getCachedTravelRatesPayload,
  resolveTravelRate
});

setMpDependencies({
  pool,
  jwtSecret: JWT_SECRET,
  appendGastoToSheets,
  onGastoCreated: triggerBudgetCheck,
  ensureDBReady
});

// Respuestas a botones de Telegram (Inline Keyboard Callbacks)
bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const data = query.data;

  const tgUser = await resolveTelegramUser(chatId);
  if (!tgUser) {
    console.warn(`⛔ Callback rechazado en Telegram para chat_id=${chatId}`);
    return bot.answerCallbackQuery(query.id, { text: '⛔ Vinculá tu cuenta desde la web con /vincular.' }).catch(() => {});
  }
  const userId = tgUser.id;

  try {
    if (data === 'rec_ok') {
      await bot.answerCallbackQuery(query.id, { text: '¡Excelente!' });
      await bot.editMessageText(`✅ <b>¡Genial! Todo al día por hoy.</b>\nQue tengas buenas noches 😴`, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'HTML'
      });
    } else if (data === 'rec_cero') {
      await bot.answerCallbackQuery(query.id, { text: '¡Día de $0 gasto anotado!' });
      await bot.editMessageText(`🎉 <b>¡Excelente! Día sin gastos registrado.</b>\n¡A seguir cuidando la billetera! 👏`, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'HTML'
      });
    } else if (data === 'rec_ver_hoy') {
      await bot.answerCallbackQuery(query.id);
      const result = await pool.query(`
        SELECT descripcion, monto, categoria, metodo_pago
        FROM gastos
        WHERE user_id = $1 AND (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
        ORDER BY fecha DESC;
      `, [userId]);

      if (result.rows.length === 0) {
        return bot.sendMessage(chatId, 'No tenés gastos registrados hoy.');
      }
      let msg = `<b>Gastos registrados el día de hoy:</b>\n\n`;
      let total = 0;
      result.rows.forEach(g => {
        const montoNum = parseFloat(g.monto);
        total += montoNum;
        const icono = g.metodo_pago === 'Tarjeta_Credito' ? '💳' : '💵';
        msg += `• <b>$${montoNum.toLocaleString('es-AR')}</b> ${icono} - ${escapeHtml(g.descripcion)} (<i>${g.categoria.replace(/_/g, ' ')}</i>)\n`;
      });
      msg += `\n💰 <b>Total hoy: $${total.toLocaleString('es-AR')}</b>`;
      bot.sendMessage(chatId, msg, { parse_mode: 'HTML' });
    } else if (data.startsWith('undo_gasto_')) {
      const gastoId = data.replace('undo_gasto_', '');
      const delRes = await pool.query('DELETE FROM gastos WHERE id = $1 AND user_id = $2 RETURNING *', [gastoId, userId]);
      if (delRes.rows.length > 0) {
        const g = delRes.rows[0];
        await bot.answerCallbackQuery(query.id, { text: '¡Gasto eliminado!' });
        await bot.editMessageText(`🗑️ <b>Gasto eliminado:</b>\n$${parseFloat(g.monto).toLocaleString('es-AR')} en <i>${escapeHtml(g.descripcion)}</i>`, {
          chat_id: chatId,
          message_id: query.message.message_id,
          parse_mode: 'HTML'
        });
      } else {
        await bot.answerCallbackQuery(query.id, { text: 'El gasto ya no existe o fue eliminado.' });
      }
    } else if (data.startsWith('undo_compra_')) {
      const compraId = data.replace('undo_compra_', '');
      const checkComp = await pool.query('SELECT id FROM compras_tarjeta WHERE id = $1 AND user_id = $2;', [compraId, userId]);
      if (checkComp.rows.length === 0) {
        return bot.answerCallbackQuery(query.id, { text: 'La compra ya fue eliminada.' });
      }
      await pool.query('DELETE FROM cuotas_tarjeta WHERE compra_id = $1', [compraId]);
      const delRes = await pool.query('DELETE FROM compras_tarjeta WHERE id = $1 AND user_id = $2 RETURNING *', [compraId, userId]);
      if (delRes.rows.length > 0) {
        const c = delRes.rows[0];
        await bot.answerCallbackQuery(query.id, { text: '¡Compra eliminada!' });
        await bot.editMessageText(`🗑️ <b>Compra eliminada:</b>\n$${parseFloat(c.monto_total).toLocaleString('es-AR')} en <i>${escapeHtml(c.descripcion)}</i> (${c.cuotas_totales} cuotas)`, {
          chat_id: chatId,
          message_id: query.message.message_id,
          parse_mode: 'HTML'
        });
      } else {
        await bot.answerCallbackQuery(query.id, { text: 'La compra ya fue eliminada.' });
      }
    } else if (data.startsWith('undo_batch_')) {
      const ids = data.replace('undo_batch_', '').split(',').map(Number).filter(Boolean);
      if (ids.length > 0) {
        await pool.query('DELETE FROM gastos WHERE id = ANY($1::int[]) AND user_id = $2', [ids, userId]);
        await bot.answerCallbackQuery(query.id, { text: `Se eliminaron ${ids.length} gastos.` });
        await bot.editMessageText(`🗑️ <b>Se eliminaron los ${ids.length} gastos correctamente.</b>`, {
          chat_id: chatId,
          message_id: query.message.message_id,
          parse_mode: 'HTML'
        });
      }
    } else if (data.startsWith('edit_gasto_')) {
      const gastoId = parseInt(data.replace('edit_gasto_', ''), 10);
      const gRes = await pool.query('SELECT id, descripcion, monto FROM gastos WHERE id = $1 AND user_id = $2;', [gastoId, userId]);
      if (gRes.rows.length === 0) {
        return bot.answerCallbackQuery(query.id, { text: 'El gasto ya no existe.' });
      }
      const gasto = gRes.rows[0];

      await pool.query(
        `INSERT INTO telegram_pending_edits (chat_id, gasto_id, source_message_id, updated_at)
         VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
         ON CONFLICT (chat_id) DO UPDATE
         SET gasto_id = EXCLUDED.gasto_id,
             source_message_id = EXCLUDED.source_message_id,
             updated_at = CURRENT_TIMESTAMP;`,
        [chatId, gastoId, query.message.message_id]
      );

      let cats = [];
      try {
        const catRes = await pool.query('SELECT config FROM categorias_config WHERE user_id = $1 LIMIT 1;', [userId]);
        if (catRes.rows.length > 0 && Array.isArray(catRes.rows[0].config)) {
          cats = catRes.rows[0].config;
        }
      } catch (e) {}

      const keyboard = [];
      for (let i = 0; i < cats.length; i += 2) {
        const row = [];
        for (let j = i; j < Math.min(i + 2, cats.length); j++) {
          const c = cats[j];
          const label = c.label || c.id.replace(/_/g, ' ');
          row.push({
            text: `${getCategoryEmoji(c.id)} ${label}`,
            callback_data: `setcat_${gastoId}_${j}`
          });
        }
        keyboard.push(row);
      }
      keyboard.push([{ text: '✖️ Cancelar', callback_data: 'cancel_edit_gasto' }]);

      await bot.answerCallbackQuery(query.id);
      await bot.sendMessage(
        chatId,
        `✏️ <b>Editar gasto:</b> <i>${escapeHtml(gasto.descripcion)}</i> ($${parseFloat(gasto.monto).toLocaleString('es-AR', { maximumFractionDigits: 2 })})\n\nEscribime (o mandame un audio) contando <b>de qué fue</b> (ej: <code>Asado con amigos</code>, <code>Alquiler</code>) y lo actualizo solo.\n\nO elegí rápido una categoría acá abajo:`,
        {
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: keyboard }
        }
      );
    } else if (data.startsWith('setcat_')) {
      const [, gastoIdStr, catIdxStr] = data.split('_');
      const gastoId = parseInt(gastoIdStr, 10);
      const catIdx = parseInt(catIdxStr, 10);

      const catRes = await pool.query('SELECT config FROM categorias_config WHERE user_id = $1 LIMIT 1;', [userId]);
      const cats = (catRes.rows[0] && Array.isArray(catRes.rows[0].config)) ? catRes.rows[0].config : [];
      const selectedCat = cats[catIdx];
      if (!selectedCat) {
        return bot.answerCallbackQuery(query.id, { text: 'Categoría no encontrada.' });
      }

      const pendingRes = await pool.query('SELECT source_message_id FROM telegram_pending_edits WHERE chat_id = $1;', [chatId]);
      const sourceMessageId = pendingRes.rows[0]?.source_message_id || null;

      const subcategoria = (selectedCat.subcategorias && selectedCat.subcategorias[0] && selectedCat.subcategorias[0].id)
        ? selectedCat.subcategorias[0].id
        : 'Otros';

      const updRes = await pool.query(
        'UPDATE gastos SET categoria = $1, subcategoria = $2, pendiente_revision = false WHERE id = $3 AND user_id = $4 RETURNING *;',
        [selectedCat.id, subcategoria, gastoId, userId]
      );
      await pool.query('DELETE FROM telegram_pending_edits WHERE chat_id = $1;', [chatId]);

      if (updRes.rows.length === 0) {
        return bot.answerCallbackQuery(query.id, { text: 'El gasto ya no existe.' });
      }

      const gastoActualizado = updRes.rows[0];
      await actualizarTarjetaOriginalTelegram(chatId, sourceMessageId, gastoActualizado);

      const patron = extractRulePattern(gastoActualizado.descripcion);
      let replyMarkup;
      if (patron) {
        await saveRuleSuggestion(pool, {
          gastoId,
          patron,
          descripcion: null,
          categoria: selectedCat.id,
          subcategoria
        }).catch(() => {});
        replyMarkup = {
          inline_keyboard: [[
            { text: '🧠 Recordar para próximas veces', callback_data: `remember_rule_${gastoId}` }
          ]]
        };
      }

      const emoji = getCategoryEmoji(selectedCat.id);
      const label = selectedCat.label || selectedCat.id.replace(/_/g, ' ');
      await bot.answerCallbackQuery(query.id, { text: `Categoría: ${label}` });
      await bot.editMessageText(`✅ Categoría actualizada a <b>${emoji} ${label}</b> para <i>${escapeHtml(gastoActualizado.descripcion)}</i>.`, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'HTML',
        ...(replyMarkup ? { reply_markup: replyMarkup } : {})
      });
    } else if (data.startsWith('remember_rule_')) {
      const gastoId = parseInt(data.replace('remember_rule_', ''), 10);
      const savedRule = await promoteSuggestionToRule(pool, gastoId, userId);
      if (!savedRule) {
        return bot.answerCallbackQuery(query.id, { text: 'La sugerencia ya expiró o fue aplicada.' });
      }
      const emoji = getCategoryEmoji(savedRule.categoria);
      const catLimpia = (savedRule.categoria || 'Otros').replace(/_/g, ' ');
      const subLimpia = (savedRule.subcategoria || 'Otros').replace(/_/g, ' ');
      await bot.answerCallbackQuery(query.id, { text: '¡Regla guardada!' });
      await bot.editMessageText(
        `🧠 <b>Regla guardada</b>\nCuando llegue un gasto con <code>${escapeHtml(savedRule.patron)}</code> se categorizará solo en <b>${emoji} ${catLimpia} → ${subLimpia}</b>${savedRule.descripcion_override ? ` como <i>${escapeHtml(savedRule.descripcion_override)}</i>` : ''}.`,
        {
          chat_id: chatId,
          message_id: query.message.message_id,
          parse_mode: 'HTML'
        }
      );
    } else if (data.startsWith('del_rule_')) {
      const ruleId = parseInt(data.replace('del_rule_', ''), 10);
      const delRes = await pool.query('DELETE FROM reglas_categorizacion WHERE id = $1 AND user_id = $2 RETURNING patron;', [ruleId, userId]);
      if (delRes.rows.length === 0) {
        return bot.answerCallbackQuery(query.id, { text: 'La regla ya fue eliminada.' });
      }
      await bot.answerCallbackQuery(query.id, { text: 'Regla eliminada' });
      await bot.editMessageText(
        `🗑️ Regla eliminada: <code>${escapeHtml(delRes.rows[0].patron)}</code>\n\nUsá /reglas para ver las que siguen activas.`,
        {
          chat_id: chatId,
          message_id: query.message.message_id,
          parse_mode: 'HTML'
        }
      );
    } else if (data === 'cancel_edit_gasto') {
      await pool.query('DELETE FROM telegram_pending_edits WHERE chat_id = $1;', [chatId]).catch(() => {});
      await bot.answerCallbackQuery(query.id, { text: 'Edición cancelada' });
      await bot.editMessageText('✖️ Edición cancelada.', {
        chat_id: chatId,
        message_id: query.message.message_id
      });
    } else if (data === 'export_csv_actual') {
      await bot.answerCallbackQuery(query.id, { text: 'Generando CSV...' });
      const hoy = new Date();
      await enviarCSVGastosPorTelegram(userId, chatId, hoy.getMonth() + 1, hoy.getFullYear());
    }
  } catch (err) {
    console.error('Error procesando callback_query:', err);
  }
});

// Cron job en memoria (no despierta Neon cuando no coincide ningún recordatorio)
let lastSentPerUser = new Map();
cron.schedule('* * * * *', async () => {
  try {
    if (!dbReady || remindersCache.length === 0) return;

    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Argentina/Buenos_Aires',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const currentHHMM = formatter.format(now);
    const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(now);

    for (const r of remindersCache) {
      if (!r.activo || !r.chat_id || r.hora !== currentHHMM) continue;
      const sentKey = `${dayKey} ${currentHHMM}`;
      if (lastSentPerUser.get(r.user_id) === sentKey) continue;
      lastSentPerUser.set(r.user_id, sentKey);
      console.log(`⏰ Cron ejecutando recordatorio de las ${currentHHMM} para user_id=${r.user_id}...`);
      await enviarRecordatorioTelegram(r);
    }
  } catch (err) {
    console.error('Error en cron de recordatorio:', err);
  }
});

// Sincronización periódica automática de cuentas de Mercado Pago vinculadas (cada 30 min)
cron.schedule('*/30 * * * *', async () => {
  try {
    if (!dbReady) return;
    const cfg = getMpConfig();
    if (!cfg.configured) return;
    await syncAllMercadoPagoIntegrations();
  } catch (err) {
    console.error('Error en cron de Mercado Pago:', err);
  }
});