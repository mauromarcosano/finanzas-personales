const express = require('express');
const router = express.Router();
const pool = require('../db');
const { appendGastoToSheets } = require('../googleSheets');
const { addMonthsToYmd, normalizeFechaForDb } = require('../utils/date.utils');
const { extractRulePattern } = require('../services/rules.service');
const { repairBrokenArqGastos } = require('./webhooks');

let onGastoCreatedFn = null;
router.setOnGastoCreated = (fn) => {
  onGastoCreatedFn = fn;
};

const SHORT_MONTHS_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const getArgentinaNowParts = () => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date()).split('-').map(Number);
  return { year: y, month: m, day: d };
};

router.get('/', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const { month, year } = req.query;
    const params = [userId];
    let query = `
      SELECT g.*, t.nombre AS tarjeta_nombre, t.banco AS tarjeta_banco, t.color AS tarjeta_color
      FROM gastos g
      LEFT JOIN tarjetas t ON g.tarjeta_id = t.id
      WHERE g.user_id = $1
    `;

    if (month && year) {
      query += ` AND extract(month from (g.fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = $2
                 AND extract(year from (g.fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = $3`;
      params.push(month, year);
    }

    query += ' ORDER BY g.fecha DESC LIMIT 500';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener los datos para la web' });
  }
});

router.get('/export/csv', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const now = new Date();
    const month = parseInt(req.query.month, 10) || (now.getMonth() + 1);
    const year = parseInt(req.query.year, 10) || now.getFullYear();

    const result = await pool.query(`
      SELECT id, fecha, descripcion, categoria, subcategoria, metodo_pago, monto, moneda, moneda_origen, monto_origen, cotizacion_aplicada, billetera_viaje
      FROM gastos
      WHERE user_id = $1
        AND extract(month from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = $2
        AND extract(year from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = $3
      ORDER BY fecha ASC;
    `, [userId, month, year]);

    let csv = '\uFEFFFecha;Hora;Descripción;Categoría;Subcategoría;Método de Pago;Monto ARS;Moneda;Moneda Origen;Monto Origen;Cotización;Billetera Viaje\n';
    result.rows.forEach(row => {
      const f = new Date(row.fecha);
      const fechaStr = f.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
      const horaStr = f.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' });
      const desc = `"${(row.descripcion || '').replace(/"/g, '""')}"`;
      const cat = `"${(row.categoria || '').replace(/_/g, ' ')}"`;
      const sub = `"${(row.subcategoria || '').replace(/_/g, ' ')}"`;
      const metodo = `"${(row.metodo_pago || 'Debito_Efectivo').replace(/_/g, ' ')}"`;
      const montoStr = parseFloat(row.monto || 0).toFixed(2).replace('.', ',');
      const moneda = row.moneda || 'ARS';
      const monedaOrigen = row.moneda_origen || 'ARS';
      const montoOrigen = row.monto_origen !== null && row.monto_origen !== undefined ? parseFloat(row.monto_origen).toFixed(2).replace('.', ',') : '';
      const cotiz = row.cotizacion_aplicada !== null && row.cotizacion_aplicada !== undefined ? parseFloat(row.cotizacion_aplicada).toFixed(2).replace('.', ',') : '';
      const billetera = `"${(row.billetera_viaje || '').replace(/"/g, '""')}"`;

      csv += `${fechaStr};${horaStr};${desc};${cat};${sub};${metodo};${montoStr};${moneda};${monedaOrigen};${montoOrigen};${cotiz};${billetera}\n`;
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="gastos_${month}_${year}.csv"`);
    res.send(csv);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al exportar gastos en CSV' });
  }
});

router.post('/', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const {
      monto,
      descripcion,
      categoria,
      subcategoria,
      metodo_pago,
      cuotas,
      cuota_actual,
      chat_id,
      fecha,
      tarjeta_id,
      fecha_primer_vencimiento,
      moneda_origen,
      monto_origen,
      cotizacion_aplicada,
      billetera_viaje
    } = req.body;
    const m_pago = metodo_pago || 'Debito_Efectivo';
    const fechaNorm = normalizeFechaForDb(fecha);

    const monedaOrigen = typeof moneda_origen === 'string' && moneda_origen.trim()
      ? moneda_origen.trim().toUpperCase().slice(0, 10)
      : 'ARS';
    const parsedMontoOrigen = monedaOrigen !== 'ARS' && monto_origen !== undefined && monto_origen !== null && monto_origen !== ''
      ? Number(parseFloat(monto_origen).toFixed(2))
      : null;
    const parsedCotiz = monedaOrigen !== 'ARS' && cotizacion_aplicada !== undefined && cotizacion_aplicada !== null && cotizacion_aplicada !== ''
      ? Number(parseFloat(cotizacion_aplicada).toFixed(4))
      : null;
    const cleanBilletera = monedaOrigen !== 'ARS' && billetera_viaje
      ? String(billetera_viaje).trim().slice(0, 60)
      : null;
    const montoArsFinal = (parsedMontoOrigen && parsedCotiz && Number.isFinite(parsedMontoOrigen) && Number.isFinite(parsedCotiz))
      ? Number((parsedMontoOrigen * parsedCotiz).toFixed(2))
      : parseFloat(monto);

    // Resolver chat_id y google_sheet_id del usuario actual
    let resolvedChatId = chat_id || 0;
    let userSheetId = null;
    try {
      const uRes = await pool.query('SELECT telegram_chat_id, google_sheet_id FROM users WHERE id = $1;', [userId]);
      if (uRes.rows.length > 0) {
        if (!resolvedChatId && uRes.rows[0].telegram_chat_id) resolvedChatId = uRes.rows[0].telegram_chat_id;
        userSheetId = uRes.rows[0].google_sheet_id || null;
      }
    } catch (e) {}

    // Si es tarjeta de crédito, lo mandamos a la bandeja de pendientes
    if (m_pago === 'Tarjeta_Credito') {
      const c = parseInt(cuotas, 10) || 1;
      const cuotaActualParsed = parseInt(cuota_actual, 10) || 1;
      const montoIngresado = montoArsFinal;
      const esTotal = req.body.monto_tipo === 'total';

      let monto_total = montoIngresado;
      let monto_por_cuota = montoIngresado;

      if (c > 1) {
        if (esTotal) {
          monto_total = montoIngresado;
          monto_por_cuota = Number((montoIngresado / c).toFixed(2));
        } else {
          monto_por_cuota = montoIngresado;
          monto_total = montoIngresado * c;
        }
      }

      let resolvedTarjetaId = tarjeta_id ? parseInt(tarjeta_id, 10) : null;
      let resolvedCardDue = null;
      if (resolvedTarjetaId) {
        const ownCard = await pool.query(
          "SELECT id, TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento FROM tarjetas WHERE id = $1 AND user_id = $2;",
          [resolvedTarjetaId, userId]
        );
        if (ownCard.rows.length === 0) {
          resolvedTarjetaId = null;
        } else {
          resolvedCardDue = ownCard.rows[0].fecha_vencimiento || null;
        }
      }
      if (!resolvedTarjetaId) {
        const defCardRes = await pool.query(
          "SELECT id, TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') AS fecha_vencimiento FROM tarjetas WHERE user_id = $1 ORDER BY es_default DESC, id ASC LIMIT 1;",
          [userId]
        );
        resolvedTarjetaId = defCardRes.rows[0]?.id || null;
        resolvedCardDue = defCardRes.rows[0]?.fecha_vencimiento || null;
      }

      let queryCompra;
      let paramsCompra;
      if (fechaNorm) {
        queryCompra = `
          INSERT INTO compras_tarjeta (user_id, chat_id, descripcion, monto_total, cuotas_totales, monto_por_cuota, categoria, subcategoria, cuota_inicial, fecha_compra, tarjeta_id)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, ($10::timestamptz AT TIME ZONE 'UTC'), $11) RETURNING id;
        `;
        paramsCompra = [userId, resolvedChatId, descripcion, monto_total, c, monto_por_cuota, categoria || 'Otros', subcategoria || 'Otros', cuotaActualParsed, fechaNorm, resolvedTarjetaId];
      } else {
        queryCompra = `
          INSERT INTO compras_tarjeta (user_id, chat_id, descripcion, monto_total, cuotas_totales, monto_por_cuota, categoria, subcategoria, cuota_inicial, tarjeta_id)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id;
        `;
        paramsCompra = [userId, resolvedChatId, descripcion, monto_total, c, monto_por_cuota, categoria || 'Otros', subcategoria || 'Otros', cuotaActualParsed, resolvedTarjetaId];
      }
      const resultCompra = await pool.query(queryCompra, paramsCompra);
      const compraId = resultCompra.rows[0].id;

      let cleanFirstDue = typeof fecha_primer_vencimiento === 'string' && /^\d{4}-\d{2}-\d{2}/.test(fecha_primer_vencimiento.trim())
        ? fecha_primer_vencimiento.trim().slice(0, 10)
        : null;
      if (!cleanFirstDue && resolvedCardDue) {
        cleanFirstDue = resolvedCardDue;
      }

      const cuotasPromises = [];
      for (let i = 1; i <= c; i++) {
        const estado = i < cuotaActualParsed ? 'Pagada' : 'Pendiente';
        const dueDate = cleanFirstDue ? addMonthsToYmd(cleanFirstDue, i - cuotaActualParsed) : null;
        cuotasPromises.push(pool.query(
          `INSERT INTO cuotas_tarjeta (compra_id, numero_cuota, monto, estado, fecha_vencimiento) VALUES ($1, $2, $3, $4, $5)`,
          [compraId, i, monto_por_cuota, estado, dueDate]
        ));
      }
      await Promise.all(cuotasPromises);
      return res.status(201).json({ success: true, message: 'Compra agregada a Pendientes', cuotas: c, compra_id: compraId, tarjeta_id: resolvedTarjetaId });
    }

    const parsedTarjetaId = tarjeta_id ? parseInt(tarjeta_id, 10) : null;
    let query;
    let params;
    if (fechaNorm) {
      query = `
        INSERT INTO gastos (user_id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, fecha, tarjeta_id, moneda_origen, monto_origen, cotizacion_aplicada, billetera_viaje)
        VALUES ($1, $2, $3, $4, $5, $6, $7, ($8::timestamptz AT TIME ZONE 'UTC'), $9, $10, $11, $12, $13)
        RETURNING *;
      `;
      params = [userId, resolvedChatId, montoArsFinal, descripcion, categoria || 'Otros', subcategoria || 'Otros', m_pago, fechaNorm, parsedTarjetaId, monedaOrigen, parsedMontoOrigen, parsedCotiz, cleanBilletera];
    } else {
      query = `
        INSERT INTO gastos (user_id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, tarjeta_id, moneda_origen, monto_origen, cotizacion_aplicada, billetera_viaje)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING *;
      `;
      params = [userId, resolvedChatId, montoArsFinal, descripcion, categoria || 'Otros', subcategoria || 'Otros', m_pago, parsedTarjetaId, monedaOrigen, parsedMontoOrigen, parsedCotiz, cleanBilletera];
    }
    const result = await pool.query(query, params);
    const nuevoGasto = result.rows[0];

    appendGastoToSheets(nuevoGasto, userSheetId);
    if (onGastoCreatedFn) onGastoCreatedFn(userId, nuevoGasto.categoria);

    res.status(201).json(nuevoGasto);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al agregar gasto desde la web' });
  }
});

// GET /api/gastos/stats/monthly -> Evolución últimos N meses por usuario
router.get('/stats/monthly', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const arNow = getArgentinaNowParts();
    const targetMonth = Math.min(12, Math.max(1, parseInt(req.query.month, 10) || arNow.month));
    const targetYear = parseInt(req.query.year, 10) || arNow.year;
    const monthsCount = Math.min(12, Math.max(2, parseInt(req.query.months, 10) || 6));

    const monthSequence = [];
    for (let i = monthsCount - 1; i >= 0; i--) {
      const d = new Date(targetYear, targetMonth - 1 - i, 1);
      monthSequence.push({
        year: d.getFullYear(),
        month: d.getMonth() + 1,
        label: SHORT_MONTHS_ES[d.getMonth()]
      });
    }

    const first = monthSequence[0];
    const nextAfterLast = new Date(targetYear, targetMonth, 1);
    const startUtc = new Date(`${first.year}-${String(first.month).padStart(2, '0')}-01T00:00:00-03:00`).toISOString();
    const endUtc = new Date(`${nextAfterLast.getFullYear()}-${String(nextAfterLast.getMonth() + 1).padStart(2, '0')}-01T00:00:00-03:00`).toISOString();

    const result = await pool.query(`
      SELECT
        extract(year from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires'))::int AS year,
        extract(month from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires'))::int AS month,
        COALESCE(SUM(monto), 0)::float AS total,
        COALESCE(SUM(CASE WHEN metodo_pago = 'Tarjeta_Credito' THEN monto ELSE 0 END), 0)::float AS total_tarjeta,
        COALESCE(SUM(CASE WHEN metodo_pago != 'Tarjeta_Credito' THEN monto ELSE 0 END), 0)::float AS total_debito,
        COUNT(*)::int AS count
      FROM gastos
      WHERE user_id = $1
        AND fecha >= ($2::timestamptz AT TIME ZONE 'UTC')
        AND fecha < ($3::timestamptz AT TIME ZONE 'UTC')
      GROUP BY 1, 2
      ORDER BY 1 ASC, 2 ASC;
    `, [userId, startUtc, endUtc]);

    const rowMap = new Map();
    for (const r of result.rows) {
      rowMap.set(`${r.year}-${r.month}`, r);
    }

    const series = monthSequence.map(m => {
      const found = rowMap.get(`${m.year}-${m.month}`);
      return {
        year: m.year,
        month: m.month,
        label: m.label,
        total: found ? parseFloat(found.total) : 0,
        total_tarjeta: found ? parseFloat(found.total_tarjeta) : 0,
        total_debito: found ? parseFloat(found.total_debito) : 0,
        count: found ? found.count : 0
      };
    });

    const currentItem = series[series.length - 1];
    const previousItem = series[series.length - 2];
    const currentTotal = currentItem ? currentItem.total : 0;
    const previousTotal = previousItem ? previousItem.total : 0;
    const deltaPct = previousTotal > 0
      ? Number((((currentTotal - previousTotal) / previousTotal) * 100).toFixed(1))
      : null;

    const daysInMonth = new Date(targetYear, targetMonth, 0).getDate();
    const isCurrentMonth = (targetYear === arNow.year && targetMonth === arNow.month);
    const daysElapsed = isCurrentMonth ? Math.max(1, arNow.day) : daysInMonth;
    const dailyAvg = Number((currentTotal / daysElapsed).toFixed(2));
    const projectedTotal = isCurrentMonth ? Number((dailyAvg * daysInMonth).toFixed(2)) : currentTotal;

    res.json({
      months: series,
      comparison: {
        currentTotal,
        previousTotal,
        deltaPct,
        isCurrentMonth,
        daysElapsed,
        daysInMonth,
        dailyAvg,
        projectedTotal
      }
    });
  } catch (err) {
    console.error('Error obteniendo estadísticas mensuales:', err);
    res.status(500).json({ error: 'Error al obtener estadísticas mensuales' });
  }
});

// POST /api/gastos/repair-arq -> Reparación admin idempotente de gastos ARQ mal convertidos
router.post('/repair-arq', async (req, res) => {
  if (req.userRole !== 'admin') {
    return res.status(403).json({ error: 'Solo administradores pueden ejecutar la reparación ARQ' });
  }
  try {
    const summary = await repairBrokenArqGastos(pool);
    res.json({ success: true, ...summary });
  } catch (err) {
    console.error('Error reparando gastos ARQ:', err);
    res.status(500).json({ error: 'Error al reparar gastos ARQ' });
  }
});

// GET /api/gastos/pending -> Gastos automáticos pendientes de revisión/categorización
router.get('/pending', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const result = await pool.query(
      `SELECT g.*, t.nombre AS tarjeta_nombre, t.banco AS tarjeta_banco, t.color AS tarjeta_color
       FROM gastos g
       LEFT JOIN tarjetas t ON g.tarjeta_id = t.id
       WHERE g.user_id = $1 AND g.pendiente_revision = true
       ORDER BY g.fecha DESC
       LIMIT 100;`,
      [userId]
    );
    res.json({ count: result.rows.length, items: result.rows });
  } catch (err) {
    console.error('Error obteniendo gastos pendientes:', err);
    res.status(500).json({ error: 'Error al obtener gastos pendientes' });
  }
});

// POST /api/gastos/:id/categorize -> Categoriza un gasto pendiente y opcionalmente recuerda la regla
router.post('/:id/categorize', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const { id } = req.params;
    const { categoria, subcategoria, descripcion, remember_rule } = req.body || {};

    if (!categoria || typeof categoria !== 'string' || !categoria.trim()) {
      return res.status(400).json({ error: 'Categoría requerida' });
    }

    const existingRes = await pool.query(
      'SELECT id, descripcion, categoria, subcategoria FROM gastos WHERE id = $1 AND user_id = $2;',
      [id, userId]
    );
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Gasto no encontrado' });
    }

    const originalDesc = String(existingRes.rows[0].descripcion || '').trim();
    const nextCat = categoria.trim();
    const nextSub = (typeof subcategoria === 'string' && subcategoria.trim()) ? subcategoria.trim() : 'Otros';
    const cleanInputDesc = typeof descripcion === 'string' ? descripcion.trim() : '';
    const nextDesc = cleanInputDesc || originalDesc;

    const updRes = await pool.query(
      `WITH updated AS (
         UPDATE gastos
         SET descripcion = $1,
             categoria = $2,
             subcategoria = $3,
             pendiente_revision = false
         WHERE id = $4 AND user_id = $5
         RETURNING *
       )
       SELECT u.*, t.nombre AS tarjeta_nombre, t.banco AS tarjeta_banco, t.color AS tarjeta_color
       FROM updated u
       LEFT JOIN tarjetas t ON u.tarjeta_id = t.id;`,
      [nextDesc, nextCat, nextSub, id, userId]
    );

    const updatedGasto = updRes.rows[0];
    let ruleSaved = null;

    if (remember_rule === true) {
      const patron = extractRulePattern(originalDesc);
      if (patron) {
        const descOverride = (cleanInputDesc && cleanInputDesc !== originalDesc) ? cleanInputDesc : null;
        const ruleRes = await pool.query(
          `INSERT INTO reglas_categorizacion (user_id, patron, descripcion_override, categoria, subcategoria, created_at)
           VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
           ON CONFLICT (user_id, patron) DO UPDATE
           SET descripcion_override = EXCLUDED.descripcion_override,
               categoria = EXCLUDED.categoria,
               subcategoria = EXCLUDED.subcategoria,
               created_at = CURRENT_TIMESTAMP
           RETURNING *;`,
          [userId, patron, descOverride, nextCat, nextSub]
        );
        ruleSaved = ruleRes.rows[0] || null;
      }
    }

    res.json({ gasto: updatedGasto, rule_saved: ruleSaved });
  } catch (err) {
    console.error('Error categorizando gasto pendiente:', err);
    res.status(500).json({ error: 'Error al categorizar el gasto' });
  }
});

// POST /api/gastos/:id/dismiss-pending -> Quita el estado pendiente dejando el gasto como está
router.post('/:id/dismiss-pending', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const { id } = req.params;
    const updRes = await pool.query(
      `WITH updated AS (
         UPDATE gastos
         SET pendiente_revision = false
         WHERE id = $1 AND user_id = $2
         RETURNING *
       )
       SELECT u.*, t.nombre AS tarjeta_nombre, t.banco AS tarjeta_banco, t.color AS tarjeta_color
       FROM updated u
       LEFT JOIN tarjetas t ON u.tarjeta_id = t.id;`,
      [id, userId]
    );
    if (updRes.rows.length === 0) {
      return res.status(404).json({ error: 'Gasto no encontrado' });
    }
    res.json(updRes.rows[0]);
  } catch (err) {
    console.error('Error descartando pendiente:', err);
    res.status(500).json({ error: 'Error al actualizar el gasto' });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const { id } = req.params;
    const { monto, descripcion, categoria, subcategoria, metodo_pago, fecha, tarjeta_id, moneda_origen, monto_origen, cotizacion_aplicada, billetera_viaje } = req.body;
    const m_pago = metodo_pago || 'Debito_Efectivo';
    const fechaNorm = normalizeFechaForDb(fecha);
    const parsedTarjetaId = m_pago === 'Tarjeta_Credito' && tarjeta_id ? parseInt(tarjeta_id, 10) : null;

    const nextMoneda = moneda_origen !== undefined ? String(moneda_origen || 'ARS').trim().toUpperCase().slice(0, 10) : null;
    const nextMontoOrigen = monto_origen !== undefined && monto_origen !== null && monto_origen !== '' ? Number(parseFloat(monto_origen).toFixed(2)) : null;
    const nextCotiz = cotizacion_aplicada !== undefined && cotizacion_aplicada !== null && cotizacion_aplicada !== '' ? Number(parseFloat(cotizacion_aplicada).toFixed(4)) : null;
    const nextBilletera = billetera_viaje !== undefined ? (billetera_viaje ? String(billetera_viaje).trim().slice(0, 60) : null) : undefined;

    let query;
    let params;
    if (fechaNorm) {
      query = `
        WITH updated AS (
          UPDATE gastos
          SET monto = $1,
              descripcion = $2,
              categoria = $3,
              subcategoria = $4,
              metodo_pago = $5,
              fecha = ($6::timestamptz AT TIME ZONE 'UTC'),
              tarjeta_id = $7,
              moneda_origen = COALESCE($10, moneda_origen),
              monto_origen = COALESCE($11, monto_origen),
              cotizacion_aplicada = COALESCE($12, cotizacion_aplicada),
              billetera_viaje = CASE WHEN $13::boolean THEN $14 ELSE billetera_viaje END,
              pendiente_revision = false
          WHERE id = $8 AND user_id = $9
          RETURNING *
        )
        SELECT u.*, t.nombre AS tarjeta_nombre, t.banco AS tarjeta_banco, t.color AS tarjeta_color
        FROM updated u
        LEFT JOIN tarjetas t ON u.tarjeta_id = t.id;
      `;
      params = [monto, descripcion, categoria, subcategoria, m_pago, fechaNorm, parsedTarjetaId, id, userId, nextMoneda, nextMontoOrigen, nextCotiz, nextBilletera !== undefined, nextBilletera ?? null];
    } else {
      query = `
        WITH updated AS (
          UPDATE gastos
          SET monto = $1,
              descripcion = $2,
              categoria = $3,
              subcategoria = $4,
              metodo_pago = $5,
              tarjeta_id = $6,
              moneda_origen = COALESCE($9, moneda_origen),
              monto_origen = COALESCE($10, monto_origen),
              cotizacion_aplicada = COALESCE($11, cotizacion_aplicada),
              billetera_viaje = CASE WHEN $12::boolean THEN $13 ELSE billetera_viaje END,
              pendiente_revision = false
          WHERE id = $7 AND user_id = $8
          RETURNING *
        )
        SELECT u.*, t.nombre AS tarjeta_nombre, t.banco AS tarjeta_banco, t.color AS tarjeta_color
        FROM updated u
        LEFT JOIN tarjetas t ON u.tarjeta_id = t.id;
      `;
      params = [monto, descripcion, categoria, subcategoria, m_pago, parsedTarjetaId, id, userId, nextMoneda, nextMontoOrigen, nextCotiz, nextBilletera !== undefined, nextBilletera ?? null];
    }

    const result = await pool.query(query, params);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Gasto no encontrado' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al editar el gasto' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const { id } = req.params;
    const result = await pool.query('DELETE FROM gastos WHERE id = $1 AND user_id = $2 RETURNING *', [id, userId]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Gasto no encontrado' });
    }
    res.json({ message: 'Gasto eliminado' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
