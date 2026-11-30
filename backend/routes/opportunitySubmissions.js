const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const OpportunitySubmission = require('../models/OpportunitySubmission');
const Opportunity = require('../models/Opportunity');
const B = require('../utils/beyondHousing');
const V = require('../utils/opportunitySubmissionValidation');
const Mail = require('../utils/opportunitySubmissionEmail');
const { asyncHandler } = require('../utils/helpers');

const router = express.Router();
const limiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 8, standardHeaders: true, legacyHeaders: false, skip: () => process.env.NODE_ENV === 'test' });
const token = (v) => OpportunitySubmission.hashToken(v);
const ref = (v) => String(v || '').trim();
const visible = { status: { $in: ['pending', 'changes_requested'] } };

router.post('/', limiter, asyncHandler(async (req, res) => {
  const { errors, clean } = V.validate(req.body); if (Object.keys(errors).length) return res.status(400).json({ success: false, errors, message: Object.values(errors)[0] });
  const duplicate = await OpportunitySubmission.findOne({ contactEmail: clean.contactEmail, title: clean.title, status: { $ne: 'rejected' }, createdAt: { $gt: new Date(Date.now() - 14 * 86400000) } });
  if (duplicate) return res.status(409).json({ success: false, message: 'Une proposition identique existe déjà.' });
  const submission = await OpportunitySubmission.create({ ...clean, reference: OpportunitySubmission.newReference(), status: 'unverified', verifyTokenHash: token(crypto.randomBytes(32).toString('base64url')), verifyTokenExpires: new Date(Date.now() + 48 * 3600e3) });
  const raw = OpportunitySubmission.newToken(); await OpportunitySubmission.updateOne({ _id: submission._id }, { $set: { verifyTokenHash: token(raw) } }); await Mail.notify(submission._id, 'verify');
  return res.status(201).json({ success: true, data: { reference: submission.reference } });
}));

router.post('/verify', asyncHandler(async (req, res) => {
  const s = await OpportunitySubmission.findOneAndUpdate({ verifyTokenHash: token(req.body?.token), status: 'unverified', verifyTokenExpires: { $gt: new Date() } }, { $set: { status: 'pending', verifiedAt: new Date() } }, { new: true });
  if (!s) return res.status(400).json({ success: false, message: 'Lien expiré ou déjà utilisé.' });
  await Mail.notify(s._id, 'received'); await Mail.notify(s._id, 'admin_alert'); return res.json({ success: true, data: { status: s.status } });
}));

router.post('/edit/access', asyncHandler(async (req, res) => {
  const s = await OpportunitySubmission.findOne({ editTokenHash: token(req.body?.token), editTokenExpires: { $gt: new Date() }, ...visible });
  if (!s) return res.status(400).json({ success: false, message: 'Lien non valide.' }); return res.json({ success: true, data: s.toOrganizer() });
}));

router.put('/edit', limiter, asyncHandler(async (req, res) => {
  const s = await OpportunitySubmission.findOne({ editTokenHash: token(req.body?.token), editTokenExpires: { $gt: new Date() }, ...visible }); if (!s) return res.status(400).json({ success: false, message: 'Lien non valide.' });
  const body = { ...req.body }; delete body.token; body.contactEmail = s.contactEmail; const { errors, clean } = V.validate(body); if (Object.keys(errors).length) return res.status(400).json({ success: false, errors, message: Object.values(errors)[0] });
  Object.assign(s, clean, { status: 'pending', revision: s.revision + 1, adminMessage: '', updatedAt: new Date() }); await s.save(); return res.json({ success: true, data: s.toOrganizer() });
}));

module.exports = router;
