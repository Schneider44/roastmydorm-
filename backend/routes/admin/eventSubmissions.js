const express = require('express');
const EventSubmission = require('../../models/EventSubmission');
const Event = require('../../models/Event');
const AdminAction = require('../../models/AdminAction');
const B = require('../../utils/beyondHousing');
const Store = require('../../utils/eventSubmissionStorage');
const Mail = require('../../utils/eventSubmissionEmail');
const V = require('../../utils/eventSubmissionValidation');
const { asyncHandler } = require('../../utils/helpers');

/**
 * Admin review of public event submissions. Mounted under /api/admin/event-submissions (authentication + administrator role + admin rate limit already enforced).
 *   GET    /                         queue (default: pending), counts, search
 *   GET    /:id                      full detail (the administrator sees the private contacts)
 *   GET    /:id/poster               the PRIVATE poster (authenticated stream, never cached)
 *   PATCH  /:id/note                 internal note
 *   POST   /:id/request-changes      { message, requestPoster? } -> changes_requested + e-mail with a fresh 14-day edit link
 *   POST   /:id/reject               { reason? }
 *   POST   /:id/approve              { organizerType, overrides? } -> creates a DRAFT Event ONCE (atomic claim); publication is a separate admin action
 *   POST   /:id/notifications/:nid/retry   re-sends an e-mail whose delivery failed
 * A submission whose e-mail was never confirmed ("unverified") is INVISIBLE here (404): it is not in the queue and has no detail.
 */
const router = express.Router();
const msg = (res, status, message, extra) => res.status(status).json(Object.assign({ success: false, message }, extra || {}));
const REVIEWABLE = ['pending', 'changes_requested'];
const OVERRIDABLE = ['title', 'summary', 'description', 'venue', 'category', 'city', 'startDate', 'endDate', 'startTime', 'endTime', 'priceAmount', 'priceNote', 'registrationInfo', 'registrationUrl', 'registrationStatus', 'isFree', 'registrationDeadline'];

/** Audit entry written by hand: ids, status and non-private event facts only (contacts are never part of it; the model's allowlist sanitizer runs on top). */
async function audit(req, actionType, s, extra) {
  await AdminAction.logAction({
    admin: req.user._id, actionType, targetType: 'event_submission', targetId: s._id,
    description: actionType.replace('event_submission_', 'Soumission d\'événement : ') + ' (' + s.reference + ')',
    newState: { id: String(s._id), reference: s.reference, title: s.title, status: s.status, category: s.category, city: s.city, startDate: s.startDate, hasPoster: !!s.posterFile },
    metadata: Object.assign({ ipAddress: req.ip, userAgent: req.headers['user-agent'] }, extra || {}), status: 'success',
  });
}
const visible = { status: { $ne: 'unverified' } };
async function load(req, res) {
  if (!B.isObjectId(req.params.id)) { msg(res, 404, 'Demande introuvable.'); return null; }
  const s = await EventSubmission.findOne(Object.assign({ _id: req.params.id }, visible));
  if (!s) { msg(res, 404, 'Demande introuvable.'); return null; }
  return s;
}

router.get('/', asyncHandler(async (req, res) => {
  require('../eventSubmissions').maintenance().catch(() => {});
  const status = ['pending', 'changes_requested', 'approved', 'rejected'].includes(B.qs(req.query.status, 30)) ? B.qs(req.query.status, 30) : 'pending';
  const filter = { status }; const q = B.qs(req.query.q, 80);
  if (q) { const re = B.searchRegex(q); filter.$or = [{ title: re }, { organizerName: re }, { reference: new RegExp(B.escapeRegex(q), 'i') }]; }
  const { page, limit, skip } = B.pageParams(req.query);
  const [rows, total, counts] = await Promise.all([
    EventSubmission.find(filter).sort({ createdAt: status === 'pending' ? 1 : -1 }).skip(skip).limit(limit),
    EventSubmission.countDocuments(filter),
    EventSubmission.aggregate([{ $match: visible }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const byStatus = {}; for (const c of counts) byStatus[c._id] = c.n;
  const failedMail = await EventSubmission.countDocuments({ notifications: { $elemMatch: { status: { $in: ['failed', 'abandoned'] } } } });
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: rows.map((r) => r.toAdmin()), pagination: { page, limit, total }, counts: byStatus, failedNotifications: failedMail });
}));

router.get('/:id', asyncHandler(async (req, res) => { const s = await load(req, res); if (!s) return; res.set('Cache-Control', 'no-store'); res.json({ success: true, data: s.toAdmin() }); }));

router.get('/:id/poster', asyncHandler(async (req, res) => {
  const s = await load(req, res); if (!s) return;
  const buf = s.posterFile ? await Store.readPrivatePoster(s.posterFile) : null; if (!buf) return msg(res, 404, 'Aucune affiche.');
  res.set({ 'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline; filename="affiche.webp"' }); res.send(buf);
}));

router.patch('/:id/note', express.json({ limit: '4kb' }), asyncHandler(async (req, res) => {
  const s = await load(req, res); if (!s) return;
  const note = typeof req.body.adminNote === 'string' ? V.block(req.body.adminNote) : null; if (note === null || note.length > 1000) return msg(res, 400, 'Note invalide (1000 caractères au maximum).');
  s.adminNote = note; await s.save(); res.json({ success: true, data: s.toAdmin() });
}));

router.post('/:id/request-changes', express.json({ limit: '8kb' }), asyncHandler(async (req, res) => {
  const s = await load(req, res); if (!s) return; if (s.erasedAt) return msg(res, 409, 'Les coordonnées de cette demande ont été supprimées (durée de conservation écoulée) : elle ne peut plus être traitée.');
  const message = typeof req.body.message === 'string' ? V.block(req.body.message) : ''; const requestPoster = req.body.requestPoster === true || req.body.requestPoster === 'true';
  if (message.length < 5 || message.length > 1000) return msg(res, 400, 'Expliquez la modification demandée (5 à 1000 caractères).', { errors: { message: 'Entre 5 et 1000 caractères.' } });
  const upd = await EventSubmission.findOneAndUpdate({ _id: s._id, status: { $in: REVIEWABLE }, publishedEventId: null }, { $set: { status: 'changes_requested', adminMessage: message, posterRequested: requestPoster || (s.posterRequested && !s.posterFile), reviewedBy: req.user._id, reviewedAt: new Date() } }, { new: true });
  if (!upd) return msg(res, 409, 'Cette demande a déjà été traitée.');
  await Mail.notify(upd._id, 'changes_requested'); await audit(req, 'event_submission_request_changes', upd, { reason: message });
  res.json({ success: true, data: (await EventSubmission.findById(upd._id)).toAdmin() });
}));

router.post('/:id/reject', express.json({ limit: '8kb' }), asyncHandler(async (req, res) => {
  const s = await load(req, res); if (!s) return;
  const reason = typeof req.body.reason === 'string' ? V.block(req.body.reason).slice(0, 1000) : '';
  const upd = await EventSubmission.findOneAndUpdate({ _id: s._id, status: { $in: REVIEWABLE }, publishedEventId: null }, { $set: { status: 'rejected', adminMessage: reason, posterFile: '', editTokenHash: '', editTokenExpires: null, reviewedBy: req.user._id, reviewedAt: new Date() } }, { new: false });
  if (!upd) return msg(res, 409, 'Cette demande a déjà été traitée.');
  if (upd.posterFile) await Store.removePrivatePoster(upd.posterFile).catch(() => {}); // a rejected request keeps no image
  const now = await EventSubmission.findById(upd._id); await Mail.notify(now._id, 'rejected'); await audit(req, 'event_submission_reject', now, { reason });
  res.json({ success: true, data: now.toAdmin() });
}));

router.post('/:id/approve', express.json({ limit: '16kb' }), asyncHandler(async (req, res) => {
  const s = await load(req, res); if (!s) return; if (s.erasedAt) return msg(res, 409, 'Les coordonnées de cette demande ont été supprimées (durée de conservation écoulée) : elle ne peut plus être traitée.');
  if (s.status === 'approved') return msg(res, 409, 'Cette demande est déjà approuvée.', { data: { publishedEventId: s.publishedEventId ? String(s.publishedEventId) : null } });
  if (s.status !== 'pending') return msg(res, 409, s.status === 'changes_requested' ? 'En attente des modifications de l\'organisateur : approbation impossible pour le moment.' : 'Cette demande a déjà été traitée.');
  const organizerType = req.body.organizerType; if (!B.ORGANIZER_TYPES.includes(organizerType)) return msg(res, 400, 'Choisissez le type d\'organisateur.', { errors: { organizerType: 'Choisissez le type d\'organisateur.' } });
  if (!s.posterFile) return msg(res, 409, 'Une affiche est obligatoire avant la publication : demandez-la à l\'organisateur.', { code: 'POSTER_REQUIRED' });
  // the Event, built from the submission through the EXISTING validator and readiness rules. The organizer's e-mail NEVER goes into contactEmail (it would be public).
  const base = {
    title: s.title, summary: s.shortDescription, description: s.description, organizerName: s.organizerName, organizerType, category: s.category, city: s.city, venue: s.venue,
    startDate: B.toDayString(s.startDate), endDate: s.endDate ? B.toDayString(s.endDate) : null, startTime: s.startTime, endTime: s.endTime,
    isFree: s.participation === 'free', priceAmount: s.participation === 'paid' && s.price ? s.price : null,
    priceNote: s.participation === 'paid' ? (s.price ? '' : 'Payant') : s.participation === 'registration_required' ? 'Inscription obligatoire' : s.participation === 'other' ? 'Voir la description' : '',
    registrationInfo: s.additionalInfo, registrationUrl: s.registrationUrl, contactEmail: '',
    organizerWhatsapp: s.phonePublic && s.contactPhone ? (B.normalizeWhatsapp(s.contactPhone) || '') : '', // only with the explicit consent
  };
  const ov = req.body.overrides && typeof req.body.overrides === 'object' ? req.body.overrides : {};
  for (const k of Object.keys(ov)) if (OVERRIDABLE.includes(k)) base[k] = ov[k];
  const { errors, clean } = B.validateEvent(Object.assign({}, base, { coverImage: '/uploads/events/' + '0'.repeat(24) + '.webp' }));
  if (Object.keys(errors).length) return msg(res, 422, 'Les informations ne permettent pas de créer l\'événement.', { errors });
  const slug = await B.uniqueSlug(Event, clean.title);

  // ATOMIC CLAIM: only one request can move pending -> approved for a submission that has no published event. A second click, a second tab or a retry loses here (409).
  const claimed = await EventSubmission.findOneAndUpdate({ _id: s._id, status: 'pending', publishedEventId: null }, { $set: { status: 'approved', publishedSlug: slug, reviewedBy: req.user._id, reviewedAt: new Date(), editTokenHash: '', editTokenExpires: null } }, { new: true });
  if (!claimed) return msg(res, 409, 'Cette demande vient d\'être traitée.');
  let coverImage = '';
  try {
    coverImage = await Store.publishPoster(s.posterFile);
    const ev = await Event.create(Object.assign({}, clean, { coverImage, slug, status: 'draft', publishedAt: null, createdBy: req.user._id, contactEmail: '' }));
    await EventSubmission.updateOne({ _id: s._id }, { $set: { publishedEventId: ev._id, posterFile: '' } });
    await Store.removePrivatePoster(s.posterFile).catch(() => {});
    const done = await EventSubmission.findById(s._id); await Mail.notify(done._id, 'approved'); await audit(req, 'event_submission_approve', done, { notes: 'draft' });
    return res.json({ success: true, data: Object.assign(done.toAdmin(), { eventSlug: slug }) });
  } catch (e) {
    // nothing half-done is left: the claim is released and the public copy of the poster removed, so the administrator can fix the problem and try again
    await EventSubmission.updateOne({ _id: s._id, publishedEventId: null }, { $set: { status: 'pending', publishedSlug: '', reviewedBy: null, reviewedAt: null } });
    if (coverImage) await require('../../utils/eventPosterStorage').removePoster(coverImage.split('/').pop()).catch(() => {});
    if (e && e.statusCode) return msg(res, e.statusCode, e.message);
    throw e;
  }
}));

router.post('/:id/notifications/:nid/retry', asyncHandler(async (req, res) => {
  const s = await load(req, res); if (!s) return; if (!B.isObjectId(req.params.nid) || !s.notifications.id(req.params.nid)) return msg(res, 404, 'Notification introuvable.');
  const outcome = await Mail.forceRetry(s._id, req.params.nid); await audit(req, 'event_submission_retry_email', s, { notes: outcome });
  res.json({ success: true, data: { outcome, submission: (await EventSubmission.findById(s._id)).toAdmin() } });
}));

module.exports = router;
