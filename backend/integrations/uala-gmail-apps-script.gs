/**
 * Google Apps Script para sincronizar automáticamente gastos de Ualá desde Gmail
 * hacia tu backend de Finanzas Personales (Render).
 *
 * Pasos de configuración:
 * 1. Entrá a https://script.google.com y creá un proyecto nuevo.
 * 2. Pegá este código y reemplazá WEBHOOK_SECRET por el mismo valor que pusiste
 *    en la variable UALA_WEBHOOK_SECRET de Render.
 * 3. Guardá y ejecutá `procesarCorreosUala()` una vez para aceptar los permisos de Gmail.
 * 4. En el menú izquierdo "Activadores" (ícono de reloj), agregá un activador:
 *    - Función: procesarCorreosUala
 *    - Origen del evento: Según tiempo -> Temporizador por minutos -> Cada 5 minutos.
 */

const WEBHOOK_URL = 'https://finanzas-personales-ynr1.onrender.com/api/webhooks/uala';
const WEBHOOK_SECRET = 'REEMPLAZAR_CON_TU_UALA_WEBHOOK_SECRET';
const PROCESSED_LABEL_NAME = 'GastosBotProcesado';

function getOrCreateLabel_(name) {
  let label = GmailApp.getUserLabelByName(name);
  if (!label) {
    label = GmailApp.createLabel(name);
  }
  return label;
}

function procesarCorreosUala() {
  if (!WEBHOOK_SECRET || WEBHOOK_SECRET === 'REEMPLAZAR_CON_TU_UALA_WEBHOOK_SECRET') {
    throw new Error('Configurá WEBHOOK_SECRET antes de ejecutar el script.');
  }

  const label = getOrCreateLabel_(PROCESSED_LABEL_NAME);
  const query = `from:(uala) -label:${PROCESSED_LABEL_NAME} newer_than:2d`;
  const threads = GmailApp.search(query, 0, 20);

  if (threads.length === 0) {
    Logger.log('Sin correos nuevos de Ualá.');
    return;
  }

  for (const thread of threads) {
    const messages = thread.getMessages();
    let threadProcessedOk = true;

    for (const msg of messages) {
      const subject = msg.getSubject() || '';
      const plainBody = (msg.getPlainBody() || '').slice(0, 2000);
      const timestamp = msg.getDate() ? msg.getDate().toISOString() : new Date().toISOString();

      const payload = {
        source: 'uala_gmail',
        event_id: msg.getId(),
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
        Logger.log(`Mensaje ${msg.getId()} ("${subject}") -> HTTP ${code}: ${response.getContentText()}`);

        if (code !== 200 && code !== 201) {
          threadProcessedOk = false;
        }
      } catch (err) {
        Logger.log(`Error enviando mensaje ${msg.getId()}: ${err}`);
        threadProcessedOk = false;
      }
    }

    if (threadProcessedOk) {
      thread.addLabel(label);
    }
  }
}
