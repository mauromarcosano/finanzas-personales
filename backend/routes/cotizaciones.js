const express = require('express');
const router = express.Router();

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedPayload = null;
let cachedAt = 0;

const FALLBACK_STATIC_RATES = {
  source: 'static_fallback',
  updatedAt: null,
  rates: {
    BRL: { ARQ: 255, 'Mercado Pago': 255, Cocos: 255, Belo: 255, Lemon: 255, Fiwind: 255, Prex: 255, Efectivo: 255, Tarjeta: 320 },
    USD: { ARQ: 1450, 'Mercado Pago': 1450, Cocos: 1450, Belo: 1450, Lemon: 1450, Fiwind: 1450, Prex: 1450, Efectivo: 1450, Tarjeta: 1810 },
    EUR: { ARQ: 1575, 'Mercado Pago': 1575, Cocos: 1575, Belo: 1575, Lemon: 1575, Fiwind: 1575, Prex: 1575, Efectivo: 1575, Tarjeta: 1965 }
  }
};

const fetchJsonWithTimeout = async (url, timeoutMs = 5000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
};

const pickBrlArs = (cpData, slug) => {
  if (!cpData || typeof cpData !== 'object') return null;
  const provider = cpData[slug];
  if (!provider || !Array.isArray(provider.quotes)) return null;
  const brlArs = provider.quotes.find(q => q && q.symbol === 'BRLARS');
  const val = brlArs ? parseFloat(brlArs.buy) : NaN;
  return Number.isFinite(val) && val > 0 ? Number(val.toFixed(2)) : null;
};

const buildTravelRatesPayload = async () => {
  const [cpRes, criptoRes, tarjetaRes, blueRes, erRes] = await Promise.allSettled([
    fetchJsonWithTimeout('https://api.comparapix.ar/quotes', 5500),
    fetchJsonWithTimeout('https://dolarapi.com/v1/dolares/cripto', 4500),
    fetchJsonWithTimeout('https://dolarapi.com/v1/dolares/tarjeta', 4500),
    fetchJsonWithTimeout('https://dolarapi.com/v1/dolares/blue', 4500),
    fetchJsonWithTimeout('https://open.er-api.com/v6/latest/USD', 4500)
  ]);

  const cpData = cpRes.status === 'fulfilled' ? cpRes.value : null;
  const criptoData = criptoRes.status === 'fulfilled' ? criptoRes.value : null;
  const tarjetaData = tarjetaRes.status === 'fulfilled' ? tarjetaRes.value : null;
  const blueData = blueRes.status === 'fulfilled' ? blueRes.value : null;
  const erData = erRes.status === 'fulfilled' ? erRes.value : null;

  const dolarCripto = parseFloat(criptoData?.venta) || 1450;
  const dolarTarjeta = parseFloat(tarjetaData?.venta) || Math.round(dolarCripto * 1.25);
  const dolarBlue = parseFloat(blueData?.venta) || dolarCripto;
  const usdToBrl = parseFloat(erData?.rates?.BRL) || 5.7;
  const usdToEur = parseFloat(erData?.rates?.EUR) || 0.92;

  const brlCriptoFallback = Number((dolarCripto / usdToBrl).toFixed(2));
  const brlEfectivoFallback = Number((dolarBlue / usdToBrl).toFixed(2));
  const brlTarjetaFallback = Number((dolarTarjeta / usdToBrl).toFixed(2));

  const cpArq = pickBrlArs(cpData, 'arq');
  const cpMp = pickBrlArs(cpData, 'mercado-pago');
  const cpCocos = pickBrlArs(cpData, 'cocos');
  const cpBelo = pickBrlArs(cpData, 'belo');
  const cpLemon = pickBrlArs(cpData, 'lemon');
  const cpFiwind = pickBrlArs(cpData, 'fiwind');
  const cpPrex = pickBrlArs(cpData, 'prex');
  const cpTarjeta = pickBrlArs(cpData, 'real-tarjeta');

  const usedComparaPix = Boolean(cpArq || cpMp || cpBelo || cpCocos || cpLemon || cpFiwind || cpPrex);

  const brlRates = {
    ARQ: cpArq || brlCriptoFallback,
    'Mercado Pago': cpMp || brlCriptoFallback,
    Cocos: cpCocos || brlCriptoFallback,
    Belo: cpBelo || brlCriptoFallback,
    Lemon: cpLemon || brlCriptoFallback,
    Fiwind: cpFiwind || brlCriptoFallback,
    Prex: cpPrex || brlCriptoFallback,
    Efectivo: brlEfectivoFallback,
    Tarjeta: cpTarjeta || brlTarjetaFallback
  };

  const buildCurrencyWallets = (criptoBase, efectivoBase, tarjetaBase) => ({
    ARQ: Number(criptoBase.toFixed(2)),
    'Mercado Pago': Number(criptoBase.toFixed(2)),
    Cocos: Number(criptoBase.toFixed(2)),
    Belo: Number(criptoBase.toFixed(2)),
    Lemon: Number(criptoBase.toFixed(2)),
    Fiwind: Number(criptoBase.toFixed(2)),
    Prex: Number(criptoBase.toFixed(2)),
    Efectivo: Number(efectivoBase.toFixed(2)),
    Tarjeta: Number(tarjetaBase.toFixed(2))
  });

  const usdRates = buildCurrencyWallets(dolarCripto, dolarBlue, dolarTarjeta);
  const eurRates = buildCurrencyWallets(
    dolarCripto / usdToEur,
    dolarBlue / usdToEur,
    dolarTarjeta / usdToEur
  );

  return {
    source: usedComparaPix ? 'comparapix' : 'dolarapi_fallback',
    updatedAt: new Date().toISOString(),
    rates: {
      BRL: brlRates,
      USD: usdRates,
      EUR: eurRates
    },
    meta: {
      dolarCripto,
      dolarTarjeta,
      dolarBlue,
      usdToBrl,
      usdToEur
    }
  };
};

const getCachedTravelRatesPayload = async (force = false) => {
  const now = Date.now();
  if (!force && cachedPayload && now - cachedAt < CACHE_TTL_MS) {
    return { ...cachedPayload, cached: true };
  }
  try {
    const payload = await buildTravelRatesPayload();
    cachedPayload = payload;
    cachedAt = now;
    return payload;
  } catch (err) {
    if (cachedPayload) {
      return { ...cachedPayload, cached: true, stale: true };
    }
    return FALLBACK_STATIC_RATES;
  }
};

const resolveTravelRate = (payload, currency = 'BRL', wallet = 'ARQ') => {
  const cur = String(currency || 'BRL').toUpperCase();
  if (cur === 'ARS') return 1;
  const ratesMap = payload?.rates?.[cur] || FALLBACK_STATIC_RATES.rates[cur] || FALLBACK_STATIC_RATES.rates.BRL;
  return ratesMap[wallet] || ratesMap.ARQ || Object.values(ratesMap)[0] || 1;
};

router.get('/viaje', async (req, res) => {
  try {
    const force = req.query.force === '1' || req.query.force === 'true';
    const payload = await getCachedTravelRatesPayload(force);
    res.json(payload);
  } catch (err) {
    console.error('Error obteniendo cotizaciones de viaje:', err.message);
    if (cachedPayload) {
      return res.json({ ...cachedPayload, cached: true, stale: true });
    }
    res.status(502).json({ error: 'No se pudieron obtener las cotizaciones de viaje' });
  }
});

module.exports = router;
module.exports.buildTravelRatesPayload = buildTravelRatesPayload;
module.exports.getCachedTravelRatesPayload = getCachedTravelRatesPayload;
module.exports.resolveTravelRate = resolveTravelRate;
