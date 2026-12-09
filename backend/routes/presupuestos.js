const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/presupuestos -> presupuestos del usuario
router.get('/', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const result = await pool.query(`
      SELECT categoria, monto_limite::float AS monto_limite, alerta_80_mes, alerta_100_mes
      FROM presupuestos
      WHERE user_id = $1
      ORDER BY categoria ASC;
    `, [userId]);
    res.json(result.rows);
  } catch (err) {
    console.error('Error obteniendo presupuestos:', err);
    res.status(500).json({ error: 'Error al obtener presupuestos' });
  }
});

// PUT /api/presupuestos (soporta lote { presupuestos: [...] } o único { categoria, monto_limite })
router.put('/', async (req, res) => {
  const userId = req.userId || 1;
  const body = req.body || {};
  const list = Array.isArray(body.presupuestos)
    ? body.presupuestos
    : (body.categoria !== undefined ? [{ categoria: body.categoria, monto_limite: body.monto_limite }] : null);

  if (!list) {
    return res.status(400).json({ error: 'Formato inválido. Se esperaba "presupuestos" o "categoria".' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const item of list) {
      const cat = typeof item.categoria === 'string' ? item.categoria.trim() : '';
      if (!cat) continue;
      const limit = parseFloat(item.monto_limite);
      if (Number.isFinite(limit) && limit > 0) {
        await client.query(
          `INSERT INTO presupuestos (user_id, categoria, monto_limite, updated_at)
           VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
           ON CONFLICT (user_id, categoria) DO UPDATE
           SET monto_limite = EXCLUDED.monto_limite,
               updated_at = CURRENT_TIMESTAMP;`,
          [userId, cat, limit]
        );
      } else {
        await client.query('DELETE FROM presupuestos WHERE user_id = $1 AND categoria = $2;', [userId, cat]);
      }
    }
    const finalRes = await client.query(`
      SELECT categoria, monto_limite::float AS monto_limite, alerta_80_mes, alerta_100_mes
      FROM presupuestos
      WHERE user_id = $1
      ORDER BY categoria ASC;
    `, [userId]);
    await client.query('COMMIT');
    res.json({ success: true, presupuestos: finalRes.rows });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error guardando presupuestos:', err);
    res.status(500).json({ error: 'Error al guardar presupuestos' });
  } finally {
    client.release();
  }
});

// DELETE /api/presupuestos/:categoria
router.delete('/:categoria', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const { categoria } = req.params;
    await pool.query('DELETE FROM presupuestos WHERE user_id = $1 AND categoria = $2;', [userId, categoria]);
    res.json({ success: true });
  } catch (err) {
    console.error('Error eliminando presupuesto:', err);
    res.status(500).json({ error: 'Error al eliminar presupuesto' });
  }
});

const getArgentinaYearMonth = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date()).split('-');
  return {
    year: parseInt(parts[0], 10),
    month: parseInt(parts[1], 10),
    monthKey: `${parts[0]}-${parts[1]}`
  };
};

/**
 * Checks global and category budgets for the current Argentina month (scoped to userId)
 * and sends one-time 80% / 100% Telegram warnings when thresholds are crossed.
 */
const checkAndNotifyBudgets = async ({ pool: dbPool, bot, chatIds, userId = 1, categoria, getCategoryEmoji }) => {
  if (!dbPool || !bot || !Array.isArray(chatIds) || chatIds.length === 0) return;

  const targetCat = categoria || 'Otros';
  const budgetsRes = await dbPool.query(
    `SELECT categoria, monto_limite::float AS monto_limite, alerta_80_mes, alerta_100_mes
     FROM presupuestos
     WHERE user_id = $1 AND (categoria = $2 OR categoria = '__GLOBAL__');`,
    [userId, targetCat]
  );

  if (budgetsRes.rows.length === 0) return;

  const { year, month, monthKey } = getArgentinaYearMonth();

  for (const row of budgetsRes.rows) {
    const isGlobal = row.categoria === '__GLOBAL__';
    const spentQuery = isGlobal
      ? `SELECT COALESCE(SUM(monto), 0)::float AS total
         FROM gastos
         WHERE user_id = $1
           AND extract(year from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = $2
           AND extract(month from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = $3;`
      : `SELECT COALESCE(SUM(monto), 0)::float AS total
         FROM gastos
         WHERE user_id = $1
           AND extract(year from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = $2
           AND extract(month from (fecha AT TIME ZONE 'UTC' AT TIME ZONE 'America/Argentina/Buenos_Aires')) = $3
           AND categoria = $4;`;
    const spentParams = isGlobal ? [userId, year, month] : [userId, year, month, row.categoria];
    const spentRes = await dbPool.query(spentQuery, spentParams);
    const spent = parseFloat(spentRes.rows[0]?.total || 0);
    const limit = parseFloat(row.monto_limite || 0);
    if (limit <= 0) continue;

    const pct = (spent / limit) * 100;
    const label = isGlobal ? 'Presupuesto Global del Mes' : row.categoria.replace(/_/g, ' ');
    const emoji = isGlobal ? '💰' : (getCategoryEmoji ? getCategoryEmoji(row.categoria) : '🏷️');

    let alertTitle = null;
    if (pct >= 100 && row.alerta_100_mes !== monthKey) {
      await dbPool.query(
        'UPDATE presupuestos SET alerta_100_mes = $1, alerta_80_mes = $1 WHERE user_id = $2 AND categoria = $3;',
        [monthKey, userId, row.categoria]
      );
      alertTitle = `🚨 <b>Presupuesto superado (${Math.round(pct)}%)</b>`;
    } else if (pct >= 80 && pct < 100 && row.alerta_80_mes !== monthKey && row.alerta_100_mes !== monthKey) {
      await dbPool.query(
        'UPDATE presupuestos SET alerta_80_mes = $1 WHERE user_id = $2 AND categoria = $3;',
        [monthKey, userId, row.categoria]
      );
      alertTitle = `⚠️ <b>Alerta de presupuesto (${Math.round(pct)}%)</b>`;
    }

    if (alertTitle) {
      const msg = `${alertTitle}\n${emoji} <b>${label}</b>\n💸 <b>Gastado:</b> $${spent.toLocaleString('es-AR', { maximumFractionDigits: 0 })} / $${limit.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;
      for (const cid of chatIds) {
        await bot.sendMessage(cid, msg, { parse_mode: 'HTML' }).catch(err => {
          console.warn('Error enviando alerta de presupuesto:', err.message);
        });
      }
    }
  }
};

module.exports = { router, checkAndNotifyBudgets };
