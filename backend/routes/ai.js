const express = require('express');
const router = express.Router();
const { GoogleGenerativeAI } = require('@google/generative-ai');
const pool = require('../db');
const { appendGastoToSheets } = require('../googleSheets');
const { DEFAULT_CATEGORIES } = require('../services/users.service');
const { addMonthsToYmd } = require('../utils/date.utils');
const {
  parseResumenWithAI,
  reconcileItemsWithDb,
  matchCardFromTarjetas,
  classifyScanError,
  normalizeDateStr
} = require('../services/resumenParser.service');

const USUARIOS_AUTORIZADOS = (process.env.TELEGRAM_ALLOWED_USERS || '')
  .split(',')
  .map(id => parseInt(id.trim(), 10))
  .filter(id => !isNaN(id));

router.post('/opinion', async (req, res) => {
  try {
    const geminiApiKey = (process.env.GEMINI_API_KEY || '').replace(/['" ]/g, '');
    if (!geminiApiKey) {
      return res.status(500).json({ error: 'GEMINI_API_KEY no está configurada en .env' });
    }
    const genAI = new GoogleGenerativeAI(geminiApiKey);
    const { month, totalMes, totalTarjeta, mayorGasto, categorias, topGastos } = req.body;

    const model = genAI.getGenerativeModel({
      model: "gemini-2.5-flash",
      systemInstruction: `Sos un asesor financiero personal e inteligente con tono cálido, argentino/rioplatense, amigable y perspicaz. Tu trabajo es dar una opinión honesta, constructiva y concisa sobre los gastos mensuales del usuario.

REGLAS DE FORMATO:
- Respondé ÚNICAMENTE con un objeto JSON válido (sin marcas markdown \`\`\`json, sin texto adicional) con esta estructura exacta:
{
  "titulo": "Título simpático y llamativo de 4-7 palabras",
  "diagnostico": "excelente" | "moderado" | "atencion",
  "opinion": "Explicación clara de 2 párrafos breves sobre el balance del mes, destacando virtudes y compras excesivas.",
  "destacados": [
    "🔥 Emoji + viñeta corta de aspecto clave 1",
    "💡 Emoji + viñeta corta de aspecto clave 2",
    "⚠️ Emoji + viñeta corta de aspecto clave 3"
  ],
  "tip": "Consejo financiero práctico y conciso de 1 sola oración para el próximo mes."
}`
    });

    const prompt = `Analizá los siguientes gastos del usuario correspondientes al período ${month || 'del mes'}:

- Dinero total gastado: $${totalMes || 0} ARS
- Consumo en tarjeta de crédito: $${totalTarjeta || 0} ARS
- Mayor gasto registrado: ${mayorGasto ? `${mayorGasto.descripcion} ($${mayorGasto.monto} - Categoría: ${mayorGasto.categoria})` : 'Ninguno'}
- Desglose por categorías (nombre, monto, %): ${JSON.stringify(categorias || [])}
- Muestra de gastos recientes: ${JSON.stringify((topGastos || []).slice(0, 10).map(g => ({ desc: g.descripcion, monto: g.monto, cat: g.categoria, pago: g.metodo_pago })))}

Generá la respuesta en el formato JSON especificado.`;

    const result = await model.generateContent(prompt);
    let text = result.response.text();
    text = text.replace(/```json/gi, '').replace(/```/g, '').trim();

    const json = JSON.parse(text);
    res.json(json);
  } catch (error) {
    console.error('Error al generar opinión con IA:', error);
    res.status(500).json({
      error: 'No se pudo obtener la opinión de la IA',
      details: error.message
    });
  }
});

// Endpoint para procesar PDF / Capturas de Resúmenes de Tarjeta con IA y Conciliación (±5%)
router.post('/scan-resumen', async (req, res) => {
  try {
    const geminiApiKey = (process.env.GEMINI_API_KEY || '').replace(/['" ]/g, '');
    if (!geminiApiKey) {
      const cfgErr = new Error('GEMINI_API_KEY no está configurada en el servidor.');
      cfgErr.code = 'CONFIG_ERROR';
      throw cfgErr;
    }

    const { fileBase64, mimeType } = req.body || {};
    if (!fileBase64 || typeof fileBase64 !== 'string') {
      const badErr = new Error('No se adjuntó ningún archivo válido.');
      badErr.code = 'UNREADABLE_FILE';
      throw badErr;
    }

    let cleanBase64 = fileBase64.trim();
    if (cleanBase64.includes('base64,')) {
      cleanBase64 = cleanBase64.split('base64,')[1];
    }
    if (!cleanBase64) {
      const emptyErr = new Error('El contenido del archivo está vacío.');
      emptyErr.code = 'UNREADABLE_FILE';
      throw emptyErr;
    }

    const approxBytes = Buffer.byteLength(cleanBase64, 'base64');
    if (approxBytes > 15 * 1024 * 1024) {
      const sizeErr = new Error('El archivo decodificado supera el máximo de 15 MB.');
      sizeErr.code = 'FILE_TOO_LARGE';
      throw sizeErr;
    }

    const userId = req.userId || 1;

    const [catRes, tarjetasRes, gastosRes, cuotasRes, suscripcionesRes] = await Promise.all([
      pool.query('SELECT config FROM categorias_config WHERE user_id = $1 LIMIT 1;', [userId]),
      pool.query(
        `SELECT id, nombre, banco, color,
                TO_CHAR(fecha_cierre, 'YYYY-MM-DD') as fecha_cierre,
                TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento,
                es_default
         FROM tarjetas
         WHERE user_id = $1
         ORDER BY es_default DESC, id ASC;`,
        [userId]
      ),
      pool.query(
        `SELECT id, descripcion, monto, COALESCE(moneda, 'ARS') as moneda, monto_usd, categoria, subcategoria, fecha, tarjeta_id
         FROM gastos
         WHERE user_id = $1
         ORDER BY fecha DESC
         LIMIT 400;`,
        [userId]
      ),
      pool.query(
        `SELECT ct.id as cuota_id, ct.numero_cuota, ct.monto, ct.estado,
                TO_CHAR(ct.fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento,
                COALESCE(ct.moneda, c.moneda, 'ARS') as moneda,
                COALESCE(ct.monto_usd, c.monto_usd) as monto_usd,
                c.descripcion, c.monto_total, c.cuotas_totales, c.monto_por_cuota, c.tarjeta_id
         FROM cuotas_tarjeta ct
         JOIN compras_tarjeta c ON ct.compra_id = c.id
         WHERE c.user_id = $1;`,
        [userId]
      ),
      pool.query(
        `SELECT id, descripcion, monto, categoria, COALESCE(moneda, 'ARS') as moneda, monto_usd, tarjeta_id
         FROM suscripciones
         WHERE user_id = $1;`,
        [userId]
      )
    ]);

    const userCategories = Array.isArray(catRes.rows[0]?.config) && catRes.rows[0].config.length > 0
      ? catRes.rows[0].config
      : DEFAULT_CATEGORIES;

    const parsed = await parseResumenWithAI({
      cleanBase64,
      mimeType: mimeType || 'application/pdf',
      userCategories,
      geminiApiKey
    });

    const detectedTarjetaId = matchCardFromTarjetas(parsed, tarjetasRes.rows);
    const { items: reconciledItems, reconciliation_summary } = reconcileItemsWithDb(
      parsed.items,
      {
        gastos: gastosRes.rows,
        cuotas: cuotasRes.rows,
        suscripciones: suscripcionesRes.rows,
        detectedTarjetaId
      },
      parsed
    );

    res.json({
      ...parsed,
      items: reconciledItems,
      detected_tarjeta_id: detectedTarjetaId,
      tarjetas_disponibles: tarjetasRes.rows,
      reconciliation_summary
    });
  } catch (error) {
    console.error('Error procesando resumen con IA:', error);
    const classified = classifyScanError(error);
    res.status(classified.httpStatus).json(classified);
  }
});

// Helper para parsear fecha del período si el ítem no trae fecha exacta
function parsePeriodDate(periodoStr, itemFechaStr) {
  const normalizedItemDate = normalizeDateStr(itemFechaStr);
  if (normalizedItemDate) return normalizedItemDate;

  if (periodoStr) {
    const mesesMap = {
      enero: '01', febrero: '02', marzo: '03', abril: '04', mayo: '05', junio: '06',
      julio: '07', agosto: '08', septiembre: '09', setiembre: '09', octubre: '10', noviembre: '11', diciembre: '12'
    };
    const cleanStr = periodoStr.toLowerCase();
    let foundMonth = null;
    for (const [mName, mNum] of Object.entries(mesesMap)) {
      if (cleanStr.includes(mName)) {
        foundMonth = mNum;
        break;
      }
    }
    const yearMatch = cleanStr.match(/\b(20\d{2})\b/);
    const year = yearMatch ? yearMatch[1] : new Date().getFullYear().toString();
    if (foundMonth) {
      return `${year}-${foundMonth}-01`;
    }
  }

  return new Date().toISOString();
}

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// Endpoint para confirmar e importar en lote los gastos revisados del resumen
router.post('/import-scanned-gastos', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const userId = req.userId || 1;
    const {
      items,
      periodo,
      chat_id,
      tarjeta_id,
      update_card_dates,
      card_dates,
      vencimiento_resumen
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'No hay ítems seleccionados para importar' });
    }

    let cid = chat_id || 0;
    let googleSheetId = null;
    try {
      const uRes = await client.query('SELECT telegram_chat_id, google_sheet_id FROM users WHERE id = $1 LIMIT 1;', [userId]);
      if (uRes.rows[0]) {
        if (!cid) cid = uRes.rows[0].telegram_chat_id || 0;
        googleSheetId = uRes.rows[0].google_sheet_id || null;
      }
    } catch (_) {}

    let cardRow = null;
    if (tarjeta_id) {
      const ownCard = await client.query(
        `SELECT id, es_default, TO_CHAR(fecha_cierre, 'YYYY-MM-DD') as fecha_cierre, TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento
         FROM tarjetas WHERE id = $1 AND user_id = $2 LIMIT 1;`,
        [parseInt(tarjeta_id, 10), userId]
      );
      if (ownCard.rows[0]) cardRow = ownCard.rows[0];
    }
    if (!cardRow) {
      const defCard = await client.query(
        `SELECT id, es_default, TO_CHAR(fecha_cierre, 'YYYY-MM-DD') as fecha_cierre, TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento
         FROM tarjetas WHERE user_id = $1 ORDER BY es_default DESC, id ASC LIMIT 1;`,
        [userId]
      );
      if (defCard.rows[0]) cardRow = defCard.rows[0];
    }

    const defaultTarjetaId = cardRow?.id || null;
    let cardUpdated = false;
    const nextCierre = normalizeDateStr(card_dates?.fecha_cierre);
    const nextVenc = normalizeDateStr(card_dates?.fecha_vencimiento);

    if (update_card_dates === true && defaultTarjetaId && (nextCierre || nextVenc)) {
      await client.query(
        `UPDATE tarjetas
         SET fecha_cierre = COALESCE($1, fecha_cierre),
             fecha_vencimiento = COALESCE($2, fecha_vencimiento)
         WHERE id = $3 AND user_id = $4;`,
        [nextCierre, nextVenc, defaultTarjetaId, userId]
      );
      cardUpdated = true;

      if (cardRow?.es_default && userId === 1) {
        const legacyUpd = await client.query(
          `UPDATE tarjeta_config
           SET fecha_cierre = COALESCE($1, fecha_cierre),
               fecha_vencimiento = COALESCE($2, fecha_vencimiento);`,
          [nextCierre, nextVenc]
        );
        if (legacyUpd.rowCount === 0) {
          await client.query(
            'INSERT INTO tarjeta_config (fecha_cierre, fecha_vencimiento) VALUES ($1, $2);',
            [nextCierre, nextVenc]
          );
        }
      }
    }

    const baseVencimiento =
      normalizeDateStr(vencimiento_resumen) ||
      nextVenc ||
      cardRow?.fecha_vencimiento ||
      null;

    let importedCount = 0;

    for (const item of items) {
      const fechaTarget = parsePeriodDate(periodo, item.fecha);
      const currencyRaw = String(item.moneda || '').toUpperCase().trim();
      const isUsd = currencyRaw === 'USD' || (Number(item.monto_usd) > 0 && currencyRaw !== 'ARS');
      const moneda = isUsd ? 'USD' : 'ARS';
      const montoIngresado = round2(Math.abs(parseFloat(item.monto) || parseFloat(item.monto_usd) || 0));
      const montoUsd = isUsd ? montoIngresado : (parseFloat(item.monto_usd) || null);

      const tipo = item.tipo || (item.es_suscripcion || item.recurrente ? 'recurrente' : (parseInt(item.cuotas, 10) > 1 ? 'cuota' : 'unico'));
      const destino = item.destino || (tipo === 'recurrente' ? 'suscripcion' : (item.metodo_pago === 'Debito_Efectivo' ? 'debito' : 'tarjeta'));
      const itemTarjetaId = item.tarjeta_id ? parseInt(item.tarjeta_id, 10) : defaultTarjetaId;
      const cleanDesc = String(item.descripcion || item.descripcion_resumen || 'Consumo tarjeta').trim();

      if (destino === 'suscripcion') {
        await client.query(
          `INSERT INTO suscripciones (user_id, chat_id, descripcion, monto, categoria, subcategoria, moneda, monto_usd, tarjeta_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
          [
            userId,
            cid,
            cleanDesc,
            montoIngresado,
            item.categoria || 'Vivienda_y_Servicios',
            item.subcategoria || 'Internet_y_Suscripciones',
            moneda,
            montoUsd,
            itemTarjetaId
          ]
        );
        importedCount++;
      } else if (destino === 'tarjeta' || item.metodo_pago === 'Tarjeta_Credito') {
        const c = Math.max(1, parseInt(item.total_cuotas ?? item.cuotas, 10) || 1);
        const cuotaActual = Math.min(c, Math.max(1, parseInt(item.cuota_actual, 10) || 1));

        // By default, resumen line-item amount IS the installment amount; only divide if monto_tipo === 'total'
        let montoTotal = montoIngresado;
        let montoPorCuota = montoIngresado;
        if (c > 1) {
          if (item.monto_tipo === 'total') {
            montoTotal = montoIngresado;
            montoPorCuota = round2(montoIngresado / c);
          } else {
            montoPorCuota = montoIngresado;
            montoTotal = round2(montoIngresado * c);
          }
        }

        const resCompra = await client.query(
          `INSERT INTO compras_tarjeta (user_id, chat_id, descripcion, monto_total, cuotas_totales, monto_por_cuota, categoria, subcategoria, cuota_inicial, fecha_compra, moneda, monto_usd, tarjeta_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamp, $11, $12, $13)
           RETURNING id;`,
          [
            userId,
            cid,
            cleanDesc,
            montoTotal,
            c,
            montoPorCuota,
            item.categoria || 'Otros',
            item.subcategoria || 'Otros',
            cuotaActual,
            fechaTarget,
            moneda,
            montoUsd,
            itemTarjetaId
          ]
        );
        const compraId = resCompra.rows[0].id;

        for (let i = 1; i <= c; i++) {
          const estado = i < cuotaActual ? 'Pagada' : 'Pendiente';
          const fechaVencCuota = baseVencimiento ? addMonthsToYmd(baseVencimiento, i - cuotaActual) : null;
          await client.query(
            `INSERT INTO cuotas_tarjeta (compra_id, numero_cuota, monto, estado, fecha_vencimiento, moneda, monto_usd)
             VALUES ($1, $2, $3, $4, $5, $6, $7);`,
            [compraId, i, montoPorCuota, estado, fechaVencCuota, moneda, montoUsd]
          );
        }
        importedCount++;
      } else {
        const gastoRes = await client.query(
          `INSERT INTO gastos (user_id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, fecha, moneda, monto_usd, tarjeta_id, origen)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamp, $9, $10, $11, 'resumen_ia')
           RETURNING *;`,
          [
            userId,
            cid,
            montoIngresado,
            cleanDesc,
            item.categoria || 'Otros',
            item.subcategoria || 'Otros',
            item.metodo_pago || 'Tarjeta_Credito',
            fechaTarget,
            moneda,
            montoUsd,
            itemTarjetaId
          ]
        );

        appendGastoToSheets(gastoRes.rows[0], googleSheetId);
        importedCount++;
      }
    }

    await client.query('COMMIT');
    res.json({
      success: true,
      count: importedCount,
      cardUpdated,
      message: `¡Se importaron ${importedCount} ${importedCount === 1 ? 'movimiento' : 'movimientos'} exitosamente!`
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error importando gastos escaneados:', error);
    res.status(500).json({ error: 'Error al importar los gastos', details: error.message });
  } finally {
    client.release();
  }
});

module.exports = router;
