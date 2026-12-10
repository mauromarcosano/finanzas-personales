const express = require('express');
const crypto = require('crypto');
const { findMatchingRule, escapeHtml } = require('../services/rules.service');
const { getUserByWebhookSecret } = require('../services/users.service');

const router = express.Router();

let deps = {
  pool: null,
  getGeminiModel: null,
  modelCandidates: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'],
  getCategoryEmoji: null,
  appendGastoToSheets: null,
  obtenerChatIdsNotificaciones: null,
  getBot: null,
  ensureDBReady: null,
  onGastoCreated: null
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
  } else if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(cleaned)) {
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
  const candidates = deps.modelCandidates || ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];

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

      const gastoRes = await deps.pool.query(
        `INSERT INTO gastos (user_id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, fecha)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE(($8::timestamptz AT TIME ZONE 'UTC'), CURRENT_TIMESTAMP))
         RETURNING *;`,
        [targetUserId, chatId, montoNum, descripcion, categoria, subcategoria, metodo_pago, fechaVal]
      );
      const nuevoGasto = gastoRes.rows[0];

      await deps.pool.query('UPDATE webhook_events SET gasto_id = $1 WHERE id = $2;', [nuevoGasto.id, webhookEventId]);

      if (deps.appendGastoToSheets) {
        deps.appendGastoToSheets(nuevoGasto, webhookUser.google_sheet_id || null);
      }
      if (deps.onGastoCreated) {
        deps.onGastoCreated(targetUserId, nuevoGasto.categoria);
      }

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

module.exports = {
  router,
  setUalaDependencies,
  shouldIgnoreUalaText,
  parseArgentineAmount,
  fallbackUalaParse,
  buildEventHash,
  classifyExpenseCategory,
  parseUalaDateToUtcIso
};
