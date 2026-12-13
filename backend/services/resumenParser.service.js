const { GoogleGenerativeAI } = require('@google/generative-ai');

const MONTHS_ES = {
  ene: '01', enero: '01', jan: '01',
  feb: '02', febrero: '02',
  mar: '03', marzo: '03',
  abr: '04', abril: '04', apr: '04',
  may: '05', mayo: '05',
  jun: '06', junio: '06',
  jul: '07', julio: '07',
  ago: '08', agosto: '08', aug: '08',
  sep: '09', sept: '09', septiembre: '09', setiembre: '09',
  oct: '10', octubre: '10',
  nov: '11', noviembre: '11',
  dic: '12', diciembre: '12', dec: '12'
};

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/**
 * Parses numbers in Argentine (408.015,75) or US/standard (408015.75) format.
 */
function parseArgentineNumber(val) {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  if (val === null || val === undefined) return 0;
  let str = String(val).trim();
  if (!str) return 0;

  // Detect trailing minus sign like "311.179,33-"
  let negative = false;
  if (str.startsWith('-') || str.endsWith('-')) {
    negative = true;
    str = str.replace(/^-|-$/g, '');
  }

  // Strip currency symbols and spaces
  str = str.replace(/[^0-9.,]/g, '');
  if (!str) return 0;

  const hasComma = str.includes(',');
  const hasDot = str.includes('.');

  if (hasComma && hasDot) {
    // Whichever separator appears last is the decimal separator
    const lastComma = str.lastIndexOf(',');
    const lastDot = str.lastIndexOf('.');
    if (lastComma > lastDot) {
      // Argentine style: 408.015,75
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      // US style: 408,015.75
      str = str.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Only comma: e.g. "7,98" or "408015,75" vs thousands "1,234"
    const parts = str.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      str = `${parts[0]}.${parts[1]}`;
    } else if (parts.length > 2) {
      str = str.replace(/,/g, '');
    } else {
      str = str.replace(',', '.');
    }
  } else if (hasDot) {
    // Only dot: check if Argentine thousands separator like "408.015" (3 digits after dot)
    const parts = str.split('.');
    if (parts.length > 2) {
      str = str.replace(/\./g, '');
    } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1) {
      // Ambiguous; if preceded by standard integer without decimals in AR statements, treat carefully:
      // Usually Gemini returns standard JSON numbers, so single dot with <=2 decimals is decimal.
      // Keep 3-digit fraction as decimal unless string came from OCR thousands.
      // Treat as decimal so 1500.500 stays numeric, unless >1 dots.
    }
  }

  const num = Number(str);
  if (!Number.isFinite(num)) return 0;
  return negative ? -num : num;
}

/**
 * Normalizes various Argentine/statement date formats to YYYY-MM-DD.
 */
function normalizeDateStr(val) {
  if (!val || typeof val !== 'string') return null;
  const s = val.trim();
  if (!s) return null;

  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  // DD/MM/YYYY or DD.MM.YY or DD-MM-YYYY
  const dmyMatch = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    let year = dmyMatch[3];
    if (year.length === 2) year = `20${year}`;
    return `${year}-${month}-${day}`;
  }

  // "10 Dic 26" / "10 Dic 2026" / "07 Ene 27"
  const textMatch = s.toLowerCase().match(/(\d{1,2})\s*(?:de\s+)?([a-záéíóú]{3,12})\s*(?:de\s+|del\s+)?(\d{2,4})/);
  if (textMatch) {
    const day = textMatch[1].padStart(2, '0');
    const monthKey = textMatch[2].replace(/\./g, '');
    const month = MONTHS_ES[monthKey];
    let year = textMatch[3];
    if (year.length === 2) year = `20${year}`;
    if (month) return `${year}-${month}-${day}`;
  }

  return null;
}

/**
 * Maps bank or card label text to BankBadge catalog slugs.
 */
function detectBankSlug(text) {
  const s = String(text || '').toLowerCase();
  if (!s) return 'otra';
  if (s.includes('macro')) return 'macro';
  if (s.includes('santander') || s.includes('rio')) return 'santander';
  if (s.includes('galicia')) return 'galicia';
  if (s.includes('bbva') || s.includes('frances') || s.includes('francés')) return 'bbva';
  if (s.includes('mercado pago') || s.includes('mercadopago')) return 'mercadopago';
  if (s.includes('uala') || s.includes('ualá')) return 'uala';
  if (s.includes('nacion') || s.includes('nación') || s.includes('bna')) return 'nacion';
  if (s.includes('provincia') || s.includes('bapro')) return 'provincia';
  if (s.includes('icbc')) return 'icbc';
  if (s.includes('brubank')) return 'brubank';
  if (s.includes('naranja')) return 'naranja';
  if (s.includes('amex') || s.includes('american express')) return 'amex';
  return 'otra';
}

const INFO_ROW_REGEX = /(^\s*(saldo anterior|su pago en pesos|su pago en dolares|su pago en dólares|su pago\b|total consumos|saldo actual|pago minimo|pago mínimo|debitaremos de su|plan v:|total a pagar|subtotal|saldo pendiente|cuotas a vencer)|total\s+consumos\s+de\b)/i;

const TAX_ROW_REGEX = /(impuesto\s+de\s+sellos|iibb\s+percep|percep\.?\s*iibb|iva\s+rg\s*\d+|db\.?\s*rg\s*\d+|rg\s*5617|rg\s*4240|rg\s*4815|percep\.?\s*rg|percepcion|impuesto\s+pais|comision\s+(?:de\s+)?mant|comision\s+renov|intereses\s+(?:de\s+)?finan|intereses\s+punitorios|sellado\s+provincial)/i;

const RECURRING_ROW_REGEX = /(apple\.com\/bill|google\s*\*?google\*?o|google\s*\*?youtubep|youtube\s*premium|netflix|spotify|disney\s*\+?|amazon\s*prime|prime\s*video|icloud|google\s*one|openai|chatgpt|claude\.ai|anthropic|hbomax|hbo\s*max|max\.com|paramount|flow|personal\s+flow|fibertel|telecentro|movistar|claro\s+argentina|seguros\s+|club\s+atletico|osde|swiss\s*medical|galeno|medife|gimnasio|megatlon|sportclub|microsoft\s*365|adobe)/i;

/**
 * Extracts installment pair (cuotaActual, totalCuotas) safely from description text, avoiding dates.
 */
function extractInstallmentFromText(text) {
  const s = String(text || '');
  if (!s) return null;

  // Explicit "Cuota 08/09" or "C.08/09"
  const explicitMatch = s.match(/(?:cuota|cta\.?|c\.)\s*(\d{1,2})\s*\/\s*(\d{1,2})/i);
  if (explicitMatch) {
    const curr = parseInt(explicitMatch[1], 10);
    const total = parseInt(explicitMatch[2], 10);
    if (total > 1 && total <= 60 && curr >= 1 && curr <= total) {
      return { cuotaActual: curr, totalCuotas: total };
    }
  }

  // Standalone X/Y pattern not preceded/followed by /year (avoid 10/12/26 dates)
  const looseRegex = /(?:^|\s)(\d{1,2})\/(\d{1,2})(?=\s|$)/g;
  let m;
  while ((m = looseRegex.exec(s)) !== null) {
    const curr = parseInt(m[1], 10);
    const total = parseInt(m[2], 10);
    // Avoid obvious calendar dates if labeled like 10/12 without cuota keyword? Keep valid cuota ranges <= 36
    if (total >= 2 && total <= 36 && curr >= 1 && curr <= total) {
      return { cuotaActual: curr, totalCuotas: total };
    }
  }

  return null;
}

/**
 * Cleans merchant descriptions into readable labels when AI returns raw uppercase strings.
 */
function fallbackCleanDescription(rawDesc, isTax) {
  const s = String(rawDesc || '').trim();
  if (!s) return 'Consumo tarjeta';
  if (isTax) {
    if (/sellos/i.test(s)) return /p\s*\$/i.test(s) ? 'Impuesto de Sellos (Percepción)' : 'Impuesto de Sellos';
    if (/iibb/i.test(s)) return 'Percepción IIBB';
    if (/iva\s*rg/i.test(s)) return 'IVA Servicios Digitales (RG 4240)';
    if (/5617/i.test(s)) return 'Percepción Ganancias 30% (RG 5617)';
    return s;
  }
  return s
    .replace(/^WWW\./i, '')
    .replace(/^MERPAGO\*/i, 'Mercado Pago · ')
    .replace(/Cuota\s+\d{1,2}\/\d{1,2}/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Ensures category & subcategory are valid for the user or tax category.
 */
function resolveValidCategory(categoria, subcategoria, isTax, userCategories = []) {
  if (isTax) {
    return {
      categoria: 'Impuestos_Cargos_Tarjeta',
      subcategoria: 'Impuestos_Tarjeta'
    };
  }

  if (!Array.isArray(userCategories) || userCategories.length === 0) {
    return {
      categoria: categoria || 'Otros',
      subcategoria: subcategoria || 'Otros'
    };
  }

  let matchedCat = userCategories.find(c => c.id === categoria);
  if (!matchedCat) {
    matchedCat = userCategories.find(c => c.id === 'Otros') || userCategories[0];
  }

  const catId = matchedCat?.id || 'Otros';
  const subs = Array.isArray(matchedCat?.subcategorias) ? matchedCat.subcategorias : [];
  let subId = subcategoria || 'Otros';
  if (subs.length > 0 && !subs.some(s => s.id === subId)) {
    const otrosSub = subs.find(s => s.id === 'Otros');
    subId = otrosSub ? otrosSub.id : (subs[0]?.id || 'Otros');
  }

  return { categoria: catId, subcategoria: subId };
}

/**
 * Normalizes AI output, enforces tax/installment/recurring/currency invariants, and computes exact subtotals.
 */
function normalizeParsedStatement(rawJson, userCategories = []) {
  const src = rawJson && typeof rawJson === 'object' ? rawJson : {};

  const banco = String(src.banco || '').trim();
  const marca = String(src.marca || '').trim();
  const combinedCardName = String(
    src.banco_tarjeta ||
    [banco, marca].filter(Boolean).join(' · ') ||
    'Resumen de Tarjeta'
  ).trim();
  const bancoSlug = detectBankSlug(combinedCardName);
  const ultimos4Match = String(src.ultimos_4 || combinedCardName || '').match(/\b(\d{4})\b/);
  const ultimos4 = ultimos4Match ? ultimos4Match[1] : null;

  const cierreActual = normalizeDateStr(src.cierre_actual);
  const vencimiento = normalizeDateStr(src.vencimiento);
  const proximoCierre = normalizeDateStr(src.proximo_cierre);
  const proximoVencimiento = normalizeDateStr(src.proximo_vencimiento);

  let periodo = String(src.periodo || '').trim();
  if (!periodo && cierreActual) {
    const [y, m] = cierreActual.split('-');
    const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const mName = monthNames[Math.max(0, (parseInt(m, 10) || 1) - 1)];
    periodo = `${mName} ${y}`;
  }

  const totalResumenArs = round2(Math.abs(parseArgentineNumber(src.total_resumen_ars ?? src.total_resumen ?? 0)));
  const totalResumenUsd = round2(Math.abs(parseArgentineNumber(src.total_resumen_usd ?? 0)));
  const pagoMinimoArs = round2(Math.abs(parseArgentineNumber(src.pago_minimo_ars ?? src.pago_minimo ?? 0)));

  const rawItems = Array.isArray(src.items) ? src.items : [];
  const normalizedItems = [];

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const rawDesc = String(raw.descripcion_resumen || raw.descripcion || '').trim();
    if (!rawDesc || INFO_ROW_REGEX.test(rawDesc)) continue;

    // Ignore negative payment/credit lines that slipped through
    const rawNumArs = parseArgentineNumber(raw.monto);
    const rawNumUsd = parseArgentineNumber(raw.monto_usd);
    if (rawNumArs < 0 && rawNumUsd <= 0) continue;

    const currencyRaw = String(raw.moneda || '').toUpperCase().trim();
    const isUsd = currencyRaw === 'USD' || currencyRaw === 'U$S' || currencyRaw === 'US$' || (rawNumUsd > 0 && rawNumArs === rawNumUsd);
    const moneda = isUsd ? 'USD' : 'ARS';
    const montoUsd = isUsd ? round2(Math.abs(rawNumUsd > 0 ? rawNumUsd : rawNumArs)) : 0;
    const monto = isUsd ? montoUsd : round2(Math.abs(rawNumArs > 0 ? rawNumArs : rawNumUsd));
    if (monto <= 0) continue;

    // Classify: tax vs cuota vs recurrente vs 1 pago
    const isTax = Boolean(raw.es_impuesto) || TAX_ROW_REGEX.test(rawDesc);

    const regexInstallment = extractInstallmentFromText(rawDesc);
    const aiTotalCuotas = parseInt(raw.total_cuotas ?? raw.cuotas, 10) || 1;
    const aiCuotaActual = parseInt(raw.cuota_actual, 10) || 1;
    let totalCuotas = 1;
    let cuotaActual = 1;

    if (!isTax) {
      if (regexInstallment) {
        totalCuotas = regexInstallment.totalCuotas;
        cuotaActual = regexInstallment.cuotaActual;
      } else if (aiTotalCuotas > 1) {
        totalCuotas = aiTotalCuotas;
        cuotaActual = Math.min(Math.max(1, aiCuotaActual), totalCuotas);
      }
    }

    const isInstallment = !isTax && totalCuotas > 1;
    const isTinyTestCharge = !isUsd && monto <= 100 && /youtube|google|apple/i.test(rawDesc);
    const isRecurring = !isTax && !isInstallment && !isTinyTestCharge && (Boolean(raw.recurrente) || Boolean(raw.es_suscripcion) || RECURRING_ROW_REGEX.test(rawDesc));

    let tipo = 'unico';
    let destino = 'tarjeta';
    if (isTax) {
      tipo = 'impuesto';
      destino = 'tarjeta';
    } else if (isInstallment) {
      tipo = 'cuota';
      destino = 'tarjeta';
    } else if (isRecurring) {
      tipo = 'recurrente';
      destino = 'suscripcion';
    } else if (raw.destino === 'debito' || raw.destino === 'gasto') {
      destino = raw.destino;
    }

    const fecha = normalizeDateStr(raw.fecha) || cierreActual || null;
    const cleanDesc = String(raw.descripcion || '').trim() || fallbackCleanDescription(rawDesc, isTax);
    const { categoria, subcategoria } = resolveValidCategory(raw.categoria, raw.subcategoria, isTax, userCategories);

    normalizedItems.push({
      id: `item_${normalizedItems.length + 1}`,
      fecha,
      descripcion_resumen: rawDesc,
      descripcion: cleanDesc,
      moneda,
      monto,
      monto_usd: isUsd ? montoUsd : null,
      tipo,
      cuotas: totalCuotas,
      total_cuotas: totalCuotas,
      cuota_actual: cuotaActual,
      monto_tipo: 'cuota',
      recurrente: isRecurring,
      es_suscripcion: isRecurring,
      es_impuesto: isTax,
      destino,
      categoria,
      subcategoria,
      metodo_pago: 'Tarjeta_Credito',
      ya_registrado: false,
      coincidencia_con: null,
      coincidencia_detalle: null
    });
  }

  let subtotalConsumosArs = 0;
  let subtotalImpuestosArs = 0;
  let subtotalConsumosUsd = 0;
  let subtotalImpuestosUsd = 0;
  let cuotasCount = 0;
  let recurrentesCount = 0;
  let unicosCount = 0;
  let impuestosCount = 0;
  let consumosArsCount = 0;
  let consumosUsdCount = 0;

  for (const item of normalizedItems) {
    if (item.es_impuesto) {
      impuestosCount += 1;
      if (item.moneda === 'USD') subtotalImpuestosUsd += item.monto;
      else subtotalImpuestosArs += item.monto;
    } else {
      if (item.moneda === 'USD') {
        consumosUsdCount += 1;
        subtotalConsumosUsd += item.monto;
      } else {
        consumosArsCount += 1;
        subtotalConsumosArs += item.monto;
      }
      if (item.tipo === 'cuota') cuotasCount += 1;
      else if (item.tipo === 'recurrente') recurrentesCount += 1;
      else unicosCount += 1;
    }
  }

  subtotalConsumosArs = round2(subtotalConsumosArs);
  subtotalImpuestosArs = round2(subtotalImpuestosArs);
  subtotalConsumosUsd = round2(subtotalConsumosUsd);
  subtotalImpuestosUsd = round2(subtotalImpuestosUsd);

  const totalCalculadoArs = round2(subtotalConsumosArs + subtotalImpuestosArs);
  const totalCalculadoUsd = round2(subtotalConsumosUsd + subtotalImpuestosUsd);
  const diferenciaArs = round2(totalCalculadoArs - totalResumenArs);
  const diferenciaUsd = round2(totalCalculadoUsd - totalResumenUsd);
  const cuadraExacto =
    (totalResumenArs === 0 || Math.abs(diferenciaArs) <= 0.05) &&
    (totalResumenUsd === 0 || Math.abs(diferenciaUsd) <= 0.05);

  return {
    banco: banco || null,
    marca: marca || null,
    banco_tarjeta: combinedCardName,
    banco_slug: bancoSlug,
    ultimos_4: ultimos4,
    periodo,
    cierre_actual: cierreActual,
    vencimiento,
    proximo_cierre: proximoCierre,
    proximo_vencimiento: proximoVencimiento,
    total_resumen_ars: totalResumenArs,
    total_resumen_usd: totalResumenUsd,
    pago_minimo_ars: pagoMinimoArs,
    subtotal_consumos_ars: subtotalConsumosArs,
    subtotal_impuestos_ars: subtotalImpuestosArs,
    subtotal_consumos_usd: subtotalConsumosUsd,
    subtotal_impuestos_usd: subtotalImpuestosUsd,
    total_calculado_ars: totalCalculadoArs,
    total_calculado_usd: totalCalculadoUsd,
    diferencia_ars: diferenciaArs,
    diferencia_usd: diferenciaUsd,
    cuadra_exacto: cuadraExacto,
    counts: {
      total_items: normalizedItems.length,
      consumos_ars: consumosArsCount,
      consumos_usd: consumosUsdCount,
      impuestos: impuestosCount,
      cuotas: cuotasCount,
      recurrentes: recurrentesCount,
      unicos: unicosCount
    },
    items: normalizedItems
  };
}

function buildCategoriesPromptText(userCategories = []) {
  if (!Array.isArray(userCategories) || userCategories.length === 0) {
    return `- Supermercado_y_Alimentacion (Compra_Fuerte_Mes, Carniceria_Verduleria, Panaderia)
- Kiosco_y_Despensa (Antojos_y_Snacks, Compras_de_Emergencia)
- Vivienda_y_Servicios (Luz_Agua_Gas, Internet_y_Suscripciones, Arreglos_Casa, Equipamiento_Hogar)
- Transporte (Nafta, Repuestos_y_Peajes, Uber_y_Publico)
- Ocio_y_Relaciones (Salidas_Pareja, Juntadas_Amigos, Salidas_Varias, Regalos, Delivery_y_Comida_Hecha)
- Desarrollo_y_Trabajo (Herramientas_Trabajo, Gimnasio, Salud_y_Farmacia, Ropa, Otros)
- Ahorro_e_Inversiones (Compra_Dolares, Cripto_Inversiones, Ahorro_Fijo)
- Mascotas (Alimento_Piedras, Veterinario_Salud, Accesorios_Juguetes)
- Otros (Otros)`;
  }

  return userCategories
    .map(c => {
      const subs = Array.isArray(c.subcategorias) && c.subcategorias.length > 0
        ? c.subcategorias.map(s => s.id).join(', ')
        : 'Otros';
      return `- ${c.id} (${subs})`;
    })
    .join('\n');
}

function cleanJsonText(rawText) {
  let text = String(rawText || '').replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    text = text.slice(firstBrace, lastBrace + 1);
  }
  return text;
}

async function generateWithTimeout(genAI, modelName, contents, systemInstruction, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const model = genAI.getGenerativeModel({
      model: modelName,
      systemInstruction,
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.05
      }
    });

    const timeoutPromise = new Promise((_, reject) => {
      controller.signal.addEventListener('abort', () => {
        const err = new Error(`La IA excedió el tiempo límite de espera (${Math.round(timeoutMs / 1000)}s)`);
        err.code = 'TIMEOUT';
        reject(err);
      }, { once: true });
    });

    const result = await Promise.race([
      model.generateContent(contents, { signal: controller.signal, timeout: timeoutMs }),
      timeoutPromise
    ]);

    const rawText = result?.response?.text?.() || '';
    const cleaned = cleanJsonText(rawText);
    try {
      return JSON.parse(cleaned);
    } catch (parseErr) {
      const err = new Error(`La respuesta de la IA no tuvo formato JSON válido: ${parseErr.message}`);
      err.code = 'INVALID_AI_JSON';
      throw err;
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls Gemini to extract structured metadata, all line items, installments, recurring charges, USD items, and taxes.
 * Performs one precision verification pass if the sum of extracted items differs from the statement total.
 */
async function parseResumenWithAI({ cleanBase64, mimeType, userCategories = [], geminiApiKey, timeoutMs = 55000 }) {
  if (!geminiApiKey) {
    const err = new Error('GEMINI_API_KEY no está configurada en el servidor.');
    err.code = 'CONFIG_ERROR';
    throw err;
  }

  const genAI = new GoogleGenerativeAI(geminiApiKey);
  const categoriesText = buildCategoriesPromptText(userCategories);

  const systemInstruction = `Sos un auditor contable experto en resúmenes de tarjetas de crédito argentinas (Banco Macro, Visa, Mastercard, Amex, Santander, Galicia, BBVA, Mercado Pago, etc.).

REGLAS CRÍTICAS DE EXTRACCIÓN (NO OMITIR NI DUPLICAR):
1. METADATOS OBLIGATORIOS:
   - "banco": nombre del banco (ej. "Banco Macro").
   - "marca": marca y categoría (ej. "Visa Platinum").
   - "ultimos_4": últimos 4 dígitos de la tarjeta titular si aparecen (ej. "5707").
   - "periodo": mes y año de cierre (ej. "Diciembre 2026").
   - "cierre_actual", "vencimiento", "proximo_cierre", "proximo_vencimiento" en formato exacto "YYYY-MM-DD".
   - "total_resumen_ars": el SALDO ACTUAL en pesos del resumen (número decimal, ej. 408015.75).
   - "total_resumen_usd": el SALDO ACTUAL en dólares del resumen (número decimal, ej. 7.98).
   - "pago_minimo_ars": pago mínimo en pesos si aparece.

2. EXTRACCIÓN COMPLETA LÍNEA POR LÍNEA (PROHIBIDO AGRUPAR O SALTEAR):
   - Extraé ABSOLUTAMENTE TODAS las filas de consumos del resumen (tanto en PESOS como en DOLARES), aunque se repita el nombre del comercio en fechas o montos distintos (ej: dos filas de "MERPAGO*MELI", dos filas de "CLUB ATLETICO RO", o un cargo chico de $50 como "GOOGLE *YouTube").
   - Extraé ABSOLUTAMENTE TODAS las filas de impuestos, percepciones y cargos al pie (Impuesto de Sellos, Impuesto de Sellos P, IIBB Percep, IVA RG 4240, DB.RG 5617 30%, etc.) marcándolas con "es_impuesto": true y "categoria": "Impuestos_Cargos_Tarjeta".
   - IGNORÁ filas informativas y pagos de saldos anteriores: NO incluyas "SALDO ANTERIOR", "SU PAGO EN PESOS", "SU PAGO EN DOLARES", "TOTAL CONSUMOS", "SALDO ACTUAL", "PAGO MINIMO", ni opciones de "Plan V".
   - Verificá matemáticamente antes de responder: la suma de todos tus ítems en ARS (consumos ARS + impuestos ARS) DEBE ser igual a "total_resumen_ars", y la suma de tus ítems en USD DEBE ser igual a "total_resumen_usd".

3. CLASIFICACIÓN EXACTA DE CADA ÍTEM:
   - MONEDA: Si el importe figura en la columna DOLARES o indica USD/U$S, usá "moneda": "USD", "monto": <importe en USD>, "monto_usd": <importe en USD>. NO conviertas dólares a pesos. Para el resto usá "moneda": "ARS", "monto": <importe en ARS>, "monto_usd": null.
   - CUOTAS: Si dice "Cuota 08/09", "06/06", "04/10", etc., extraé "cuota_actual" (ej. 8) y "total_cuotas" (ej. 9), y dejá "monto" con el importe de ESA cuota tal como figura en el resumen ("monto_tipo": "cuota").
   - RECURRENTES / SUSCRIPCIONES: Si es un servicio o débito automático mensual (ej. APPLE.COM/BILL, GOOGLE *GOOGLE*O, GOOGLE *YouTubeP, SEGUROS BERNARDIN, CLUB ATLETICO RO, Netflix, Spotify, etc.), poné "recurrente": true (excepto si tiene cuotas > 1 o si es un cargo de verificación de $50/$1).
   - IMPUESTOS: Para todo impuesto/percepción poné "es_impuesto": true, "categoria": "Impuestos_Cargos_Tarjeta", "subcategoria": "Impuestos_Tarjeta".

4. TAXONOMÍA DE CATEGORÍAS PARA CONSUMOS:
${categoriesText}
- Para impuestos usá "Impuestos_Cargos_Tarjeta" / "Impuestos_Tarjeta".

5. FORMATO JSON ESTRICTO (sin markdown):
{
  "banco": "Banco Macro",
  "marca": "Visa Platinum",
  "banco_tarjeta": "Banco Macro · Visa Platinum",
  "ultimos_4": "5707",
  "periodo": "Diciembre 2026",
  "cierre_actual": "2026-12-10",
  "vencimiento": "2026-12-18",
  "proximo_cierre": "2027-01-07",
  "proximo_vencimiento": "2027-01-15",
  "total_resumen_ars": 408015.75,
  "total_resumen_usd": 7.98,
  "pago_minimo_ars": 66391.00,
  "items": [
    {
      "fecha": "2026-05-05",
      "descripcion_resumen": "WWW.FRAVEGA.COM-BMAC Cuota 08/09",
      "descripcion": "Frávega",
      "moneda": "ARS",
      "monto": 70833.23,
      "monto_usd": null,
      "cuota_actual": 8,
      "total_cuotas": 9,
      "monto_tipo": "cuota",
      "recurrente": false,
      "es_impuesto": false,
      "categoria": "Vivienda_y_Servicios",
      "subcategoria": "Equipamiento_Hogar"
    }
  ]
}`;

  const filePart = {
    inlineData: {
      data: cleanBase64,
      mimeType: mimeType || 'application/pdf'
    }
  };

  const initialPrompt = 'Extraé todos los metadatos, todos los consumos (ARS y USD, cuotas y recurrentes) y todos los impuestos/percepciones de este resumen en formato JSON estricto.';

  let rawJson;
  let activeModel = 'gemini-2.5-flash';
  try {
    rawJson = await generateWithTimeout(genAI, activeModel, [initialPrompt, filePart], systemInstruction, timeoutMs);
  } catch (err) {
    const msg = String(err?.message || '').toLowerCase();
    if (err?.code === 'TIMEOUT') throw err;
    if (msg.includes('503') || msg.includes('overloaded') || msg.includes('unavailable')) {
      activeModel = 'gemini-2.5-flash-lite';
      rawJson = await generateWithTimeout(genAI, activeModel, [initialPrompt, filePart], systemInstruction, timeoutMs);
    } else {
      throw err;
    }
  }

  let normalized = normalizeParsedStatement(rawJson, userCategories);

  // Precision self-check pass if totals don't match the printed statement balance
  const arsMismatch = normalized.total_resumen_ars > 0 && Math.abs(normalized.diferencia_ars) > 0.5;
  const usdMismatch = normalized.total_resumen_usd > 0 && Math.abs(normalized.diferencia_usd) > 0.05;

  if ((arsMismatch || usdMismatch) && normalized.items.length > 0) {
    try {
      const correctionPrompt = `Revisá tu extracción anterior porque los números no cuadran con el SALDO ACTUAL del documento:
- Suma actual de ítems ARS: $${normalized.total_calculado_ars.toFixed(2)} vs SALDO ACTUAL ARS: $${normalized.total_resumen_ars.toFixed(2)} (diferencia: ${normalized.diferencia_ars >= 0 ? '+' : ''}${normalized.diferencia_ars.toFixed(2)}).
- Suma actual de ítems USD: $${normalized.total_calculado_usd.toFixed(2)} vs SALDO ACTUAL USD: $${normalized.total_resumen_usd.toFixed(2)} (diferencia: ${normalized.diferencia_usd >= 0 ? '+' : ''}${normalized.diferencia_usd.toFixed(2)}).

Buscá qué fila del resumen faltó (por ejemplo filas con el mismo comercio en distinta fecha o un cargo chico de $50 o un impuesto), qué fila se incluyó mal o qué dígito decimal quedó corrido. Devolvé el JSON completo CORREGIDO con todas las filas.`;

      const retryJson = await generateWithTimeout(
        genAI,
        activeModel,
        [correctionPrompt, JSON.stringify(rawJson), filePart],
        systemInstruction,
        Math.min(45000, timeoutMs)
      );
      const retryNormalized = normalizeParsedStatement(retryJson, userCategories);

      const firstErrScore = Math.abs(normalized.diferencia_ars) + Math.abs(normalized.diferencia_usd) * 1000;
      const retryErrScore = Math.abs(retryNormalized.diferencia_ars) + Math.abs(retryNormalized.diferencia_usd) * 1000;
      if (retryNormalized.items.length > 0 && retryErrScore < firstErrScore) {
        normalized = retryNormalized;
      }
    } catch (_) {
      // Keep initial parse if self-check retry fails or times out
    }
  }

  return normalized;
}

const TAX_DESC_WORDS_REGEX = /(impuesto|sellos|iibb|percep|iva|rg\s*\d+|cargos?\s+tarjeta|mantenimiento)/i;

function daysBetweenYmd(ymdA, ymdB) {
  if (!ymdA || !ymdB) return null;
  const tA = new Date(`${String(ymdA).slice(0, 10)}T12:00:00Z`).getTime();
  const tB = new Date(`${String(ymdB).slice(0, 10)}T12:00:00Z`).getTime();
  if (!Number.isFinite(tA) || !Number.isFinite(tB)) return null;
  return Math.abs(tA - tB) / (1000 * 60 * 60 * 24);
}

function pctDiff(a, b) {
  const maxVal = Math.max(a, b);
  if (maxVal <= 0) return 1;
  return Math.abs(a - b) / maxVal;
}

function sameCurrency(itemMoneda, recordMoneda, recordMontoUsd) {
  const recCur = (recordMoneda || (Number(recordMontoUsd) > 0 ? 'USD' : 'ARS')).toUpperCase();
  return String(itemMoneda || 'ARS').toUpperCase() === recCur;
}

function extractRecordAmount(rec, itemMoneda) {
  if (itemMoneda === 'USD' && Number(rec.monto_usd) > 0) return Number(rec.monto_usd);
  return Number(rec.monto) || 0;
}

/**
 * Deterministic 1-to-1 reconciliation against existing DB records using a ±5% amount tolerance.
 */
function reconcileItemsWithDb(items = [], dbContext = {}, statementMeta = {}) {
  const gastos = Array.isArray(dbContext.gastos) ? dbContext.gastos : [];
  const cuotas = Array.isArray(dbContext.cuotas) ? dbContext.cuotas : [];
  const suscripciones = Array.isArray(dbContext.suscripciones) ? dbContext.suscripciones : [];
  const detectedTarjetaId = dbContext.detectedTarjetaId || null;

  const usedGastoIds = new Set();
  const usedCuotaIds = new Set();
  const usedSubIds = new Set();

  const refStatementDate = statementMeta.cierre_actual || statementMeta.vencimiento || null;

  const findBestCuota = (item, onlyOneCuota = false) => {
    let best = null;
    for (const c of cuotas) {
      if (usedCuotaIds.has(c.cuota_id || c.id)) continue;
      if (onlyOneCuota && (parseInt(c.cuotas_totales, 10) || 1) > 1) continue;
      if (!sameCurrency(item.moneda, c.moneda, c.monto_usd)) continue;
      if (item.es_impuesto && !TAX_DESC_WORDS_REGEX.test(c.descripcion || '')) continue;

      const amt = extractRecordAmount(c, item.moneda);
      const diff = pctDiff(item.monto, amt);
      if (diff > 0.05) continue;

      let score = diff;
      if (item.cuotas > 1 && parseInt(c.cuotas_totales, 10) === item.cuotas) score -= 0.02;
      if (item.cuotas > 1 && parseInt(c.numero_cuota, 10) === item.cuota_actual) score -= 0.02;
      if (detectedTarjetaId && c.tarjeta_id === detectedTarjetaId) score -= 0.01;
      if (!best || score < best.score) best = { score, diff, record: c, amt };
    }
    return best;
  };

  const findBestSub = (item) => {
    let best = null;
    for (const s of suscripciones) {
      if (usedSubIds.has(s.id)) continue;
      if (!sameCurrency(item.moneda, s.moneda, s.monto_usd)) continue;

      const amt = extractRecordAmount(s, item.moneda);
      const diff = pctDiff(item.monto, amt);
      if (diff > 0.05) continue;

      let score = diff;
      if (detectedTarjetaId && s.tarjeta_id === detectedTarjetaId) score -= 0.01;
      if (!best || score < best.score) best = { score, diff, record: s, amt };
    }
    return best;
  };

  const findBestGasto = (item) => {
    let best = null;
    const itemRefDate = item.fecha || refStatementDate;
    for (const g of gastos) {
      if (usedGastoIds.has(g.id)) continue;
      if (!sameCurrency(item.moneda, g.moneda, g.monto_usd)) continue;
      if (item.es_impuesto && !TAX_DESC_WORDS_REGEX.test(g.descripcion || '')) continue;

      const gYmd = g.fecha ? new Date(g.fecha).toISOString().slice(0, 10) : null;
      const distItem = daysBetweenYmd(itemRefDate, gYmd);
      const distStmt = daysBetweenYmd(refStatementDate, gYmd);
      const minDist = Math.min(distItem ?? 999, distStmt ?? 999);
      if (itemRefDate && gYmd && minDist > 45) continue;

      const amt = extractRecordAmount(g, item.moneda);
      const diff = pctDiff(item.monto, amt);
      if (diff > 0.05) continue;

      let score = diff + (minDist < 999 ? minDist * 0.0002 : 0);
      if (detectedTarjetaId && g.tarjeta_id === detectedTarjetaId) score -= 0.005;
      if (!best || score < best.score) best = { score, diff, record: g, amt, ymd: gYmd };
    }
    return best;
  };

  const reconciled = items.map((item) => {
    let match = null;
    let source = null;

    if (item.tipo === 'cuota') {
      const mCuota = findBestCuota(item, false);
      const mGasto = mCuota ? null : findBestGasto(item);
      if (mCuota) {
        match = mCuota;
        source = 'cuota';
        usedCuotaIds.add(mCuota.record.cuota_id || mCuota.record.id);
      } else if (mGasto) {
        match = mGasto;
        source = 'gasto';
        usedGastoIds.add(mGasto.record.id);
      }
    } else if (item.tipo === 'recurrente') {
      const mSub = findBestSub(item);
      const mGasto = mSub ? null : findBestGasto(item);
      if (mSub) {
        match = mSub;
        source = 'suscripcion';
        usedSubIds.add(mSub.record.id);
      } else if (mGasto) {
        match = mGasto;
        source = 'gasto';
        usedGastoIds.add(mGasto.record.id);
      }
    } else {
      const mGasto = findBestGasto(item);
      const mCuota = mGasto ? null : findBestCuota(item, true);
      if (mGasto) {
        match = mGasto;
        source = 'gasto';
        usedGastoIds.add(mGasto.record.id);
      } else if (mCuota) {
        match = mCuota;
        source = 'cuota';
        usedCuotaIds.add(mCuota.record.cuota_id || mCuota.record.id);
      }
    }

    if (!match) {
      return {
        ...item,
        ya_registrado: false,
        coincidencia_con: null,
        coincidencia_detalle: null
      };
    }

    const diffPct = round2(match.diff * 100);
    return {
      ...item,
      ya_registrado: true,
      coincidencia_con: match.record.descripcion,
      coincidencia_detalle: {
        source,
        id: match.record.cuota_id || match.record.id,
        descripcion: match.record.descripcion,
        monto: round2(match.amt),
        moneda: item.moneda,
        fecha: match.ymd || match.record.fecha_vencimiento || null,
        diff_pct: diffPct
      }
    };
  });

  const matchedCount = reconciled.filter(i => i.ya_registrado).length;
  return {
    items: reconciled,
    reconciliation_summary: {
      tolerance_pct: 5,
      matched_count: matchedCount,
      new_count: reconciled.length - matchedCount
    }
  };
}

/**
 * Finds the user's matching card in `tarjetas` based on detected bank slug / card name.
 */
function matchCardFromTarjetas(statementMeta = {}, tarjetas = []) {
  if (!Array.isArray(tarjetas) || tarjetas.length === 0) return null;
  const slug = statementMeta.banco_slug || detectBankSlug(statementMeta.banco_tarjeta || statementMeta.banco);
  const fullText = `${statementMeta.banco_tarjeta || ''} ${statementMeta.banco || ''} ${statementMeta.marca || ''}`.toLowerCase();

  if (slug && slug !== 'otra') {
    const exactBanco = tarjetas.find(t => String(t.banco || '').toLowerCase() === slug);
    if (exactBanco) return exactBanco.id;
  }

  const keywordMatch = tarjetas.find(t => {
    const n = String(t.nombre || '').toLowerCase();
    const b = String(t.banco || '').toLowerCase();
    return (b && b !== 'otra' && fullText.includes(b)) || (n && fullText.includes(n));
  });
  if (keywordMatch) return keywordMatch.id;

  const def = tarjetas.find(t => t.es_default) || tarjetas[0];
  return def ? def.id : null;
}

/**
 * Classifies scan failures into clear user-facing diagnostics + technical details.
 */
function classifyScanError(err) {
  const msg = String(err?.message || 'Error desconocido');
  const lower = msg.toLowerCase();
  const code = err?.code || '';

  if (code === 'TIMEOUT' || err?.name === 'AbortError' || lower.includes('timed out') || lower.includes('tiempo límite')) {
    return {
      httpStatus: 504,
      error: 'La IA tardó demasiado en responder (Timeout).',
      reason_code: 'TIMEOUT',
      hint: 'El resumen puede ser muy pesado o el servicio de IA está lento. Reintentá en unos segundos.',
      technical_detail: msg
    };
  }
  if (code === 'FILE_TOO_LARGE' || lower.includes('15 mb') || lower.includes('entity too large')) {
    return {
      httpStatus: 413,
      error: 'El archivo supera el límite máximo permitido (15 MB).',
      reason_code: 'FILE_TOO_LARGE',
      hint: 'Exportá el resumen en PDF liviano o sacá capturas separadas de cada hoja.',
      technical_detail: msg
    };
  }
  if (code === 'UNREADABLE_FILE' || lower.includes('unable to process input') || lower.includes('unsupported mime') || lower.includes('bad base64') || lower.includes('document has no pages') || lower.includes('password')) {
    return {
      httpStatus: 422,
      error: 'No se pudo leer el archivo adjunto.',
      reason_code: 'UNREADABLE_FILE',
      hint: 'Verificá que el PDF no tenga contraseña y que la imagen sea nítida (PDF, PNG, JPG o WEBP).',
      technical_detail: msg
    };
  }
  if (code === 'INVALID_AI_JSON' || err instanceof SyntaxError || lower.includes('json')) {
    return {
      httpStatus: 502,
      error: 'La IA devolvió una respuesta incompleta o malformada.',
      reason_code: 'INVALID_AI_JSON',
      hint: 'Tocá "Reintentar análisis". Si el resumen es una foto borrosa, probá subir el PDF original del homebanking.',
      technical_detail: msg
    };
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return {
      httpStatus: 429,
      error: 'Se alcanzó temporalmente el límite de consultas de la IA.',
      reason_code: 'RATE_LIMIT',
      hint: 'Esperá entre 30 y 60 segundos y volvé a presionar "Reintentar análisis".',
      technical_detail: msg
    };
  }
  if (lower.includes('503') || lower.includes('overloaded') || lower.includes('unavailable')) {
    return {
      httpStatus: 503,
      error: 'El servicio de análisis con IA está temporalmente saturado.',
      reason_code: 'AI_OVERLOADED',
      hint: 'Volvé a intentar en unos segundos.',
      technical_detail: msg
    };
  }
  if (code === 'CONFIG_ERROR' || lower.includes('gemini_api_key')) {
    return {
      httpStatus: 500,
      error: 'Falta configurar la clave de IA en el servidor.',
      reason_code: 'CONFIG_ERROR',
      hint: 'Revisá GEMINI_API_KEY en las variables de entorno de Render.',
      technical_detail: msg
    };
  }

  return {
    httpStatus: 500,
    error: 'No pudimos completar el análisis del resumen.',
    reason_code: 'SCAN_ERROR',
    hint: 'Revisá el detalle técnico y reintentá con el mismo archivo o en otro formato.',
    technical_detail: msg
  };
}

module.exports = {
  parseArgentineNumber,
  normalizeDateStr,
  detectBankSlug,
  extractInstallmentFromText,
  normalizeParsedStatement,
  parseResumenWithAI,
  reconcileItemsWithDb,
  matchCardFromTarjetas,
  classifyScanError
};
