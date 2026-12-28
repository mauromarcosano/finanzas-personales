/**
 * Google Apps Script para sincronizar automáticamente gastos y transferencias de ARQ (ex-DolarApp)
 * desde Gmail hacia tu backend de Finanzas Personales (Render).
 *
 * Pasos de configuración:
 * 1. Entrá a https://script.google.com y creá un nuevo proyecto (o agregá este archivo al existente).
 * 2. Reemplazá WEBHOOK_SECRET por el mismo token que copiás desde la app: Conexiones -> Ualá / Apple Pay.
 * 3. Guardá (Ctrl+S).
 * 4. (Opcional) Ejecutá `probarBusquedaCorreosArq` para verificar que el remitente de ARQ matchea tus mails.
 *    Si en tu Gmail ARQ llega desde otro dominio, ajustá `ARQ_SENDER_QUERY`.
 * 5. PRIMERA CORRIDA (Backfill inteligente): elegí `primeraCorridaBackfillArq` y tocá "Ejecutar".
 *    Recorre los últimos 45 días de mails en orden cronológico, compara contra tus gastos ya anotados
 *    en la base (±48h, misma moneda o ±5% ARS) y SOLO sube + manda a Telegram los que NO tenías anotados.
 * 6. MODO AUTOMÁTICO: en "Activadores" (ícono de reloj), creá un activador por tiempo:
 *    - Función: procesarCorreosArq
 *    - Tipo: Basado en tiempo -> Temporizador de minutos -> Cada 5 minutos.
 */

const ARQ_WEBHOOK_URL = 'https://finanzas-personales-ynr1.onrender.com/api/webhooks/arq';
const ARQ_WEBHOOK_SECRET = 'REEMPLAZAR_CON_TU_WEBHOOK_SECRET';
const ARQ_PROCESSED_IDS_KEY = 'ARQ_PROCESSED_MSG_IDS';

// Si ARQ te escribe desde otro dominio o dirección, agregalo acá con OR:
const ARQ_SENDER_QUERY = '(from:arqfinance.com OR from:dolarapp.com OR from:arq.com)';

function loadProcessedArqIds_() {
  const raw = PropertiesService.getUserProperties().getProperty(ARQ_PROCESSED_IDS_KEY);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function saveProcessedArqIds_(ids) {
  const trimmed = ids.slice(-600);
  PropertiesService.getUserProperties().setProperty(ARQ_PROCESSED_IDS_KEY, JSON.stringify(trimmed));
}

function collectChronologicalMessages_(query, maxThreads) {
  const threads = GmailApp.search(query, 0, maxThreads || 50);
  const allMessages = [];

  for (const thread of threads) {
    const messages = thread.getMessages();
    for (const msg of messages) {
      allMessages.push(msg);
    }
  }

  // Orden cronológico: más viejos primero para un emparejamiento 1-a-1 limpio en backfill
  allMessages.sort(function (a, b) {
    const tA = a.getDate() ? a.getDate().getTime() : 0;
    const tB = b.getDate() ? b.getDate().getTime() : 0;
    return tA - tB;
  });

  return allMessages;
}

function procesarArqPorQuery_(query, maxThreads, ignoreLocalCache, isBackfill) {
  if (!ARQ_WEBHOOK_SECRET || ARQ_WEBHOOK_SECRET === 'REEMPLAZAR_CON_TU_WEBHOOK_SECRET') {
    throw new Error('Configurá ARQ_WEBHOOK_SECRET con tu token x-webhook-secret antes de ejecutar.');
  }

  const messages = collectChronologicalMessages_(query, maxThreads);
  if (messages.length === 0) {
    Logger.log('Sin correos encontrados para query: ' + query);
    return;
  }

  const processedList = loadProcessedArqIds_();
  const processedSet = new Set(processedList);

  let saved = 0;
  let matchedExisting = 0;
  let duplicatesPrev = 0;
  let ignored = 0;
  let errors = 0;

  for (const msg of messages) {
    const msgId = msg.getId();
    if (!ignoreLocalCache && processedSet.has(msgId)) {
      continue;
    }

    const subject = msg.getSubject() || '';
    const plainBody = (msg.getPlainBody() || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1800);
    const timestamp = msg.getDate() ? msg.getDate().toISOString() : new Date().toISOString();

    const payload = {
      source: 'arq_gmail',
      event_id: msgId,
      subject: subject,
      body: plainBody,
      timestamp: timestamp,
      check_existing: true,
      backfill: Boolean(isBackfill)
    };

    const options = {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-webhook-secret': ARQ_WEBHOOK_SECRET
      },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    };

    try {
      const response = UrlFetchApp.fetch(ARQ_WEBHOOK_URL, options);
      const code = response.getResponseCode();
      const bodyText = response.getContentText();
      Logger.log('Mensaje ' + msgId + ' ("' + subject + '") -> HTTP ' + code + ': ' + bodyText);

      if (code === 201) {
        saved++;
        if (!processedSet.has(msgId)) {
          processedSet.add(msgId);
          processedList.push(msgId);
        }
      } else if (code === 200) {
        let parsed = {};
        try { parsed = JSON.parse(bodyText); } catch (e) {}

        if (parsed.matched_existing) {
          matchedExisting++;
        } else if (parsed.duplicate) {
          duplicatesPrev++;
        } else {
          ignored++;
        }

        if (!processedSet.has(msgId)) {
          processedSet.add(msgId);
          processedList.push(msgId);
        }
      } else {
        errors++;
      }
    } catch (err) {
      Logger.log('Error enviando mensaje ' + msgId + ': ' + err);
      errors++;
    }

    Utilities.sleep(800);
  }

  saveProcessedArqIds_(processedList);
  Logger.log(
    'Resumen ARQ -> guardados=' + saved +
    ', ya_anotados=' + matchedExisting +
    ', duplicados_previos=' + duplicatesPrev +
    ', ignorados=' + ignored +
    ', errores=' + errors
  );
}

/**
 * Dry-run: muestra los últimos 15 correos encontrados en Gmail sin enviar nada al backend.
 * Sirve para confirmar que ARQ_SENDER_QUERY coincide con los correos reales de ARQ.
 */
function probarBusquedaCorreosArq() {
  const query = ARQ_SENDER_QUERY + ' newer_than:60d';
  const messages = collectChronologicalMessages_(query, 30).slice(-15);
  Logger.log('Encontrados (últimos ' + messages.length + ' de los últimos 60 días):');
  for (const msg of messages) {
    Logger.log(
      (msg.getDate() ? msg.getDate().toISOString() : 'sin-fecha') +
      ' | FROM: ' + (msg.getFrom() || '') +
      ' | SUBJECT: ' + (msg.getSubject() || '')
    );
  }
}

/**
 * PRIMERA CORRIDA (Backfill inteligente):
 * Recorre los últimos 45 días de correos de ARQ, compara contra tus gastos ya registrados en la DB
 * y sube únicamente los que faltan (enviándote el botón para categorizar a Telegram).
 */
function primeraCorridaBackfillArq() {
  const query = ARQ_SENDER_QUERY + ' newer_than:45d';
  Logger.log('Iniciando primera corrida backfill ARQ con query: ' + query);
  procesarArqPorQuery_(query, 150, true, true);
}

/**
 * Ejecución automática periódica (cada 5 minutos): revisa los últimos 7 días.
 */
function procesarCorreosArq() {
  procesarArqPorQuery_(ARQ_SENDER_QUERY + ' newer_than:7d', 30, false, false);
}

/**
 * Limpia el caché local de IDs procesados en Apps Script (si alguna vez necesitás reprocesar).
 */
function resetearCacheMensajesArq() {
  PropertiesService.getUserProperties().deleteProperty(ARQ_PROCESSED_IDS_KEY);
  Logger.log('Caché de mensajes ARQ limpiada.');
}
