import { API_BASE } from '../config';

const STORAGE_TRAVEL_CONFIG_KEY = 'billetera_travel_mode_v1';
const STORAGE_TRAVEL_RATES_KEY = 'billetera_travel_rates_v1';
const CACHE_TTL_MS = 5 * 60 * 1000;

export const DEFAULT_TRAVEL_CONFIG = {
  enabled: false,
  currency: 'BRL',
  wallet: 'ARQ',
  startDate: '',
  endDate: ''
};

export const TRAVEL_DESTINATIONS = [
  { code: 'BRL', label: 'Brasil', short: 'Brasil (BRL)', flag: '🇧🇷', symbol: 'R$' },
  { code: 'USD', label: 'EE.UU.', short: 'EE.UU. (USD)', flag: '🇺🇸', symbol: 'US$' },
  { code: 'EUR', label: 'Europa', short: 'Europa (EUR)', flag: '🇪🇺', symbol: '€' }
];

export const CURRENCY_META = {
  ARS: { code: 'ARS', flag: '🇦🇷', symbol: '$', label: 'Pesos (ARS)' },
  BRL: { code: 'BRL', flag: '🇧🇷', symbol: 'R$', label: 'Reales (BRL)' },
  USD: { code: 'USD', flag: '🇺🇸', symbol: 'US$', label: 'Dólares (USD)' },
  EUR: { code: 'EUR', flag: '🇪🇺', symbol: '€', label: 'Euros (EUR)' }
};

export const TRAVEL_WALLETS = [
  { id: 'ARQ', label: 'PIX - ARQ', shortLabel: 'PIX ARQ', isPix: true },
  { id: 'Mercado Pago', label: 'PIX - Mercado Pago', shortLabel: 'PIX MP', isPix: true },
  { id: 'Cocos', label: 'PIX - Cocos', shortLabel: 'PIX Cocos', isPix: true },
  { id: 'Belo', label: 'PIX - Belo', shortLabel: 'PIX Belo', isPix: true },
  { id: 'Lemon', label: 'PIX - Lemon', shortLabel: 'PIX Lemon', isPix: true },
  { id: 'Fiwind', label: 'PIX - Fiwind', shortLabel: 'PIX Fiwind', isPix: true },
  { id: 'Prex', label: 'PIX - Prex', shortLabel: 'PIX Prex', isPix: true },
  { id: 'Efectivo', label: 'Efectivo', shortLabel: 'Efectivo', isPix: false },
  { id: 'Tarjeta', label: 'Tarjeta Crédito/Débito', shortLabel: 'Tarjeta', isPix: false, isCard: true }
];

const STATIC_FALLBACK_RATES = {
  source: 'offline_fallback',
  updatedAt: null,
  rates: {
    BRL: {
      ARQ: 308.5,
      'Mercado Pago': 313.5,
      Cocos: 308.5,
      Belo: 318.0,
      Lemon: 319.0,
      Fiwind: 314.0,
      Prex: 315.5,
      Efectivo: 305.0,
      Tarjeta: 380.0
    },
    USD: {
      ARQ: 1745,
      'Mercado Pago': 1745,
      Cocos: 1745,
      Belo: 1745,
      Lemon: 1745,
      Fiwind: 1745,
      Prex: 1745,
      Efectivo: 1745,
      Tarjeta: 2145
    },
    EUR: {
      ARQ: 1895,
      'Mercado Pago': 1895,
      Cocos: 1895,
      Belo: 1895,
      Lemon: 1895,
      Fiwind: 1895,
      Prex: 1895,
      Efectivo: 1895,
      Tarjeta: 2330
    }
  }
};

export const getCurrencyMeta = (code) => {
  const norm = String(code || 'ARS').toUpperCase();
  return CURRENCY_META[norm] || { code: norm, flag: '🌍', symbol: norm, label: norm };
};

export const getWalletMeta = (walletId) => {
  return TRAVEL_WALLETS.find(w => w.id === walletId) || { id: walletId || 'ARQ', label: walletId || 'ARQ', shortLabel: walletId || 'ARQ' };
};

export const normalizeTravelConfig = (cfg) => {
  if (!cfg || typeof cfg !== 'object') return { ...DEFAULT_TRAVEL_CONFIG };
  const currency = ['BRL', 'USD', 'EUR'].includes(String(cfg.currency || '').toUpperCase())
    ? String(cfg.currency).toUpperCase()
    : 'BRL';
  const wallet = typeof cfg.wallet === 'string' && cfg.wallet.trim() ? cfg.wallet.trim() : 'ARQ';
  return {
    enabled: Boolean(cfg.enabled),
    currency,
    wallet,
    startDate: typeof cfg.startDate === 'string' ? cfg.startDate : '',
    endDate: typeof cfg.endDate === 'string' ? cfg.endDate : ''
  };
};

export const loadTravelConfig = () => {
  try {
    const raw = localStorage.getItem(STORAGE_TRAVEL_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_TRAVEL_CONFIG };
    return normalizeTravelConfig(JSON.parse(raw));
  } catch (_) {
    return { ...DEFAULT_TRAVEL_CONFIG };
  }
};

export const saveTravelConfigLocal = (cfg) => {
  const normalized = normalizeTravelConfig(cfg);
  try {
    localStorage.setItem(STORAGE_TRAVEL_CONFIG_KEY, JSON.stringify(normalized));
  } catch (_) {}
  return normalized;
};

export const getCachedTravelRates = () => {
  try {
    const raw = localStorage.getItem(STORAGE_TRAVEL_RATES_KEY);
    if (!raw) return STATIC_FALLBACK_RATES;
    const parsed = JSON.parse(raw);
    return parsed?.rates ? parsed : STATIC_FALLBACK_RATES;
  } catch (_) {
    return STATIC_FALLBACK_RATES;
  }
};

const saveTravelRatesCache = (payload) => {
  try {
    localStorage.setItem(STORAGE_TRAVEL_RATES_KEY, JSON.stringify(payload));
  } catch (_) {}
};

const fetchJsonTimeout = async (url, timeoutMs = 5000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
};

const fetchBrowserFallbackRates = async () => {
  const [criptoRes, tarjetaRes, erRes] = await Promise.all([
    fetchJsonTimeout('https://dolarapi.com/v1/dolares/cripto', 5000),
    fetchJsonTimeout('https://dolarapi.com/v1/dolares/tarjeta', 5000).catch(() => null),
    fetchJsonTimeout('https://open.er-api.com/v6/latest/USD', 5000)
  ]);

  const dolarCripto = parseFloat(criptoRes?.venta);
  const usdToBrl = parseFloat(erRes?.rates?.BRL);
  const usdToEur = parseFloat(erRes?.rates?.EUR) || 0.92;
  if (!Number.isFinite(dolarCripto) || !Number.isFinite(usdToBrl) || usdToBrl <= 0) {
    throw new Error('Datos insuficientes de fallback');
  }
  const dolarTarjeta = parseFloat(tarjetaRes?.venta) || Math.round(dolarCripto * 1.25);

  const brlCripto = Number((dolarCripto / usdToBrl).toFixed(2));
  const brlTarjeta = Number((dolarTarjeta / usdToBrl).toFixed(2));

  const mapWallets = (base, card) => ({
    ARQ: Number(base.toFixed(2)),
    'Mercado Pago': Number(base.toFixed(2)),
    Cocos: Number(base.toFixed(2)),
    Belo: Number(base.toFixed(2)),
    Lemon: Number(base.toFixed(2)),
    Fiwind: Number(base.toFixed(2)),
    Prex: Number(base.toFixed(2)),
    Efectivo: Number(base.toFixed(2)),
    Tarjeta: Number(card.toFixed(2))
  });

  return {
    source: 'dolarapi_fallback',
    updatedAt: new Date().toISOString(),
    rates: {
      BRL: mapWallets(brlCripto, brlTarjeta),
      USD: mapWallets(dolarCripto, dolarTarjeta),
      EUR: mapWallets(dolarCripto / usdToEur, dolarTarjeta / usdToEur)
    }
  };
};

export const fetchTravelRates = async (force = false) => {
  const cached = getCachedTravelRates();
  if (!force && cached?.updatedAt) {
    const age = Date.now() - new Date(cached.updatedAt).getTime();
    if (Number.isFinite(age) && age >= 0 && age < CACHE_TTL_MS) {
      return cached;
    }
  }

  try {
    const url = `${API_BASE}/api/cotizaciones/viaje${force ? '?force=1' : ''}`;
    const payload = await fetchJsonTimeout(url, 8000);
    if (payload?.rates) {
      saveTravelRatesCache(payload);
      return payload;
    }
  } catch (_) {}

  try {
    const fallback = await fetchBrowserFallbackRates();
    saveTravelRatesCache(fallback);
    return fallback;
  } catch (_) {}

  return { ...cached, fromCache: true };
};

export const getRateFor = (ratesData, currency = 'BRL', wallet = 'ARQ') => {
  const cur = String(currency || 'ARS').toUpperCase();
  if (cur === 'ARS') return 1;
  const source = ratesData?.rates || STATIC_FALLBACK_RATES.rates;
  const currencyRates = source[cur] || source.BRL;
  if (!currencyRates) return 1;
  const val = parseFloat(currencyRates[wallet] ?? currencyRates.ARQ);
  return Number.isFinite(val) && val > 0 ? val : 1;
};

export const formatTravelSubtitle = (gasto) => {
  const cur = String(gasto?.moneda_origen || 'ARS').toUpperCase();
  if (cur === 'ARS') return null;
  const rawAmt = parseFloat(gasto?.monto_origen);
  if (!Number.isFinite(rawAmt) || rawAmt <= 0) return null;
  const meta = getCurrencyMeta(cur);
  const formattedAmt = rawAmt.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  const walletMeta = gasto?.billetera_viaje ? getWalletMeta(gasto.billetera_viaje) : null;
  return walletMeta
    ? `${meta.symbol} ${formattedAmt} · ${walletMeta.shortLabel}`
    : `${meta.symbol} ${formattedAmt}`;
};

export const formatShortTravelAmount = (gasto) => {
  const cur = String(gasto?.moneda_origen || 'ARS').toUpperCase();
  if (cur === 'ARS') return null;
  const rawAmt = parseFloat(gasto?.monto_origen);
  if (!Number.isFinite(rawAmt) || rawAmt <= 0) return null;
  const meta = getCurrencyMeta(cur);
  const formattedAmt = rawAmt.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return `${meta.symbol} ${formattedAmt}`;
};
