const express = require('express');
const router = express.Router();
const Event = require('../models/Event');
const { asyncHandler, errors } = require('../utils/helpers');
const B = require('../utils/beyondHousing');

/**
 * Public, read-only Events API (Beyond Housing). Only PUBLISHED events whose last day has not passed are listed; nothing internal is ever returned (see eventPublicView).
 *   GET /api/events?q=&category=&city=&free=true&page=&limit=
 *   GET /api/events/:slug
 */
router.get('/', asyncHandler(async (req, res) => {
  const today = B.casablancaToday();
  const and = [B.eventVisibleFilter(today)];
  const q = B.qs(req.query.q, B.LIMITS.searchQuery).trim();
  if (q) { const rx = B.searchRegex(q); and.push({ $or: [{ title: rx }, { organizerName: rx }, { venue: rx }, { summary: rx }, { description: rx }] }); }
  const category = B.qs(req.query.category, 40); if (category) { if (!B.EVENT_CATEGORIES.includes(category)) throw errors.badRequest('Invalid category.'); and.push({ category }); }
  const city = B.qs(req.query.city, 40); if (city) { if (!B.CITIES.includes(city)) throw errors.badRequest('Invalid city.'); and.push({ city }); }
  const free = B.qs(req.query.free, 8); if (free === 'true' || free === '1') and.push({ isFree: true });
  const filter = { $and: and }; const { page, limit, skip } = B.pageParams(req.query);
  const [items, total] = await Promise.all([Event.find(filter).sort({ startDate: 1, _id: 1 }).skip(skip).limit(limit).lean(), Event.countDocuments(filter)]);
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ success: true, data: items.map((d) => B.eventPublicView(d, today)), pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
}));

router.get('/:slug', asyncHandler(async (req, res) => {
  const slug = String(req.params.slug || '');
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) throw errors.notFound('Event');
  const doc = await Event.findOne({ slug, status: 'published' }).lean();
  if (!doc) throw errors.notFound('Event');
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ success: true, data: B.eventPublicView(doc, B.casablancaToday(), { detail: true }) });
}));

module.exports = router;
