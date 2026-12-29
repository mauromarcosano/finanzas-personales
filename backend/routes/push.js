const express = require('express');
const router = express.Router();
const pool = require('../db');
const {
  getPushStatusForUser,
  savePushSubscription,
  removePushSubscription,
  sendPushToUser
} = require('../services/pushNotification.service');

// GET /api/push/status -> Clave pública VAPID y cantidad de dispositivos activos
router.get('/status', async (req, res) => {
  try {
    const userId = req.userId;
    const status = await getPushStatusForUser(pool, userId);
    res.json(status);
  } catch (err) {
    console.error('[Push] Error obteniendo estado:', err);
    res.status(500).json({ error: 'No se pudo obtener el estado de notificaciones push' });
  }
});

// POST /api/push/subscribe -> Guarda o actualiza la suscripción Web Push del dispositivo
router.post('/subscribe', async (req, res) => {
  try {
    const userId = req.userId;
    const subscription = req.body?.subscription || req.body;
    const userAgent = req.headers['user-agent'] || null;
    const result = await savePushSubscription(pool, userId, subscription, userAgent);
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[Push] Error guardando suscripción:', err.message);
    res.status(400).json({ error: err.message || 'Suscripción inválida' });
  }
});

// DELETE /api/push/subscribe -> Desactiva una suscripción (o todas si no se envía endpoint)
router.delete('/subscribe', async (req, res) => {
  try {
    const userId = req.userId;
    const endpoint = req.body?.endpoint || req.query?.endpoint || null;
    const result = await removePushSubscription(pool, userId, endpoint);
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[Push] Error eliminando suscripción:', err.message);
    res.status(500).json({ error: 'No se pudo desactivar las notificaciones' });
  }
});

// POST /api/push/test -> Envía una notificación de prueba al usuario actual
router.post('/test', async (req, res) => {
  try {
    const userId = req.userId;
    const result = await sendPushToUser(pool, userId, {
      title: '✨ Alertas activas en tu iPhone',
      body: 'Cuando entre un gasto de ARQ o Ualá te avisamos acá para categorizarlo en 1 toque.',
      icon: '/apple-touch-icon.png',
      badge: '/apple-touch-icon.png',
      tag: 'push-test',
      url: '/?review_pending=1'
    });
    res.json({ ok: result.sent > 0, ...result });
  } catch (err) {
    console.error('[Push] Error enviando prueba:', err.message);
    res.status(500).json({ error: 'No se pudo enviar la notificación de prueba' });
  }
});

module.exports = router;
