const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const EventSubmission = require('../models/EventSubmission');
const V = require('../utils/eventSubmissionValidation');
const Store = require('../utils/eventSubmissionStorage');
const Mail = require('../utils/eventSubmissionEmail');
const Posters = require('../utils/eventPosterStorage');
const B = require('../utils/beyondHousing');
const { asyncHandler } = require('../utils/helpers');

/**
 * PUBLIC event submissions ("Proposer un événement"). Mounted at /api/event-submissions. No account is needed; NOTHING here ever returns another person's data.
 *   POST /            multipart: the form fields + optional file "poster"  -> 201 { reference }   (the submission stays PRIVATE: status "unverified")
 *   POST /verify      { token }          confirms the e-mail address -> status "pending" (only now does it enter the administrators' queue)
 *   POST /resend      { email, reference }   re-sends the confirmation e-mail (always the same neutral answer)
 *   POST /edit/access { token }          the organizer's own data, to pre-fill the edit form (token from their e-mail, 14 days)
 *   PUT  /edit        multipart: token + fields (+ poster, removePoster)  -> updates their own submission, only while it is pending / changes requested
 * Protections: honeypot (company_url), minimum fill time (server-checked, skew-tolerant), rate limits per IP and per e-mail, idempotency key, content de-duplication,
 * real-content poster validation, hashed single-purpose tokens, neutral answers (no e-mail / reference enumeration), no cookies (nothing to forge cross-site).
 */
const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: Posters.MAX_BYTES, files: 1, fields: 40, fieldSize: 20 * 1024, parts: 50 } });
const fail = (res, status, message, extra) => res.status(status).json(Object.assign({ success: false, message }, extra || {}));

// ---- rate limiting: counters in the DATABASE (one atomic upsert per hit), so the limit holds across every Node process. Disabled in tests unless EVENT_SUBMISSION_LIMITS=on.
// If the counter cannot be read or written the request is let through (a rate limiter must never take the form down); the incident is logged.
const RateLimit = require('../models/EventSubmissionRateLimit');
const limitsOn = () => process.env.NODE_ENV !== 'test' || process.env.EVENT_SUBMISSION_LIMITS === 'on';
const hashKey = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 40);
async function tooMany(key, max, windowMs) {
  if (!limitsOn()) return false;
  const windowStart = Math.floor(Date.now() / windowMs) * windowMs; const k = hashKey(key);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const doc = await RateLimit.findOneAndUpdate({ key: k, windowStart }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(windowStart + windowMs * 2) } }, { upsert: true, new: true });
      return doc.count > max;
    } catch (e) { if (!(e && e.code === 11000)) { console.error('[event-submission] rate limiter unavailable:', e && e.name); return false; } } // two first hits racing on the upsert: the loser simply retries and increments
  }
  return false;
}
const ipLimit = (name, max, windowMs) => async (req, res, next) => { try { return (await tooMany(name + ':' + req.ip, max, windowMs)) ? fail(res, 429, 'Trop de demandes. Réessayez dans quelques minutes.') : next(); } catch (e) { return next(); } };
const HOUR = 3600000;

const receive = (req, res, next) => upload.single('poster')(req, res, (err) => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return fail(res, 413, 'L\'affiche dépasse 5 Mo.', { errors: { poster: 'L\'image dépasse 5 Mo.' } });
  return fail(res, 400, 'Envoi refusé : le formulaire est invalide.');
});

const KEY_RE = /^[A-Za-z0-9_-]{16,80}$/; const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
const saltHash = (s) => crypto.createHash('sha256').update(String(s) + '|' + (process.env.JWT_SECRET || 'event-submission')).digest('hex').slice(0, 32);
const contentHash = (c) => crypto.createHash('sha256').update([c.contactEmail, V.normalizeForHash(c.title), B.toDayString(c.startDate)].join('|')).digest('hex');
const fakeReference = () => EventSubmission.newReference();

// ---- opportunistic maintenance (throttled): retries due e-mails, then applies the retention rules (utils/eventSubmissionRetention.js)
let lastMaintenance = 0;
async function maintenance(force = false) {
  const now = Date.now(); if (!force && now - lastMaintenance < 60000) return; lastMaintenance = now;
  try { await Mail.sweep(); await require('../utils/eventSubmissionRetention').run(new Date(now)); } catch (e) { console.error('eventSubmission maintenance failed:', e && e.name); }
}

router.post('/', ipLimit('es-post-ip', 8, HOUR), receive, asyncHandler(async (req, res) => {
  const b = req.body || {};
  // honeypot: a robot fills the hidden field. Neutral success, nothing stored, nothing sent.
  if (typeof b.company_url === 'string' && b.company_url.trim() !== '') return res.status(201).json({ success: true, data: { reference: fakeReference() } });
  // minimum fill time, judged only when the browser clock is plausible (within 10 minutes of ours): a wrong clock must never block a real person
  const started = Number(b.formStartedAt); const minMs = Number(process.env.EVENT_SUBMISSION_MIN_FILL_MS || 2000);
  if (Number.isFinite(started) && Math.abs(Date.now() - started) < 10 * 60000 && Date.now() - started < minMs) return res.status(201).json({ success: true, data: { reference: fakeReference() } });
  if (b.consent !== 'true' && b.consent !== true) return fail(res, 400, 'Votre consentement est nécessaire.', { errors: { consent: 'Cochez la case pour confirmer que vous êtes autorisé à proposer cet événement.' } });

  const { errors, clean } = V.validateSubmission(b);
  if (req.file && !Posters.ALLOWED_MIME.includes(req.file.mimetype)) errors.poster = 'Format non accepté : choisissez une image JPG, PNG ou WebP.';
  if (Object.keys(errors).length) return fail(res, 400, 'Certains champs sont invalides.', { errors });
  if (await tooMany('es-post-email:' + clean.contactEmail, 3, HOUR)) return fail(res, 429, 'Trop de demandes pour cette adresse. Réessayez plus tard.');

  const key = typeof b.submissionKey === 'string' && KEY_RE.test(b.submissionKey) ? b.submissionKey : '';
  if (key) { const again = await EventSubmission.findOne({ submissionKey: key }).select('reference'); if (again) return res.status(201).json({ success: true, data: { reference: again.reference } }); }
  const chash = contentHash(clean);
  const dup = await EventSubmission.findOne({ contentHash: chash, status: { $ne: 'rejected' }, createdAt: { $gt: new Date(Date.now() - 14 * 86400000) } });
  if (dup) { // the same organizer sending the same event again: no second record, same neutral answer; a still-unconfirmed one may get its e-mail again
    if (dup.status === 'unverified' && dup.verifySendCount < 5 && (!dup.lastVerifySentAt || Date.now() - dup.lastVerifySentAt > 5 * 60000)) await Mail.notify(dup._id, 'verify');
    return res.status(201).json({ success: true, data: { reference: dup.reference } });
  }

  let posterFile = '';
  if (req.file) { try { posterFile = await Store.savePrivatePoster(req.file.buffer); } catch (e) { if (e && e.statusCode) return fail(res, e.statusCode, e.message, { errors: { poster: e.message } }); throw e; } }
  let doc = null;
  for (let i = 0; i < 4 && !doc; i += 1) {
    try { doc = await EventSubmission.create(Object.assign({}, clean, { reference: EventSubmission.newReference(), submissionKey: key, contentHash: chash, status: 'unverified', posterFile, consentAt: new Date(), clientIpHash: saltHash(req.ip) })); }
    catch (e) { if (!(e && e.code === 11000)) { if (posterFile) await Store.removePrivatePoster(posterFile).catch(() => {}); throw e; } } // reference collision: new reference
  }
  if (!doc) { if (posterFile) await Store.removePrivatePoster(posterFile).catch(() => {}); return fail(res, 500, 'Une erreur est survenue. Réessayez.'); }
  await Mail.notify(doc._id, 'verify'); // never throws; a failure is recorded and retried
  maintenance().catch(() => {});
  return res.status(201).json({ success: true, data: { reference: doc.reference } });
}));

router.post('/verify', ipLimit('es-verify', 30, HOUR), express.json({ limit: '2kb' }), asyncHandler(async (req, res) => {
  const token = req.body && req.body.token; if (typeof token !== 'string' || !TOKEN_RE.test(token)) return fail(res, 400, 'Ce lien n\'est pas valide.');
  const hash = EventSubmission.hashToken(token); const now = new Date();
  const done = await EventSubmission.findOneAndUpdate({ verifyTokenHash: hash, status: 'unverified', verifyTokenExpires: { $gt: now } }, { $set: { status: 'pending', verifiedAt: now } }, { new: true });
  if (done) { await Mail.notify(done._id, 'received'); return res.json({ success: true }); } // the dashboard is the moderation source of truth; no admin-alert e-mail is required
  const s = await EventSubmission.findOne({ verifyTokenHash: hash }).select('status verifiedAt verifyTokenExpires');
  if (!s) return fail(res, 400, 'Ce lien n\'est pas valide.');
  if (s.verifiedAt) return fail(res, 410, 'Ce lien a déjà été utilisé : votre adresse est confirmée.');
  return fail(res, 410, 'Ce lien a expiré. Redemandez un e-mail de confirmation.');
}));

router.post('/resend', ipLimit('es-resend', 10, HOUR), express.json({ limit: '2kb' }), asyncHandler(async (req, res) => {
  const neutral = () => res.status(202).json({ success: true, message: 'Si une demande en attente correspond, un nouvel e-mail vient d\'être envoyé.' });
  const email = req.body && typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : ''; const ref = req.body && typeof req.body.reference === 'string' ? req.body.reference.trim().toUpperCase() : '';
  if (!B.isEmail(email) || !/^EVT-\d{8}-[A-Z0-9]{4}$/.test(ref)) return neutral();
  if (await tooMany('es-resend-email:' + email, 3, HOUR)) return neutral();
  const s = await EventSubmission.findOne({ reference: ref, contactEmail: email, status: 'unverified' });
  if (s && s.verifySendCount < 5 && (!s.lastVerifySentAt || Date.now() - s.lastVerifySentAt > 5 * 60000)) await Mail.notify(s._id, 'verify');
  return neutral();
}));

// ---- organizer edit (token from their own e-mail)
async function byEditToken(token) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return { error: [400, 'Ce lien n\'est pas valide.'] };
  const s = await EventSubmission.findOne({ editTokenHash: EventSubmission.hashToken(token) });
  if (!s) return { error: [400, 'Ce lien n\'est pas valide.'] };
  if (!s.editTokenExpires || s.editTokenExpires < new Date()) return { error: [410, 'Ce lien de modification a expiré.'] };
  if (!['pending', 'changes_requested'].includes(s.status)) return { error: [409, 'Cette demande a déjà été traitée : elle ne peut plus être modifiée.'] };
  return { s };
}
router.post('/edit/access', ipLimit('es-edit', 60, HOUR), express.json({ limit: '2kb' }), asyncHandler(async (req, res) => {
  const { s, error } = await byEditToken(req.body && req.body.token); if (error) return fail(res, error[0], error[1]);
  res.set('Cache-Control', 'no-store'); return res.json({ success: true, data: s.toOrganizer() });
}));

router.put('/edit', ipLimit('es-edit', 60, HOUR), receive, asyncHandler(async (req, res) => {
  const b = req.body || {}; const { s, error } = await byEditToken(b.token); if (error) return fail(res, error[0], error[1]);
  const input = {}; for (const k of V.EDITABLE) if (Object.prototype.hasOwnProperty.call(b, k)) input[k] = b[k];
  if ('contactEmail' in input && String(input.contactEmail).trim().toLowerCase() !== s.contactEmail) return fail(res, 400, 'Certains champs sont invalides.', { errors: { contactEmail: 'L\'adresse e-mail ne peut pas être modifiée : envoyez une nouvelle demande.' } });
  delete input.contactEmail;
  // validate the MERGED view so cross-field rules (dates, price vs participation, phone consent) see the whole submission
  const merged = Object.assign({}, s.toOrganizer(), input); merged.phonePublic = 'phonePublic' in input ? input.phonePublic : s.phonePublic;
  const { errors, clean } = V.validateSubmission(merged, { now: new Date(), partial: false });
  if (!('startDate' in input) && errors.startDate && /passé/.test(errors.startDate)) delete errors.startDate; // an unchanged past date does not block other corrections (the administrator sees it)
  if (req.file && !Posters.ALLOWED_MIME.includes(req.file.mimetype)) errors.poster = 'Format non accepté : choisissez une image JPG, PNG ou WebP.';
  if (Object.keys(errors).length) return fail(res, 400, 'Certains champs sont invalides.', { errors });
  delete clean.contactEmail; if (!('startDate' in input)) delete clean.startDate;

  let newPoster = ''; let oldPoster = '';
  if (req.file) { try { newPoster = await Store.savePrivatePoster(req.file.buffer); } catch (e) { if (e && e.statusCode) return fail(res, e.statusCode, e.message, { errors: { poster: e.message } }); throw e; } }
  const set = Object.assign({}, clean, { revision: s.revision + 1 });
  if (newPoster) { set.posterFile = newPoster; set.posterRequested = false; oldPoster = s.posterFile; } else if (b.removePoster === 'true' && s.posterFile) { set.posterFile = ''; oldPoster = s.posterFile; }
  if (clean.title || clean.startDate) set.contentHash = contentHash({ contactEmail: s.contactEmail, title: clean.title || s.title, startDate: clean.startDate || s.startDate });
  // the transition is atomic and conditional: it only applies if the submission is still editable (an approval racing this edit wins, the edit is refused)
  const upd = await EventSubmission.findOneAndUpdate({ _id: s._id, status: { $in: ['pending', 'changes_requested'] }, revision: s.revision }, { $set: Object.assign(set, { status: 'pending' }) }, { new: true });
  if (!upd) { if (newPoster) await Store.removePrivatePoster(newPoster).catch(() => {}); return fail(res, 409, 'Cette demande vient d\'être traitée ou modifiée ailleurs. Rechargez la page.'); }
  if (oldPoster) await Store.removePrivatePoster(oldPoster).catch(() => {});
  return res.json({ success: true, data: upd.toOrganizer() });
}));

module.exports = router;
module.exports.maintenance = maintenance;
module.exports._resetLimits = () => RateLimit.deleteMany({});
