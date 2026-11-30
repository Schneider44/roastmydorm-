const OpportunitySubmission = require('../models/OpportunitySubmission');
const mailer = () => require('./email');
const site = () => String(process.env.SITE_URL || process.env.CLIENT_URL || 'https://www.roastmydorm.com').replace(/\/+$/, '');
const adminRecipient = () => String(process.env.OPPORTUNITY_SUBMISSION_ADMIN_EMAIL || process.env.EVENT_SUBMISSION_ADMIN_EMAIL || 'roastmydorm@gmail.com').trim();
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function notify(id, kind) {
  const s = await OpportunitySubmission.findById(id); if (!s) return 'missing';
  let token = ''; if (kind === 'verify' || kind === 'received' || kind === 'changes_requested') { token = OpportunitySubmission.newToken(); const field = kind === 'verify' ? 'verifyTokenHash' : 'editTokenHash'; const exp = kind === 'verify' ? 'verifyTokenExpires' : 'editTokenExpires'; await OpportunitySubmission.updateOne({ _id: s._id }, { $set: { [field]: OpportunitySubmission.hashToken(token), [exp]: new Date(Date.now() + (kind === 'verify' ? 48 * 3600e3 : 14 * 86400e3)) } }); }
  const base = site() + '/proposer-une-opportunite'; const link = kind === 'verify' ? base + '#verify=' + token : (kind === 'received' || kind === 'changes_requested' ? base + '#edit=' + token : '');
  const to = kind === 'admin_alert' ? adminRecipient() : s.contactEmail;
  const subject = kind === 'verify' ? 'Confirmez votre proposition d’opportunité – ' + s.title : kind === 'received' ? 'Proposition reçue – ' + s.title : kind === 'changes_requested' ? 'Modification demandée – ' + s.title : kind === 'rejected' ? 'Mise à jour de votre proposition – ' + s.title : kind === 'approved' ? 'Proposition approuvée – ' + s.title : 'Nouvelle opportunité à examiner – ' + s.title;
  const text = kind === 'verify' ? 'Confirmez votre adresse : ' + link : kind === 'received' ? 'Votre proposition est en attente d’examen. Modifier : ' + link : kind === 'changes_requested' ? 'Modification demandée : ' + s.adminMessage + '\nModifier : ' + link : kind === 'admin_alert' ? 'Nouvelle proposition à examiner : ' + s.title + ' (' + s.reference + ')' : kind === 'rejected' ? 'Votre proposition a été refusée.' : 'Votre proposition a été approuvée comme brouillon. La publication nécessite une action séparée.';
  const html = '<p>' + esc(text).replace(/\n/g, '<br>') + '</p>' + (link ? '<p><a href="' + esc(link) + '">Ouvrir</a></p>' : '') + '<p>Référence : <strong>' + esc(s.reference) + '</strong></p>';
  try { await mailer()._sendEmail({ to, subject, html, text, idempotencyKey: 'opportunity-submission:' + kind + ':' + s.reference }); await OpportunitySubmission.updateOne({ _id: s._id }, { $push: { notifications: { kind, status: 'sent', attempts: 1, sentAt: new Date() } } }); return 'sent'; }
  catch (e) { await OpportunitySubmission.updateOne({ _id: s._id }, { $push: { notifications: { kind, status: 'failed', attempts: 1, lastError: 'send_failed' } } }); return 'failed'; }
}

module.exports = { notify, adminRecipient };
