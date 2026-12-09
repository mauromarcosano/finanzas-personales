const express = require('express');
const router = express.Router();
const pool = require('../db');

const USUARIOS_AUTORIZADOS = (process.env.TELEGRAM_ALLOWED_USERS || '')
  .split(',')
  .map(id => parseInt(id.trim(), 10))
  .filter(id => !isNaN(id));

// Obtener suscripciones con info de tarjeta asociada
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT s.*, t.nombre AS tarjeta_nombre, t.banco AS tarjeta_banco, t.color AS tarjeta_color
      FROM suscripciones s
      LEFT JOIN tarjetas t ON s.tarjeta_id = t.id
      ORDER BY s.fecha_agregado DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error obteniendo suscripciones' });
  }
});

// Agregar suscripción
router.post('/', async (req, res) => {
  try {
    const { descripcion, monto, categoria, subcategoria, chat_id, tarjeta_id } = req.body;
    const cid = chat_id || (USUARIOS_AUTORIZADOS[0] || 0);

    let resolvedTarjetaId = tarjeta_id ? parseInt(tarjeta_id, 10) : null;
    if (!resolvedTarjetaId) {
      const defCard = await pool.query('SELECT id FROM tarjetas ORDER BY es_default DESC, id ASC LIMIT 1;');
      resolvedTarjetaId = defCard.rows[0]?.id || null;
    }

    const query = `
      INSERT INTO suscripciones (chat_id, descripcion, monto, categoria, subcategoria, tarjeta_id)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *;
    `;
    const result = await pool.query(query, [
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

// Editar suscripción
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { descripcion, monto, categoria, subcategoria, tarjeta_id } = req.body;

    const existingRes = await pool.query('SELECT * FROM suscripciones WHERE id = $1', [id]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: 'Suscripción no encontrada' });
    }
    const existing = existingRes.rows[0];

    const nextDesc = typeof descripcion === 'string' && descripcion.trim() ? descripcion.trim() : existing.descripcion;
    const nextMonto = monto !== undefined && monto !== null ? monto : existing.monto;
    const nextCat = categoria !== undefined ? (categoria || 'Otros') : existing.categoria;
    const nextSub = subcategoria !== undefined ? (subcategoria || 'Otros') : existing.subcategoria;
    const nextTarjetaId = tarjeta_id !== undefined
      ? (tarjeta_id === '' || tarjeta_id === null ? null : parseInt(tarjeta_id, 10))
      : existing.tarjeta_id;

    const result = await pool.query(
      `UPDATE suscripciones
       SET descripcion = $1, monto = $2, categoria = $3, subcategoria = $4, tarjeta_id = $5
       WHERE id = $6
       RETURNING *;`,
      [nextDesc, nextMonto, nextCat, nextSub, nextTarjetaId, id]
    );

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al actualizar suscripción' });
  }
});

// Borrar suscripción
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM suscripciones WHERE id = $1 RETURNING *', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Suscripción no encontrada' });
    }
    res.json({ message: 'Suscripción eliminada' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
