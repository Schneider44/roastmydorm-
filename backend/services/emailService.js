/**
 * Email service
 * ─ Primary:  Resend (https://resend.com) — set RESEND_API_KEY
 * ─ Fallback: Nodemailer / Gmail SMTP     — set EMAIL_USER + EMAIL_PASS
 */

const https    = require('https');
const nodemailer = require('nodemailer');

// ── Resend ──────────────────────────────────────────────────
async function sendViaResend({ to, subject, html, from }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY not set');

  const sender = from || process.env.RESEND_FROM || 'RoastMyDorm <onboarding@resend.dev>';
  const payload = JSON.stringify({ from: sender, to: Array.isArray(to) ? to : [to], subject, html });

  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'api.resend.com',
      path:     '/emails',
      method:   'POST',
      headers:  {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type':  'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(body);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve({ success: true, id: json.id, method: 'resend' });
          } else {
            reject(new Error(json.message || `Resend error ${res.statusCode}`));
          }
        } catch (e) { reject(e); }
      });
    });

    req.on('error', reject);
    req.setTimeout(10000, () => { req.destroy(); reject(new Error('Resend timeout')); });
    req.write(payload);
    req.end();
  });
}

// ── SMTP fallback ───────────────────────────────────────────
function createSmtpTransport() {
  return nodemailer.createTransport({
    host:   process.env.EMAIL_HOST || 'smtp.gmail.com',
    port:   parseInt(process.env.EMAIL_PORT) || 587,
    secure: false,
    auth:   { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
  });
}

async function sendViaSmtp({ to, subject, html, from }) {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    throw new Error('SMTP credentials not configured');
  }
  const transport = createSmtpTransport();
  const sender    = from || `"RoastMyDorm" <${process.env.EMAIL_USER}>`;
  const info = await transport.sendMail({ from: sender, to, subject, html });
  return { success: true, id: info.messageId, method: 'smtp' };
}

// ── Router: try Resend, fall back to SMTP ──────────────────
async function sendEmail({ to, subject, html, from }) {
  if (process.env.RESEND_API_KEY) {
    try { return await sendViaResend({ to, subject, html, from }); }
    catch (e) { console.warn('⚠️  Resend failed, trying SMTP:', e.message); }
  }
  return sendViaSmtp({ to, subject, html, from });
}

// ── HTML Templates ─────────────────────────────────────────

function inquiryConfirmationHtml({ fullName, studioTitle, studioLocation, studioType, studioRent, studioUrl }) {
  const firstName = (fullName || '').split(' ')[0] || fullName;
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:'Segoe UI',Arial,sans-serif;background:#f4f4f4;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;padding:24px;">
    <tr><td align="center">
      <table width="580" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;box-shadow:0 4px 24px rgba(0,0,0,0.09);overflow:hidden;">
        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#00a8a8 0%,#007a7a 100%);padding:32px;text-align:center;">
            <h1 style="color:#fff;margin:0;font-size:22px;font-weight:800;">🏠 RoastMyDorm</h1>
            <p style="color:rgba(255,255,255,0.88);margin:8px 0 0;font-size:15px;">Enquiry confirmed 🎉</p>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:36px 32px;">
            <h2 style="color:#111827;margin:0 0 6px;font-size:20px;">Hey ${firstName}! 🎉</h2>
            <p style="color:#6b7280;margin:0 0 24px;font-size:15px;">
              Great news, your enquiry for <strong>${studioTitle}</strong>${studioLocation ? ' at ' + studioLocation : ''} has been received!
            </p>

            <!-- Tenancy card -->
            <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin-bottom:28px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#00a8a8;margin-bottom:12px;">🏠 Tenancy Details</div>
              <table width="100%" cellpadding="0" cellspacing="0">
                ${studioType ? `<tr><td style="padding:7px 0;border-bottom:1px solid #f3f4f6;color:#6b7280;font-size:13px;">Type of the listings</td><td style="padding:7px 0;text-align:right;color:#111827;font-weight:600;font-size:13px;">${studioType}</td></tr>` : ''}
                ${studioRent ? `<tr><td style="padding:7px 0;border-bottom:1px solid #f3f4f6;color:#6b7280;font-size:13px;">Rent</td><td style="padding:7px 0;text-align:right;color:#00a8a8;font-weight:700;font-size:14px;">${studioRent}</td></tr>` : ''}
                <tr><td style="padding:7px 0;color:#6b7280;font-size:13px;">Lease Duration</td><td style="padding:7px 0;text-align:right;color:#111827;font-weight:600;font-size:13px;">6 or 12 months</td></tr>
              </table>
            </div>

            <!-- CTA -->
            <div style="background:linear-gradient(135deg,#f0fdfd,#e6fafa);border:1px solid #99e6e6;border-radius:12px;padding:20px;margin-bottom:28px;text-align:center;">
              <div style="font-size:13px;font-weight:700;color:#065f5f;margin-bottom:6px;">🚀 Next Step: Complete Your Booking</div>
              <p style="color:#374151;font-size:13px;margin:0 0 16px;">Finish the <strong>Booking Form</strong> to fast-track confirmation and secure your room 👇</p>
              ${studioUrl ? `<a href="${studioUrl}" style="display:inline-block;background:#00a8a8;color:#fff;padding:13px 32px;border-radius:10px;text-decoration:none;font-weight:700;font-size:14px;">👉 View Listing &amp; Book</a>` : ''}
              <p style="color:#6b7280;font-size:11px;margin:12px 0 0;">⏳ Rooms are in high demand — act fast to avoid missing out.</p>
            </div>

            <!-- Help -->
            <div>
              <div style="font-size:14px;font-weight:700;color:#111827;margin-bottom:8px;">❓ Need Help Before Paying?</div>
              <ul style="color:#374151;font-size:13px;margin:0;padding-left:20px;line-height:1.9;">
                <li>Payment &amp; instalment options</li>
                <li>Cancellation &amp; refund policy</li>
                <li>Document requirements</li>
              </ul>
              <p style="color:#6b7280;font-size:13px;margin:12px 0 0;">Just <strong>reply to this email</strong> and our team will assist you 😊</p>
            </div>
          </td>
        </tr>
        <!-- Footer -->
        <tr>
          <td style="background:#f9fafb;padding:20px 32px;border-top:1px solid #f3f4f6;text-align:center;">
            <p style="color:#9ca3af;font-size:11px;margin:0;">© ${new Date().getFullYear()} RoastMyDorm · Student housing in Morocco</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function adminNotificationHtml({ fullName, email, phone, message, preferredContact, studioTitle, studioLocation, studioType, studioRent, studioUrl, inquiryId }) {
  const preferred = preferredContact || '—';
  const preferredColor = preferred.includes('whatsapp') || preferred.includes('wa') ? '#25D366'
    : preferred.includes('call') ? '#3b82f6' : '#00a8a8';

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:'Segoe UI',Arial,sans-serif;background:#f4f4f4;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;padding:24px;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;box-shadow:0 4px 24px rgba(0,0,0,0.09);overflow:hidden;">

        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#00a8a8 0%,#007a7a 100%);padding:28px 32px;">
            <h1 style="color:#fff;margin:0;font-size:20px;font-weight:800;">🏠 RoastMyDorm</h1>
            <p style="color:rgba(255,255,255,0.88);margin:6px 0 0;font-size:14px;">📩 New enquiry received — action required</p>
          </td>
        </tr>

        <!-- Listing badge -->
        <tr>
          <td style="padding:20px 32px 0;">
            <div style="background:#f0fdfd;border:1px solid #99e6e6;border-radius:10px;padding:14px 18px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:1px;color:#00a8a8;text-transform:uppercase;margin-bottom:4px;">Interested in</div>
              <div style="font-size:17px;font-weight:700;color:#111827;">${studioTitle}</div>
              ${studioLocation ? `<div style="font-size:13px;color:#6b7280;margin-top:2px;">📍 ${studioLocation}</div>` : ''}
              ${studioRent ? `<div style="font-size:14px;font-weight:700;color:#00a8a8;margin-top:4px;">${studioRent}</div>` : ''}
            </div>
          </td>
        </tr>

        <!-- Contact details -->
        <tr>
          <td style="padding:20px 32px 0;">
            <div style="font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#6b7280;margin-bottom:10px;">Student Details</div>
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border-radius:10px;overflow:hidden;">
              <tr>
                <td style="padding:11px 16px;color:#6b7280;font-size:13px;width:36%;border-bottom:1px solid #f3f4f6;">👤 Full Name</td>
                <td style="padding:11px 16px;font-weight:700;color:#111827;font-size:13px;border-bottom:1px solid #f3f4f6;">${fullName}</td>
              </tr>
              <tr>
                <td style="padding:11px 16px;color:#6b7280;font-size:13px;border-bottom:1px solid #f3f4f6;">✉️ Email</td>
                <td style="padding:11px 16px;color:#111827;font-size:13px;border-bottom:1px solid #f3f4f6;"><a href="mailto:${email}" style="color:#00a8a8;text-decoration:none;">${email}</a></td>
              </tr>
              <tr>
                <td style="padding:11px 16px;color:#6b7280;font-size:13px;border-bottom:1px solid #f3f4f6;">📞 Phone</td>
                <td style="padding:11px 16px;color:#111827;font-size:13px;border-bottom:1px solid #f3f4f6;"><a href="tel:${phone || ''}" style="color:#00a8a8;text-decoration:none;">${phone || '—'}</a></td>
              </tr>
              <tr>
                <td style="padding:11px 16px;color:#6b7280;font-size:13px;border-bottom:1px solid #f3f4f6;">📬 Prefers</td>
                <td style="padding:11px 16px;font-size:13px;border-bottom:1px solid #f3f4f6;">
                  <span style="background:${preferredColor};color:#fff;padding:3px 10px;border-radius:20px;font-size:12px;font-weight:600;">${preferred}</span>
                </td>
              </tr>
              <tr>
                <td style="padding:11px 16px;color:#6b7280;font-size:13px;vertical-align:top;">💬 Message</td>
                <td style="padding:11px 16px;color:#374151;font-size:13px;font-style:${message ? 'normal' : 'italic'};">${message || 'No message provided'}</td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- CTA buttons -->
        <tr>
          <td style="padding:24px 32px;">
            <div style="display:flex;gap:12px;flex-wrap:wrap;">
              <a href="tel:${phone || ''}" style="background:#25D366;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px;display:inline-block;">📞 Call / WhatsApp</a>
              <a href="mailto:${email}" style="background:#00a8a8;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px;display:inline-block;">✉️ Reply by Email</a>
              ${studioUrl ? `<a href="${studioUrl}" style="background:#f3f4f6;color:#374151;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px;display:inline-block;">🏠 View Listing</a>` : ''}
            </div>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background:#f9fafb;padding:14px 32px;border-top:1px solid #f3f4f6;text-align:center;">
            <p style="color:#9ca3af;font-size:11px;margin:0;">© ${new Date().getFullYear()} RoastMyDorm · Inquiry ID: ${inquiryId}</p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// ── Public API ─────────────────────────────────────────────

async function sendInquiryConfirmation({ fullName, email, studioTitle, studioLocation, studioType, studioRent, studioUrl }) {
  return sendEmail({
    to:      email,
    subject: `🎉 Enquiry confirmed — ${studioTitle} | RoastMyDorm`,
    html:    inquiryConfirmationHtml({ fullName, studioTitle, studioLocation, studioType, studioRent, studioUrl })
  });
}

async function sendAdminNotification({ fullName, email, phone, message, preferredContact, studioTitle, studioLocation, studioType, studioRent, studioUrl, inquiryId }) {
  const adminEmail = process.env.ADMIN_EMAIL || process.env.EMAIL_USER;
  if (!adminEmail) return { success: false, reason: 'no_admin_email' };
  return sendEmail({
    to:      adminEmail,
    subject: `📩 New enquiry from ${fullName} — ${studioTitle}`,
    html:    adminNotificationHtml({ fullName, email, phone, message, preferredContact, studioTitle, studioLocation, studioType, studioRent, studioUrl, inquiryId })
  });
}

module.exports = { sendEmail, sendInquiryConfirmation, sendAdminNotification };

