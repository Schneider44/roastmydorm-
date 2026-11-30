const mongoose = require('mongoose');
const { CITIES, OPPORTUNITY_CATEGORIES, OPPORTUNITY_TYPES } = require('../utils/beyondHousing');

const opportunitySchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 160 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  summary: { type: String, trim: true, maxlength: 280, default: '' },
  description: { type: String, required: true, trim: true, maxlength: 6000 },
  organizationName: { type: String, required: true, trim: true, maxlength: 120 },
  organizationLogo: { type: String, trim: true, maxlength: 500, default: '' },
  companyWebsite: { type: String, trim: true, maxlength: 500, default: '' },
  sourceName: { type: String, trim: true, maxlength: 160, default: '' },
  publisherType: { type: String, enum: ['organization', 'external_source', 'partner'], default: 'organization' },
  category: { type: String, enum: OPPORTUNITY_CATEGORIES, required: true },
  opportunityType: { type: String, enum: OPPORTUNITY_TYPES, required: true },
  remote: { type: Boolean, default: false },
  city: { type: String, enum: CITIES, default: '' },
  durationText: { type: String, trim: true, maxlength: 80, default: '' },
  responsibilities: { type: [String], default: [] },
  requirements: { type: [String], default: [] },
  qualifications: { type: [String], default: [] },
  benefits: { type: [String], default: [] },
  applicationUrl: { type: String, trim: true, maxlength: 500, default: '' },
  applicationDeadline: { type: Date, default: null },
  applicationEmail: { type: String, trim: true, lowercase: true, maxlength: 160, default: '' },
  status: { type: String, enum: ['draft', 'pending_review', 'published', 'rejected', 'closed', 'archived'], default: 'draft', index: true },
  adminNote: { type: String, trim: true, maxlength: 1000, default: '' },
  featured: { type: Boolean, default: false },
  publishedAt: { type: Date, default: null },
  closedAt: { type: Date, default: null },
  archivedAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

opportunitySchema.index({ status: 1, applicationDeadline: 1 });
opportunitySchema.index({ category: 1, city: 1, applicationDeadline: 1 });

module.exports = mongoose.model('Opportunity', opportunitySchema);
