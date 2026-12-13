import React, { useState, useEffect } from 'react';

export const BANK_LOGO_MAP = {
  macro: '/banks/macro.jpg',
  santander: '/banks/santander.jpg',
  mercadopago: '/banks/mercadopago.jpg',
  galicia: '/banks/galicia.jpg',
  bbva: '/banks/bbva.jpg',
  nacion: '/banks/nacion.jpg',
  provincia: '/banks/provincia.jpg',
  icbc: '/banks/icbc.jpg',
  brubank: '/banks/brubank.jpg',
  uala: '/banks/uala.jpg',
  naranja: '/banks/naranja.jpg',
  amex: '/banks/amex.jpg'
};

export const BANKS_CATALOG = [
  { id: 'macro', label: 'Banco Macro', color: '#003B71' },
  { id: 'santander', label: 'Santander', color: '#EC0000' },
  { id: 'mercadopago', label: 'Mercado Pago', color: '#009EE3' },
  { id: 'galicia', label: 'Galicia', color: '#E65100' },
  { id: 'bbva', label: 'BBVA', color: '#004481' },
  { id: 'nacion', label: 'Banco Nación', color: '#006699' },
  { id: 'provincia', label: 'Provincia', color: '#007A33' },
  { id: 'icbc', label: 'ICBC', color: '#C8102E' },
  { id: 'brubank', label: 'Brubank', color: '#5E2CED' },
  { id: 'uala', label: 'Ualá', color: '#EE3158' },
  { id: 'naranja', label: 'Naranja X', color: '#FF6A00' },
  { id: 'amex', label: 'Amex', color: '#006FCF' },
  { id: 'otra', label: 'Otra', color: '#3F3F46' }
];

export const getBankMeta = (bancoId) => {
  const normalized = (bancoId || 'otra').toLowerCase().trim();
  return BANKS_CATALOG.find(b => b.id === normalized) || BANKS_CATALOG[BANKS_CATALOG.length - 1];
};

const renderBankGlyph = (bancoId) => {
  switch (bancoId) {
    case 'macro':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#003B71" />
          <path d="M4.2 14.2V6.2h2.1l3.7 4.9 3.7-4.9h2.1v8h-2v-4.8L10.6 13.7H9.4L6.2 9.4v4.8H4.2z" fill="#FAFAFA" />
        </g>
      );
    case 'santander':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#EC0000" />
          <path d="M10.4 4.2c-.6 1.5.5 2.4 1.3 3.4.8 1 1.4 1.9 1 3.3-.2.8-.9 1.4-1.5 1.7.7-.9.6-2-.2-2.9-.7-.8-1.4-1.7-1.1-3-.7 1.3-.3 2.4.4 3.4.7.9 1.1 1.9.4 3.1-1 .2-2.1-.1-2.8-.9-1.1-1.2-.8-3-.1-4.1-.3 1.2.5 2.2 1.2 3.1-.1-1.4-1-2.5-.6-4.1C6.2 8.7 5.2 10.6 5.8 12.6c.6 1.8 2.4 2.9 4.5 2.9 2.3 0 4.2-1.4 4.3-3.6.1-1.7-.9-2.9-2-4.1-.9-.9-1.9-1.8-2.2-3.6z" fill="#FAFAFA" />
        </g>
      );
    case 'mercadopago':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#009EE3" />
          <ellipse cx="10" cy="10" rx="6.2" ry="4.1" fill="none" stroke="#FAFAFA" strokeWidth="1.4" />
          <path d="M6.4 10.2c1.1-1.1 2.2-1.1 3.6 0 1.4-1.1 2.5-1.1 3.6 0" fill="none" stroke="#FAFAFA" strokeWidth="1.4" strokeLinecap="round" />
        </g>
      );
    case 'galicia':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#E65100" />
          <path d="M13.6 8.6a4 4 0 1 0 .2 3.6H10.2v-1.7h5.2v.6a5.4 5.4 0 1 1-1.1-4.2l-1.4 1.2a3.7 3.7 0 0 0 .7.5z" fill="#FAFAFA" />
        </g>
      );
    case 'bbva':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#004481" />
          <text x="10" y="12.5" textAnchor="middle" fontSize="6.2" fontWeight="700" fontFamily="Inter, Arial, sans-serif" fill="#FAFAFA">BBVA</text>
        </g>
      );
    case 'nacion':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#006699" />
          <text x="10" y="12.5" textAnchor="middle" fontSize="6.2" fontWeight="700" fontFamily="Inter, Arial, sans-serif" fill="#FAFAFA">BNA</text>
        </g>
      );
    case 'provincia':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#007A33" />
          <text x="10" y="12.6" textAnchor="middle" fontSize="6.4" fontWeight="700" fontFamily="Inter, Arial, sans-serif" fill="#FAFAFA">BP</text>
        </g>
      );
    case 'icbc':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#C8102E" />
          <circle cx="10" cy="10" r="5" fill="none" stroke="#FAFAFA" strokeWidth="1.6" />
          <rect x="8.6" y="8.6" width="2.8" height="2.8" fill="#FAFAFA" />
        </g>
      );
    case 'brubank':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#5E2CED" />
          <text x="10" y="13" textAnchor="middle" fontSize="9.5" fontWeight="700" fontFamily="Inter, Arial, sans-serif" fill="#FAFAFA">B</text>
        </g>
      );
    case 'uala':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#EE3158" />
          <path d="M6.4 6.5v4.3a3.6 3.6 0 0 0 7.2 0V6.5h-2v4.3a1.6 1.6 0 0 1-3.2 0V6.5h-2z" fill="#FAFAFA" />
        </g>
      );
    case 'naranja':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#FF6A00" />
          <path d="M6 6.2l8 7.6M14 6.2l-8 7.6" stroke="#FAFAFA" strokeWidth="2.1" strokeLinecap="round" />
        </g>
      );
    case 'amex':
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#006FCF" />
          <text x="10" y="12.3" textAnchor="middle" fontSize="5.8" fontWeight="700" fontFamily="Inter, Arial, sans-serif" fill="#FAFAFA">AMEX</text>
        </g>
      );
    default:
      return (
        <g>
          <rect width="20" height="20" rx="4" fill="#27272A" />
          <rect x="4" y="6" width="12" height="8" rx="1.5" fill="none" stroke="#D4D4D8" strokeWidth="1.3" />
          <line x1="4" y1="9" x2="16" y2="9" stroke="#D4D4D8" strokeWidth="1.3" />
        </g>
      );
  }
};

const BankBadge = ({ banco = 'otra', nombre = '', size = 18, showName = false }) => {
  const meta = getBankMeta(banco);
  const normalized = meta.id;
  const titleText = nombre || meta.label;
  const logoSrc = BANK_LOGO_MAP[normalized] || null;
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [logoSrc]);

  const radius = Math.max(4, Math.round(size * 0.24));

  return (
    <span
      className="bank-badge"
      title={titleText}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.35rem',
        flexShrink: 0
      }}
    >
      {logoSrc && !imgError ? (
        <img
          src={logoSrc}
          alt={titleText}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          className="bank-logo-img"
          onError={() => setImgError(true)}
          style={{
            width: `${size}px`,
            height: `${size}px`,
            borderRadius: `${radius}px`,
            objectFit: 'cover',
            display: 'block',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            flexShrink: 0
          }}
        />
      ) : (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          aria-label={titleText}
          style={{
            display: 'block',
            borderRadius: radius,
            border: '1px solid rgba(255, 255, 255, 0.14)',
            flexShrink: 0
          }}
        >
          {renderBankGlyph(normalized)}
        </svg>
      )}
      {showName && (
        <span style={{ fontSize: '0.78rem', color: 'var(--text-main)', fontWeight: 500, whiteSpace: 'nowrap' }}>
          {titleText}
        </span>
      )}
    </span>
  );
};

export default BankBadge;
