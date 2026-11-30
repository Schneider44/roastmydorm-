const express = require('express');
const multer = require('multer');
const Event = require('../../models/Event');
const B = require('../../utils/beyondHousing');
const Posters = require('../../utils/eventPosterStorage');
const { logAdminAction } = require('../../middleware/admin');
const { asyncHandler } = require('../../utils/helpers');
const { makeAdminRouter } = require('./beyondContent');

/**
 * Admin events. Mounted under /api/admin (authentication + administrator role already enforced, plus the admin rate limit).
 *   POST   /poster        multipart field "image" (one JPG / PNG / WebP, 5 MB max) -> re-encoded WebP stored under /uploads/events/ -> { url, width, height, bytes }
 *   DELETE /poster/:name  removes an uploaded poster that no event uses (cleanup of an upload the administrator did not keep)
 *   ... and every route of the existing events router (list, create, edit, status, delete).
 * The poster routes come first so that /poster is never read as an event id.
 */
const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: Posters.MAX_BYTES, files: 1, fields: 4, parts: 6 } });
const rateLimit = require('express-rate-limit')({ windowMs: 10 * 60 * 1000, max: 60, message: { success: false, message: 'Trop de téléversements, réessayez dans quelques minutes.' }, standardHeaders: true, legacyHeaders: false });
const message = (res, status, text) => res.status(status).json({ success: false, message: text });

function receive(req, res, next) {
  upload.single('image')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return message(res, 413, 'L\'image dépasse 5 Mo.');
    return message(res, 400, 'Téléversement refusé : envoyez une seule image dans le champ « image ».');
  });
}

router.post('/poster', rateLimit, logAdminAction('event_poster_upload', 'event'), receive, asyncHandler(async (req, res) => {
  if (!req.file) return message(res, 400, 'Aucun fichier reçu.');
  if (!Posters.ALLOWED_MIME.includes(req.file.mimetype)) return message(res, 400, 'Format non accepté : choisissez une image JPG, PNG ou WebP.');
  try {
    const saved = await Posters.savePoster(req.file.buffer);
    return res.status(201).json({ success: true, data: { url: saved.url, width: saved.width, height: saved.height, bytes: saved.bytes } });
  } catch (e) {
    if (e && e.statusCode) return message(res, e.statusCode, e.message);
    throw e;
  }
}));

router.delete('/poster/:name', logAdminAction('event_poster_delete', 'event'), asyncHandler(async (req, res) => {
  const name = String(req.params.name || '');
  if (!Posters.NAME_RE.test(name)) return message(res, 400, 'Nom de fichier invalide.');
  const url = Posters.publicUrl(name);
  if (await Event.exists({ $or: [{ coverImage: url }, { gallery: url }] })) return message(res, 409, 'Cette image est utilisée par un événement : elle n\'est pas supprimée.');
  const removed = await Posters.removePoster(name);
  return res.json({ success: true, data: { deleted: removed } });
}));

router.use(makeAdminRouter({
  Model: Event, kind: 'event', action: 'event', targetType: 'event',
  allowedStatuses: ['draft', 'published'], createStatuses: ['draft'], // administrator-only management: no submission or review workflow for events
  validate: B.validateEvent, readiness: B.eventReadiness, visibleFilter: B.eventVisibleFilter, isPast: B.eventIsPast,
  searchFields: ['title', 'organizerName', 'venue'],
  crossCheck: (d) => {
    const e = {};
    if (d.startDate && d.endDate && d.endDate < d.startDate) e.endDate = 'La date de fin ne peut pas précéder la date de début.';
    if (d.isFree && d.priceAmount) e.priceAmount = 'Un événement gratuit n\'a pas de prix.';
    return e;
  },
}));

module.exports = router;
