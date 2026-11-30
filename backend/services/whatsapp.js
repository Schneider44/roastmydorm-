/**
 * WhatsApp service
 * ─ Primary:  WhatsApp Cloud API (Meta Graph API)
 * ─ Fallback: wa.me deep-link (pre-filled message the client saves themselves)
 *
 * Setup guide (Cloud API):
 * 1. Create a Meta Business account at business.facebook.com
 * 2. Add a WhatsApp product to your app at developers.facebook.com
 * 3. Get a test phone number (or submit yours for verification)
 * 4. Create a Message Template in the Meta Business Manager
 *    (template name: "inquiry_confirmation", category: UTILITY)
 * 5. Set WHATSAPP_TOKEN and WHATSAPP_PHONE_ID in your .env
 */

const https = require('https');

const WA_API_VERSION = 'v19.0';
const WA_BASE_URL    = `https://graph.facebook.com/${WA_API_VERSION}`;

// ── Template name registered in Meta Business Manager ──────
const TEMPLATE_NAME = process.env.WA_TEMPLATE_NAME || 'inquiry_confirmation';
const TEMPLATE_LANG = process.env.WA_TEMPLATE_LANG || 'en_US';

/**
 * Normalise phone → E.164 (strip spaces/dashes, add + if missing)
 */
function normalisePhone(raw) {
  if (!raw) return null;
  let p = String(raw).replace(/[\s\-().]/g, '');
  if (!p.startsWith('+')) p = '+' + p;
  // Basic sanity: 7–15 digits after +
  if (!/^\+\d{7,15}$/.test(p)) return null;
  return p;
}

/**
 * Send via WhatsApp Cloud API using an approved template.
 *
 * Template variable order (must match your approved template):
 *   {{1}} = firstName  (e.g. "Fatima")
 *   {{2}} = studioTitle (e.g. "Modern Studio – Maarif")
 *
 * Returns { success, messageId } or { success: false, error }
 */
async function sendCloudApiMessage({ phone, firstName, studioTitle }) {
  const token   = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_ID;

  if (!token || !phoneId) {
    return { success: false, error: 'WhatsApp Cloud API not configured' };
  }

  const to = normalisePhone(phone);
  if (!to) return { success: false, error: `Invalid phone number: ${phone}` };

  const payload = JSON.stringify({
    messaging_product: 'whatsapp',
    to: to.replace('+', ''),  // Cloud API wants digits only, no +
    type: 'template',
    template: {
      name: TEMPLATE_NAME,
      language: { code: TEMPLATE_LANG },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: firstName },
            { type: 'text', text: studioTitle }
          ]
        }
      ]
    }
  });

  return new Promise((resolve) => {
    const options = {
      hostname: 'graph.facebook.com',
      path: `/${WA_API_VERSION}/${phoneId}/messages`,
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type':  'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(body);
          if (res.statusCode === 200 && json.messages?.[0]?.id) {
            resolve({ success: true, messageId: json.messages[0].id });
          } else {
            resolve({ success: false, error: json.error?.message || body });
          }
        } catch (e) {
          resolve({ success: false, error: body });
        }
      });
    });

    req.on('error', err => resolve({ success: false, error: err.message }));
    req.setTimeout(8000, () => { req.destroy(); resolve({ success: false, error: 'Timeout' }); });
    req.write(payload);
    req.end();
  });
}

/**
 * Build wa.me fallback URL — opens a pre-filled message on the CLIENT's device.
 * Used when Cloud API is not available, or as a supplement.
 */
function buildWaFallbackUrl({ phone, firstName, studioTitle, studioUrl, neighbourhood }) {
  const to = normalisePhone(phone);
  if (!to) return null;
  const digits = to.replace('+', '');

  const msg = [
    `*Hey ${firstName}! 🎉*`,
    ``,
    `Great news, your *${studioTitle}*`,
    ``,
    `🚀 *Next Step: Complete Your Booking*`,
    `Finish the *Booking Form* to fast-track confirmation and secure your room 👇`,
    studioUrl ? `👉 ${studioUrl}` : '',
    ``,
    neighbourhood ? `_⏳ Rooms at *${neighbourhood}* are in high demand — act now!_` : '',
    ``,
    `❓ *Need Help Before Paying?*`,
    `Just *reply to this message* and our team will assist you 😊`,
  ].filter(l => l !== undefined).join('\n');

  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

/**
 * Main entry point.
 * Tries Cloud API first; falls back to generating a wa.me link.
 *
 * Returns:
 *   { sent: true, method: 'cloud_api', messageId }
 *   { sent: false, method: 'fallback', waUrl }
 *   { sent: false, method: 'none', error }
 */
async function sendWhatsAppNotification({ phone, fullName, studioTitle, studioUrl, neighbourhood }) {
  const firstName = (fullName || '').split(' ')[0] || fullName;

  // 1. Try Cloud API
  if (process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID) {
    const result = await sendCloudApiMessage({ phone, firstName, studioTitle });
    if (result.success) {
      return { sent: true, method: 'cloud_api', messageId: result.messageId };
    }
    console.warn('⚠️  WhatsApp Cloud API failed:', result.error);
  }

  // 2. Fall back to wa.me link
  const waUrl = buildWaFallbackUrl({ phone, firstName, studioTitle, studioUrl, neighbourhood });
  if (waUrl) {
    return { sent: false, method: 'fallback', waUrl };
  }

  return { sent: false, method: 'none', error: 'Could not send WhatsApp notification' };
}

/**
 * Handle incoming WhatsApp webhook (GET = verification, POST = messages).
 * Mount at: GET/POST /api/webhooks/whatsapp
 */
function webhookVerify(req, res) {
  const mode      = req.query['hub.mode'];
  const token     = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.WA_WEBHOOK_VERIFY_TOKEN) {
    console.log('✅ WhatsApp webhook verified');
    return res.status(200).send(challenge);
  }
  res.sendStatus(403);
}

function webhookReceive(req, res) {
  // Acknowledge immediately (Meta requires 200 within 20s)
  res.sendStatus(200);

  try {
    const entry = req.body?.entry?.[0];
    const changes = entry?.changes?.[0]?.value;
    const messages = changes?.messages;
    if (!messages?.length) return;

    for (const msg of messages) {
      const from = msg.from;   // sender's phone digits
      const text = msg.text?.body || '';
      console.log(`📩 WhatsApp message from ${from}: ${text}`);
      // TODO: store incoming message in Inquiry timeline
    }
  } catch (e) {
    console.error('Webhook receive error:', e.message);
  }
}

module.exports = { sendWhatsAppNotification, buildWaFallbackUrl, webhookVerify, webhookReceive, normalisePhone };

