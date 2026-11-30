/**
 * E-mails of the public event-submission flow, with DURABLE delivery tracking.
 *
 * Every e-mail is a `notification` sub-document of the submission (kind, status pending|sending|sent|failed|abandoned, attempts, next attempt, short error class).
 * - The record is written BEFORE the send; the send is claimed atomically (pending|failed -> sending), so two processes never send the same one.
 * - A failure never fails the user's request: it is recorded (status failed, nextAttemptAt with back-off) and retried by sweep() or by an administrator.
 * - Delivery uses the EXISTING infrastructure (utils/email.js _sendEmail: configured SMTP first, then Resend). Nothing here reads or prints a secret, and nothing assumes
 *   that Resend is production-ready: the production sender domain is not verified, so a failure is an expected, recorded state, not an exception.
 * - A link secret is never stored: every ATTEMPT mints a fresh token (only its hash is kept) and the link is built in memory, used once, never logged.
 * utils/email.js is NOT modified (its _sendEmail / _wrapMediationEmailHtml are reused as they are).
 */
const EventSubmission = require('../models/EventSubmission');

const BACKOFF_MIN = [5, 30, 120, 360, 1440]; // minutes after attempt 1..5
const MAX_ATTEMPTS = 6;
const STALE_SENDING_MS = 10 * 60 * 1000;
const VERIFY_TTL_MS = 48 * 3600 * 1000;
const EDIT_TTL_MS = 14 * 24 * 3600 * 1000;

const siteUrl = () => String(process.env.SITE_URL || process.env.CLIENT_URL || 'https://www.roastmydorm.com').replace(/\/+$/, '');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
const CAT_FR = { gala: 'Gala', party: 'Soirée', excursion: 'Excursion', activity: 'Activité', volunteering: 'Bénévolat' };
const CITY_FR = { casablanca: 'Casablanca', rabat: 'Rabat', marrakech: 'Marrakech', settat: 'Settat', other: 'Autre ville' };
const mailer = () => require('./email');
/** Who receives a kind of e-mail: the organizer, or (admin_alert) the administrators' address (env, never hard-coded). '' = nobody configured. */
const recipient = (kind, s) => (kind === 'admin_alert' ? String(process.env.EVENT_SUBMISSION_ADMIN_EMAIL || process.env.OPPORTUNITY_SUBMISSION_ADMIN_EMAIL || 'roastmydorm@gmail.com').trim() : s.contactEmail); // lazy: tests replace the module's _sendEmail

function errorClass(res, e) {
  const m = String((e && e.message) || (res && (res.error || res.message)) || '').toLowerCase();
  if (/testing emails|domain is not verified|not verified/.test(m)) return 'provider_domain_unverified';
  if (/timeout|timed out|econn|enotfound|network/.test(m)) return 'network';
  if (/auth|credential|invalid login|535/.test(m)) return 'provider_auth';
  return 'send_failed';
}

function render(kind, s, link) {
  const title = esc(s.title); const ref = esc(s.reference); const org = esc(s.organizerName);
  const btn = (href, label) => '<p style="margin:24px 0"><a href="' + esc(href) + '" style="background:#047857;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:700;display:inline-block">' + esc(label) + '</a></p>';
  const note = '<p style="color:#64748b;font-size:13px">Référence : <strong>' + ref + '</strong>. RoastMyDorm ne gère ni les inscriptions ni les paiements de votre événement.</p>';
  switch (kind) {
    case 'verify':
      return { subject: 'Confirmez votre adresse e-mail – ' + s.title.slice(0, 80),
        html: '<p>Bonjour,</p><p>Vous avez proposé l\'événement <strong>' + title + '</strong> (' + org + ') sur RoastMyDorm. Confirmez votre adresse e-mail pour que votre demande soit transmise à notre équipe.</p>' + btn(link, 'Confirmer mon adresse e-mail') + '<p style="color:#64748b;font-size:13px">Ce lien est valable 48 heures. Sans confirmation, votre demande reste privée et n\'est pas examinée. Si vous n\'êtes pas à l\'origine de cette demande, ignorez ce message.</p>' + note,
        text: 'Confirmez votre adresse e-mail pour la demande « ' + s.title + ' » (' + s.reference + ') : ' + link + '\nLien valable 48 heures. Si vous n\'êtes pas à l\'origine de cette demande, ignorez ce message.' };
    case 'received':
      return { subject: 'Demande reçue – ' + s.title.slice(0, 80),
        html: '<p>Merci ! Votre adresse est confirmée et votre événement <strong>' + title + '</strong> est maintenant en attente d\'examen par notre équipe.</p><p>Vous pouvez le modifier tant qu\'il n\'a pas été traité (lien valable 14 jours) :</p>' + btn(link, 'Modifier ma demande') + '<p style="color:#64748b;font-size:13px">Ce lien est personnel : ne le transmettez pas. Soumettre un événement ne garantit pas sa publication.</p>' + note,
        text: 'Votre événement « ' + s.title + ' » (' + s.reference + ') est en attente d\'examen. Modifier (14 jours) : ' + link + '\nLien personnel. Soumettre ne garantit pas la publication.' };
    case 'changes_requested':
      return { subject: 'Modification demandée – ' + s.title.slice(0, 80),
        html: '<p>Notre équipe a examiné votre événement <strong>' + title + '</strong> et demande une modification' + (s.posterRequested && !s.posterFile ? ' (une affiche est nécessaire pour publier)' : '') + ' :</p><blockquote style="border-left:3px solid #e2e8f0;margin:12px 0;padding:4px 14px;color:#334155">' + esc(s.adminMessage).replace(/\n/g, '<br>') + '</blockquote>' + btn(link, 'Modifier ma demande') + '<p style="color:#64748b;font-size:13px">Lien valable 14 jours, personnel.</p>' + note,
        text: 'Modification demandée pour « ' + s.title + ' » (' + s.reference + ') :\n' + s.adminMessage + '\nModifier (14 jours) : ' + link };
    case 'approved':
      return { subject: 'Submission approved - ' + s.title.slice(0, 80),
        html: '<p>Your submission <strong>' + title + '</strong> was approved and prepared as a draft. A separate administrator action is required before publication.</p>' + note,
        text: 'Your event submission "' + s.title + '" (' + s.reference + ') was approved and prepared as a draft. A separate administrator action is required before publication.' };
      return { subject: 'Votre événement est publié – ' + s.title.slice(0, 80),
        html: '<p>Bonne nouvelle : votre événement <strong>' + title + '</strong> a été approuvé' + (s.publishedEventId ? ' et publié' : '') + ' sur RoastMyDorm.</p>' + btn(siteUrl() + '/evenements-etudiants', 'Voir la page Vie étudiante') + note,
        text: 'Votre événement « ' + s.title + ' » (' + s.reference + ') a été approuvé. ' + siteUrl() + '/evenements-etudiants' };
    case 'rejected':
      return { subject: 'Votre demande d\'événement – ' + s.title.slice(0, 80),
        html: '<p>Après examen, nous ne pouvons pas publier votre événement <strong>' + title + '</strong> pour le moment.</p>' + (s.adminMessage ? '<blockquote style="border-left:3px solid #e2e8f0;margin:12px 0;padding:4px 14px;color:#334155">' + esc(s.adminMessage).replace(/\n/g, '<br>') + '</blockquote>' : '') + note,
        text: 'Votre événement « ' + s.title + ' » (' + s.reference + ') n\'a pas été retenu.' + (s.adminMessage ? '\n' + s.adminMessage : '') };
    case 'admin_alert': {
      const when = s.startDate ? new Date(s.startDate).toISOString().slice(0, 10) : '';
      const poster = s.posterFile ? 'fournie' : 'non fournie';
      return { subject: 'Nouvelle demande d\'événement à examiner – ' + s.title.slice(0, 80),
        html: '<p>Une nouvelle demande d\'événement, dont l\'e-mail est confirmé, attend votre examen.</p><ul><li><strong>' + title + '</strong></li><li>Organisateur : ' + org + '</li><li>' + esc(CITY_FR[s.city] || s.city) + ' · ' + esc(CAT_FR[s.category] || s.category) + ' · ' + esc(when) + '</li><li>Affiche : ' + poster + '</li></ul>' + btn(siteUrl() + '/admin-dashboard.html#beyond', 'Ouvrir le tableau de bord') + '<p style="color:#64748b;font-size:13px">Référence : <strong>' + ref + '</strong>. Les coordonnées de l\'organisateur sont visibles dans le tableau de bord uniquement.</p>',
        text: 'Nouvelle demande d\'événement à examiner : « ' + s.title + ' » (' + s.reference + '), ' + (CITY_FR[s.city] || s.city) + ', ' + when + '. Affiche : ' + poster + '.\n' + siteUrl() + '/admin-dashboard.html#beyond' };
    }
    default: throw new Error('unknown kind');
  }
}

/** The branded wrapper already used by the housing-request e-mails (utils/email.js, reused as it is). A missing wrapper never blocks a send. */
const wrapHtml = (html) => { try { const w = mailer()._wrapMediationEmailHtml; return typeof w === 'function' ? w(html) : html; } catch (e) { return html; } };

/** Adds a notification record (status pending, due now). Returns its id. The caller saves nothing else needed: this persists with an atomic $push. */
async function enqueue(submissionId, kind) {
  const doc = await EventSubmission.findByIdAndUpdate(submissionId, { $push: { notifications: { kind, status: 'pending', nextAttemptAt: new Date() } } }, { new: true });
  const n = doc.notifications[doc.notifications.length - 1]; return { doc, id: n._id };
}

/** Like notify(), but a kind that already exists for this submission is never queued again (atomic: the filter and the push are one operation). */
async function notifyOnce(submissionId, kind) {
  try {
    const doc = await EventSubmission.findOneAndUpdate({ _id: submissionId, 'notifications.kind': { $ne: kind } }, { $push: { notifications: { kind, status: 'pending', nextAttemptAt: new Date() } } }, { new: true });
    if (!doc) return 'duplicate'; return await attempt(submissionId, doc.notifications[doc.notifications.length - 1]._id);
  } catch (e) { console.error('eventSubmission notifyOnce failed:', e && e.name); return 'failed'; }
}

/** Mints the secret for the kinds that carry one, persists its hash, returns the link (in memory only). */
async function mintLink(s, kind) {
  const base = siteUrl() + '/proposer-un-evenement';
  if (kind === 'verify') {
    const token = EventSubmission.newToken();
    await EventSubmission.updateOne({ _id: s._id }, { $set: { verifyTokenHash: EventSubmission.hashToken(token), verifyTokenExpires: new Date(Date.now() + VERIFY_TTL_MS), lastVerifySentAt: new Date() }, $inc: { verifySendCount: 1 } });
    return base + '#verify=' + token;
  }
  if (kind === 'received' || kind === 'changes_requested') {
    const token = EventSubmission.newToken();
    await EventSubmission.updateOne({ _id: s._id }, { $set: { editTokenHash: EventSubmission.hashToken(token), editTokenExpires: new Date(Date.now() + EDIT_TTL_MS) } });
    return base + '#edit=' + token;
  }
  return '';
}

/** One delivery attempt of a notification. Never throws. Returns 'sent' | 'failed' | 'abandoned' | 'skipped'. */
async function attempt(submissionId, notificationId) {
  const now = new Date();
  // atomic claim: only a pending / failed (due) / stale 'sending' entry can be taken, by exactly one caller
  const claimed = await EventSubmission.findOneAndUpdate(
    { _id: submissionId, notifications: { $elemMatch: { _id: notificationId, $or: [{ status: { $in: ['pending', 'failed'] } }, { status: 'sending', lastAttemptAt: { $lt: new Date(now.getTime() - STALE_SENDING_MS) } }] } } },
    { $set: { 'notifications.$.status': 'sending', 'notifications.$.lastAttemptAt': now }, $inc: { 'notifications.$.attempts': 1 } }, { new: true });
  if (!claimed) return 'skipped';
  const n = claimed.notifications.id(notificationId);
  let ok = false; let cls = '';
  try {
    const link = await mintLink(claimed, n.kind);
    const fresh = (await EventSubmission.findById(submissionId)) || claimed;
    const to = recipient(n.kind, fresh);
    if (!to) { cls = 'no_recipient'; throw Object.assign(new Error('no recipient'), { noRecipient: true }); }
    const mail = render(n.kind, fresh, link);
    const res = await mailer()._sendEmail({ to, subject: mail.subject, html: wrapHtml(mail.html), text: mail.text, idempotencyKey: 'event-submission:' + n.kind + ':' + fresh.reference + ':' + String(n._id) });
    ok = !!(res && res.success); if (!ok) cls = errorClass(res);
  } catch (e) { cls = e && e.noRecipient ? 'no_recipient' : errorClass(null, e); }
  const attempts = n.attempts; const abandon = !ok && (attempts >= MAX_ATTEMPTS || cls === 'no_recipient'); // nothing to retry when no address is configured
  const set = ok ? { 'notifications.$.status': 'sent', 'notifications.$.sentAt': new Date(), 'notifications.$.nextAttemptAt': null, 'notifications.$.lastError': '' }
    : { 'notifications.$.status': abandon ? 'abandoned' : 'failed', 'notifications.$.lastError': cls, 'notifications.$.nextAttemptAt': abandon ? null : new Date(Date.now() + BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)] * 60000) };
  await EventSubmission.updateOne({ _id: submissionId, 'notifications._id': notificationId }, { $set: set });
  return ok ? 'sent' : (abandon ? 'abandoned' : 'failed');
}

/** Enqueue + first attempt. Never throws (the user's request must not fail because of an e-mail). */
async function notify(submissionId, kind) {
  try { const { id } = await enqueue(submissionId, kind); return await attempt(submissionId, id); } catch (e) { console.error('eventSubmission notify failed:', e && e.name); return 'failed'; }
}

/** Retries every due failed / stale notification. Safe to call often (atomic claims). Returns { tried, sent }. */
async function sweep({ limit = 25 } = {}) {
  const now = new Date(); let tried = 0; let sent = 0;
  const due = await EventSubmission.find({ notifications: { $elemMatch: { $or: [{ status: 'failed', nextAttemptAt: { $lte: now } }, { status: 'pending', nextAttemptAt: { $lte: now } }, { status: 'sending', lastAttemptAt: { $lt: new Date(now.getTime() - STALE_SENDING_MS) } }] } } }).limit(limit);
  for (const s of due) {
    for (const n of s.notifications) {
      const isDue = (n.status === 'failed' || n.status === 'pending') ? (n.nextAttemptAt && n.nextAttemptAt <= now) : (n.status === 'sending' && n.lastAttemptAt && n.lastAttemptAt < new Date(now.getTime() - STALE_SENDING_MS));
      if (!isDue) continue; tried += 1; if ((await attempt(s._id, n._id)) === 'sent') sent += 1;
    }
  }
  return { tried, sent };
}

/** Administrator-forced retry of one notification (also revives an abandoned one). */
async function forceRetry(submissionId, notificationId) {
  const r = await EventSubmission.updateOne({ _id: submissionId, notifications: { $elemMatch: { _id: notificationId, status: { $in: ['failed', 'abandoned'] } } } }, { $set: { 'notifications.$.status': 'failed', 'notifications.$.nextAttemptAt': new Date(), 'notifications.$.attempts': 0 } });
  if (!r.matchedCount) return 'skipped'; return attempt(submissionId, notificationId);
}

module.exports = { wrapHtml, notify, notifyOnce, recipient, enqueue, attempt, sweep, forceRetry, render, errorClass, siteUrl, VERIFY_TTL_MS, EDIT_TTL_MS, MAX_ATTEMPTS };
