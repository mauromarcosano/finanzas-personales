const express = require('express');
const router = express.Router();
const pool = require('../db');
const { addMonthsToYmd } = require('../utils/date.utils');

const TARJETA_SELECT_COLS = `
  id,
  user_id,
  nombre,
  banco,
  color,
  TO_CHAR(fecha_cierre, 'YYYY-MM-DD') as fecha_cierre,
  TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento,
  es_default,
  created_at
`;

// Obtener todas las tarjetas del usuario ordenadas con la default primero
router.get('/', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const result = await pool.query(
      `SELECT ${TARJETA_SELECT_COLS}
       FROM tarjetas
       WHERE user_id = $1
       ORDER BY es_default DESC, id ASC;`,
      [userId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error obteniendo tarjetas:', err);
    res.status(500).json({ error: 'Error obteniendo tarjetas' });
  }
});

// Crear una nueva tarjeta para el usuario
router.post('/', async (req, res) => {
  const client = await pool.connect();
  try {
    const userId = req.userId || 1;
    const {
      nombre,
      banco = 'otra',
      color = '#5E6AD2',
      fecha_cierre = null,
      fecha_vencimiento = null,
      es_default = false
    } = req.body || {};

    const cleanNombre = typeof nombre === 'string' ? nombre.trim() : '';
    if (!cleanNombre) {
      return res.status(400).json({ error: 'El nombre de la tarjeta es obligatorio' });
    }

    await client.query('BEGIN');

    if (es_default === true) {
      await client.query('UPDATE tarjetas SET es_default = false WHERE user_id = $1 AND es_default = true;', [userId]);
    }

    const insertRes = await client.query(
      `INSERT INTO tarjetas (user_id, nombre, banco, color, fecha_cierre, fecha_vencimiento, es_default)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${TARJETA_SELECT_COLS};`,
      [
        userId,
        cleanNombre,
        String(banco || 'otra').toLowerCase().trim(),
        color || '#5E6AD2',
        fecha_cierre || null,
        fecha_vencimiento || null,
        Boolean(es_default)
      ]
    );

    const created = insertRes.rows[0];
    if (created.es_default && userId === 1 && (created.fecha_cierre || created.fecha_vencimiento)) {
      const upd = await client.query(
        'UPDATE tarjeta_config SET fecha_cierre = COALESCE($1, fecha_cierre), fecha_vencimiento = COALESCE($2, fecha_vencimiento);',
        [created.fecha_cierre, created.fecha_vencimiento]
      );
      if (upd.rowCount === 0) {
        await client.query(
          'INSERT INTO tarjeta_config (fecha_cierre, fecha_vencimiento) VALUES ($1, $2);',
          [created.fecha_cierre, created.fecha_vencimiento]
        );
      }
    }

    await client.query('COMMIT');
    res.status(201).json(created);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error creando tarjeta:', err);
    res.status(500).json({ error: 'Error al crear la tarjeta' });
  } finally {
    client.release();
  }
});

// Actualizar una tarjeta existente del usuario
router.put('/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    const userId = req.userId || 1;
    const { id } = req.params;
    const { nombre, banco, color, fecha_cierre, fecha_vencimiento, es_default } = req.body || {};

    await client.query('BEGIN');

    const existingRes = await client.query(
      `SELECT ${TARJETA_SELECT_COLS} FROM tarjetas WHERE id = $1 AND user_id = $2;`,
      [id, userId]
    );
    if (existingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Tarjeta no encontrada' });
    }
    const existing = existingRes.rows[0];

    const nextNombre = typeof nombre === 'string' && nombre.trim() ? nombre.trim() : existing.nombre;
    const nextBanco = banco !== undefined ? String(banco || 'otra').toLowerCase().trim() : existing.banco;
    const nextColor = color !== undefined ? (color || '#5E6AD2') : existing.color;
    const nextCierre = fecha_cierre !== undefined ? (fecha_cierre || null) : existing.fecha_cierre;
    const nextVenc = fecha_vencimiento !== undefined ? (fecha_vencimiento || null) : existing.fecha_vencimiento;
    const nextDefault = es_default !== undefined ? Boolean(es_default) : existing.es_default;

    if (nextDefault === true) {
      await client.query('UPDATE tarjetas SET es_default = false WHERE user_id = $1 AND id != $2 AND es_default = true;', [userId, id]);
    }

    const updRes = await client.query(
      `UPDATE tarjetas
       SET nombre = $1, banco = $2, color = $3, fecha_cierre = $4, fecha_vencimiento = $5, es_default = $6
       WHERE id = $7 AND user_id = $8
       RETURNING ${TARJETA_SELECT_COLS};`,
      [nextNombre, nextBanco, nextColor, nextCierre, nextVenc, nextDefault, id, userId]
    );

    const updated = updRes.rows[0];
    if (updated.es_default && userId === 1 && (updated.fecha_cierre || updated.fecha_vencimiento)) {
      const syncUpd = await client.query(
        'UPDATE tarjeta_config SET fecha_cierre = COALESCE($1, fecha_cierre), fecha_vencimiento = COALESCE($2, fecha_vencimiento);',
        [updated.fecha_cierre, updated.fecha_vencimiento]
      );
      if (syncUpd.rowCount === 0) {
        await client.query(
          'INSERT INTO tarjeta_config (fecha_cierre, fecha_vencimiento) VALUES ($1, $2);',
          [updated.fecha_cierre, updated.fecha_vencimiento]
        );
      }
    }

    // Completar automáticamente cuotas pendientes que quedaron sin vencimiento al cargar una compra antes de configurar la tarjeta
    if (updated.fecha_vencimiento) {
      const pendingMissingRes = await client.query(
        `SELECT cu.id AS cuota_id, cu.numero_cuota, ct.cuota_inicial
         FROM cuotas_tarjeta cu
         JOIN compras_tarjeta ct ON cu.compra_id = ct.id
         WHERE ct.tarjeta_id = $1 AND ct.user_id = $2
           AND cu.estado = 'Pendiente' AND cu.fecha_vencimiento IS NULL;`,
        [id, userId]
      );
      for (const row of pendingMissingRes.rows) {
        const offset = (parseInt(row.numero_cuota, 10) || 1) - (parseInt(row.cuota_inicial, 10) || 1);
        const computedDue = addMonthsToYmd(updated.fecha_vencimiento, offset);
        if (computedDue) {
          await client.query('UPDATE cuotas_tarjeta SET fecha_vencimiento = $1 WHERE id = $2;', [computedDue, row.cuota_id]);
        }
      }
    }

    await client.query('COMMIT');
    res.json(updated);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error actualizando tarjeta:', err);
    res.status(500).json({ error: 'Error al actualizar la tarjeta' });
  } finally {
    client.release();
  }
});

// Eliminar una tarjeta (protege que quede al menos 1 por usuario)
router.delete('/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    const userId = req.userId || 1;
    const { id } = req.params;
    await client.query('BEGIN');

    const countRes = await client.query('SELECT COUNT(*)::int AS total FROM tarjetas WHERE user_id = $1;', [userId]);
    if ((countRes.rows[0]?.total || 0) <= 1) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Debe quedar al menos una tarjeta configurada' });
    }

    const delRes = await client.query('DELETE FROM tarjetas WHERE id = $1 AND user_id = $2 RETURNING id, es_default;', [id, userId]);
    if (delRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Tarjeta no encontrada' });
    }

    if (delRes.rows[0].es_default) {
      await client.query(
        `UPDATE tarjetas SET es_default = true
         WHERE id = (SELECT id FROM tarjetas WHERE user_id = $1 ORDER BY id ASC LIMIT 1);`,
        [userId]
      );
    }

    await client.query('COMMIT');
    res.json({ success: true, message: 'Tarjeta eliminada' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error eliminando tarjeta:', err);
    res.status(500).json({ error: 'Error al eliminar la tarjeta' });
  } finally {
    client.release();
  }
});

module.exports = router;
