const GRAPH_API_VERSION = 'v21.0';

/**
 * Checks whether Meta WhatsApp Cloud API credentials are configured in the environment.
 */
const isWhatsAppConfigured = () => {
  const token = (process.env.WHATSAPP_TOKEN || '').trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const verifyToken = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();

  const missing = [];
  if (!token) missing.push('WHATSAPP_TOKEN');
  if (!phoneNumberId) missing.push('WHATSAPP_PHONE_NUMBER_ID');
  if (!verifyToken) missing.push('WHATSAPP_VERIFY_TOKEN');

  return {
    configured: Boolean(token && phoneNumberId),
    webhookReady: Boolean(verifyToken),
    missing,
    phoneNumberId: phoneNumberId || null
  };
};

/**
 * Strips non-digits from a WhatsApp phone number and validates E.164 digit length (10..15).
 */
const normalizeWhatsappPhone = (raw) => {
  if (raw === null || raw === undefined) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return null;
  return digits;
};

/**
 * Matches two WhatsApp numbers tolerating Argentine mobile prefix differences (549341... vs 54341...).
 */
const phonesMatch = (phoneA, phoneB) => {
  const a = normalizeWhatsappPhone(phoneA);
  const b = normalizeWhatsappPhone(phoneB);
  if (!a || !b) return false;
  if (a === b) return true;
  return a.slice(-10) === b.slice(-10);
};

const callWhatsAppGraph = async (payload) => {
  const cfg = isWhatsAppConfigured();
  if (!cfg.configured) {
    return {
      ok: false,
      messageId: null,
      errorCode: 'NOT_CONFIGURED',
      error: `Falta configurar ${cfg.missing.join(', ')} en el servidor.`
    };
  }

  const token = (process.env.WHATSAPP_TOKEN || '').trim();
  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${cfg.phoneNumberId}/messages`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errObj = data?.error || {};
      return {
        ok: false,
        messageId: null,
        errorCode: errObj.code || res.status,
        error: errObj.message || `HTTP ${res.status}`
      };
    }
    const messageId = data?.messages?.[0]?.id || null;
    return { ok: true, messageId, errorCode: null, error: null };
  } catch (err) {
    return {
      ok: false,
      messageId: null,
      errorCode: 'NETWORK_ERROR',
      error: err.message
    };
  }
};

/**
 * Sends a plain text message via Meta WhatsApp Cloud API.
 */
const sendWhatsAppText = async (to, body) => {
  const recipient = normalizeWhatsappPhone(to);
  if (!recipient) {
    return { ok: false, messageId: null, errorCode: 'INVALID_PHONE', error: 'Número de WhatsApp inválido' };
  }
  return callWhatsAppGraph({
    messaging_product: 'whatsapp',
    to: recipient,
    type: 'text',
    text: {
      preview_url: false,
      body: String(body || '').slice(0, 4096)
    }
  });
};

/**
 * Sends an interactive expense alert with reply buttons ("Categorizar" & "Deshacer").
 * Falls back to WHATSAPP_TEMPLATE_NAME if the 24-hour customer service window expired (code 131047).
 */
const sendWhatsAppExpenseButtons = async (
  to,
  { gasto, titulo, montoArs, origenTexto, descripcion, categoriaLabel, medioLabel, fechaTexto, hint }
) => {
  const recipient = normalizeWhatsappPhone(to);
  if (!recipient) {
    return { ok: false, messageId: null, errorCode: 'INVALID_PHONE', error: 'Número de WhatsApp inválido' };
  }

  const lines = [
    titulo || '💸 *Gasto automático registrado*',
    `💰 *Monto:* $${Number(montoArs || gasto?.monto || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`
  ];
  if (origenTexto) lines.push(origenTexto);
  lines.push(`📝 *Detalle:* ${descripcion || gasto?.descripcion || 'Sin detalle'}`);
  if (categoriaLabel) lines.push(`📂 *Categoría:* ${categoriaLabel}`);
  if (medioLabel) lines.push(`💳 *Medio:* ${medioLabel}`);
  if (fechaTexto) lines.push(`📅 *Fecha:* ${fechaTexto}`);
  if (hint) lines.push('', hint);

  const bodyText = lines.join('\n').slice(0, 1020);
  const gastoId = gasto?.id;

  const result = await callWhatsAppGraph({
    messaging_product: 'whatsapp',
    to: recipient,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: bodyText },
      action: {
        buttons: [
          {
            type: 'reply',
            reply: { id: `edit_gasto_${gastoId}`, title: '✏️ Categorizar' }
          },
          {
            type: 'reply',
            reply: { id: `undo_gasto_${gastoId}`, title: '🗑️ Deshacer' }
          }
        ]
      }
    }
  });

  const templateName = (process.env.WHATSAPP_TEMPLATE_NAME || '').trim();
  if (!result.ok && Number(result.errorCode) === 131047 && templateName) {
    return callWhatsAppGraph({
      messaging_product: 'whatsapp',
      to: recipient,
      type: 'template',
      template: {
        name: templateName,
        language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'es_AR' }
      }
    });
  }

  return result;
};

module.exports = {
  isWhatsAppConfigured,
  normalizeWhatsappPhone,
  phonesMatch,
  sendWhatsAppText,
  sendWhatsAppExpenseButtons
};
