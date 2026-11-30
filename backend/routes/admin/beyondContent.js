const express = require('express');
const { asyncHandler, errors } = require('../../utils/helpers');
const { logAdminAction } = require('../../middleware/admin');
const B = require('../../utils/beyondHousing');

/**
 * Admin CRUD + moderation for a Beyond Housing content type (events, opportunities). Mounted under /api/admin, which already requires authentication and the admin role.
 *   GET    /            list (q, status incl. computed "expired", page, limit) + counts per status
 *   POST   /            create (always as draft or pending_review; publishing goes through PATCH /:id/status)
 *   GET    /:id
 *   PUT    /:id         update fields (never slug, status or publishedAt)
 *   PATCH  /:id/status  { status, adminNote } - "published" requires a complete, not-yet-past entry
 *   DELETE /:id
 */
/**
 * Options used ONLY by opportunities (events pass none of them and behave exactly as before):
 *   listStatuses   statuses accepted by the list filter and counted (default B.STATUSES)
 *   transitions    { from: [to, ...] } table enforced by PATCH /:id/status (default: any allowed status, as for events)
 *   archive        true: DELETE is refused (405, archiving replaces deletion) and archived entries are hidden from the default list
 *   trackUpdatedBy true: updatedBy is set on create and on every update
 *   extraFilters   (req, and) => void: pushes more conditions on the list query (company, group, featured, legacy)
 *   sorts          { key: mongoSort } selectable with ?sort=&dir=
 *   extraCounts    async () => object merged into the list counts
 *   decorate       (o, today) => void: adds computed fields to the admin view (legacy flag, preview)
 *   onStatus       (doc, status, previous) => void: stamps closedAt / archivedAt before the save
 */
function makeAdminRouter({ Model, kind, validate, readiness, visibleFilter, isPast, searchFields, crossCheck, action, targetType, allowedStatuses = B.STATUSES, createStatuses = ['draft', 'pending_review'], listStatuses = B.STATUSES, transitions = null, archive = false, trackUpdatedBy = false, extraFilters = null, sorts = null, extraCounts = null, decorate = null, onStatus = null }) {
  const router = express.Router();
  const asAdminView = (d, today) => { const o = d.toObject ? d.toObject() : d; delete o.__v; o.effectiveStatus = B.effectiveStatus(kind, o, today); o.id = String(o._id); if (decorate) decorate(o, today); return o; };
  const fail = (res, errs, status = 400) => res.status(status).json({ success: false, message: Object.values(errs)[0], errors: errs });
  const note = (v) => v.replace(/\s+/g, ' ').trim().slice(0, B.LIMITS.adminNote);

  router.get('/', asyncHandler(async (req, res) => {
    const today = B.casablancaToday(); const and = [];
    const q = B.qs(req.query.q, B.LIMITS.searchQuery).trim();
    if (q) { const rx = B.searchRegex(q); and.push({ $or: searchFields.map((f) => ({ [f]: rx })) }); }
    const status = B.qs(req.query.status, 20);
    const pastFilter = { status: 'published', $nor: [{ $or: visibleFilter(today).$or }] };
    if (status) {
      if (!listStatuses.includes(status)) throw errors.badRequest('Invalid status.');
      if (status === 'expired') and.push({ $or: [{ status: 'expired' }, pastFilter] });
      else if (status === 'published') and.push(visibleFilter(today));
      else and.push({ status });
    }
    if (archive && !status) and.push({ status: { $ne: 'archived' } }); // archived entries are only listed when asked for
    const category = B.qs(req.query.category, 40); if (category) and.push({ category });
    if (extraFilters) extraFilters(req, and);
    const filter = and.length ? { $and: and } : {}; const { page, limit, skip } = B.pageParams(req.query, { max: 50, def: 20 });
    let sort = { updatedAt: -1, _id: -1 };
    if (sorts) { const key = B.qs(req.query.sort, 20); if (key) { if (!sorts[key]) throw errors.badRequest('Invalid sort.'); const dir = B.qs(req.query.dir, 4) === 'asc' ? 1 : -1; sort = Object.fromEntries(Object.entries(sorts[key]).map(([f, d]) => [f, d * dir])); sort._id = -1; } }
    const [items, total, stored, visible, past] = await Promise.all([
      Model.find(filter).sort(sort).skip(skip).limit(limit), Model.countDocuments(filter),
      Model.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]), Model.countDocuments(visibleFilter(today)), Model.countDocuments(pastFilter),
    ]);
    const counts = Object.fromEntries(listStatuses.map((s) => [s, 0])); counts.published = visible;
    for (const s of stored) if (s._id !== 'published') counts[s._id] = s.n;
    counts.expired += past;
    if (extraCounts) Object.assign(counts, await extraCounts(today));
    res.json({ success: true, data: items.map((d) => asAdminView(d, today)), counts, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
  }));

  router.post('/', logAdminAction(action + '_create', targetType), asyncHandler(async (req, res) => {
    const { errors: errs, clean } = validate(req.body, { partial: false });
    if (Object.keys(errs).length) return fail(res, errs);
    const status = req.body.status === undefined ? 'draft' : req.body.status;
    if (!createStatuses.includes(status)) return fail(res, { status: createStatuses.length === 1 ? 'Un nouvel événement est créé en brouillon ; la publication passe par le changement de statut.' : 'Un nouveau contenu est créé en brouillon ou en attente de relecture ; la publication passe par le changement de statut.' });
    if (typeof req.body.adminNote === 'string') clean.adminNote = note(req.body.adminNote);
    let doc;
    for (let attempt = 0; attempt < 2 && !doc; attempt += 1) {
      const slug = await B.uniqueSlug(Model, clean.title + (attempt ? '-' + Date.now().toString(36) : ''));
      const candidate = new Model(Object.assign({}, clean, { slug, status, createdBy: req.user._id }, trackUpdatedBy ? { updatedBy: req.user._id } : {}));
      const cross = crossCheck(candidate); if (Object.keys(cross).length) return fail(res, cross);
      try { doc = await candidate.save(); } catch (e) { if (e && e.code === 11000 && attempt === 0) continue; throw e; }
    }
    res.status(201).json({ success: true, data: asAdminView(doc, B.casablancaToday()) });
  }));

  router.get('/:id', asyncHandler(async (req, res) => {
    if (!B.isObjectId(req.params.id)) throw errors.notFound(kind);
    const doc = await Model.findById(req.params.id); if (!doc) throw errors.notFound(kind);
    res.json({ success: true, data: asAdminView(doc, B.casablancaToday()) });
  }));

  router.put('/:id', logAdminAction(action + '_edit', targetType), asyncHandler(async (req, res) => {
    if (!B.isObjectId(req.params.id)) throw errors.notFound(kind);
    const doc = await Model.findById(req.params.id); if (!doc) throw errors.notFound(kind);
    const { errors: errs, clean } = validate(req.body, { partial: true });
    if (Object.keys(errs).length) return fail(res, errs);
    if (typeof req.body.adminNote === 'string') clean.adminNote = note(req.body.adminNote);
    if (!Object.keys(clean).length) return fail(res, { body: 'Aucune modification valide à enregistrer.' });
    doc.set(clean); if (trackUpdatedBy) doc.updatedBy = req.user._id;
    const cross = crossCheck(doc); if (Object.keys(cross).length) return fail(res, cross);
    if (doc.status === 'published') { const r = readiness(doc); if (Object.keys(r).length) return fail(res, r); }
    await doc.save();
    res.json({ success: true, data: asAdminView(doc, B.casablancaToday()) });
  }));

  router.patch('/:id/status', logAdminAction(action + '_status', targetType), asyncHandler(async (req, res) => {
    if (!B.isObjectId(req.params.id)) throw errors.notFound(kind);
    const { status } = req.body || {};
    if (typeof status !== 'string' || !allowedStatuses.includes(status)) return fail(res, { status: 'Statut non autorisé.' });
    const doc = await Model.findById(req.params.id); if (!doc) throw errors.notFound(kind);
    const today = B.casablancaToday();
    if (transitions && !(transitions[doc.status] || []).includes(status)) return fail(res, { status: "Ce changement de statut n'est pas autorisé (" + doc.status + ' → ' + status + ').' });
    if (status === 'published') {
      const r = readiness(doc); if (Object.keys(r).length) return fail(res, r);
      if (isPast(doc, today)) return fail(res, { status: 'La date est passée : une entrée expirée ne peut pas être publiée. Modifiez d\'abord les dates.' });
      if (!doc.publishedAt) doc.publishedAt = new Date();
    }
    const previous = doc.status; doc.status = status; if (onStatus) onStatus(doc, status, previous); if (trackUpdatedBy) doc.updatedBy = req.user._id;
    if (typeof req.body.adminNote === 'string') doc.adminNote = note(req.body.adminNote);
    await doc.save();
    res.json({ success: true, data: asAdminView(doc, today) });
  }));

  if (archive) router.delete('/:id', (req, res) => res.status(405).json({ success: false, message: "La suppression est désactivée : archivez l'entrée (statut « archived »)." }));
  else router.delete('/:id', logAdminAction(action + '_delete', targetType), asyncHandler(async (req, res) => {
    if (!B.isObjectId(req.params.id)) throw errors.notFound(kind);
    const doc = await Model.findByIdAndDelete(req.params.id); if (!doc) throw errors.notFound(kind);
    res.json({ success: true, data: { _id: doc._id, deleted: true } });
  }));
  return router;
}
module.exports = { makeAdminRouter };
