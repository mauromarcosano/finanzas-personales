export const API_BASE = import.meta.env.VITE_API_URL || 
  (window.location.hostname === 'localhost' ? 'http://localhost:3000' : 'https://finanzas-personales-ynr1.onrender.com');

export const MP_CONFIG = {
  clientId: import.meta.env.VITE_MP_CLIENT_ID || 'TU_MP_CLIENT_ID',
  redirectUri: import.meta.env.VITE_MP_REDIRECT_URI || `${API_BASE}/api/mercadopago/callback`
};
