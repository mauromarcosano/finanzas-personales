const assert = require('assert');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const {
  parseResumenWithAI,
  reconcileItemsWithDb,
  matchCardFromTarjetas,
  classifyScanError
} = require('../services/resumenParser.service');
const { DEFAULT_CATEGORIES } = require('../services/users.service');

const PDF_PATH = 'C:/Users/mauro/.gemini/antigravity/brain/35d1904d-1476-4be4-bcd1-d6b852f90cf2/.user_uploaded/media_1797195311579_d4e09bbc.pdf';

async function main() {
  assert(fs.existsSync(PDF_PATH), `Missing Banco Macro test PDF at ${PDF_PATH}`);
  const apiKey = (process.env.GEMINI_API_KEY || '').replace(/['" ]/g, '');
  assert(apiKey, 'GEMINI_API_KEY is required in backend/.env for live AI extraction verification');

  const cleanBase64 = fs.readFileSync(PDF_PATH).toString('base64');
  console.log(`Testing live AI extraction against Banco Macro Visa Platinum PDF (${(Buffer.byteLength(cleanBase64, 'base64') / 1024).toFixed(1)} KB)...`);

  const parsed = await parseResumenWithAI({
    cleanBase64,
    mimeType: 'application/pdf',
    userCategories: DEFAULT_CATEGORIES,
    geminiApiKey: apiKey,
    timeoutMs: 60000
  });

  console.log('Metadata:', {
    banco: parsed.banco,
    marca: parsed.marca,
    banco_tarjeta: parsed.banco_tarjeta,
    banco_slug: parsed.banco_slug,
    ultimos_4: parsed.ultimos_4,
    periodo: parsed.periodo,
    cierre_actual: parsed.cierre_actual,
    vencimiento: parsed.vencimiento,
    proximo_cierre: parsed.proximo_cierre,
    proximo_vencimiento: parsed.proximo_vencimiento
  });
  console.log('Totals:', {
    total_resumen_ars: parsed.total_resumen_ars,
    total_calculado_ars: parsed.total_calculado_ars,
    subtotal_consumos_ars: parsed.subtotal_consumos_ars,
    subtotal_impuestos_ars: parsed.subtotal_impuestos_ars,
    diferencia_ars: parsed.diferencia_ars,
    total_resumen_usd: parsed.total_resumen_usd,
    total_calculado_usd: parsed.total_calculado_usd,
    diferencia_usd: parsed.diferencia_usd,
    cuadra_exacto: parsed.cuadra_exacto
  });
  console.log('Counts:', parsed.counts);

  // 1. Metadata assertions
  assert.strictEqual(parsed.banco_slug, 'macro', 'banco_slug should detect macro');
  assert(/macro/i.test(parsed.banco_tarjeta), 'banco_tarjeta should mention Macro');
  assert(/visa/i.test(parsed.banco_tarjeta), 'banco_tarjeta should mention Visa');
  assert.strictEqual(parsed.cierre_actual, '2026-12-10', 'cierre_actual mismatch');
  assert.strictEqual(parsed.vencimiento, '2026-12-18', 'vencimiento mismatch');
  assert.strictEqual(parsed.proximo_cierre, '2027-01-07', 'proximo_cierre mismatch');
  assert.strictEqual(parsed.proximo_vencimiento, '2027-01-15', 'proximo_vencimiento mismatch');

  // 2. Exact financial balance assertions
  assert(Math.abs(parsed.subtotal_consumos_ars - 395001.01) <= 0.02, `Consumos ARS mismatch: ${parsed.subtotal_consumos_ars}`);
  assert(Math.abs(parsed.subtotal_impuestos_ars - 13014.74) <= 0.02, `Impuestos ARS mismatch: ${parsed.subtotal_impuestos_ars}`);
  assert(Math.abs(parsed.total_calculado_ars - 408015.75) <= 0.02, `Total ARS mismatch: ${parsed.total_calculado_ars}`);
  assert(Math.abs(parsed.total_calculado_usd - 7.98) <= 0.02, `Total USD mismatch: ${parsed.total_calculado_usd}`);
  assert.strictEqual(parsed.cuadra_exacto, true, 'Statement totals should match calculated subtotals cleanly');

  // 3. Row classification assertions
  const taxes = parsed.items.filter(i => i.es_impuesto);
  const cuotas = parsed.items.filter(i => i.tipo === 'cuota');
  const usdItems = parsed.items.filter(i => i.moneda === 'USD');
  const recurringItems = parsed.items.filter(i => i.recurrente);

  assert.strictEqual(taxes.length, 7, `Expected 7 tax items, got ${taxes.length}`);
  assert.strictEqual(cuotas.length, 7, `Expected 7 installment items, got ${cuotas.length}`);
  assert.strictEqual(usdItems.length, 2, `Expected 2 USD items, got ${usdItems.length}`);
  assert(recurringItems.length >= 4, `Expected >= 4 recurring subscriptions, got ${recurringItems.length}`);

  const expectedCuotaPairs = ['8/9', '7/9', '6/6', '4/6', '4/10', '2/6', '2/6'].sort();
  const actualCuotaPairs = cuotas.map(c => `${c.cuota_actual}/${c.total_cuotas}`).sort();
  assert.deepStrictEqual(actualCuotaPairs, expectedCuotaPairs, `Installment pairs mismatch: ${actualCuotaPairs.join(', ')}`);

  // Ensure informational / previous balance lines were ignored
  const forbidden = parsed.items.filter(i => /saldo anterior|su pago en pesos|total consumos|saldo actual/i.test(i.descripcion_resumen));
  assert.strictEqual(forbidden.length, 0, 'Informational rows should be excluded');

  // 4. Card detection & ±5% reconciliation test (Zapatillas ~$6.600 matching DIGITALSPORT $6.499,83)
  const fakeTarjetas = [
    { id: 1, nombre: 'Banco Macro', banco: 'macro', es_default: true },
    { id: 2, nombre: 'Santander', banco: 'santander', es_default: false }
  ];
  const detectedCardId = matchCardFromTarjetas(parsed, fakeTarjetas);
  assert.strictEqual(detectedCardId, 1, 'Should auto-match Banco Macro card');

  const { items: reconciled, reconciliation_summary } = reconcileItemsWithDb(
    parsed.items,
    {
      detectedTarjetaId: detectedCardId,
      gastos: [
        { id: 501, descripcion: 'Zapatillas', monto: 6600, moneda: 'ARS', fecha: '2026-12-01T12:00:00Z', tarjeta_id: 1 }
      ],
      cuotas: [],
      suscripciones: []
    },
    parsed
  );

  const digitalSport = reconciled.find(i => /digitalsport/i.test(i.descripcion_resumen));
  assert(digitalSport, 'Expected DIGITALSPORT row');
  assert.strictEqual(digitalSport.ya_registrado, true, 'DIGITALSPORT ($6.499,83) should ±5% match "Zapatillas" ($6.600)');
  assert.strictEqual(digitalSport.coincidencia_con, 'Zapatillas');
  assert(reconciliation_summary.matched_count === 1, `Expected 1 matched item, got ${reconciliation_summary.matched_count}`);

  // 5. Simulate staging checkbox default & unchecking a loaned expense (MERPAGO*VEOQUIERO $60.642,00)
  const checkedMap = {};
  reconciled.forEach(i => {
    checkedMap[i.id] = !i.ya_registrado;
  });
  const loanedItem = reconciled.find(i => /veoquiero/i.test(i.descripcion_resumen));
  assert(loanedItem, 'Expected MERPAGO*VEOQUIERO row');
  const beforeUncheckArs = reconciled
    .filter(i => checkedMap[i.id] && i.moneda === 'ARS')
    .reduce((acc, i) => acc + i.monto, 0);

  checkedMap[loanedItem.id] = false;
  const afterUncheckArs = reconciled
    .filter(i => checkedMap[i.id] && i.moneda === 'ARS')
    .reduce((acc, i) => acc + i.monto, 0);

  assert(Math.abs((beforeUncheckArs - afterUncheckArs) - 60642.00) <= 0.01, 'Unchecking loaned item should reduce selected ARS total by exact $60.642,00');

  // 6. Verify error classifier
  const timeoutErr = classifyScanError(Object.assign(new Error('timed out'), { code: 'TIMEOUT' }));
  assert.strictEqual(timeoutErr.httpStatus, 504);
  assert.strictEqual(timeoutErr.reason_code, 'TIMEOUT');

  console.log('✅ ALL BANCO MACRO RESUMEN VERIFICATION TESTS PASSED!');
}

main().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
