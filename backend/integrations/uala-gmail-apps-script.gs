/**
 * Google Apps Script para sincronizar automáticamente gastos de Ualá desde Gmail
 * hacia tu backend de Finanzas Personales (Render).
 *
 * Pasos de configuración:
 * 1. Entrá a https://script.google.com y pegá todo este código.
 * 2. Reemplazá WEBHOOK_SECRET por el mismo valor que pusiste en UALA_WEBHOOK_SECRET en Render.
 * 3. Guardá (Ctrl+S).
 * 4. Para importar TODO el mes actual (ej. todo diciembre): elegí `importarMesActualUala` arriba y tocá "Ejecutar".
 * 5. Para el modo automático: en "Activadores" (ícono de reloj), creá un activador por tiempo:
 *    - Función: procesarCorreosUala
 *    - Cada 5 minutos.
 */

const WEBHOOK_URL = 'https://finanzas-personales-ynr1.onrender.com/api/webhooks/uala';
const WEBHOOK_SECRET = 'REEMPLAZAR_CON_TU_UALA_WEBHOOK_SECRET';
const PROCESSED_IDS_KEY = 'UALA_PROCESSED_MSG_IDS';

function loadProcessedIds_() {
  const raw = PropertiesService.getUserProperties().getProperty(PROCESSED_IDS_KEY);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function saveProcessedIds_(ids) {
  const trimmed = ids.slice(-500);
  PropertiesService.getUserProperties().setProperty(PROCESSED_IDS_KEY, JSON.stringify(trimmed));
}

function procesarPorQuery_(query, maxThreads, ignoreLocalCache) {
  if (!WEBHOOK_SECRET || WEBHOOK_SECRET === 'REEMPLAZAR_CON_TU_UALA_WEBHOOK_SECRET') {
    throw new Error('Configurá WEBHOOK_SECRET antes de ejecutar el script.');
  }

  const threads = GmailApp.search(query, 0, maxThreads || 30);
  if (threads.length === 0) {
    Logger.log(`Sin correos para query: ${query}`);
    return;
  }

  const processedList = loadProcessedIds_();
  const processedSet = new Set(processedList);

  let saved = 0;
  let duplicates = 0;
  let ignored = 0;
  let errors = 0;

  for (const thread of threads) {
    const messages = thread.getMessages();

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
        source: 'uala_gmail',
        event_id: msgId,
        subject: subject,
        body: plainBody,
        timestamp: timestamp
      };

      const options = {
        method: 'post',
        contentType: 'application/json',
        headers: {
          'x-webhook-secret': WEBHOOK_SECRET
        },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      };

      try {
        const response = UrlFetchApp.fetch(WEBHOOK_URL, options);
        const code = response.getResponseCode();
        const bodyText = response.getContentText();
        Logger.log(`Mensaje ${msgId} ("${subject}") -> HTTP ${code}: ${bodyText}`);

        if (code === 201) {
          saved++;
          if (!processedSet.has(msgId)) {
            processedSet.add(msgId);
            processedList.push(msgId);
          }
        } else if (code === 200) {
          let parsed = {};
          try { parsed = JSON.parse(bodyText); } catch (e) {}
          if (parsed.duplicate) duplicates++;
          else ignored++;

          if (!processedSet.has(msgId)) {
            processedSet.add(msgId);
            processedList.push(msgId);
          }
        } else {
          errors++;
        }
      } catch (err) {
        Logger.log(`Error enviando mensaje ${msgId}: ${err}`);
        errors++;
      }

      Utilities.sleep(1000);
    }
  }

  saveProcessedIds_(processedList);
  Logger.log(`Resumen: guardados=${saved}, duplicados=${duplicates}, ignorados=${ignored}, errores=${errors}`);
}

/**
 * Ejecución automática periódica (cada 5 minutos): revisa los últimos 7 días por mensaje.
 */
function procesarCorreosUala() {
  procesarPorQuery_('(from:uala OR from:uala.com.ar) newer_than:7d', 30, false);
}

/**
 * Ejecución manual única: importa TODOS los correos de Ualá desde el 1° del mes actual.
 */
function importarMesActualUala() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const query = `(from:uala OR from:uala.com.ar) after:${yyyy}/${mm}/01`;
  Logger.log(`Importando mes actual con query: ${query}`);
  procesarPorQuery_(query, 100, true);
}

/**
 * Limpia el caché local de IDs procesados en Apps Script (si alguna vez necesitás reprocesar).
 */
function resetearCacheMensajesUala() {
  PropertiesService.getUserProperties().deleteProperty(PROCESSED_IDS_KEY);
  Logger.log('Caché de mensajes Ualá limpiada.');
}
