const express = require('express');
const router = express.Router();
const pool = require('../db');
const { appendGastoToSheets } = require('../googleSheets');
const { addMonthsToYmd, normalizeFechaForDb } = require('../utils/date.utils');

router.get('/', async (req, res) => {
  try {
    const query = `
      SELECT ct.id as cuota_id, ct.numero_cuota, ct.monto, ct.estado, ct.gasto_id,
             TO_CHAR(ct.fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento,
             c.id as compra_id, c.descripcion, c.monto_total, c.cuotas_totales, c.categoria, c.subcategoria, c.fecha_compra,
             TO_CHAR(c.fecha_compra, 'YYYY-MM-DD') as fecha_compra_ymd,
             COALESCE(c.cuota_inicial, 1) as cuota_inicial,
             c.tarjeta_id,
             t.nombre as tarjeta_nombre,
             t.banco as tarjeta_banco,
             t.color as tarjeta_color,
             TO_CHAR(t.fecha_cierre, 'YYYY-MM-DD') as tarjeta_cierre,
             TO_CHAR(t.fecha_vencimiento, 'YYYY-MM-DD') as tarjeta_vencimiento
      FROM cuotas_tarjeta ct
      JOIN compras_tarjeta c ON ct.compra_id = c.id
      LEFT JOIN tarjetas t ON c.tarjeta_id = t.id
      ORDER BY c.fecha_compra DESC, ct.numero_cuota ASC;
    `;
    const result = await pool.query(query);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error obteniendo cuotas' });
  }
});

router.post('/:id/pagar', async (req, res) => {
  try {
    const cuotaId = req.params.id;

    const checkQuery = `
      SELECT ct.id, ct.monto, ct.estado, ct.numero_cuota, c.descripcion, c.categoria, c.subcategoria, c.chat_id, c.cuotas_totales, c.tarjeta_id
      FROM cuotas_tarjeta ct
      JOIN compras_tarjeta c ON ct.compra_id = c.id
      WHERE ct.id = $1
    `;
    const checkRes = await pool.query(checkQuery, [cuotaId]);

    if (checkRes.rows.length === 0) {
      return res.status(404).json({ error: 'Cuota no encontrada' });
    }

    const cuota = checkRes.rows[0];
    if (cuota.estado === 'Pagada') {
      return res.status(400).json({ error: 'La cuota ya está pagada' });
    }

    const desc = `${cuota.descripcion} (Cuota ${cuota.numero_cuota}/${cuota.cuotas_totales})`;

    const gastoQuery = `
      INSERT INTO gastos (chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, tarjeta_id)
      VALUES ($1, $2, $3, $4, $5, 'Tarjeta_Credito', $6)
      RETURNING id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, tarjeta_id, fecha;
    `;
    const gastoRes = await pool.query(gastoQuery, [
      cuota.chat_id,
      cuota.monto,
      desc,
      cuota.categoria,
      cuota.subcategoria,
      cuota.tarjeta_id || null
    ]);
    const nuevoGasto = gastoRes.rows[0];

    await pool.query(
      `UPDATE cuotas_tarjeta SET estado = 'Pagada', gasto_id = $1 WHERE id = $2`,
      [nuevoGasto.id, cuotaId]
    );

    appendGastoToSheets(nuevoGasto);

    res.json({ success: true, message: 'Cuota liquidada exitosamente', gasto: nuevoGasto });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error liquidando cuota' });
  }
});

// Cambiar estado de una cuota individual ('Pagada' <-> 'Pendiente') para corregir discrepancias
router.patch('/:id/estado', async (req, res) => {
  try {
    const { id } = req.params;
    const { estado } = req.body || {};
    if (estado !== 'Pagada' && estado !== 'Pendiente') {
      return res.status(400).json({ error: 'Estado inválido (usar Pagada o Pendiente)' });
    }
    const updRes = await pool.query(
      `UPDATE cuotas_tarjeta SET estado = $1 WHERE id = $2 RETURNING id, compra_id, numero_cuota, monto, estado, TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento;`,
      [estado, id]
    );
    if (updRes.rows.length === 0) {
      return res.status(404).json({ error: 'Cuota no encontrada' });
    }
    res.json(updRes.rows[0]);
  } catch (err) {
    console.error('Error actualizando estado de cuota:', err);
    res.status(500).json({ error: 'Error actualizando estado de cuota' });
  }
});

// Editor completo de compra en cuotas (backwards-compatible con { descripcion, monto })
router.put('/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;
    const {
      descripcion,
      monto,
      monto_tipo,
      cuotas_totales,
      cuota_inicial,
      fecha_compra,
      fecha_primer_vencimiento,
      categoria,
      subcategoria,
      tarjeta_id
    } = req.body || {};

    let compraId = null;
    const cuotaLookup = await client.query('SELECT compra_id FROM cuotas_tarjeta WHERE id = $1', [id]);
    if (cuotaLookup.rows.length > 0) {
      compraId = cuotaLookup.rows[0].compra_id;
    } else {
      const compraLookup = await client.query('SELECT id FROM compras_tarjeta WHERE id = $1', [id]);
      if (compraLookup.rows.length > 0) {
        compraId = compraLookup.rows[0].id;
      }
    }

    if (!compraId) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Compra/Cuota no encontrada' });
    }

    const existingCompraRes = await client.query('SELECT * FROM compras_tarjeta WHERE id = $1', [compraId]);
    const existing = existingCompraRes.rows[0];

    const nextDesc = typeof descripcion === 'string' && descripcion.trim() ? descripcion.trim() : existing.descripcion;
    const nextCuotasTotales = cuotas_totales !== undefined
      ? Math.max(1, Math.min(48, parseInt(cuotas_totales, 10) || existing.cuotas_totales || 1))
      : (existing.cuotas_totales || 1);
    const hasCuotaInicialOverride = cuota_inicial !== undefined && cuota_inicial !== null && cuota_inicial !== '';
    const nextCuotaInicial = hasCuotaInicialOverride
      ? Math.max(1, Math.min(nextCuotasTotales, parseInt(cuota_inicial, 10) || 1))
      : (existing.cuota_inicial || 1);

    const parsedMonto = monto !== undefined && monto !== null && monto !== ''
      ? parseFloat(monto)
      : parseFloat(existing.monto_por_cuota);

    let nextMontoPorCuota = parsedMonto;
    let nextMontoTotal = parsedMonto * nextCuotasTotales;
    if (monto_tipo === 'total') {
      nextMontoTotal = parsedMonto;
      nextMontoPorCuota = Number((parsedMonto / nextCuotasTotales).toFixed(2));
    }

    const nextCategoria = categoria !== undefined ? (categoria || 'Otros') : existing.categoria;
    const nextSubcategoria = subcategoria !== undefined ? (subcategoria || 'Otros') : existing.subcategoria;
    const nextTarjetaId = tarjeta_id !== undefined
      ? (tarjeta_id === '' || tarjeta_id === null ? null : parseInt(tarjeta_id, 10))
      : existing.tarjeta_id;
    const nextFechaCompra = fecha_compra ? normalizeFechaForDb(fecha_compra) : null;

    if (nextFechaCompra) {
      await client.query(
        `UPDATE compras_tarjeta
         SET descripcion = $1, monto_total = $2, cuotas_totales = $3, monto_por_cuota = $4,
             categoria = $5, subcategoria = $6, cuota_inicial = $7,
             fecha_compra = ($8::timestamptz AT TIME ZONE 'UTC'), tarjeta_id = $9
         WHERE id = $10;`,
        [
          nextDesc,
          nextMontoTotal,
          nextCuotasTotales,
          nextMontoPorCuota,
          nextCategoria,
          nextSubcategoria,
          nextCuotaInicial,
          nextFechaCompra,
          nextTarjetaId,
          compraId
        ]
      );
    } else {
      await client.query(
        `UPDATE compras_tarjeta
         SET descripcion = $1, monto_total = $2, cuotas_totales = $3, monto_por_cuota = $4,
             categoria = $5, subcategoria = $6, cuota_inicial = $7, tarjeta_id = $8
         WHERE id = $9;`,
        [
          nextDesc,
          nextMontoTotal,
          nextCuotasTotales,
          nextMontoPorCuota,
          nextCategoria,
          nextSubcategoria,
          nextCuotaInicial,
          nextTarjetaId,
          compraId
        ]
      );
    }

    // Reconciliar filas de cuotas_tarjeta para esta compra
    const existingCuotasRes = await client.query(
      `SELECT id, numero_cuota, estado, TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento
       FROM cuotas_tarjeta WHERE compra_id = $1 ORDER BY numero_cuota ASC;`,
      [compraId]
    );
    const byNum = new Map(existingCuotasRes.rows.map(r => [r.numero_cuota, r]));

    await client.query('DELETE FROM cuotas_tarjeta WHERE compra_id = $1 AND numero_cuota > $2;', [
      compraId,
      nextCuotasTotales
    ]);

    const cleanFirstDue = typeof fecha_primer_vencimiento === 'string' && /^\d{4}-\d{2}-\d{2}/.test(fecha_primer_vencimiento.trim())
      ? fecha_primer_vencimiento.trim().slice(0, 10)
      : null;

    for (let i = 1; i <= nextCuotasTotales; i++) {
      const prev = byNum.get(i);
      const dueDate = cleanFirstDue
        ? addMonthsToYmd(cleanFirstDue, i - nextCuotaInicial)
        : (prev ? prev.fecha_vencimiento : null);
      const nextEstado = hasCuotaInicialOverride
        ? (i < nextCuotaInicial ? 'Pagada' : 'Pendiente')
        : (prev ? prev.estado : 'Pendiente');

      if (prev) {
        await client.query(
          `UPDATE cuotas_tarjeta SET monto = $1, estado = $2, fecha_vencimiento = $3 WHERE id = $4;`,
          [nextMontoPorCuota, nextEstado, dueDate, prev.id]
        );
      } else {
        await client.query(
          `INSERT INTO cuotas_tarjeta (compra_id, numero_cuota, monto, estado, fecha_vencimiento)
           VALUES ($1, $2, $3, $4, $5);`,
          [compraId, i, nextMontoPorCuota, nextEstado, dueDate]
        );
      }
    }

    await client.query('COMMIT');
    res.json({ success: true, message: 'Cuota actualizada', compra_id: compraId });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(err);
    res.status(500).json({ error: 'Error actualizando cuota' });
  } finally {
    client.release();
  }
});

// Liquidar todo el resumen (global o filtrado por tarjeta_id)
router.post('/liquidar_mes', async (req, res) => {
  const { cuotasIds, tarjeta_id } = req.body || {};
  const scopedTarjetaId = tarjeta_id ? parseInt(tarjeta_id, 10) : null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let cuotasRes;
    if (cuotasIds && Array.isArray(cuotasIds) && cuotasIds.length > 0) {
      cuotasRes = await client.query(`
        SELECT ct.id, ct.monto, ct.estado, ct.numero_cuota, ct.fecha_vencimiento,
               c.id as compra_id, c.descripcion, c.categoria, c.subcategoria, c.chat_id, c.cuotas_totales, c.tarjeta_id
        FROM cuotas_tarjeta ct
        JOIN compras_tarjeta c ON ct.compra_id = c.id
        WHERE ct.id = ANY($1::int[]) AND ct.estado = 'Pendiente'
      `, [cuotasIds]);
    } else if (scopedTarjetaId) {
      cuotasRes = await client.query(`
        SELECT DISTINCT ON (c.id) ct.id, ct.monto, ct.estado, ct.numero_cuota, ct.fecha_vencimiento,
               c.id as compra_id, c.descripcion, c.categoria, c.subcategoria, c.chat_id, c.cuotas_totales, c.tarjeta_id
        FROM cuotas_tarjeta ct
        JOIN compras_tarjeta c ON ct.compra_id = c.id
        WHERE ct.estado = 'Pendiente' AND c.tarjeta_id = $1
        ORDER BY c.id, ct.numero_cuota ASC
      `, [scopedTarjetaId]);
    } else {
      cuotasRes = await client.query(`
        SELECT DISTINCT ON (c.id) ct.id, ct.monto, ct.estado, ct.numero_cuota, ct.fecha_vencimiento,
               c.id as compra_id, c.descripcion, c.categoria, c.subcategoria, c.chat_id, c.cuotas_totales, c.tarjeta_id
        FROM cuotas_tarjeta ct
        JOIN compras_tarjeta c ON ct.compra_id = c.id
        WHERE ct.estado = 'Pendiente'
        ORDER BY c.id, ct.numero_cuota ASC
      `);
    }

    const suscripcionesRes = scopedTarjetaId
      ? await client.query('SELECT * FROM suscripciones WHERE tarjeta_id = $1', [scopedTarjetaId])
      : await client.query('SELECT * FROM suscripciones');

    const gastosGenerados = [];
    const affectedTarjetaIds = new Set();
    if (scopedTarjetaId) affectedTarjetaIds.add(scopedTarjetaId);

    for (const cuota of cuotasRes.rows) {
      if (cuota.tarjeta_id) affectedTarjetaIds.add(cuota.tarjeta_id);
      const desc = cuota.cuotas_totales > 1 ? `${cuota.descripcion} (Cuota ${cuota.numero_cuota}/${cuota.cuotas_totales})` : cuota.descripcion;
      const gastoRes = await client.query(`
        INSERT INTO gastos (chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, tarjeta_id)
        VALUES ($1, $2, $3, $4, $5, 'Tarjeta_Credito', $6)
        RETURNING id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, tarjeta_id, fecha;
      `, [cuota.chat_id, cuota.monto, desc, cuota.categoria, cuota.subcategoria, cuota.tarjeta_id || null]);

      const nuevoGasto = gastoRes.rows[0];
      gastosGenerados.push(nuevoGasto);

      await client.query(`UPDATE cuotas_tarjeta SET estado = 'Pagada', gasto_id = $1 WHERE id = $2`, [nuevoGasto.id, cuota.id]);

      if (cuota.numero_cuota < cuota.cuotas_totales) {
        const nextCheck = await client.query(
          `SELECT id FROM cuotas_tarjeta WHERE compra_id = $1 AND numero_cuota = $2`,
          [cuota.compra_id, cuota.numero_cuota + 1]
        );
        if (nextCheck.rows.length === 0) {
          const nextDue = cuota.fecha_vencimiento
            ? addMonthsToYmd(new Date(cuota.fecha_vencimiento).toISOString().slice(0, 10), 1)
            : null;
          await client.query(`
            INSERT INTO cuotas_tarjeta (compra_id, numero_cuota, monto, estado, fecha_vencimiento)
            VALUES ($1, $2, $3, 'Pendiente', $4)
          `, [cuota.compra_id, cuota.numero_cuota + 1, cuota.monto, nextDue]);
        }
      }
    }

    for (const sub of suscripcionesRes.rows) {
      if (sub.tarjeta_id) affectedTarjetaIds.add(sub.tarjeta_id);
      const gastoRes = await client.query(`
        INSERT INTO gastos (chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, tarjeta_id)
        VALUES ($1, $2, $3, $4, $5, 'Tarjeta_Credito', $6)
        RETURNING id, chat_id, monto, descripcion, categoria, subcategoria, metodo_pago, tarjeta_id, fecha;
      `, [sub.chat_id, sub.monto, sub.descripcion, sub.categoria, sub.subcategoria, sub.tarjeta_id || null]);

      gastosGenerados.push(gastoRes.rows[0]);
    }

    // Avanzar fechas de cierre/vencimiento en tarjetas afectadas
    if (affectedTarjetaIds.size > 0) {
      const idsArr = Array.from(affectedTarjetaIds);
      const tRes = await client.query(
        `SELECT id, es_default, TO_CHAR(fecha_cierre, 'YYYY-MM-DD') as fecha_cierre, TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento
         FROM tarjetas WHERE id = ANY($1::int[]);`,
        [idsArr]
      );
      for (const card of tRes.rows) {
        if (card.fecha_cierre) {
          const newCierre = addMonthsToYmd(card.fecha_cierre, 1);
          const newVenc = card.fecha_vencimiento ? addMonthsToYmd(card.fecha_vencimiento, 1) : null;
          await client.query(
            'UPDATE tarjetas SET fecha_cierre = $1, fecha_vencimiento = $2 WHERE id = $3;',
            [newCierre, newVenc, card.id]
          );
          if (card.es_default) {
            await client.query(
              'UPDATE tarjeta_config SET fecha_cierre = $1, fecha_vencimiento = $2;',
              [newCierre, newVenc]
            );
          }
        }
      }
    } else if (!scopedTarjetaId) {
      const configRes = await client.query(
        "SELECT TO_CHAR(fecha_cierre, 'YYYY-MM-DD') as fecha_cierre, TO_CHAR(fecha_vencimiento, 'YYYY-MM-DD') as fecha_vencimiento FROM tarjeta_config LIMIT 1;"
      );
      if (configRes.rows.length > 0 && configRes.rows[0].fecha_cierre) {
        const newCierre = addMonthsToYmd(configRes.rows[0].fecha_cierre, 1);
        const newVenc = configRes.rows[0].fecha_vencimiento
          ? addMonthsToYmd(configRes.rows[0].fecha_vencimiento, 1)
          : null;
        await client.query('UPDATE tarjeta_config SET fecha_cierre = $1, fecha_vencimiento = $2;', [newCierre, newVenc]);
      }
    }

    await client.query('COMMIT');

    for (const g of gastosGenerados) {
      appendGastoToSheets(g);
    }

    res.json({ success: true, message: 'Resumen liquidado exitosamente', totalItems: gastosGenerados.length });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error liquidando resumen:', error);
    res.status(500).json({ error: 'Error liquidando resumen' });
  } finally {
    client.release();
  }
});

// Eliminar compra de tarjeta (y todas sus cuotas) por cuota_id
router.delete('/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;

    const cuotaRes = await client.query('SELECT compra_id FROM cuotas_tarjeta WHERE id = $1', [id]);
    let compraId = id;
    if (cuotaRes.rows.length > 0) {
      compraId = cuotaRes.rows[0].compra_id;
    }

    await client.query('DELETE FROM cuotas_tarjeta WHERE compra_id = $1', [compraId]);
    await client.query('DELETE FROM compras_tarjeta WHERE id = $1', [compraId]);

    await client.query('COMMIT');
    res.json({ success: true, message: 'Compra de tarjeta eliminada exitosamente' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error al borrar compra de tarjeta:', err);
    res.status(500).json({ error: 'Error al eliminar la compra de tarjeta' });
  } finally {
    client.release();
  }
});

module.exports = router;
