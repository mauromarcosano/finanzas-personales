const express = require('express');
const router = express.Router();
const pool = require('../db');

// Obtener configuración de la tarjeta principal del usuario
router.get('/', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const cardRes = await pool.query(
      "SELECT TO_CHAR(fecha_cierre, 'YYYY-MM-DD') as fecha_cierre, TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento FROM tarjetas WHERE user_id = $1 ORDER BY es_default DESC, id ASC LIMIT 1;",
      [userId]
    );
    if (cardRes.rows.length > 0 && (cardRes.rows[0].fecha_cierre || cardRes.rows[0].fecha_vencimiento)) {
      return res.json(cardRes.rows[0]);
    }
    if (userId === 1) {
      const result = await pool.query("SELECT TO_CHAR(fecha_cierre, 'YYYY-MM-DD') as fecha_cierre, TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento FROM tarjeta_config LIMIT 1");
      if (result.rows.length > 0) {
        return res.json(result.rows[0]);
      }
    }
    res.json({ fecha_cierre: new Date().toISOString().split('T')[0], fecha_vencimiento: new Date().toISOString().split('T')[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error obteniendo config de tarjeta' });
  }
});

// Actualizar configuración de tarjeta principal del usuario
router.post('/', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const { fecha_cierre, fecha_vencimiento } = req.body;
    await pool.query(
      `UPDATE tarjetas
       SET fecha_cierre = $1, fecha_vencimiento = $2
       WHERE id = (SELECT id FROM tarjetas WHERE user_id = $3 ORDER BY es_default DESC, id ASC LIMIT 1);`,
      [fecha_cierre, fecha_vencimiento, userId]
    );
    if (userId === 1) {
      const upd = await pool.query('UPDATE tarjeta_config SET fecha_cierre = $1, fecha_vencimiento = $2', [fecha_cierre, fecha_vencimiento]);
      if (upd.rowCount === 0) {
        await pool.query('INSERT INTO tarjeta_config (fecha_cierre, fecha_vencimiento) VALUES ($1, $2)', [fecha_cierre, fecha_vencimiento]);
      }
    }
    res.json({ success: true, message: 'Configuración actualizada', fecha_cierre, fecha_vencimiento });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error actualizando config de tarjeta' });
  }
});

module.exports = router;
