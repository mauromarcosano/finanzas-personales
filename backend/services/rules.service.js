const GENERIC_PATTERNS = new Set([
  'gasto',
  'otros',
  'consumo uala',
  'transferencia uala',
  'sin descripcion',
  'uala'
]);

/**
 * Escapes HTML special characters for safe Telegram HTML parse_mode rendering.
 */
const escapeHtml = (str) => {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
};

/**
 * Normalizes text for case-insensitive, accent-insensitive rule matching.
 */
const normalizeRuleText = (str) => {
  if (!str || typeof str !== 'string') return '';
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Extracts a reusable merchant/recipient pattern from a description.
 * Returns null for generic or too-short descriptions.
 */
const extractRulePattern = (desc) => {
  if (!desc || typeof desc !== 'string') return null;
  let stripped = desc.trim();
  let prev;
  do {
    prev = stripped;
    stripped = stripped.replace(/^(?:transferencia\s+a|pago\s+a|compra\s+en|consumo\s+en)\s+/i, '').trim();
  } while (stripped !== prev);

  const normalized = normalizeRuleText(stripped);
  if (normalized.length < 3 || GENERIC_PATTERNS.has(normalized)) {
    return null;
  }

  return normalized.slice(0, 120);
};

/**
 * Finds the most specific (longest pattern) matching rule against rawText or descripcion.
 * Returns null if no rule matches or on DB error.
 */
const findMatchingRule = async (pool, rawText, descripcion) => {
  if (!pool || typeof pool.query !== 'function') return null;

  try {
    const res = await pool.query(
      'SELECT id, patron, descripcion_override, categoria, subcategoria FROM reglas_categorizacion;'
    );
    const rows = res?.rows || [];
    if (rows.length === 0) return null;

    const normDesc = normalizeRuleText(descripcion || '');
    const normRaw = normalizeRuleText(rawText || '');

    let bestRule = null;
    let bestLen = -1;

    for (const rule of rows) {
      const normPatron = normalizeRuleText(rule?.patron || '');
      if (!normPatron) continue;

      if ((normDesc && normDesc.includes(normPatron)) || (normRaw && normRaw.includes(normPatron))) {
        if (normPatron.length > bestLen) {
          bestLen = normPatron.length;
          bestRule = rule;
        }
      }
    }

    return bestRule;
  } catch (err) {
    console.warn('[Rules] Error buscando regla coincidente:', err.message);
    return null;
  }
};

/**
 * Saves or updates a temporary rule suggestion linked to a gasto.
 */
const saveRuleSuggestion = async (pool, { gastoId, patron, descripcion, categoria, subcategoria }) => {
  const res = await pool.query(
    `INSERT INTO reglas_sugerencias (gasto_id, patron, descripcion, categoria, subcategoria, created_at)
     VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
     ON CONFLICT (gasto_id) DO UPDATE
     SET patron = EXCLUDED.patron,
         descripcion = EXCLUDED.descripcion,
         categoria = EXCLUDED.categoria,
         subcategoria = EXCLUDED.subcategoria,
         created_at = CURRENT_TIMESTAMP
     RETURNING *;`,
    [gastoId, patron, descripcion ?? null, categoria, subcategoria || 'Otros']
  );
  return res.rows[0] || null;
};

/**
 * Promotes a pending rule suggestion into reglas_categorizacion and deletes the suggestion.
 */
const promoteSuggestionToRule = async (pool, gastoId) => {
  const sugRes = await pool.query(
    'SELECT gasto_id, patron, descripcion, categoria, subcategoria FROM reglas_sugerencias WHERE gasto_id = $1;',
    [gastoId]
  );
  if (!sugRes.rows || sugRes.rows.length === 0) {
    return null;
  }

  const sug = sugRes.rows[0];
  const upsertRes = await pool.query(
    `INSERT INTO reglas_categorizacion (patron, descripcion_override, categoria, subcategoria, created_at)
     VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
     ON CONFLICT (patron) DO UPDATE
     SET descripcion_override = EXCLUDED.descripcion_override,
         categoria = EXCLUDED.categoria,
         subcategoria = EXCLUDED.subcategoria,
         created_at = CURRENT_TIMESTAMP
     RETURNING *;`,
    [sug.patron, sug.descripcion ?? null, sug.categoria, sug.subcategoria || 'Otros']
  );

  await pool.query('DELETE FROM reglas_sugerencias WHERE gasto_id = $1;', [gastoId]);
  return upsertRes.rows[0] || null;
};

module.exports = {
  escapeHtml,
  normalizeRuleText,
  extractRulePattern,
  findMatchingRule,
  saveRuleSuggestion,
  promoteSuggestionToRule
};
