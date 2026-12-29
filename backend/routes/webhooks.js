const express = require('express');
const crypto = require('crypto');
const { findMatchingRule, escapeHtml } = require('../services/rules.service');
const { getUserByWebhookSecret } = require('../services/users.service');
const {
  isWhatsAppConfigured,
  normalizeWhatsappPhone,
  phonesMatch,
  sendWhatsAppText,
  sendWhatsAppExpenseButtons
} = require('../services/whatsappCloud.service');
const { sendNewExpensePush } = require('../services/pushNotification.service');

const router = express.Router();

let deps = {
  pool: null,
  getGeminiModel: null,
  modelCandidates: ['gemini-2.5-flash', 'gemini-flash-latest'],
  getCategoryEmoji: null,
  appendGastoToSheets: null,
  obtenerChatIdsNotificaciones: null,
  getBot: null,
  ensureDBReady: null,
  onGastoCreated: null,
  getCachedTravelRatesPayload: null,
  resolveTravelRate: null
};

/**
 * Injects shared backend dependencies into the Ualá webhook router.
 */
const setUalaDependencies = (newDeps = {}) => {
  deps = { ...deps, ...newDeps };
};

const safeTimingEqual = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const extractWebhookSecret = (req) => {
  const headerSecret = req.headers['x-webhook-secret'];
  if (typeof headerSecret === 'string' && headerSecret.trim()) {
    return headerSecret.trim();
  }
  if (req.query && typeof req.query.secret === 'string' && req.query.secret.trim()) {
    return req.query.secret.trim();
  }
  if (req.body && typeof req.body === 'object' && typeof req.body.secret === 'string' && req.body.secret.trim()) {
    return req.body.secret.trim();
  }
  return null;
};

/**
 * Filters out non-expense Ualá notifications (income, refunds, rejections, OTPs, promos).
 */
const shouldIgnoreUalaText = (text) => {
  const normalized = (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!normalized.trim()) {
    return { ignore: true, reason: 'Texto vacío' };
  }

  // Analizamos encabezado y cuerpo inicial para evitar falsos positivos con legales/promos del footer
  const head = normalized.slice(0, 450);

  const explicitIncomingRegex = /\b(recibiste|te transfirieron|transferencia recibida|ingreso de dinero|cargaste saldo|carga de saldo|te devolvimos)\b/;
  if (explicitIncomingRegex.test(head)) {
    return { ignore: true, reason: 'Ingreso, acreditación o devolución' };
  }

  const declinedRegex = /\b(rechazada|rechazado|sin saldo|fondos insuficientes|no pudimos procesar|no se pudo procesar|cancelada|anulada|error en el pago|fallo el pago)\b/;
  if (declinedRegex.test(head)) {
    return { ignore: true, reason: 'Pago rechazado o fallido' };
  }

  const outgoingExpenseRegex = /\b(pagaste|compra aprobada|realizaste un pago|hiciste un pago|pago exitoso|pago aprobado|pago con qr|pagaste con qr|compra con qr|pago qr|transferiste|realizaste una transferencia|hiciste una transferencia|enviaste una transferencia|transferencia enviada|transferencia realizada|consumo aprobado|comprobante de pago|comprobante de transferencia|debitamos)\b/;
  const isOutgoing = outgoingExpenseRegex.test(head);

  const otherIncomeRegex = /\b(acreditamos|acreditacion|devolucion|reintegro|cashback|rendimiento|rendimientos|ganaste|rescate|plazo fijo|inversion acreditada|fci)\b/;
  if (otherIncomeRegex.test(head) && !isOutgoing) {
    return { ignore: true, reason: 'Ingreso, acreditación, devolución o rendimiento' };
  }

  const securityOrPromoRegex = /\b(codigo de verificacion|codigo de seguridad|clave de acceso|token de seguridad|iniciaste sesion|nuevo dispositivo|promocion|descuento exclusivo|aprovecha|cuota vence|tu resumen esta listo|vence tu resumen|vencimiento de tu resumen)\b/;
  if (securityOrPromoRegex.test(head) && !isOutgoing) {
    return { ignore: true, reason: 'Mensaje de seguridad, promoción o recordatorio' };
  }

  return { ignore: false };
};

const normalizeNumberToken = (token) => {
  if (!token || typeof token !== 'string') return null;
  let cleaned = token.trim();

  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(cleaned)) {
    cleaned = cleaned.replace(/,/g, '');
  } else if (cleaned.includes(',') && !cleaned.includes('.')) {
    cleaned = cleaned.replace(',', '.');
  }

  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
};

/**
 * Extracts a positive monetary amount from Argentine or international numeric formats.
 */
const parseArgentineAmount = (raw) => {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw !== 'string') return null;

  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+\.\d{1,2}|\d+(?:[.,]\d{1,2})?)$/.test(trimmed)) {
    return normalizeNumberToken(trimmed);
  }

  const currencyPattern = /(?:\$|ARS|AR\$)\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+\.\d{1,2}|\d+,\d{1,2}(?!\d)|\d+(?:\.\d{1,2})?)/i;
  const currencyMatch = trimmed.match(currencyPattern);
  if (currencyMatch) {
    const val = normalizeNumberToken(currencyMatch[1]);
    if (val !== null) return val;
  }

  const formattedPattern = /\b(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+,\d{1,2})\b/;
  const formattedMatch = trimmed.match(formattedPattern);
  if (formattedMatch) {
    const val = normalizeNumberToken(formattedMatch[1]);
    if (val !== null) return val;
  }

  const prepPattern = /\b(?:por|de)\s+(\d{2,}(?:[.,]\d{1,2})?)\b/i;
  const prepMatch = trimmed.match(prepPattern);
  if (prepMatch) {
    const val = normalizeNumberToken(prepMatch[1]);
    if (val !== null) return val;
  }

  return null;
};

const classifyExpenseCategory = (text) => {
  const lower = (text || '').toLowerCase();
  let categoria = 'Otros';
  let subcategoria = 'Otros';

  if (/\b(caño|agua|plomero|gas|luz|electric|pintura|casa|hogar|arreglo|reparaci|albañil|ferreter|internet|fibertel|telecentro|claro|flow|netflix|spotify|youtube|google|apple|icloud|chatgpt)\b/.test(lower)) {
    categoria = 'Vivienda_y_Servicios';
    if (/\b(caño|plomero|arreglo|reparaci|albañil|ferreter|pintor)\b/.test(lower)) {
      subcategoria = 'Arreglos_Casa';
    } else if (/\b(luz|edenor|edesur|gas|metrogas|aysa)\b/.test(lower)) {
      subcategoria = 'Luz_Agua_Gas';
    } else if (/\b(internet|fibertel|telecentro|claro|flow|netflix|spotify|youtube|icloud|chatgpt)\b/.test(lower)) {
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
  } else if (/\b(pan|facturas|panaderia|panadería|medialunas)\b/.test(lower)) {
    categoria = 'Supermercado_y_Alimentacion';
    subcategoria = 'Panaderia';
  } else if (/\b(kiosco|golosina|alfajor|chocolate|snack|galletita|coca|papas)\b/.test(lower)) {
    categoria = 'Kiosco_y_Despensa';
    subcategoria = 'Antojos_y_Snacks';
  } else if (/\b(nafta|combustible|ypf|shell|axion|gnc|peaje|uber|cabify|taxi|remis|sube|colectivo)\b/.test(lower)) {
    categoria = 'Transporte';
    subcategoria = /\b(nafta|combustible|ypf|shell|axion|gnc)\b/.test(lower)
      ? 'Nafta'
      : (/\b(peaje|repuesto|taller)\b/.test(lower) ? 'Repuestos_y_Peajes' : 'Uber_y_Publico');
  } else if (/\b(cerveza|bar|birra|salida|cena|boliche|juntada|amigos|pareja|regalo|delivery|pizza|empanada|hamburguesa|sushi|pedidosya|rappi|cafe|café|starbucks|mcdonald|burger)\b/.test(lower)) {
    categoria = 'Ocio_y_Relaciones';
    subcategoria = /\b(delivery|pedidosya|rappi|pizza|empanada|hamburguesa|sushi)\b/.test(lower)
      ? 'Delivery_y_Comida_Hecha'
      : 'Salidas_Varias';
  } else if (/\b(farmacia|remedio|medicamento|medico|doctor|salud|farmacity)\b/.test(lower)) {
    categoria = 'Desarrollo_y_Trabajo';
    subcategoria = 'Salud_y_Farmacia';
  } else if (/\b(gym|gimnasio|crossfit)\b/.test(lower)) {
    categoria = 'Desarrollo_y_Trabajo';
    subcategoria = 'Gimnasio';
  } else if (/\b(ropa|zapatilla|remera|pantalon|buzo|calzado|zara|nike|adidas)\b/.test(lower)) {
    categoria = 'Desarrollo_y_Trabajo';
    subcategoria = 'Ropa';
  } else if (/\b(perro|gato|mascota|veterinari|alimento perro|alimento gato|piedras)\b/.test(lower)) {
    categoria = 'Mascotas';
    subcategoria = /\b(veterinari|vacuna)\b/.test(lower) ? 'Veterinario_Salud' : 'Alimento_Piedras';
  }

  return { categoria, subcategoria };
};

const cleanMerchantDescription = (rawMerchant) => {
  if (!rawMerchant || typeof rawMerchant !== 'string') return '';
  let desc = rawMerchant
    .replace(/\b(tu tarjeta|ual[aá]|qr|tarjeta de cr[eé]dito|tarjeta prepaga)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!desc) return '';
  return desc.charAt(0).toUpperCase() + desc.slice(1);
};

/**
 * Local fallback parser for Ualá push notifications and emails when Gemini is unavailable.
 */
const fallbackUalaParse = (rawText, explicitAmount, explicitMerchant) => {
  const monto = explicitAmount !== undefined && explicitAmount !== null && explicitAmount !== ''
    ? parseArgentineAmount(explicitAmount)
    : parseArgentineAmount(rawText);

  if (!monto) return null;

  const es_transferencia = /\b(transferiste|transferencia enviada|transferencia realizada|enviaste|destinatario|realizaste una transferencia|hiciste una transferencia|comprobante de transferencia)\b/i.test(rawText || '');

  let descripcion = cleanMerchantDescription(explicitMerchant);
  if (!descripcion && rawText) {
    const labeledMatch = rawText.match(
      /\b(?:destinatario|comercio|titular|para)\s*:?\s+([A-Za-z0-9ÁÉÍÓÚÑáéíóúñ&.\-\s]{2,50}?)(?:\s+(?:con|por|el|en\s+\d+\s+cuotas|usando|desde|via|cbu|cvu|alias|cuit|cuil|id\.?\s*op|fecha|monto|motivo|referencia|saludos|\$)|[.,;\n]|$)/i
    );
    const prepMatch = labeledMatch || rawText.match(
      /\b(?:en|a)\s+([A-Za-z0-9ÁÉÍÓÚÑáéíóúñ&.\-\s]{2,50}?)(?:\s+(?:con|por|el|en\s+\d+\s+cuotas|usando|desde|via|cbu|cvu|alias|cuit|cuil|id\.?\s*op|fecha|monto|motivo|referencia|saludos|\$)|[.,;\n]|$)/i
    );
    if (prepMatch) {
      descripcion = cleanMerchantDescription(prepMatch[1]);
    }
  }
  if (!descripcion) {
    descripcion = es_transferencia ? 'Transferencia Ualá' : 'Consumo Ualá';
  } else if (es_transferencia && !/^transferencia/i.test(descripcion)) {
    descripcion = descripcion === 'Consumo Ualá' ? 'Transferencia Ualá' : `Transferencia a ${descripcion}`;
  }

  let cuotas = 1;
  const cuotasMatch = (rawText || '').match(/(\d+)\s*(?:cuotas|pagos)/i);
  if (cuotasMatch) {
    cuotas = parseInt(cuotasMatch[1], 10) || 1;
  }

  const isCreditCard = cuotas > 1 || /\b(tarjeta de cr[eé]dito|cr[eé]dito|cuotas)\b/i.test(rawText || '');
  const metodo_pago = isCreditCard ? 'Tarjeta_Credito' : 'Debito_Efectivo';

  const { categoria, subcategoria } = classifyExpenseCategory(`${descripcion} ${rawText || ''}`);

  return {
    es_gasto: true,
    es_transferencia,
    monto,
    descripcion,
    categoria,
    subcategoria,
    metodo_pago,
    cuotas,
    monto_tipo: 'total',
    fecha: null
  };
};

/**
 * Builds a deterministic SHA-256 deduplication key from event ID or 5-minute bucket.
 */
const buildEventHash = ({ source = 'uala', eventId, monto, descripcion, nowMs }) => {
  if (eventId !== undefined && eventId !== null && String(eventId).trim() !== '') {
    return crypto
      .createHash('sha256')
      .update(`${source}:id:${String(eventId).trim()}`)
      .digest('hex');
  }

  const bucket = Math.floor((nowMs || Date.now()) / (5 * 60 * 1000));
  const normDesc = (descripcion || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 30);

  return crypto
    .createHash('sha256')
    .update(`${source}:${Number(monto).toFixed(2)}:${normDesc}:${bucket}`)
    .digest('hex');
};

const normalizePayload = (body) => {
  if (typeof body === 'string') {
    const trimmed = body.trim();
    return {
      source: 'uala',
      rawText: trimmed,
      amount: null,
      merchant: null,
      eventId: null,
      fecha: null
    };
  }

  if (!body || typeof body !== 'object') {
    return { source: 'uala', rawText: '', amount: null, merchant: null, eventId: null, fecha: null };
  }

  const title = body.title || '';
  const subject = body.subject || '';
  const text = body.text || '';
  const bodyText = body.body || '';
  const notification = body.notification || '';
  const amount = body.amount ?? body.monto ?? null;
  const merchant = body.merchant || body.comercio || body.descripcion || null;
  const source = (body.source && String(body.source).trim()) || 'uala';
  const eventId = body.event_id || body.message_id || null;
  const fecha = body.fecha || body.timestamp || null;

  const parts = [title, subject, text, bodyText, notification]
    .map(v => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);

  let rawText = parts.join(' — ');
  if (!rawText && amount !== null && amount !== '' && merchant) {
    rawText = `Pago Ualá $${amount} en ${merchant}`;
  } else if (!rawText && amount !== null && amount !== '') {
    rawText = `Pago Ualá $${amount}`;
  }

  return { source, rawText, amount, merchant, eventId, fecha };
};

const normalizeDateInput = (val) => {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const dt = new Date(`${trimmed}T12:00:00-03:00`);
    return !isNaN(dt.getTime()) ? dt.toISOString() : null;
  }
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }
  return null;
};

/**
 * Parses Argentine DD-MM-YYYY (with optional HH:mm hs) from Ualá emails/notifications
 * in America/Argentina/Buenos_Aires (-03:00) and converts to UTC ISO string.
 */
const parseUalaDateToUtcIso = (rawText, fallbackTimestamp) => {
  if (rawText && typeof rawText === 'string') {
    const match = rawText.match(
      /\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*hs?)?)?\b/i
    );
    if (match) {
      const day = parseInt(match[1], 10);
      const month = parseInt(match[2], 10);
      const year = parseInt(match[3], 10);
      if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
        const dd = String(day).padStart(2, '0');
        const mm = String(month).padStart(2, '0');
        const hh = match[4] !== undefined ? String(parseInt(match[4], 10)).padStart(2, '0') : '12';
        const min = match[5] !== undefined ? String(parseInt(match[5], 10)).padStart(2, '0') : '00';
        const ss = match[6] !== undefined ? String(parseInt(match[6], 10)).padStart(2, '0') : '00';
        const dt = new Date(`${year}-${mm}-${dd}T${hh}:${min}:${ss}-03:00`);
        if (!isNaN(dt.getTime())) {
          return dt.toISOString();
        }
      }
    }
  }
  return normalizeDateInput(fallbackTimestamp);
};

const parseWithGemini = async (rawText, userId = 1) => {
  if (!deps.getGeminiModel) return null;
  const candidates = deps.modelCandidates || ['gemini-2.5-flash', 'gemini-flash-latest'];

  const prompt = `Analizá esta notificación o correo automático de Ualá (Argentina) y respondé ÚNICAMENTE con un JSON válido (sin markdown ni \`\`\`):
Texto recibido: "${rawText.slice(0, 1500)}"

REGLAS:
1. "es_gasto": true para TODA compra aprobada, pago con QR o transferencia saliente ("transferiste", "enviaste una transferencia", "comprobante de transferencia enviada", "pago con QR", "compra aprobada"); false ÚNICAMENTE si es ingreso/transferencia recibida, carga de saldo, devolución/reintegro, rendimiento, pago rechazado, código OTP/seguridad o promoción.
2. "monto": número float positivo en ARS (respetando decimales como ",50" -> .5, y puntos de miles como "12.500,50" -> 12500.5).
3. "descripcion": nombre limpio del comercio, destinatario o concepto (2 a 5 palabras, primera letra en mayúscula).
4. "categoria" y "subcategoria": elegidas estrictamente de tus categorías disponibles.
5. "metodo_pago": "Debito_Efectivo" para tarjeta prepaga Ualá, QR o transferencia saliente; "Tarjeta_Credito" SOLO si menciona tarjeta de crédito o cuotas.
6. "cuotas": entero (1 si es 1 pago o no aplica).
7. "monto_tipo": "total" o "por_cuota".
8. "fecha": "YYYY-MM-DD" si se menciona una fecha explícita distinta a hoy (atención: en Argentina las fechas son SIEMPRE DD-MM-YYYY, ej. "04-12-2026" es 4 de diciembre = "2026-12-04", NUNCA abril), o null.
9. "es_transferencia": true si es una transferencia bancaria o de billetera enviada a una persona/cuenta, false en caso contrario.

Formato exacto:
{"es_gasto":true,"es_transferencia":false,"monto":12500.5,"descripcion":"Carrefour Express","categoria":"Supermercado_y_Alimentacion","subcategoria":"Compra_Fuerte_Mes","metodo_pago":"Debito_Efectivo","cuotas":1,"monto_tipo":"total","fecha":null}`;

  for (const modelName of candidates) {
    try {
      const model = await deps.getGeminiModel(modelName, userId);
      const result = await model.generateContent(prompt);
      let jsonText = result.response.text();
      jsonText = jsonText.replace(/```json/gi, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(jsonText);
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.gastos) && parsed.gastos.length > 0) {
          return { es_gasto: true, ...parsed.gastos[0] };
        }
        return parsed;
      }
    } catch (err) {
      console.warn(`[Ualá Webhook] Modelo ${modelName} falló:`, err.message);
    }
  }
  return null;
};

const defaultEmoji = (categoriaId) => {
  if (deps.getCategoryEmoji) return deps.getCategoryEmoji(categoriaId);
  return '🏷️';
};

router.post('/uala', async (req, res) => {
  const providedSecret = extractWebhookSecret(req);
  if (!providedSecret) {
    return res.status(401).json({ error: 'Webhook secret inválido o faltante' });
  }

  try {
    if (deps.ensureDBReady) {
      await deps.ensureDBReady();
    }
    if (!deps.pool) {
      return res.status(503).json({ error: 'Base de datos no disponible' });
    }

    const webhookUser = await getUserByWebhookSecret(deps.pool, providedSecret);
    if (!webhookUser) {
      return res.status(401).json({ error: 'Webhook secret inválido o faltante' });
    }
    const targetUserId = webhookUser.id || 1;

    const { source, rawText, amount, merchant, eventId, fecha } = normalizePayload(req.body);
    if (!rawText) {
      return res.status(400).json({ error: 'Payload vacío' });
    }

    const filterCheck = shouldIgnoreUalaText(rawText);
    if (filterCheck.ignore) {
      return res.status(200).json({ ignored: true, reason: filterCheck.reason });
    }

    let parsed = await parseWithGemini(rawText, targetUserId);
    if (parsed && parsed.es_gasto === false) {
      return res.status(200).json({ ignored: true, reason: 'Clasificado como no-gasto por IA' });
    }

    if (!parsed) {
      parsed = fallbackUalaParse(rawText, amount, merchant);
    } else {
      if (amount !== null && amount !== '') {
        const explicitNum = parseArgentineAmount(amount);
        if (explicitNum) parsed.monto = explicitNum;
      }
      if (merchant && (!parsed.descripcion || /^consumo/i.test(parsed.descripcion))) {
        parsed.descripcion = cleanMerchantDescription(merchant) || parsed.descripcion;
      }
    }

    const montoNum = parsed ? parseArgentineAmount(parsed.monto) : null;
    if (!montoNum || montoNum <= 0) {
      return res.status(200).json({ ignored: true, reason: 'No se detectó un monto de gasto válido' });
    }

    const originalDescripcion = (parsed.descripcion || cleanMerchantDescription(merchant) || 'Consumo Ualá').trim();
    let descripcion = originalDescripcion;
    let categoria = parsed.categoria || 'Otros';
    let subcategoria = parsed.subcategoria || 'Otros';

    const matchedRule = await findMatchingRule(deps.pool, rawText, originalDescripcion, targetUserId);
    if (matchedRule) {
      categoria = matchedRule.categoria;
      subcategoria = matchedRule.subcategoria || 'Otros';
      if (matchedRule.descripcion_override) {
        descripcion = matchedRule.descripcion_override;
      }
    }

    const cuotas = parseInt(parsed.cuotas, 10) || 1;
    const metodo_pago = (parsed.metodo_pago === 'Tarjeta_Credito' || cuotas > 1)
      ? 'Tarjeta_Credito'
      : 'Debito_Efectivo';
    const fechaVal = parseUalaDateToUtcIso(rawText, fecha) || normalizeDateInput(parsed.fecha);

    const eventHash = buildEventHash({
      source,
      eventId,
      monto: montoNum,
      descripcion: originalDescripcion
    });

    const dedupRes = await deps.pool.query(
      `INSERT INTO webhook_events (user_id, event_hash, source, raw_text)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, event_hash) DO NOTHING
       RETURNING id;`,
      [targetUserId, eventHash, source, rawText.slice(0, 2000)]
    );

    if (dedupRes.rows.length === 0) {
      return res.status(200).json({ duplicate: true, message: 'Gasto ya registrado recientemente' });
    }

    const webhookEventId = dedupRes.rows[0].id;

    try {
      let chatIds = [];
      if (webhookUser.telegram_chat_id) {
        chatIds = [Number(webhookUser.telegram_chat_id)];
      } else if (targetUserId === 1 && deps.obtenerChatIdsNotificaciones) {
        chatIds = await deps.obtenerChatIdsNotificaciones();
      }
      const chatId = chatIds[0] || 0;
      const bot = deps.getBot ? deps.getBot() : null;

      const emojiCat = defaultEmoji(categoria);
      const catLimpia = categoria.replace(/_/g, ' ');
      const subLimpia = subcategoria.replace(/_/g, ' ');

      let fechaTexto = '';
      if (fechaVal) {
        const dt = new Date(fechaVal);
        if (!isNaN(dt.getTime())) {
          const fStr = dt.toLocaleDateString('es-AR', {
            timeZone: 'America/Argentina/Buenos_Aires',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
          });
          const hStr = dt.toLocaleTimeString('es-AR', {
            timeZone: 'America/Argentina/Buenos_Aires',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
          });
          fechaTexto = `\n📅 <b>Fecha:</b> ${fStr} ${hStr} hs`;
        }
      }

      if (metodo_pago === 'Tarjeta_Credito' && cuotas > 1) {
        let monto_total = montoNum;
        let monto_por_cuota = montoNum;
        if (parsed.monto_tipo === 'por_cuota') {
          monto_por_cuota = montoNum;
          monto_total = montoNum * cuotas;
        } else {
          monto_total = montoNum;
          monto_por_cuota = montoNum / cuotas;
        }

        const compraRes = await deps.pool.query(
          `INSERT INTO compras_tarjeta (user_id, chat_id, descripcion, monto_total, cuotas_totales, monto_por_cuota, categoria, subcategoria, fecha_compra)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE(($9::timestamptz AT TIME ZONE 'UTC'), CURRENT_TIMESTAMP))
           RETURNING id;`,
          [targetUserId, chatId, descripcion, monto_total, cuotas, monto_por_cuota, categoria, subcategoria, fechaVal]
        );
        const compraId = compraRes.rows[0].id;

        const cuotasPromises = [];
        for (let i = 1; i <= cuotas; i++) {
          cuotasPromises.push(
            deps.pool.query(
              `INSERT INTO cuotas_tarjeta (compra_id, numero_cuota, monto, estado) VALUES ($1, $2, $3, 'Pendiente')`,
              [compraId, i, monto_por_cuota]
            )
          );
        }
        await Promise.all(cuotasPromises);

        if (bot && chatIds.length > 0) {
          const msg = `🟣 <b>Compra automática de Ualá (cuotas)</b>\n💳 <b>Monto Total:</b> $${monto_total.toLocaleString('es-AR', { maximumFractionDigits: 0 })}\n🔢 <b>Plan:</b> ${cuotas} cuotas de $${monto_por_cuota.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n📝 <b>Detalle:</b> ${escapeHtml(descripcion)}\n📂 <b>Categoría:</b> ${emojiCat} ${catLimpia} → ${subLimpia}${fechaTexto}`;
          for (const cid of chatIds) {
            await bot.sendMessage(cid, msg, {
              parse_mode: 'HTML',
              reply_markup: {
                inline_keyboard: [[{ text: '🗑️ Deshacer compra', callback_data: `undo_compra_${compraId}` }]]
              }
            }).catch(err => console.warn('Error notificando Ualá cuotas a Telegram:', err.message));
          }
        }

        return res.status(201).json({
          success: true,
          tipo: 'cuotas',
          compra_id: compraId,
          monto_total,
          cuotas,
          user_id: targetUserId,
          matched_rule: matchedRule ? matchedRule.patron : null
        });
      }

      const pendienteRevision = !matchedRule;
      const gastoRes = await deps.pool.query(
        `INSERT INTO gastos (user_id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, fecha, origen, pendiente_revision)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE(($8::timestamptz AT TIME ZONE 'UTC'), CURRENT_TIMESTAMP), 'uala', $9)
         RETURNING *;`,
        [targetUserId, chatId, montoNum, descripcion, categoria, subcategoria, metodo_pago, fechaVal, pendienteRevision]
      );
      const nuevoGasto = gastoRes.rows[0];

      await deps.pool.query('UPDATE webhook_events SET gasto_id = $1 WHERE id = $2;', [nuevoGasto.id, webhookEventId]);

      if (deps.appendGastoToSheets) {
        deps.appendGastoToSheets(nuevoGasto, webhookUser.google_sheet_id || null);
      }
      if (deps.onGastoCreated) {
        deps.onGastoCreated(targetUserId, nuevoGasto.categoria);
      }
      sendNewExpensePush(deps.pool, targetUserId, nuevoGasto, 'Ualá').catch(err => {
        console.warn('[WebPush] Error notificando Ualá:', err.message);
      });

      if (bot && chatIds.length > 0) {
        const esTransferencia = Boolean(parsed.es_transferencia) || /\b(transferiste|transferencia)\b/i.test(rawText);
        const titulo = esTransferencia ? '🟣 <b>Transferencia automática de Ualá</b>' : '🟣 <b>Gasto automático de Ualá</b>';
        const hint = matchedRule
          ? `\n\n🧠 <i>Categorizado automáticamente por regla ("${escapeHtml(matchedRule.patron)}")</i>`
          : (esTransferencia || categoria === 'Otros')
            ? '\n\n💡 <i>Tocá "✏️ Editar / Categorizar" (o respondé este mensaje) para anotar de qué fue este gasto.</i>'
            : '';
        const iconoPago = metodo_pago === 'Tarjeta_Credito' ? '💳 Tarjeta de Crédito (1 pago)' : '💵 Ualá (Débito / Efectivo)';
        const msg = `${titulo}\n💰 <b>Monto:</b> $${montoNum.toLocaleString('es-AR', { maximumFractionDigits: 2 })}\n📝 <b>Detalle:</b> ${escapeHtml(descripcion)}\n📂 <b>Categoría:</b> ${emojiCat} ${catLimpia} → ${subLimpia}\n💳 <b>Medio:</b> ${iconoPago}${fechaTexto}${hint}`;
        let savedMsgId = false;
        for (const cid of chatIds) {
          const sentMsg = await bot.sendMessage(cid, msg, {
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [[
                { text: '✏️ Editar / Categorizar', callback_data: `edit_gasto_${nuevoGasto.id}` },
                { text: '🗑️ Deshacer', callback_data: `undo_gasto_${nuevoGasto.id}` }
              ]]
            }
          }).catch(err => {
            console.warn('Error notificando Ualá a Telegram:', err.message);
            return null;
          });
          if (!savedMsgId && sentMsg && sentMsg.message_id) {
            savedMsgId = true;
            await deps.pool
              .query('UPDATE webhook_events SET telegram_message_id = $1 WHERE id = $2;', [sentMsg.message_id, webhookEventId])
              .catch(() => {});
          }
        }
      }

      if (webhookUser.whatsapp_phone && isWhatsAppConfigured().configured) {
        const esTransferencia = Boolean(parsed.es_transferencia) || /\b(transferiste|transferencia)\b/i.test(rawText);
        const emojiCat = defaultEmoji(categoria);
        const catLimpia = categoria.replace(/_/g, ' ');
        const subLimpia = subcategoria.replace(/_/g, ' ');
        const waTitulo = esTransferencia ? '🟣 *Transferencia automática de Ualá*' : '🟣 *Gasto automático de Ualá*';
        const waHint = matchedRule
          ? `🧠 Categorizado por regla ("${matchedRule.patron}")`
          : (esTransferencia || categoria === 'Otros')
            ? '💡 Tocá "Categorizar" (o respondé este mensaje) para anotar de qué fue.'
            : '';
        const waFecha = fechaVal
          ? (() => {
              const dt = new Date(fechaVal);
              if (isNaN(dt.getTime())) return '';
              const fStr = dt.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' });
              const hStr = dt.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false });
              return `${fStr} ${hStr} hs`;
            })()
          : '';
        const waRes = await sendWhatsAppExpenseButtons(webhookUser.whatsapp_phone, {
          gasto: nuevoGasto,
          titulo: waTitulo,
          montoArs: montoNum,
          descripcion,
          categoriaLabel: `${emojiCat} ${catLimpia} → ${subLimpia}`,
          medioLabel: metodo_pago === 'Tarjeta_Credito' ? 'Tarjeta de Crédito (1 pago)' : 'Ualá (Débito / Efectivo)',
          fechaTexto: waFecha,
          hint: waHint
        });
        if (waRes.ok && waRes.messageId) {
          await deps.pool
            .query('UPDATE webhook_events SET whatsapp_message_id = $1 WHERE id = $2;', [waRes.messageId, webhookEventId])
            .catch(() => {});
        } else if (!waRes.ok) {
          console.warn('Error notificando Ualá a WhatsApp:', waRes.errorCode, waRes.error);
        }
      }

      return res.status(201).json({
        success: true,
        user_id: targetUserId,
        gasto: nuevoGasto,
        matched_rule: matchedRule ? matchedRule.patron : null
      });
    } catch (persistError) {
      await deps.pool.query('DELETE FROM webhook_events WHERE id = $1;', [webhookEventId]).catch(() => {});
      throw persistError;
    }
  } catch (error) {
    console.error('❌ Error en webhook de Ualá:', error);
    return res.status(500).json({ error: 'Error procesando evento de Ualá', details: error.message });
  }
});

// ============================================================
// ARQ (ex-DolarApp) — Webhook automático + Backfill Inteligente
// ============================================================

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const round4 = (n) => Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;

const ARQ_CURRENCY_META = {
  ARS: { flag: '🇦🇷', symbol: '$' },
  BRL: { flag: '🇧🇷', symbol: 'R$' },
  USD: { flag: '🇺🇸', symbol: 'US$' },
  EUR: { flag: '🇪🇺', symbol: '€' }
};

const ARQ_STATIC_FALLBACK_RATES = {
  BRL: 308.59,
  USD: 1748.74,
  EUR: 1867.44
};
const ARQ_DEFAULT_USD_TO_BRL = 5.6668;
const ARQ_NUM_TOKEN_SRC = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?';
const ARQ_BRL_CONTEXT_REGEX = /\b(pix|brasil|brazil|ltda|mercadinho|variedades|uber do brasil|reales|reais|arq)\b/i;

const normalizeArqCurrency = (cur) => {
  const s = String(cur || '').trim().toUpperCase();
  if (s === 'BRL' || s === 'R$' || s === 'REAL' || s === 'REALES') return 'BRL';
  if (s === 'USD' || s === 'USDC' || s === 'USDS' || s === 'US$' || s === 'DOLAR' || s === 'DOLARES') return 'USD';
  if (s === 'EUR' || s === 'EURC' || s === '€' || s === 'EURO' || s === 'EUROS') return 'EUR';
  return 'ARS';
};

// Rolling 45-min cache of ARS -> USDs conversion emails per user for exact ARS cost matching
const recentArqConversions = new Map();
const ARQ_CONVERSION_TTL_MS = 45 * 60 * 1000;

const recordArqConversion = (userId, { arsAmount, usdAmount, atMs = Date.now() }, poolOverride = undefined) => {
  const ars = Number(arsAmount);
  const usd = Number(usdAmount);
  if (!Number.isFinite(ars) || ars <= 0 || !Number.isFinite(usd) || usd <= 0) return;

  const key = String(userId || 1);
  const now = Date.now();
  const safeAtMs = Number.isFinite(atMs) && atMs > 0 ? atMs : now;
  const list = (recentArqConversions.get(key) || []).filter(c => now - c.atMs <= ARQ_CONVERSION_TTL_MS || Math.abs(safeAtMs - c.atMs) <= ARQ_CONVERSION_TTL_MS);
  list.push({ arsAmount: round2(ars), usdAmount: round2(usd), atMs: safeAtMs });
  recentArqConversions.set(key, list.slice(-120));

  const targetPool = poolOverride !== undefined ? poolOverride : deps.pool;
  if (targetPool && typeof targetPool.query === 'function') {
    const eventIso = new Date(safeAtMs).toISOString();
    targetPool.query(
      `INSERT INTO arq_conversions (user_id, ars_amount, usd_amount, event_at)
       VALUES ($1, $2, $3, $4::timestamptz);`,
      [Number(userId) || 1, round2(ars), round2(usd), eventIso]
    ).catch(() => {});
  }
};

const findMatchingArqConversion = (userId, usdAmount, refMs = Date.now()) => {
  const usd = Number(usdAmount);
  if (!Number.isFinite(usd) || usd <= 0) return null;
  const list = recentArqConversions.get(String(userId || 1)) || [];
  let best = null;
  let bestTimeDiff = Infinity;

  for (const c of list) {
    const timeDiff = Math.abs(c.atMs - refMs);
    if (timeDiff > ARQ_CONVERSION_TTL_MS) continue;
    if (Math.abs(c.usdAmount - usd) <= 0.05 && timeDiff < bestTimeDiff) {
      best = c;
      bestTimeDiff = timeDiff;
    }
  }
  return best;
};

const findMatchingArqConversionDb = async (userId, usdAmount, refMs = Date.now(), poolOverride = undefined) => {
  const memMatch = findMatchingArqConversion(userId, usdAmount, refMs);
  if (memMatch) return memMatch;

  const targetPool = poolOverride !== undefined ? poolOverride : deps.pool;
  const usd = Number(usdAmount);
  if (!targetPool || typeof targetPool.query !== 'function' || !Number.isFinite(usd) || usd <= 0) {
    return null;
  }

  try {
    const refIso = new Date(Number.isFinite(refMs) && refMs > 0 ? refMs : Date.now()).toISOString();
    const res = await targetPool.query(
      `SELECT ars_amount, usd_amount, event_at
       FROM arq_conversions
       WHERE user_id = $1
         AND ABS(usd_amount - $2) <= 0.05
         AND event_at BETWEEN ($3::timestamptz - INTERVAL '45 minutes')
                          AND ($3::timestamptz + INTERVAL '45 minutes')
       ORDER BY ABS(EXTRACT(EPOCH FROM (event_at - $3::timestamptz))) ASC
       LIMIT 1;`,
      [Number(userId) || 1, round2(usd), refIso]
    );
    if (res.rows && res.rows.length > 0) {
      return {
        arsAmount: round2(parseFloat(res.rows[0].ars_amount)),
        usdAmount: round2(parseFloat(res.rows[0].usd_amount)),
        atMs: new Date(res.rows[0].event_at).getTime()
      };
    }
  } catch (_) {}
  return null;
};

/**
 * Extracts { arsAmount, usdAmount } from ARQ internal ARS -> USDs conversion notifications.
 */
const extractArqConversionPair = (text) => {
  const s = String(text || '');
  if (!/(ars\s*(?:→|->|a|to)\s*usd[cs]?|usd[cs]?\s*(?:→|->|a|to)\s*ars|convertiste|conversion)/i.test(s)) {
    return null;
  }
  const arsMatch =
    extractAmountWithPattern(s, new RegExp(`(${ARQ_NUM_TOKEN_SRC})\\s*ARS\\b`, 'i')) ||
    extractAmountWithPattern(s, new RegExp(`(?:ARS|AR\\$)\\s*(${ARQ_NUM_TOKEN_SRC})`, 'i'));

  const usdMatch =
    extractAmountWithPattern(s, new RegExp(`(${ARQ_NUM_TOKEN_SRC})\\s*USD[cs]?\\b`, 'i')) ||
    extractAmountWithPattern(s, new RegExp(`(?:USD[cs]?|US\\$)\\s*(${ARQ_NUM_TOKEN_SRC})`, 'i'));

  if (!arsMatch || !usdMatch) return null;
  return { arsAmount: round2(arsMatch), usdAmount: round2(usdMatch) };
};

/**
 * Filters out non-expense ARQ (ex-DolarApp) emails (deposits, incoming transfers, From/De refunds, ARS->USDs swaps, declines, OTPs, promos).
 */
const shouldIgnoreArqText = (text) => {
  const raw = String(text || '');
  const normalized = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!normalized.trim()) {
    return { ignore: true, reason: 'Texto vacío' };
  }

  const head = normalized.slice(0, 700);

  // Explicit ARQ internal currency conversion (e.g. "ARS → USDs - 58,075.79 ARS + 33.18 USDs")
  if (/(ars\s*(?:→|->|a|to)\s*usd[cs]?|usd[cs]?\s*(?:→|->|a|to)\s*ars)/i.test(head)) {
    return { ignore: true, isConversion: true, reason: 'Conversión interna ARS ↔ USDs' };
  }

  const incomingRegex = /\b(recibiste|te transfirieron|transferencia recibida|deposito recibido|deposit received|you received|money received|ingreso de dinero|acreditacion|acreditamos|cargaste|agregaste saldo|fondeo|reintegro|reembolso|estorno|reversion|devolucion|refund|credit|cashback|rendimiento|rendimientos)\b/;
  if (incomingRegex.test(head)) {
    return { ignore: true, reason: 'Ingreso, depósito, acreditación o devolución' };
  }

  // Incoming/refund ARQ format in EN or ES: "From UBER DO BRASIL ... + 2.29 USDs" / "De Mauro Marcosano + 600.000 ARS"
  if (/(?:^|\s|—)(?:from|de)\s+[a-z0-9]/i.test(head) && (/\+\s*\d/.test(head) || /\b(refund|reembolso|estorno|reversion|devolucion|credit|deposito|recibiste|te transfirieron)\b/.test(head))) {
    return { ignore: true, reason: 'Reembolso o ingreso recibido (From / De)' };
  }

  const declinedRegex = /\b(rechazada|rechazado|declined|failed|fallido|sin saldo|fondos insuficientes|cancelada|anulada|reversada|no se pudo procesar|no pudimos procesar)\b/;
  if (declinedRegex.test(head)) {
    return { ignore: true, reason: 'Pago rechazado, fallido o cancelado' };
  }

  const outgoingRegex = /\b(pagaste|pago pix|pago con pix|enviaste|transferiste|transferencia enviada|transferencia realizada|compra aprobada|consumo aprobado|you sent|payment sent|transfer sent|pix enviado|comprobante de pago|comprobante de transferencia)\b/;
  const isOutgoing = outgoingRegex.test(head);

  const swapRegex = /\b(conversion exitosa|convertiste|cambiaste|compraste usdc|vendiste usdc|compraste dolares|vendiste dolares|swap|exchange completed)\b/;
  if (swapRegex.test(head) && !isOutgoing) {
    return { ignore: true, isConversion: true, reason: 'Conversión interna de moneda entre saldos' };
  }

  const securityOrPromoRegex = /\b(codigo de verificacion|verification code|one-time code|otp|iniciaste sesion|new login|nuevo dispositivo|promocion|newsletter|actualizamos nuestros terminos)\b/;
  if (securityOrPromoRegex.test(head) && !isOutgoing) {
    return { ignore: true, reason: 'Mensaje de seguridad, OTP o promoción' };
  }

  return { ignore: false };
};

const extractAmountWithPattern = (text, regex) => {
  const m = String(text || '').match(regex);
  if (!m) return null;
  const val = normalizeNumberToken(m[1]);
  return val && val > 0 ? val : null;
};

/**
 * Deterministic multi-currency amount extractor for ARQ (ex-DolarApp) emails in ES or EN.
 * Strictly prioritizes BRL > USD > EUR > ARS and safely disambiguates bare `$` amounts.
 */
const extractArqAmountsDeterministic = (rawText, { preferBrl = false } = {}) => {
  const text = String(rawText || '');

  const brlAmount =
    extractAmountWithPattern(text, new RegExp(`R\\$\\s*(${ARQ_NUM_TOKEN_SRC})`, 'i')) ||
    extractAmountWithPattern(text, new RegExp(`\\bBRL\\s*(${ARQ_NUM_TOKEN_SRC})`, 'i')) ||
    extractAmountWithPattern(text, new RegExp(`(${ARQ_NUM_TOKEN_SRC})\\s*BRL\\b`, 'i')) ||
    extractAmountWithPattern(text, new RegExp(`(${ARQ_NUM_TOKEN_SRC})\\s*(?:reales|reais)\\b`, 'i'));

  let usdAmount =
    extractAmountWithPattern(text, new RegExp(`(?:US\\$|U\\$S|\\bUSD[cs]?)\\s*(${ARQ_NUM_TOKEN_SRC})`, 'i')) ||
    extractAmountWithPattern(text, new RegExp(`\\$\\s*(${ARQ_NUM_TOKEN_SRC})\\s*USD[cs]?\\b`, 'i')) ||
    extractAmountWithPattern(text, new RegExp(`(${ARQ_NUM_TOKEN_SRC})\\s*(?:USD[cs]?|d[oó]lares|usdc)\\b`, 'i'));

  const eurAmount =
    extractAmountWithPattern(text, new RegExp(`(?:€|\\bEURc?)\\s*(${ARQ_NUM_TOKEN_SRC})`, 'i')) ||
    extractAmountWithPattern(text, new RegExp(`(${ARQ_NUM_TOKEN_SRC})\\s*EURc?\\b`, 'i'));

  let arsAmount =
    extractAmountWithPattern(text, new RegExp(`(?:\\bARS|AR\\$)\\s*(${ARQ_NUM_TOKEN_SRC})`, 'i')) ||
    extractAmountWithPattern(text, new RegExp(`(${ARQ_NUM_TOKEN_SRC})\\s*(?:ARS|pesos)\\b`, 'i'));

  if (!arsAmount) {
    const bareMatch = text.match(new RegExp(`(?:^|[^A-Za-z$])\\$\\s*(${ARQ_NUM_TOKEN_SRC})(?!\\s*(?:USD[cs]?|BRL|EURc?)\\b)`, 'i'));
    if (bareMatch) {
      const bareVal = normalizeNumberToken(bareMatch[1]);
      const matchesForeign =
        (usdAmount && Math.abs(bareVal - usdAmount) < 0.02) ||
        (brlAmount && Math.abs(bareVal - brlAmount) < 0.02) ||
        (eurAmount && Math.abs(bareVal - eurAmount) < 0.02);

      if (bareVal && bareVal > 0 && !matchesForeign) {
        if (!brlAmount && !usdAmount && !eurAmount) {
          const looksLikeUsdInArq =
            bareVal < 500 && (
              /\$\s*\d+[.,]\d{2}\b/.test(text) ||
              preferBrl ||
              ARQ_BRL_CONTEXT_REGEX.test(text) ||
              /\b(dolarapp|usd|digital)\b/i.test(text)
            );
          if (looksLikeUsdInArq) {
            usdAmount = bareVal;
          } else {
            arsAmount = bareVal;
          }
        } else if (!usdAmount && !brlAmount && bareVal >= 1000) {
          arsAmount = bareVal;
        } else if (bareVal >= 1000 && bareVal > (usdAmount || 0) * 100) {
          arsAmount = bareVal;
        }
      }
    }
  }

  let moneda_origen = null;
  let monto_origen = null;
  let monto_ars = arsAmount || null;
  const monto_usd = usdAmount || null;

  if (brlAmount) {
    moneda_origen = 'BRL';
    monto_origen = brlAmount;
  } else if (usdAmount) {
    moneda_origen = 'USD';
    monto_origen = usdAmount;
  } else if (eurAmount) {
    moneda_origen = 'EUR';
    monto_origen = eurAmount;
  } else if (arsAmount) {
    moneda_origen = 'ARS';
    monto_origen = arsAmount;
    monto_ars = arsAmount;
  }

  return {
    moneda_origen,
    monto_origen,
    monto_ars,
    monto_usd,
    brlAmount: brlAmount || null,
    usdAmount: usdAmount || null,
    eurAmount: eurAmount || null,
    arsAmount: arsAmount || null
  };
};

/**
 * Deterministic multi-currency fallback parser for ARQ (ex-DolarApp) emails when Gemini is unavailable.
 */
const fallbackArqParse = (rawText, explicitAmount, explicitMerchant, options = {}) => {
  const text = String(rawText || '');
  const det = extractArqAmountsDeterministic(text, options);
  let { moneda_origen, monto_origen, monto_ars, monto_usd } = det;

  if (!monto_origen && explicitAmount !== undefined && explicitAmount !== null && explicitAmount !== '') {
    const parsedExp = parseArgentineAmount(explicitAmount);
    if (parsedExp) {
      moneda_origen = 'ARS';
      monto_origen = parsedExp;
      monto_ars = parsedExp;
    }
  }

  if (!monto_origen || monto_origen <= 0) return null;

  const es_transferencia = /\b(transferencia|transferiste|enviaste|pix|you sent|transfer sent|destinatario)\b/i.test(text) || /^(?:to|a)\s+/i.test(text.trim());

  let descripcion = cleanMerchantDescription(explicitMerchant);
  if (!descripcion && text) {
    const labeledMatch = text.match(
      /\b(?:destinatario|comercio|recipient|beneficiario|para|to|a)\s*:?\s+([A-Za-z0-9ÁÉÍÓÚÑáéíóúñ&.\-\s]{2,50}?)(?:\s+(?:con|por|el|en|at|usando|desde|via|cbu|cvu|alias|pix|cuit|cuil|id\.?\s*op|fecha|date|monto|amount|motivo|referencia|saludos|r\$|usd|\$|-\s*\d)|[.,;\n]|$)/i
    );
    const prepMatch = labeledMatch || text.match(
      /\b(?:en|at)\s+([A-Za-z0-9ÁÉÍÓÚÑáéíóúñ&.\-\s]{2,50}?)(?:\s+(?:con|por|el|usando|desde|via|cbu|cvu|alias|pix|cuit|cuil|fecha|date|monto|amount|r\$|usd|\$|-\s*\d)|[.,;\n]|$)/i
    );
    if (prepMatch) {
      descripcion = cleanMerchantDescription(prepMatch[1]);
    }
  }

  if (!descripcion) {
    if (moneda_origen === 'BRL' && /pix/i.test(text)) descripcion = 'Pago PIX ARQ';
    else if (es_transferencia) descripcion = 'Transferencia ARQ';
    else descripcion = 'Consumo ARQ';
  } else if (es_transferencia && !/^(transferencia|pago\s+pix|pix\s+a)/i.test(descripcion)) {
    descripcion = moneda_origen === 'BRL' && /pix/i.test(text)
      ? `PIX a ${descripcion}`
      : `Transferencia a ${descripcion}`;
  }

  const { categoria, subcategoria } = classifyExpenseCategory(`${descripcion} ${text}`);

  return {
    es_gasto: true,
    es_transferencia,
    moneda_origen: moneda_origen || 'ARS',
    monto_origen,
    monto_ars,
    monto_usd,
    descripcion,
    categoria,
    subcategoria,
    fecha: null
  };
};

/**
 * Resolves final ARS amount and travel metadata for an ARQ payment.
 * ALWAYS stores `montoArs` in ARS. For USD expenses in BRL travel context, converts to ARS
 * and sets `monedaOrigen: 'BRL'` with the BRL equivalent so the app shows ARS big & R$ small.
 */
const resolveArqAmounts = async ({
  userId = 1,
  monedaOrigen = 'ARS',
  montoOrigen,
  montoArs,
  montoUsd = null,
  fechaMs = Date.now(),
  preferBrlForUsd = false,
  pool = undefined
}) => {
  const cur = normalizeArqCurrency(monedaOrigen);
  const origNum = Number(montoOrigen) || 0;
  let arsNum = Number(montoArs) || 0;
  const usdHint = Number(montoUsd) || (cur === 'USD' ? origNum : 0);

  if (cur === 'ARS') {
    const finalArs = round2(arsNum > 0 ? arsNum : origNum);
    return {
      montoArs: finalArs,
      monedaOrigen: 'ARS',
      montoOrigen: null,
      cotizacionAplicada: null,
      billeteraViaje: null
    };
  }

  if (origNum <= 0 && arsNum > 0) {
    return {
      montoArs: round2(arsNum),
      monedaOrigen: 'ARS',
      montoOrigen: null,
      cotizacionAplicada: null,
      billeteraViaje: null
    };
  }

  // Match exact ARS debit from a recent internal "ARS -> USDs" conversion email (memory + DB)
  if (arsNum <= 0 && usdHint > 0) {
    const cachedConv = await findMatchingArqConversionDb(userId, usdHint, fechaMs, pool);
    if (cachedConv) {
      arsNum = cachedConv.arsAmount;
    }
  }

  let payload = null;
  if (deps.getCachedTravelRatesPayload) {
    try {
      payload = await deps.getCachedTravelRatesPayload(false);
    } catch (err) {
      console.warn('[ARQ Webhook] Error obteniendo cotización en vivo, usando fallback:', err.message);
    }
  }

  const getRate = (targetCur) => {
    if (payload && deps.resolveTravelRate) {
      const resolved = Number(deps.resolveTravelRate(payload, targetCur, 'ARQ'));
      if (Number.isFinite(resolved) && resolved > 0) return resolved;
    }
    return ARQ_STATIC_FALLBACK_RATES[targetCur] || 1;
  };

  const brlRate = getRate('BRL');
  const usdRate = getRate('USD');
  const eurRate = getRate('EUR');
  const usdToBrl = (Number(payload?.meta?.usdToBrl) > 0)
    ? Number(payload.meta.usdToBrl)
    : (brlRate > 0 ? usdRate / brlRate : ARQ_DEFAULT_USD_TO_BRL);

  if (cur === 'BRL') {
    const finalArs = round2(arsNum > 0 ? arsNum : origNum * brlRate);
    return {
      montoArs: finalArs,
      monedaOrigen: 'BRL',
      montoOrigen: round2(origNum),
      cotizacionAplicada: round4(finalArs / origNum),
      billeteraViaje: 'ARQ'
    };
  }

  if (cur === 'USD') {
    const finalArs = round2(arsNum > 0 ? arsNum : origNum * usdRate);
    if (preferBrlForUsd) {
      const brlEquiv = round2(origNum * usdToBrl) || round2(finalArs / brlRate);
      if (brlEquiv > 0) {
        return {
          montoArs: finalArs,
          monedaOrigen: 'BRL',
          montoOrigen: brlEquiv,
          cotizacionAplicada: round4(finalArs / brlEquiv),
          billeteraViaje: 'ARQ'
        };
      }
    }
    // User explicitly prefers ARS over USD as the displayed currency
    return {
      montoArs: finalArs,
      monedaOrigen: 'ARS',
      montoOrigen: null,
      cotizacionAplicada: null,
      billeteraViaje: null
    };
  }

  // EUR
  const finalArs = round2(arsNum > 0 ? arsNum : origNum * eurRate);
  return {
    montoArs: finalArs,
    monedaOrigen: 'EUR',
    montoOrigen: round2(origNum),
    cotizacionAplicada: round4(finalArs / origNum),
    billeteraViaje: 'ARQ'
  };
};

const parseArqWithGemini = async (rawText, userId = 1) => {
  const modelFactory = deps.getArqGeminiModel || deps.getGeminiModel;
  if (!modelFactory) return null;
  const candidates = deps.modelCandidates || ['gemini-2.5-flash', 'gemini-flash-latest'];

  const prompt = `Analizá este correo automático de ARQ (antes DolarApp, Argentina) en español o inglés y respondé ÚNICAMENTE con un JSON válido (sin markdown ni \`\`\`):
Texto recibido: "${rawText.slice(0, 1800)}"

REGLAS CRÍTICAS DEL FORMATO REAL DE ARQ:
1. "es_gasto":
   - FALSE si es una conversión interna ("ARS → USDs", "ARS -> USDs", "USDs → ARS", swap ARS<->USDc/USDs).
   - FALSE si es un reembolso o ingreso ("From UBER DO BRASIL ... + 2.29 USDs", "De Mauro Marcosano + 600.000 ARS", "Recibiste", "Deposit received", "refund").
   - FALSE si es pago rechazado, OTP/seguridad o promoción.
   - TRUE para toda transferencia saliente, pago PIX o compra saliente.
2. Si el correo muestra AMBOS montos en "USDs" y "BRL" (ej: "- 174,91 USDs / - 990 BRL"):
   - "moneda_origen": "BRL"
   - "monto_origen": 990
   - "monto_usd": 174.91
3. Si el correo muestra "USDs", "USDc" o "$" con decimales tipo "$174.91" en contexto ARQ:
   - "moneda_origen": "USD"
   - "monto_origen": 174.91
   - "monto_usd": 174.91
4. "monto_ars": número float positivo en ARS SOLO si el correo informa explícitamente "ARS" o "pesos"; si no, null.
5. "descripcion": nombre limpio del destinatario, comercio o concepto (2 a 5 palabras, primera letra en mayúscula).
6. "categoria" y "subcategoria": elegidas estrictamente de tus categorías disponibles.
7. "es_transferencia": true si es transferencia o PIX enviado, false si es compra en comercio.
8. "fecha": "YYYY-MM-DD" si el correo muestra una fecha explícita de la operación, o null.

Formato exacto:
{"es_gasto":true,"es_transferencia":true,"moneda_origen":"BRL","monto_origen":990,"monto_usd":174.91,"monto_ars":null,"descripcion":"Ezequiel Agencia E Turismo","categoria":"Ocio_y_Relaciones","subcategoria":"Salidas_Varias","fecha":null}`;

  for (const modelName of candidates) {
    try {
      const model = await modelFactory(modelName, userId);
      const result = await model.generateContent(prompt);
      let jsonText = result.response.text();
      jsonText = jsonText.replace(/```json/gi, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(jsonText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed.gastos)) {
        if (parsed.es_gasto === false || typeof parsed.descripcion === 'string') {
          return parsed;
        }
      }
    } catch (err) {
      console.warn(`[ARQ Webhook] Modelo ${modelName} falló:`, err.message);
    }
  }
  return null;
};

/**
 * Checks whether an unlinked matching expense already exists in `gastos` within ±48h of the ARQ email date.
 */
const findExistingDuplicateGasto = async (
  pool,
  userId,
  { montoArs, monedaOrigen = 'ARS', montoOrigen = null, fechaIso = null, isBackfill = false }
) => {
  if (!pool || typeof pool.query !== 'function') return null;
  const refDate = fechaIso || new Date().toISOString();
  const cur = normalizeArqCurrency(monedaOrigen);
  const origNum = Number(montoOrigen) || 0;
  const arsNum = Number(montoArs) || 0;
  if (origNum <= 0 && arsNum <= 0) return null;

  const candRes = await pool.query(
    `SELECT g.id, g.descripcion, g.monto, g.fecha, g.moneda_origen, g.monto_origen, g.billetera_viaje, g.origen
     FROM gastos g
     WHERE g.user_id = $1
       AND g.fecha BETWEEN (($2::timestamptz AT TIME ZONE 'UTC') - INTERVAL '48 hours')
                       AND (($2::timestamptz AT TIME ZONE 'UTC') + INTERVAL '48 hours')
       AND NOT EXISTS (
         SELECT 1 FROM webhook_events we
         WHERE we.gasto_id = g.id
           AND we.user_id = $1
           AND we.source LIKE 'arq%'
       )
     ORDER BY ABS(EXTRACT(EPOCH FROM (g.fecha - ($2::timestamptz AT TIME ZONE 'UTC')))) ASC
     LIMIT 50;`,
    [userId, refDate]
  );

  const arsTolerance = isBackfill || cur !== 'ARS' ? 0.05 : 0.03;

  let bestMatch = null;
  let bestScore = Infinity;

  for (const g of candRes.rows || []) {
    const gCur = normalizeArqCurrency(g.moneda_origen || 'ARS');
    const gOrig = Number(g.monto_origen) || 0;
    const gArs = Number(g.monto) || 0;

    let matched = false;
    let relDiff = Infinity;

    if (cur !== 'ARS' && origNum > 0 && gCur === cur && gOrig > 0) {
      const absDiff = Math.abs(gOrig - origNum);
      relDiff = absDiff / Math.max(gOrig, origNum);
      if (absDiff <= 0.15 || relDiff <= 0.025) {
        matched = true;
      }
    }

    if (!matched && arsNum > 0 && gArs > 0) {
      const arsRelDiff = Math.abs(gArs - arsNum) / Math.max(gArs, arsNum);
      if (arsRelDiff <= arsTolerance) {
        matched = true;
        relDiff = Math.min(relDiff, arsRelDiff);
      }
    }

    if (matched) {
      const dateDiffMs = Math.abs(new Date(g.fecha).getTime() - new Date(refDate).getTime());
      const score = relDiff + (Number.isFinite(dateDiffMs) ? dateDiffMs / (1000 * 60 * 60 * 48) * 0.01 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestMatch = g;
      }
    }
  }

  return bestMatch;
};

router.post('/arq', async (req, res) => {
  const providedSecret = extractWebhookSecret(req);
  if (!providedSecret) {
    return res.status(401).json({ error: 'Webhook secret inválido o faltante' });
  }

  try {
    if (deps.ensureDBReady) {
      await deps.ensureDBReady();
    }
    if (!deps.pool) {
      return res.status(503).json({ error: 'Base de datos no disponible' });
    }

    const webhookUser = await getUserByWebhookSecret(deps.pool, providedSecret);
    if (!webhookUser) {
      return res.status(401).json({ error: 'Webhook secret inválido o faltante' });
    }
    const targetUserId = webhookUser.id || 1;

    const normalizedInput = normalizePayload(req.body);
    const hasExplicitSource = req.body && typeof req.body === 'object' && typeof req.body.source === 'string' && req.body.source.trim();
    const source = hasExplicitSource ? normalizedInput.source : 'arq_gmail';
    const { rawText, amount, merchant, eventId, fecha } = normalizedInput;
    const checkExisting = req.body && typeof req.body === 'object' ? req.body.check_existing !== false : true;
    const isBackfill = Boolean(req.body && typeof req.body === 'object' && req.body.backfill);

    if (!rawText) {
      return res.status(400).json({ error: 'Payload vacío' });
    }

    const filterCheck = shouldIgnoreArqText(rawText);
    if (filterCheck.ignore) {
      if (filterCheck.isConversion) {
        const pair = extractArqConversionPair(rawText);
        if (pair) {
          const convAtMs = fecha ? (new Date(fecha).getTime() || Date.now()) : Date.now();
          recordArqConversion(targetUserId, { ...pair, atMs: convAtMs });
          return res.status(200).json({ ignored: true, conversion_cached: true, reason: filterCheck.reason });
        }
      }
      return res.status(200).json({ ignored: true, reason: filterCheck.reason });
    }

    const userTravelCurrency = String(webhookUser?.travel_config?.currency || '').toUpperCase();
    const preferBrlForUsd =
      userTravelCurrency === 'BRL' ||
      ARQ_BRL_CONTEXT_REGEX.test(`${rawText} ${merchant || ''}`);

    const detAmounts = extractArqAmountsDeterministic(rawText, { preferBrl: preferBrlForUsd });

    let parsed = await parseArqWithGemini(rawText, targetUserId);
    if (parsed && parsed.es_gasto === false) {
      return res.status(200).json({ ignored: true, reason: 'Clasificado como no-gasto por IA' });
    }

    if (!parsed) {
      parsed = fallbackArqParse(rawText, amount, merchant, { preferBrl: preferBrlForUsd });
    } else if (merchant && (!parsed.descripcion || /^(consumo|transferencia)\s+arq$/i.test(parsed.descripcion))) {
      parsed.descripcion = cleanMerchantDescription(merchant) || parsed.descripcion;
    }

    if (!parsed) {
      return res.status(200).json({ ignored: true, reason: 'No se detectó un monto de gasto válido' });
    }

    // Strict precedence: deterministic currency/amount extraction ALWAYS beats Gemini
    const resolvedMoneda = detAmounts.moneda_origen || parsed.moneda_origen || 'ARS';
    const rawOrigAmount = detAmounts.monto_origen ?? parseArgentineAmount(parsed.monto_origen ?? parsed.monto ?? amount);
    const rawArsAmount = detAmounts.monto_ars !== null
      ? detAmounts.monto_ars
      : (parsed.monto_ars !== undefined && parsed.monto_ars !== null ? parseArgentineAmount(parsed.monto_ars) : null);
    const rawUsdHint = detAmounts.monto_usd !== null
      ? detAmounts.monto_usd
      : (parsed.monto_usd !== undefined && parsed.monto_usd !== null ? parseArgentineAmount(parsed.monto_usd) : null);

    if ((!rawOrigAmount || rawOrigAmount <= 0) && (!rawArsAmount || rawArsAmount <= 0)) {
      return res.status(200).json({ ignored: true, reason: 'No se detectó un monto de gasto válido' });
    }

    const fechaVal =
      parseUalaDateToUtcIso(rawText, fecha) ||
      normalizeDateInput(parsed.fecha) ||
      normalizeDateInput(fecha);
    const fechaMs = fechaVal ? (new Date(fechaVal).getTime() || Date.now()) : Date.now();

    const resolvedAmounts = await resolveArqAmounts({
      userId: targetUserId,
      monedaOrigen: resolvedMoneda,
      montoOrigen: rawOrigAmount,
      montoArs: rawArsAmount,
      montoUsd: rawUsdHint,
      fechaMs,
      preferBrlForUsd,
      pool: deps.pool
    });

    if (!resolvedAmounts.montoArs || resolvedAmounts.montoArs <= 0) {
      return res.status(200).json({ ignored: true, reason: 'No se pudo determinar un monto válido en ARS' });
    }

    const originalDescripcion = (parsed.descripcion || cleanMerchantDescription(merchant) || 'Consumo ARQ').trim();
    let descripcion = originalDescripcion;
    let categoria = parsed.categoria || 'Otros';
    let subcategoria = parsed.subcategoria || 'Otros';

    const matchedRule = await findMatchingRule(deps.pool, rawText, originalDescripcion, targetUserId);
    if (matchedRule) {
      categoria = matchedRule.categoria;
      subcategoria = matchedRule.subcategoria || 'Otros';
      if (matchedRule.descripcion_override) {
        descripcion = matchedRule.descripcion_override;
      }
    }

    const eventHash = buildEventHash({
      source: 'arq',
      eventId,
      monto: resolvedAmounts.montoArs,
      descripcion: originalDescripcion
    });

    // Capa 1 de deduplicación: por ID de mensaje / hash de evento
    const dedupRes = await deps.pool.query(
      `INSERT INTO webhook_events (user_id, event_hash, source, raw_text)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, event_hash) DO NOTHING
       RETURNING id;`,
      [targetUserId, eventHash, source, rawText.slice(0, 2000)]
    );

    if (dedupRes.rows.length === 0) {
      return res.status(200).json({ duplicate: true, message: 'Gasto ARQ ya procesado anteriormente' });
    }

    const webhookEventId = dedupRes.rows[0].id;

    try {
      // Capa 2 de deduplicación inteligente: compara contra gastos ya anotados en DB (±48h, misma moneda o ±5% ARS)
      if (checkExisting) {
        const matchedExisting = await findExistingDuplicateGasto(deps.pool, targetUserId, {
          montoArs: resolvedAmounts.montoArs,
          monedaOrigen: resolvedAmounts.monedaOrigen,
          montoOrigen: resolvedAmounts.montoOrigen,
          fechaIso: fechaVal,
          isBackfill
        });

        if (matchedExisting) {
          await deps.pool.query(
            'UPDATE webhook_events SET gasto_id = $1 WHERE id = $2;',
            [matchedExisting.id, webhookEventId]
          );
          return res.status(200).json({
            duplicate: true,
            matched_existing: true,
            matched_gasto: {
              id: matchedExisting.id,
              descripcion: matchedExisting.descripcion,
              monto: Number(matchedExisting.monto),
              fecha: matchedExisting.fecha,
              moneda_origen: matchedExisting.moneda_origen,
              monto_origen: matchedExisting.monto_origen !== null ? Number(matchedExisting.monto_origen) : null
            },
            message: 'Gasto ya anotado previamente en tu app'
          });
        }
      }

      let chatIds = [];
      if (webhookUser.telegram_chat_id) {
        chatIds = [Number(webhookUser.telegram_chat_id)];
      } else if (targetUserId === 1 && deps.obtenerChatIdsNotificaciones) {
        chatIds = await deps.obtenerChatIdsNotificaciones();
      }
      const chatId = chatIds[0] || 0;
      const bot = deps.getBot ? deps.getBot() : null;

      const pendienteRevisionArq = !matchedRule;
      const gastoRes = await deps.pool.query(
        `INSERT INTO gastos (user_id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, fecha, moneda_origen, monto_origen, cotizacion_aplicada, billetera_viaje, origen, pendiente_revision)
         VALUES ($1, $2, $3, $4, $5, $6, 'Debito_Efectivo', COALESCE(($7::timestamptz AT TIME ZONE 'UTC'), CURRENT_TIMESTAMP), $8, $9, $10, $11, 'arq', $12)
         RETURNING *;`,
        [
          targetUserId,
          chatId,
          resolvedAmounts.montoArs,
          descripcion,
          categoria,
          subcategoria,
          fechaVal,
          resolvedAmounts.monedaOrigen,
          resolvedAmounts.montoOrigen,
          resolvedAmounts.cotizacionAplicada,
          resolvedAmounts.billeteraViaje,
          pendienteRevisionArq
        ]
      );
      const nuevoGasto = gastoRes.rows[0];

      await deps.pool.query('UPDATE webhook_events SET gasto_id = $1 WHERE id = $2;', [nuevoGasto.id, webhookEventId]);

      if (deps.appendGastoToSheets) {
        deps.appendGastoToSheets(nuevoGasto, webhookUser.google_sheet_id || null);
      }
      if (deps.onGastoCreated) {
        deps.onGastoCreated(targetUserId, nuevoGasto.categoria);
      }
      if (!isBackfill) {
        sendNewExpensePush(deps.pool, targetUserId, nuevoGasto, 'ARQ').catch(err => {
          console.warn('[WebPush] Error notificando ARQ:', err.message);
        });
      }

      if (bot && chatIds.length > 0) {
        const emojiCat = defaultEmoji(categoria);
        const catLimpia = categoria.replace(/_/g, ' ');
        const subLimpia = subcategoria.replace(/_/g, ' ');
        const esTransferencia = Boolean(parsed.es_transferencia) || /\b(transferiste|transferencia|pix|enviaste|you sent)\b/i.test(rawText);
        const titulo = esTransferencia
          ? '🟢 <b>Transferencia automática de ARQ</b>'
          : '🟢 <b>Gasto automático de ARQ</b>';

        let fechaTexto = '';
        if (fechaVal) {
          const dt = new Date(fechaVal);
          if (!isNaN(dt.getTime())) {
            const fStr = dt.toLocaleDateString('es-AR', {
              timeZone: 'America/Argentina/Buenos_Aires',
              day: '2-digit',
              month: '2-digit',
              year: 'numeric'
            });
            const hStr = dt.toLocaleTimeString('es-AR', {
              timeZone: 'America/Argentina/Buenos_Aires',
              hour: '2-digit',
              minute: '2-digit',
              hour12: false
            });
            fechaTexto = `\n📅 <b>Fecha:</b> ${fStr} ${hStr} hs`;
          }
        }

        let origenTexto = '';
        if (resolvedAmounts.monedaOrigen !== 'ARS' && resolvedAmounts.montoOrigen) {
          const curMeta = ARQ_CURRENCY_META[resolvedAmounts.monedaOrigen] || { flag: '🌍', symbol: resolvedAmounts.monedaOrigen };
          const origFmt = resolvedAmounts.montoOrigen.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          const rateFmt = resolvedAmounts.cotizacionAplicada
            ? ` · Cotiz. $${resolvedAmounts.cotizacionAplicada.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : '';
          origenTexto = `\n${curMeta.flag} <b>Original:</b> ${curMeta.symbol} ${origFmt} · ARQ${rateFmt}`;
        }

        const hint = matchedRule
          ? `\n\n🧠 <i>Categorizado automáticamente por regla ("${escapeHtml(matchedRule.patron)}")</i>`
          : (esTransferencia || categoria === 'Otros')
            ? '\n\n💡 <i>Tocá "✏️ Editar / Categorizar" (o respondé este mensaje) para anotar de qué fue este gasto.</i>'
            : '';

        const msg = `${titulo}\n💰 <b>Monto:</b> $${resolvedAmounts.montoArs.toLocaleString('es-AR', { maximumFractionDigits: 2 })}${origenTexto}\n📝 <b>Detalle:</b> ${escapeHtml(descripcion)}\n📂 <b>Categoría:</b> ${emojiCat} ${catLimpia} → ${subLimpia}\n💳 <b>Medio:</b> ARQ (Débito / Transferencia)${fechaTexto}${hint}`;

        let savedMsgId = false;
        for (const cid of chatIds) {
          const sentMsg = await bot.sendMessage(cid, msg, {
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [[
                { text: '✏️ Editar / Categorizar', callback_data: `edit_gasto_${nuevoGasto.id}` },
                { text: '🗑️ Deshacer', callback_data: `undo_gasto_${nuevoGasto.id}` }
              ]]
            }
          }).catch(err => {
            console.warn('Error notificando ARQ a Telegram:', err.message);
            return null;
          });
          if (!savedMsgId && sentMsg && sentMsg.message_id) {
            savedMsgId = true;
            await deps.pool
              .query('UPDATE webhook_events SET telegram_message_id = $1 WHERE id = $2;', [sentMsg.message_id, webhookEventId])
              .catch(() => {});
          }
        }
      }

      if (webhookUser.whatsapp_phone && isWhatsAppConfigured().configured) {
        const emojiCat = defaultEmoji(categoria);
        const catLimpia = categoria.replace(/_/g, ' ');
        const subLimpia = subcategoria.replace(/_/g, ' ');
        const esTransferencia = Boolean(parsed.es_transferencia) || /\b(transferiste|transferencia|pix|enviaste|you sent)\b/i.test(rawText);
        const waTitulo = esTransferencia
          ? '🟢 *Transferencia automática de ARQ*'
          : '🟢 *Gasto automático de ARQ*';

        let waFecha = '';
        if (fechaVal) {
          const dt = new Date(fechaVal);
          if (!isNaN(dt.getTime())) {
            const fStr = dt.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric' });
            const hStr = dt.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false });
            waFecha = `${fStr} ${hStr} hs`;
          }
        }

        let waOrigen = '';
        if (resolvedAmounts.monedaOrigen !== 'ARS' && resolvedAmounts.montoOrigen) {
          const curMeta = ARQ_CURRENCY_META[resolvedAmounts.monedaOrigen] || { flag: '🌍', symbol: resolvedAmounts.monedaOrigen };
          const origFmt = resolvedAmounts.montoOrigen.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          const rateFmt = resolvedAmounts.cotizacionAplicada
            ? ` · Cotiz. $${resolvedAmounts.cotizacionAplicada.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : '';
          waOrigen = `${curMeta.flag} *Original:* ${curMeta.symbol} ${origFmt} · ARQ${rateFmt}`;
        }

        const waHint = matchedRule
          ? `🧠 Categorizado por regla ("${matchedRule.patron}")`
          : (esTransferencia || categoria === 'Otros')
            ? '💡 Tocá "Categorizar" (o respondé este mensaje) para anotar de qué fue.'
            : '';

        const waRes = await sendWhatsAppExpenseButtons(webhookUser.whatsapp_phone, {
          gasto: nuevoGasto,
          titulo: waTitulo,
          montoArs: resolvedAmounts.montoArs,
          origenTexto: waOrigen,
          descripcion,
          categoriaLabel: `${emojiCat} ${catLimpia} → ${subLimpia}`,
          medioLabel: 'ARQ (Débito / Transferencia)',
          fechaTexto: waFecha,
          hint: waHint
        });
        if (waRes.ok && waRes.messageId) {
          await deps.pool
            .query('UPDATE webhook_events SET whatsapp_message_id = $1 WHERE id = $2;', [waRes.messageId, webhookEventId])
            .catch(() => {});
        } else if (!waRes.ok) {
          console.warn('Error notificando ARQ a WhatsApp:', waRes.errorCode, waRes.error);
        }
      }

      return res.status(201).json({
        success: true,
        user_id: targetUserId,
        gasto: nuevoGasto,
        matched_rule: matchedRule ? matchedRule.patron : null
      });
    } catch (persistError) {
      await deps.pool.query('DELETE FROM webhook_events WHERE id = $1;', [webhookEventId]).catch(() => {});
      throw persistError;
    }
  } catch (error) {
    console.error('❌ Error en webhook de ARQ:', error);
    return res.status(500).json({ error: 'Error procesando evento de ARQ', details: error.message });
  }
});

// ============================================================
// META WHATSAPP CLOUD API — Verificación y Categorización 2-Way
// ============================================================

router.get('/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expected = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();

  if (mode === 'subscribe' && expected && token && safeTimingEqual(String(token), expected)) {
    return res.status(200).send(String(challenge || ''));
  }
  return res.status(403).send('Forbidden');
});

const categorizeGastoFromReply = async (userId, gastoRow, replyText) => {
  const cleanText = String(replyText || '').trim();
  let nextDesc = cleanText.charAt(0).toUpperCase() + cleanText.slice(1);
  let nextCat = 'Otros';
  let nextSub = 'Otros';

  if (deps.getGeminiModel) {
    const candidates = deps.modelCandidates || ['gemini-2.5-flash', 'gemini-flash-latest'];
    const prompt = `El usuario respondió con el motivo de un gasto ya guardado para categorizarlo:
- Detalle original: "${gastoRow.descripcion}"
- Monto: $${gastoRow.monto}
- Respuesta del usuario: "${cleanText}"

Respondé ÚNICAMENTE con un JSON válido (sin markdown):
{"descripcion":"Descripción limpia (2-5 palabras)","categoria":"...","subcategoria":"..."}`;

    for (const modelName of candidates) {
      try {
        const model = await deps.getGeminiModel(modelName, userId);
        const result = await model.generateContent(prompt);
        const raw = result.response.text().replace(/```json/gi, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(raw);
        if (parsed && parsed.categoria) {
          nextDesc = (parsed.descripcion || nextDesc).trim();
          nextCat = parsed.categoria;
          nextSub = parsed.subcategoria || 'Otros';
          return { descripcion: nextDesc, categoria: nextCat, subcategoria: nextSub };
        }
      } catch (_) {}
    }
  }

  const heuristic = classifyExpenseCategory(cleanText);
  return {
    descripcion: nextDesc,
    categoria: heuristic.categoria || 'Otros',
    subcategoria: heuristic.subcategoria || 'Otros'
  };
};

router.post('/whatsapp', async (req, res) => {
  try {
    if (deps.ensureDBReady) await deps.ensureDBReady();
    if (!deps.pool) return res.sendStatus(200);

    const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];
    const incomingMessages = [];
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const ch of changes) {
        const msgs = Array.isArray(ch?.value?.messages) ? ch.value.messages : [];
        for (const m of msgs) incomingMessages.push(m);
      }
    }

    if (incomingMessages.length === 0) {
      return res.sendStatus(200);
    }

    const usersRes = await deps.pool.query(
      `SELECT id, username, display_name, whatsapp_phone, travel_config, google_sheet_id
       FROM users
       WHERE whatsapp_phone IS NOT NULL;`
    );

    for (const msg of incomingMessages) {
      const fromPhone = normalizeWhatsappPhone(msg.from);
      if (!fromPhone) continue;

      const waUser = usersRes.rows.find(u => phonesMatch(u.whatsapp_phone, fromPhone));
      if (!waUser) {
        await sendWhatsAppText(
          fromPhone,
          '👋 Este número todavía no está vinculado a ninguna cuenta en Mi Billetera Virtual.\n\nCargalo en la app → *Conexiones → WhatsApp Bot*.'
        );
        continue;
      }

      const userId = waUser.id;

      // 1. Respuesta a botón interactivo
      if (msg.type === 'interactive' && msg.interactive?.button_reply?.id) {
        const btnId = String(msg.interactive.button_reply.id);

        if (btnId.startsWith('edit_gasto_')) {
          const gastoId = parseInt(btnId.replace('edit_gasto_', ''), 10);
          const gRes = await deps.pool.query(
            'SELECT id, descripcion, monto FROM gastos WHERE id = $1 AND user_id = $2 LIMIT 1;',
            [gastoId, userId]
          );
          if (gRes.rows.length === 0) {
            await sendWhatsAppText(fromPhone, '⚠️ Ese gasto ya no existe.');
            continue;
          }
          const g = gRes.rows[0];
          await deps.pool.query(
            `INSERT INTO whatsapp_pending_edits (phone, user_id, gasto_id, created_at)
             VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
             ON CONFLICT (phone) DO UPDATE SET user_id = EXCLUDED.user_id, gasto_id = EXCLUDED.gasto_id, created_at = CURRENT_TIMESTAMP;`,
            [fromPhone, userId, gastoId]
          );
          await sendWhatsAppText(
            fromPhone,
            `✏️ *¿De qué fue este gasto?*\n💰 $${Number(g.monto).toLocaleString('es-AR', { maximumFractionDigits: 2 })} — _${g.descripcion}_\n\nEscribime el motivo (ej: *Cena playa* o *Supermercado*) y lo categorizo.`
          );
          continue;
        }

        if (btnId.startsWith('undo_gasto_')) {
          const gastoId = parseInt(btnId.replace('undo_gasto_', ''), 10);
          const delRes = await deps.pool.query(
            'DELETE FROM gastos WHERE id = $1 AND user_id = $2 RETURNING monto, descripcion;',
            [gastoId, userId]
          );
          await deps.pool.query('DELETE FROM whatsapp_pending_edits WHERE phone = $1 AND gasto_id = $2;', [fromPhone, gastoId]).catch(() => {});
          if (delRes.rows.length === 0) {
            await sendWhatsAppText(fromPhone, '⚠️ Ese gasto ya había sido eliminado.');
          } else {
            const d = delRes.rows[0];
            await sendWhatsAppText(fromPhone, `🗑️ *Gasto eliminado:*\n$${Number(d.monto).toLocaleString('es-AR', { maximumFractionDigits: 2 })} — ${d.descripcion}`);
          }
          continue;
        }
      }

      if (msg.type !== 'text' || !msg.text?.body) continue;
      const bodyText = String(msg.text.body).trim();
      const lowerText = bodyText.toLowerCase();

      // 2. Comandos simples (sirven también para mantener activa la ventana de 24h)
      if (lowerText === 'hola' || lowerText === '/start' || lowerText === 'ayuda') {
        await sendWhatsAppText(
          fromPhone,
          `¡Hola ${waUser.display_name || waUser.username}! 👋\n\nDesde acá recibís tus gastos automáticos de ARQ y Ualá para categorizarlos tocando *Categorizar* o respondiendo el mensaje.\n\n📌 También podés escribir:\n• *hoy* — gastos del día\n• *resumen* — total del mes\n• *deshacer* — borrar último gasto\n• O un gasto directo (ej: *5000 kiosco*)`
        );
        continue;
      }

      if (lowerText === 'hoy' || lowerText === '/hoy') {
        const q = await deps.pool.query(
          `SELECT categoria, SUM(monto) as total
           FROM gastos
           WHERE user_id = $1
             AND (fecha AT TIME ZONE 'America/Argentina/Buenos_Aires')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
           GROUP BY categoria
           ORDER BY total DESC;`,
          [userId]
        );
        if (q.rows.length === 0) {
          await sendWhatsAppText(fromPhone, '☀️ No tenés gastos registrados hoy.');
        } else {
          let tot = 0;
          const lines = q.rows.map(r => {
            const m = Number(r.total) || 0;
            tot += m;
            return `• ${defaultEmoji(r.categoria)} ${String(r.categoria).replace(/_/g, ' ')}: $${m.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;
          });
          await sendWhatsAppText(fromPhone, `☀️ *Gastos de hoy:*\n\n${lines.join('\n')}\n\n💰 *Total:* $${tot.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`);
        }
        continue;
      }

      if (lowerText === 'resumen' || lowerText === '/resumen') {
        const q = await deps.pool.query(
          `SELECT categoria, SUM(monto) as total
           FROM gastos
           WHERE user_id = $1
             AND EXTRACT(MONTH FROM fecha AT TIME ZONE 'America/Argentina/Buenos_Aires') = EXTRACT(MONTH FROM CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires')
             AND EXTRACT(YEAR FROM fecha AT TIME ZONE 'America/Argentina/Buenos_Aires') = EXTRACT(YEAR FROM CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires')
           GROUP BY categoria
           ORDER BY total DESC;`,
          [userId]
        );
        if (q.rows.length === 0) {
          await sendWhatsAppText(fromPhone, '📊 Todavía no tenés gastos este mes.');
        } else {
          let tot = 0;
          const lines = q.rows.map(r => {
            const m = Number(r.total) || 0;
            tot += m;
            return `• ${defaultEmoji(r.categoria)} ${String(r.categoria).replace(/_/g, ' ')}: $${m.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;
          });
          await sendWhatsAppText(fromPhone, `📊 *Resumen del mes:*\n\n${lines.join('\n')}\n\n💰 *Total:* $${tot.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`);
        }
        continue;
      }

      if (lowerText === 'deshacer' || lowerText === '/deshacer') {
        const del = await deps.pool.query(
          `DELETE FROM gastos
           WHERE id = (SELECT id FROM gastos WHERE user_id = $1 ORDER BY fecha DESC, id DESC LIMIT 1)
           RETURNING monto, descripcion;`,
          [userId]
        );
        if (del.rows.length === 0) {
          await sendWhatsAppText(fromPhone, 'No encontré ningún gasto reciente para borrar.');
        } else {
          await sendWhatsAppText(fromPhone, `🗑️ *Gasto eliminado:*\n$${Number(del.rows[0].monto).toLocaleString('es-AR', { maximumFractionDigits: 2 })} — ${del.rows[0].descripcion}`);
        }
        continue;
      }

      // 3. Respuesta a mensaje citado (context.id) o edición pendiente (botón Categorizar)
      let targetGastoId = null;
      if (msg.context?.id) {
        const ctxRes = await deps.pool.query(
          'SELECT gasto_id FROM webhook_events WHERE whatsapp_message_id = $1 AND user_id = $2 AND gasto_id IS NOT NULL LIMIT 1;',
          [msg.context.id, userId]
        );
        if (ctxRes.rows[0]?.gasto_id) targetGastoId = ctxRes.rows[0].gasto_id;
      }
      if (!targetGastoId) {
        const pendRes = await deps.pool.query(
          'SELECT gasto_id FROM whatsapp_pending_edits WHERE phone = $1 AND user_id = $2 LIMIT 1;',
          [fromPhone, userId]
        );
        if (pendRes.rows[0]?.gasto_id) targetGastoId = pendRes.rows[0].gasto_id;
      }

      if (targetGastoId) {
        const gRes = await deps.pool.query('SELECT id, descripcion, monto FROM gastos WHERE id = $1 AND user_id = $2 LIMIT 1;', [targetGastoId, userId]);
        await deps.pool.query('DELETE FROM whatsapp_pending_edits WHERE phone = $1;', [fromPhone]).catch(() => {});
        if (gRes.rows.length > 0) {
          const updated = await categorizeGastoFromReply(userId, gRes.rows[0], bodyText);
          await deps.pool.query(
            'UPDATE gastos SET descripcion = $1, categoria = $2, subcategoria = $3, pendiente_revision = false WHERE id = $4 AND user_id = $5;',
            [updated.descripcion, updated.categoria, updated.subcategoria, targetGastoId, userId]
          );
          await sendWhatsAppText(
            fromPhone,
            `✅ *Gasto categorizado*\n📝 *Detalle:* ${updated.descripcion}\n📂 *Categoría:* ${defaultEmoji(updated.categoria)} ${updated.categoria.replace(/_/g, ' ')} → ${updated.subcategoria.replace(/_/g, ' ')}\n💰 *Monto:* $${Number(gRes.rows[0].monto).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`
          );
          continue;
        }
      }

      // 4. Registro manual directo por WhatsApp (ej: "5000 kiosco")
      const directAmt = parseArgentineAmount(bodyText);
      if (directAmt) {
        const descRaw = bodyText
          .replace(/(?:\$|ARS|AR\$)?\s*\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?/i, '')
          .replace(/^\s*(gaste|gasté|pague|pagué|en|de|por)\s+/i, '')
          .trim() || 'Gasto WhatsApp';
        const cleanDesc = descRaw.charAt(0).toUpperCase() + descRaw.slice(1);
        const heur = classifyExpenseCategory(cleanDesc);
        const ins = await deps.pool.query(
          `INSERT INTO gastos (user_id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, origen)
           VALUES ($1, 0, $2, $3, $4, $5, 'Debito_Efectivo', 'whatsapp')
           RETURNING *;`,
          [userId, directAmt, cleanDesc, heur.categoria, heur.subcategoria]
        );
        if (deps.appendGastoToSheets) deps.appendGastoToSheets(ins.rows[0], waUser.google_sheet_id || null);
        if (deps.onGastoCreated) deps.onGastoCreated(userId, ins.rows[0].categoria);
        await sendWhatsAppText(
          fromPhone,
          `✅ *Gasto registrado*\n💰 $${directAmt.toLocaleString('es-AR', { maximumFractionDigits: 2 })}\n📝 ${cleanDesc}\n📂 ${defaultEmoji(heur.categoria)} ${heur.categoria.replace(/_/g, ' ')} → ${heur.subcategoria.replace(/_/g, ' ')}`
        );
      } else {
        await sendWhatsAppText(fromPhone, '💡 Para categorizar un gasto tocá *Categorizar* en la notificación o citá ese mensaje. Para cargar uno nuevo escribí ej: *5000 kiosco*.');
      }
    }

    return res.sendStatus(200);
  } catch (err) {
    console.error('❌ Error en POST /api/webhooks/whatsapp:', err);
    return res.sendStatus(200);
  }
});

/**
 * Idempotently repairs broken ARQ expenses stored as raw USD in `monto` (or with `moneda_origen = 'USD'`)
 * and removes ARQ income/refund/conversion records that should have been ignored.
 */
const repairBrokenArqGastos = async (pool) => {
  if (!pool || typeof pool.query !== 'function') {
    return { checked: 0, repaired: 0, deleted: 0, details: [] };
  }

  const summary = { checked: 0, repaired: 0, deleted: 0, details: [] };

  try {
    // Seed conversion cache from historical ARQ webhook events if present
    try {
      const convEventsRes = await pool.query(`
        SELECT user_id, raw_text, created_at
        FROM webhook_events
        WHERE source LIKE 'arq%' AND raw_text IS NOT NULL
        ORDER BY id ASC
        LIMIT 500;
      `);
      for (const ev of convEventsRes.rows || []) {
        const pair = extractArqConversionPair(ev.raw_text);
        if (pair) {
          recordArqConversion(ev.user_id, {
            ...pair,
            atMs: ev.created_at ? new Date(ev.created_at).getTime() : Date.now()
          }, null);
        }
      }
    } catch (_) {}

    const rowsRes = await pool.query(`
      SELECT DISTINCT ON (g.id)
             g.id, g.user_id, g.monto, g.descripcion, g.moneda_origen, g.monto_origen,
             g.cotizacion_aplicada, g.billetera_viaje, g.origen, g.fecha,
             we.raw_text,
             u.travel_config
      FROM gastos g
      LEFT JOIN webhook_events we ON we.gasto_id = g.id AND we.source LIKE 'arq%'
      LEFT JOIN users u ON u.id = g.user_id
      WHERE g.origen = 'arq' OR we.id IS NOT NULL
      ORDER BY g.id ASC, we.id DESC;
    `);

    const rows = rowsRes.rows || [];
    summary.checked = rows.length;

    for (const g of rows) {
      const rawText = String(g.raw_text || '');
      const currentMonto = parseFloat(g.monto) || 0;
      const currentMoneda = String(g.moneda_origen || 'ARS').toUpperCase();
      const fechaMs = g.fecha ? new Date(g.fecha).getTime() : Date.now();

      // 1. Delete rows that are actually income, refunds, or internal conversions
      if (rawText) {
        const ign = shouldIgnoreArqText(rawText);
        if (ign.ignore) {
          await pool.query('DELETE FROM gastos WHERE id = $1;', [g.id]);
          summary.deleted += 1;
          summary.details.push({ id: g.id, user_id: g.user_id, action: 'deleted', reason: ign.reason, descripcion: g.descripcion });
          continue;
        }
      }

      // 2. Re-extract deterministic amounts from original email
      const det = rawText ? extractArqAmountsDeterministic(rawText, { preferBrl: true }) : null;
      const matchesUsdRaw = det && det.usdAmount && Math.abs(currentMonto - det.usdAmount) <= Math.max(1, det.usdAmount * 0.03);
      const isBrokenUsdAsArs = currentMoneda === 'ARS' && (
        Boolean(det && det.brlAmount && det.brlAmount > 0) ||
        Boolean(det && det.usdAmount && det.usdAmount > 0) ||
        Boolean(matchesUsdRaw) ||
        (currentMonto > 0 && currentMonto < 500 && !(det && det.arsAmount && det.arsAmount > 0))
      );
      const isStoredInUsd = currentMoneda === 'USD';

      if (!isBrokenUsdAsArs && !isStoredInUsd) {
        continue;
      }

      let monedaOrigen = 'USD';
      let montoOrigen = null;
      let montoArs = null;
      let montoUsd = null;

      if (det && det.brlAmount && det.brlAmount > 0) {
        monedaOrigen = 'BRL';
        montoOrigen = det.brlAmount;
        montoArs = det.arsAmount || null;
        montoUsd = det.usdAmount || null;
      } else if (det && det.usdAmount && det.usdAmount > 0) {
        monedaOrigen = 'USD';
        montoOrigen = det.usdAmount;
        montoArs = det.arsAmount || null;
        montoUsd = det.usdAmount;
      } else if (isStoredInUsd && Number(g.monto_origen) > 0) {
        monedaOrigen = 'USD';
        montoOrigen = Number(g.monto_origen);
        montoUsd = Number(g.monto_origen);
        montoArs = currentMonto > 1000 ? currentMonto : null;
      } else if (currentMonto > 0 && currentMonto < 500) {
        // Fallback when webhook_events.raw_text is absent: treat raw small number as USD
        monedaOrigen = 'USD';
        montoOrigen = currentMonto;
        montoUsd = currentMonto;
      } else {
        continue;
      }

      const fixed = await resolveArqAmounts({
        userId: g.user_id,
        monedaOrigen,
        montoOrigen,
        montoArs,
        montoUsd,
        fechaMs,
        preferBrlForUsd: true,
        pool
      });

      if (!fixed.montoArs || fixed.montoArs <= 0) continue;

      await pool.query(
        `UPDATE gastos
         SET monto = $1,
             moneda_origen = $2,
             monto_origen = $3,
             cotizacion_aplicada = $4,
             billetera_viaje = $5
         WHERE id = $6;`,
        [fixed.montoArs, fixed.monedaOrigen, fixed.montoOrigen, fixed.cotizacionAplicada, fixed.billeteraViaje, g.id]
      );

      summary.repaired += 1;
      summary.details.push({
        id: g.id,
        user_id: g.user_id,
        action: 'repaired',
        descripcion: g.descripcion,
        from: { monto: currentMonto, moneda_origen: currentMoneda },
        to: { monto: fixed.montoArs, moneda_origen: fixed.monedaOrigen, monto_origen: fixed.montoOrigen }
      });
    }

    if (summary.repaired > 0 || summary.deleted > 0) {
      console.log(`🔧 [ARQ Repair] Revisados: ${summary.checked} | Reparados: ${summary.repaired} | Borrados: ${summary.deleted}`);
    } else {
      console.log(`✅ [ARQ Repair] Revisados: ${summary.checked} | Todo correcto.`);
    }
  } catch (err) {
    console.warn('⚠️ [ARQ Repair] Error ejecutando reparación automática:', err.message);
  }

  return summary;
};

module.exports = {
  router,
  setUalaDependencies,
  shouldIgnoreUalaText,
  parseArgentineAmount,
  normalizeNumberToken,
  fallbackUalaParse,
  buildEventHash,
  classifyExpenseCategory,
  parseUalaDateToUtcIso,
  shouldIgnoreArqText,
  extractArqConversionPair,
  extractArqAmountsDeterministic,
  recordArqConversion,
  recentArqConversions,
  fallbackArqParse,
  findExistingDuplicateGasto,
  resolveArqAmounts,
  repairBrokenArqGastos
};
