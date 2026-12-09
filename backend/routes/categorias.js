const express = require('express');
const router = express.Router();
const pool = require('../db');
const { DEFAULT_CATEGORIES } = require('../services/users.service');

// Obtener categorías del usuario actual
router.get('/', async (req, res) => {
  try {
    const userId = req.userId || 1;
    const result = await pool.query('SELECT config FROM categorias_config WHERE user_id = $1 LIMIT 1;', [userId]);
    if (result.rows.length === 0) {
      return res.json(DEFAULT_CATEGORIES);
    }
    res.json(result.rows[0].config);
  } catch (error) {
    console.error('Error obteniendo categorías:', error);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

// Guardar categorías del usuario actual (reemplaza su configuración)
router.post('/', async (req, res) => {
  const userId = req.userId || 1;
  const { categorias } = req.body;
  if (!categorias || !Array.isArray(categorias)) {
    return res.status(400).json({ error: 'Formato inválido. Se esperaba un array "categorias".' });
  }

  try {
    await pool.query(
      `INSERT INTO categorias_config (user_id, config)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET config = EXCLUDED.config;`,
      [userId, JSON.stringify(categorias)]
    );
    res.json({ success: true, categorias });
  } catch (error) {
    console.error('Error guardando categorías:', error);
    res.status(500).json({ error: 'Error del servidor' });
  }
});

module.exports = router;
