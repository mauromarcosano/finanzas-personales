const express = require('express');
const router = express.Router();
const pool = require('../db');

// Obtener suscripciones del usuario con info de tarjeta asociada
router.get('/', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const result = await pool.query(`
      SELECT s.*, t.nombre AS tarjeta_nombre, t.banco AS tarjeta_banco, t.color AS tarjeta_color
      FROM suscripciones s
      LEFT JOIN tarjetas t ON s.tarjeta_id = t.id
      WHERE s.user_id = $1
      ORDER BY s.fecha_agregado DESC
    `, [userId]);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error obteniendo suscripciones' });
  }
});

// Agregar suscripción para el usuario
router.post('/', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const { descripcion, monto, categoria, subcategoria, chat_id, tarjeta_id } = req.body;
    const cid = chat_id || 0;

    let resolvedTarjetaId = tarjeta_id ? parseInt(tarjeta_id, 10) : null;
    if (resolvedTarjetaId) {
      const ownCard = await pool.query('SELECT id FROM tarjetas WHERE id = $1 AND user_id = $2;', [resolvedTarjetaId, userId]);
      if (ownCard.rows.length === 0) resolvedTarjetaId = null;
    }
    if (!resolvedTarjetaId) {
      const defCard = await pool.query('SELECT id FROM tarjetas WHERE user_id = $1 ORDER BY es_default DESC, id ASC LIMIT 1;', [userId]);
      resolvedTarjetaId = defCard.rows[0]?.id || null;
    }

    const query = `
      INSERT INTO suscripciones (user_id, chat_id, descripcion, monto, categoria, subcategoria, tarjeta_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *;
    `;
    const result = await pool.query(query, [
      userId,
      cid,
      descripcion,
      monto,
      categoria || 'Otros',
      subcategoria || 'Otros',
      resolvedTarjetaId
    ]);
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al agregar suscripción' });
  }
});

// Editar suscripción del usuario
router.put('/:id', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const { id } = req.params;
    const { descripcion, monto, categoria, subcategoria, tarjeta_id } = req.body;

    const existingRes = await pool.query('SELECT * FROM suscripciones WHERE id = $1 AND user_id = $2', [id, userId]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Suscripción no encontrada' });
    }
    const existing = existingRes.rows[0];

    const nextDesc = typeof descripcion === 'string' && descripcion.trim() ? descripcion.trim() : existing.descripcion;
    const nextMonto = monto !== undefined && monto !== null ? monto : existing.monto;
    const nextCat = categoria !== undefined ? (categoria || 'Otros') : existing.categoria;
    const nextSub = subcategoria !== undefined ? (subcategoria || 'Otros') : existing.subcategoria;
    let nextTarjetaId = tarjeta_id !== undefined
      ? (tarjeta_id === '' || tarjeta_id === null ? null : parseInt(tarjeta_id, 10))
      : existing.tarjeta_id;
    if (nextTarjetaId) {
      const ownCard = await pool.query('SELECT id FROM tarjetas WHERE id = $1 AND user_id = $2;', [nextTarjetaId, userId]);
      if (ownCard.rows.length === 0) nextTarjetaId = existing.tarjeta_id;
    }

    const result = await pool.query(
      `UPDATE suscripciones
       SET descripcion = $1, monto = $2, categoria = $3, subcategoria = $4, tarjeta_id = $5
       WHERE id = $6 AND user_id = $7
       RETURNING *;`,
      [nextDesc, nextMonto, nextCat, nextSub, nextTarjetaId, id, userId]
    );

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al actualizar suscripción' });
  }
});

// Borrar suscripción del usuario
router.delete('/:id', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const { id } = req.params;
    const result = await pool.query('DELETE FROM suscripciones WHERE id = $1 AND user_id = $2 RETURNING *', [id, userId]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Suscripción no encontrada' });
    }
    res.json({ message: 'Suscripción eliminada' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
