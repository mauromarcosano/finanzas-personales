import {
  ShoppingBag,
  Utensils,
  Coffee,
  Car,
  Plane,
  Home,
  HeartPulse,
  Store,
  CreditCard,
  Ticket,
  Receipt
} from 'lucide-react';

export const getExpenseVisual = (gasto = {}) => {
  const hay = `${gasto.categoria || ''} ${gasto.subcategoria || ''} ${gasto.descripcion || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (/uber|cabify|didi|taxi|remis|nafta|combust|peaje|sube|transp|estaciona|cocher|auto|moto|gasolin|estacionamento/.test(hay)) {
    return { Icon: Car, bg: 'rgba(59, 130, 246, 0.12)', color: '#2563EB' };
  }
  if (/cafe|starbucks|medialuna|desayun|meriend|cafeter|padaria|panad|factura|croissant|acai/.test(hay)) {
    return { Icon: Coffee, bg: 'rgba(217, 119, 6, 0.13)', color: '#D97706' };
  }
  if (/comida|almuerz|cena|deliv|pedidosya|rappi|restaur|panch|pizza|empanad|hamburg|asado|sushi|helad|churras|marmit|lanch|almoc|jantar|sorvet/.test(hay)) {
    return { Icon: Utensils, bg: 'rgba(249, 115, 22, 0.13)', color: '#EA580C' };
  }
  if (/super|mercado|mercadinho|\bml\b|carrefour|coto|dia|jumbo|disco|ropa|indument|zapat|carnic|verdul|fruta|especia|vinagr|aceit|almac|compra|hortifrut|acougue|feira|lojas|variedad/.test(hay)) {
    return { Icon: ShoppingBag, bg: 'rgba(79, 70, 229, 0.12)', color: '#4F46E5' };
  }
  if (/kiosc|despens|antoj|snack|golosin|chocolat|agua|gaseos|birra|cervez|bebid|sorvete/.test(hay)) {
    return { Icon: Store, bg: 'rgba(168, 85, 247, 0.13)', color: '#9333EA' };
  }
  if (/vivien|luz|agua|gas|alquiler|expens|internet|wifi|servici|hogar|casa|arregl/.test(hay)) {
    return { Icon: Home, bg: 'rgba(16, 185, 129, 0.13)', color: '#059669' };
  }
  if (/salud|farma|medic|doctor|odonto|clinic|hospital|drogaria|remedio|protector/.test(hay)) {
    return { Icon: HeartPulse, bg: 'rgba(239, 68, 68, 0.12)', color: '#DC2626' };
  }
  if (/vuelo|hotel|aerop|hospedaj|airbnb|pasaj|excurs|turism|agencia|pousada|passag|viag/.test(hay)) {
    return { Icon: Plane, bg: 'rgba(14, 165, 233, 0.13)', color: '#0284C7' };
  }
  if (/ocio|cine|teatro|salid|boliche|bar|juntad|recital|entrada|spotify|netflix|playa|praia|sombrill|reposer/.test(hay)) {
    return { Icon: Ticket, bg: 'rgba(219, 90, 142, 0.13)', color: '#DB5A8E' };
  }
  if (gasto.metodo_pago === 'Tarjeta_Credito') {
    return { Icon: CreditCard, bg: 'rgba(99, 102, 241, 0.12)', color: '#6366F1' };
  }
  return { Icon: Receipt, bg: 'rgba(113, 113, 122, 0.12)', color: '#71717A' };
};

export const formatRelativeExpenseDate = (fechaIso) => {
  if (!fechaIso) return '';
  const d = new Date(fechaIso);
  if (Number.isNaN(d.getTime())) return '';

  const tz = 'America/Argentina/Buenos_Aires';
  const ymdFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const dYmd = ymdFmt.format(d);

  if (dYmd === ymdFmt.format(now)) {
    const timeStr = d.toLocaleTimeString('es-AR', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    return `Hoy ${timeStr}`;
  }
  if (dYmd === ymdFmt.format(yesterday)) {
    return 'Ayer';
  }
  return d.toLocaleDateString('es-AR', {
    timeZone: tz,
    day: 'numeric',
    month: 'short'
  }).replace('.', '');
};

export const formatCompactRelativeDate = (fechaIso) => {
  if (!fechaIso) return '';
  const d = new Date(fechaIso);
  if (Number.isNaN(d.getTime())) return '';

  const tz = 'America/Argentina/Buenos_Aires';
  const ymdFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const dYmd = ymdFmt.format(d);

  if (dYmd === ymdFmt.format(now)) {
    return d.toLocaleTimeString('es-AR', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  }
  if (dYmd === ymdFmt.format(yesterday)) {
    return 'Ayer';
  }
  return d.toLocaleDateString('es-AR', {
    timeZone: tz,
    day: 'numeric',
    month: 'short'
  }).replace('.', '');
};

export const cleanExpenseTitle = (desc) => {
  if (!desc || typeof desc !== 'string') return '';
  return desc.replace(/^(?:transferencia\s+a|pago\s+pix\s+a|pix\s+a|pago\s+a)\s+/i, '').trim() || desc.trim();
};

export const getShortCategoryLabel = (cat) => {
  const id = String(cat?.id || '').toLowerCase();
  const label = String(cat?.label || cat?.id || '').trim();
  const norm = `${id} ${label}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (/super|aliment/.test(norm)) return 'Súper';
  if (/ocio|relacion/.test(norm)) return 'Ocio';
  if (/vivien|servic|hogar/.test(norm)) return 'Hogar';
  if (/kiosc|despen/.test(norm)) return 'Kiosco';
  if (/desarr|personal/.test(norm)) return 'Personal';
  if (/ahorr|inver/.test(norm)) return 'Ahorro';
  if (/transp/.test(norm)) return 'Transporte';
  if (/salud/.test(norm)) return 'Salud';
  if (/comida/.test(norm)) return 'Comida';

  if (label.length <= 14) return label;
  const firstWord = label.split(/\s+/)[0];
  return firstWord.length <= 14 ? firstWord : `${label.slice(0, 12)}…`;
};
