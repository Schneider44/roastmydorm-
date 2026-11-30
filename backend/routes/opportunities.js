const express = require('express');
const Opportunity = require('../models/Opportunity');
const B = require('../utils/beyondHousing');
const { asyncHandler } = require('../utils/helpers');

const router = express.Router();

router.get('/', asyncHandler(async (req, res) => {
  const today = B.casablancaToday();
  const and = [B.opportunityVisibleFilter(today)];
  const q = B.qs(req.query.q, B.LIMITS.searchQuery);
  if (q) { const rx = B.searchRegex(q); and.push({ $or: ['title', 'summary', 'organizationName', 'description'].map((f) => ({ [f]: rx })) }); }
  const category = B.qs(req.query.category, 40); if (category) and.push({ category });
  const city = B.qs(req.query.city, 40); if (city) and.push({ city });
  if (req.query.remote === 'true') and.push({ remote: true });
  const type = B.qs(req.query.type, 40); if (type) and.push({ opportunityType: type });
  const { page, limit, skip } = B.pageParams(req.query);
  const filter = { $and: and };
  const [items, total] = await Promise.all([Opportunity.find(filter).sort({ publishedAt: -1, _id: -1 }).skip(skip).limit(limit), Opportunity.countDocuments(filter)]);
  res.json({ success: true, data: items.map((x) => B.opportunityPublicView(x, today)), pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
}));

router.get('/:slug', asyncHandler(async (req, res) => {
  const today = B.casablancaToday();
  const item = await Opportunity.findOne({ slug: req.params.slug, ...B.opportunityVisibleFilter(today) });
  if (!item) return res.status(404).json({ success: false, message: 'Opportunity not found' });
  return res.json({ success: true, data: B.opportunityPublicView(item, today, { detail: true }) });
}));

module.exports = router;
