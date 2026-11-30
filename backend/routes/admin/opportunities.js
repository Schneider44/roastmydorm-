const B = require('../../utils/beyondHousing');
const Opportunity = require('../../models/Opportunity');
const { makeAdminRouter } = require('./beyondContent');

const router = makeAdminRouter({
  Model: Opportunity, kind: 'opportunity', action: 'opportunity', targetType: 'opportunity',
  allowedStatuses: ['draft', 'pending_review', 'published', 'rejected', 'closed', 'archived'],
  createStatuses: ['draft', 'pending_review'], listStatuses: ['draft', 'pending_review', 'published', 'rejected', 'closed', 'archived', 'expired'],
  transitions: { draft: ['draft', 'pending_review', 'published', 'rejected', 'archived'], pending_review: ['draft', 'published', 'rejected'], published: ['published', 'closed', 'archived'], closed: ['closed', 'published', 'archived'], rejected: ['rejected', 'draft', 'pending_review'], archived: ['archived', 'draft'] },
  archive: true, trackUpdatedBy: true,
  validate: B.validateOpportunity, readiness: B.opportunityReadiness, visibleFilter: B.opportunityVisibleFilter, isPast: B.opportunityIsPast,
  searchFields: ['title', 'organizationName', 'description'],
  crossCheck: (d) => {
    const e = {};
    if (d.remote) d.city = '';
    if (d.applicationUrl && !B.isHttpsUrl(d.applicationUrl)) e.applicationUrl = 'Le lien de candidature doit être en https.';
    return e;
  },
  extraFilters: (req, and) => {
    const company = B.qs(req.query.company, 120); if (company) and.push({ organizationName: B.searchRegex(company) });
    if (req.query.legacy === 'true') and.push({ applicationUrl: '' });
  },
  sorts: { deadline: { applicationDeadline: 1 }, organization: { organizationName: 1 }, updated: { updatedAt: -1 } },
  decorate: (o) => { o.legacy = !o.applicationUrl; o.preview = B.opportunityPublicView(o, B.casablancaToday(), { detail: true }); },
  onStatus: (doc, status) => { if (status === 'closed') doc.closedAt = new Date(); if (status === 'archived') doc.archivedAt = new Date(); },
});

router.patch('/:id/featured', async (req, res, next) => {
  try {
    const item = await Opportunity.findById(req.params.id); if (!item) return res.status(404).json({ success: false, message: 'Opportunity not found' });
    item.featured = !!req.body.featured; await item.save(); return res.json({ success: true, data: item });
  } catch (e) { return next(e); }
});

module.exports = router;
