const crypto = require('crypto');

const ALLOWED_THEMES = new Set(['zinc-dark', 'pure-light', 'rose-pastel', 'forest-gold']);
const ALLOWED_AVATARS = new Set(['mauro', 'luli', 'cool', 'chic', 'astro', 'cat']);

const DEFAULT_CATEGORIES = [
  { id: 'Supermercado_y_Alimentacion', label: 'Supermercado y Alimentación', subcategorias: [{ id: 'Compra_Fuerte_Mes', label: 'Compra Fuerte Mes' }, { id: 'Carniceria_Verduleria', label: 'Carnicería/Verdulería' }, { id: 'Panaderia', label: 'Panadería' }] },
  { id: 'Kiosco_y_Despensa', label: 'Kiosco y Despensa', subcategorias: [{ id: 'Antojos_y_Snacks', label: 'Antojos y Snacks' }, { id: 'Compras_de_Emergencia', label: 'Compras de Emergencia (Despensa)' }] },
  { id: 'Vivienda_y_Servicios', label: 'Vivienda y Servicios', subcategorias: [{ id: 'Luz_Agua_Gas', label: 'Luz/Agua/Gas' }, { id: 'Internet_y_Suscripciones', label: 'Internet y Suscripciones (Hogar)' }, { id: 'Arreglos_Casa', label: 'Arreglos Casa' }, { id: 'Equipamiento_Hogar', label: 'Equipamiento y Bazar' }] },
  { id: 'Transporte', label: 'Transporte', subcategorias: [{ id: 'Nafta', label: 'Nafta' }, { id: 'Repuestos_y_Peajes', label: 'Repuestos y Peajes' }, { id: 'Uber_y_Publico', label: 'Uber / Transporte Público' }] },
  { id: 'Ocio_y_Relaciones', label: 'Ocio y Relaciones', subcategorias: [{ id: 'Salidas_Pareja', label: 'Salidas Pareja' }, { id: 'Juntadas_Amigos', label: 'Juntadas Amigos' }, { id: 'Salidas_Varias', label: 'Salidas Varias / Boliche' }, { id: 'Regalos', label: 'Regalos' }, { id: 'Delivery_y_Comida_Hecha', label: 'Delivery / Comida Hecha' }] },
  { id: 'Desarrollo_y_Trabajo', label: 'Desarrollo y Trabajo', subcategorias: [{ id: 'Herramientas_Trabajo', label: 'Herramientas de Trabajo' }, { id: 'Gimnasio', label: 'Gimnasio' }, { id: 'Salud_y_Farmacia', label: 'Salud y Farmacia' }, { id: 'Ropa', label: 'Ropa' }, { id: 'Otros', label: 'Otros' }] },
  { id: 'Ahorro_e_Inversiones', label: 'Ahorro e Inversiones', subcategorias: [{ id: 'Compra_Dolares', label: 'Compra Dólares' }, { id: 'Cripto_Inversiones', label: 'Cripto / Inversiones' }, { id: 'Ahorro_Fijo', label: 'Ahorro Fijo' }] },
  { id: 'Mascotas', label: 'Mascotas', subcategorias: [{ id: 'Alimento_Piedras', label: 'Alimento y Piedras' }, { id: 'Veterinario_Salud', label: 'Veterinario y Salud' }, { id: 'Accesorios_Juguetes', label: 'Accesorios / Juguetes' }] },
  { id: 'Otros', label: 'Otros', subcategorias: [] }
];

const generateWebhookToken = () => crypto.randomBytes(24).toString('hex');

const safeTimingEqual = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Seeds categories, reminder config, and a starter card for a newly created user.
 */
const seedNewUserDefaults = async (client, userId) => {
  await client.query(
    `INSERT INTO categorias_config (user_id, config)
     VALUES ($1, $2)
     ON CONFLICT (user_id) DO NOTHING;`,
    [userId, JSON.stringify(DEFAULT_CATEGORIES)]
  );

  await client.query(
    `INSERT INTO recordatorio_config (user_id, hora, activo)
     VALUES ($1, '21:30', true)
     ON CONFLICT (user_id) DO NOTHING;`,
    [userId]
  );

  const cardsCount = await client.query('SELECT COUNT(*)::int AS total FROM tarjetas WHERE user_id = $1;', [userId]);
  if ((cardsCount.rows[0]?.total || 0) === 0) {
    await client.query(
      `INSERT INTO tarjetas (user_id, nombre, banco, color, es_default)
       VALUES ($1, 'Tarjeta Principal', 'otra', '#5E6AD2', true);`,
      [userId]
    );
  }
};

/**
 * Resolves the user linked to a Telegram chat_id.
 */
const getUserByChatId = async (pool, chatId) => {
  const numId = Number(chatId);
  if (!pool || !numId || Number.isNaN(numId)) return null;
  const res = await pool.query(
    `SELECT id, username, display_name, role, theme, avatar, whatsapp_phone, travel_config, telegram_chat_id, webhook_token, google_sheet_id
     FROM users
     WHERE telegram_chat_id = $1
     LIMIT 1;`,
    [numId]
  );
  return res.rows[0] || null;
};

/**
 * Resolves the target user for a Ualá/wallet webhook secret token, preserving legacy UALA_WEBHOOK_SECRET for User #1.
 */
const getUserByWebhookSecret = async (pool, secret) => {
  if (!secret || typeof secret !== 'string') return null;
  const trimmed = secret.trim();
  if (!trimmed) return null;

  if (pool && typeof pool.query === 'function') {
    const res = await pool.query(
      `SELECT id, username, display_name, role, theme, avatar, whatsapp_phone, travel_config, telegram_chat_id, webhook_token, google_sheet_id
       FROM users
       WHERE webhook_token = $1
       LIMIT 1;`,
      [trimmed]
    );
    if (res.rows.length > 0) {
      return res.rows[0];
    }
  }

  const envSecret = process.env.UALA_WEBHOOK_SECRET;
  if (envSecret && envSecret.trim() && safeTimingEqual(trimmed, envSecret.trim())) {
    if (pool && typeof pool.query === 'function') {
      const adminRes = await pool.query(
        `SELECT id, username, display_name, role, theme, avatar, whatsapp_phone, travel_config, telegram_chat_id, webhook_token, google_sheet_id
         FROM users
         ORDER BY id ASC
         LIMIT 1;`
      );
      if (adminRes.rows.length > 0) return adminRes.rows[0];
    }
    return {
      id: 1,
      username: 'mauro',
      display_name: 'Mauro',
      role: 'admin',
      theme: 'zinc-dark',
      travel_config: null,
      telegram_chat_id: null,
      webhook_token: trimmed,
      google_sheet_id: process.env.GOOGLE_SHEETS_SPREADSHEET_ID || null
    };
  }

  return null;
};

module.exports = {
  ALLOWED_THEMES,
  ALLOWED_AVATARS,
  DEFAULT_CATEGORIES,
  generateWebhookToken,
  seedNewUserDefaults,
  getUserByChatId,
  getUserByWebhookSecret
};
