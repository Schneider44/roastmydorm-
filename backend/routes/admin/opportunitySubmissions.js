const express = require('express');
const OpportunitySubmission = require('../../models/OpportunitySubmission');
const Opportunity = require('../../models/Opportunity');
const B = require('../../utils/beyondHousing');
const V = require('../../utils/opportunitySubmissionValidation');
const Mail = require('../../utils/opportunitySubmissionEmail');
const { logAdminAction } = require('../../middleware/admin');
const { asyncHandler } = require('../../utils/helpers');

const router = express.Router();
const reviewable = { status: { $in: ['pending', 'changes_requested'] }, publishedOpportunityId: null };
const adminView = (s) => s.toAdmin();

router.get('/', asyncHandler(async (req, res) => {
  const status = ['pending', 'changes_requested', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending'; const page = Math.max(1, Number(req.query.page) || 1); const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const filter = status === 'pending' ? { status: 'pending' } : { status }; const [items, total] = await Promise.all([OpportunitySubmission.find(filter).sort({ createdAt: 1 }).skip((page - 1) * limit).limit(limit), OpportunitySubmission.countDocuments(filter)]); const counts = Object.fromEntries(await Promise.all(['pending', 'changes_requested', 'approved', 'rejected'].map(async (x) => [x, await OpportunitySubmission.countDocuments({ status: x })])));
  res.json({ success: true, data: items.map(adminView), counts, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
}));

router.get('/:id', asyncHandler(async (req, res) => { const s = await OpportunitySubmission.findById(req.params.id); if (!s || s.status === 'unverified') return res.status(404).json({ success: false, message: 'Submission not found' }); res.json({ success: true, data: adminView(s) }); }));

router.patch('/:id/note', asyncHandler(async (req, res) => { const s = await OpportunitySubmission.findById(req.params.id); if (!s) return res.status(404).json({ success: false, message: 'Submission not found' }); s.adminNote = String(req.body?.adminNote || '').trim().slice(0, 1000); await s.save(); res.json({ success: true, data: adminView(s) }); }));

router.post('/:id/request-changes', logAdminAction('opportunity_submission_request_changes', 'opportunity'), asyncHandler(async (req, res) => { const s = await OpportunitySubmission.findOne({ _id: req.params.id, ...reviewable }); if (!s) return res.status(404).json({ success: false, message: 'Submission not reviewable' }); s.status = 'changes_requested'; s.adminMessage = String(req.body?.message || '').trim().slice(0, 1000); s.reviewedBy = req.user._id; s.reviewedAt = new Date(); await s.save(); await Mail.notify(s._id, 'changes_requested'); res.json({ success: true, data: adminView(s) }); }));

router.post('/:id/reject', logAdminAction('opportunity_submission_reject', 'opportunity'), asyncHandler(async (req, res) => { const s = await OpportunitySubmission.findOne({ _id: req.params.id, ...reviewable }); if (!s) return res.status(404).json({ success: false, message: 'Submission not reviewable' }); s.status = 'rejected'; s.adminMessage = String(req.body?.reason || '').trim().slice(0, 1000); s.reviewedBy = req.user._id; s.reviewedAt = new Date(); s.editTokenHash = ''; s.editTokenExpires = null; await s.save(); await Mail.notify(s._id, 'rejected'); res.json({ success: true, data: adminView(s) }); }));

router.post('/:id/approve', logAdminAction('opportunity_submission_approve', 'opportunity'), asyncHandler(async (req, res) => {
  const s = await OpportunitySubmission.findOne({ _id: req.params.id, ...reviewable }); if (!s) return res.status(404).json({ success: false, message: 'Submission not reviewable' });
  const source = s.toObject(); if (source.applicationDeadline instanceof Date) source.applicationDeadline = source.applicationDeadline.toISOString().slice(0, 10);
  const { errors, clean } = V.validate(source); if (Object.keys(errors).length) return res.status(400).json({ success: false, errors, message: Object.values(errors)[0] });
  const slug = await B.uniqueSlug(Opportunity, s.title); const item = await Opportunity.create({ ...clean, slug, status: 'draft', createdBy: req.user._id, adminNote: s.adminNote });
  s.status = 'approved'; s.publishedOpportunityId = item._id; s.reviewedBy = req.user._id; s.reviewedAt = new Date(); s.editTokenHash = ''; s.editTokenExpires = null; await s.save(); await Mail.notify(s._id, 'approved'); res.json({ success: true, data: { submission: adminView(s), opportunity: item } });
}));

module.exports = router;
