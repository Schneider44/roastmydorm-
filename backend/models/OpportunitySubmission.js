const mongoose = require('mongoose');
const crypto = require('crypto');

const STATUSES = ['unverified', 'pending', 'changes_requested', 'approved', 'rejected'];
const notificationSchema = new mongoose.Schema({
  kind: { type: String, enum: ['verify', 'received', 'changes_requested', 'approved', 'rejected', 'admin_alert'], required: true },
  status: { type: String, enum: ['pending', 'sent', 'failed'], default: 'pending' },
  attempts: { type: Number, default: 0 }, lastError: { type: String, maxlength: 120, default: '' }, sentAt: { type: Date, default: null },
}, { _id: true });

const schema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true }, status: { type: String, enum: STATUSES, default: 'unverified', index: true },
  organizationName: { type: String, required: true, trim: true, maxlength: 120 }, contactName: { type: String, trim: true, maxlength: 120, default: '' },
  contactEmail: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 }, contactPhone: { type: String, trim: true, maxlength: 30, default: '' },
  title: { type: String, required: true, trim: true, maxlength: 160 }, summary: { type: String, trim: true, maxlength: 280, default: '' }, description: { type: String, required: true, trim: true, maxlength: 6000 },
  category: { type: String, required: true }, opportunityType: { type: String, required: true }, remote: { type: Boolean, default: false }, city: { type: String, default: '' },
  durationText: { type: String, trim: true, maxlength: 80, default: '' }, responsibilities: { type: [String], default: [] }, requirements: { type: [String], default: [] }, qualifications: { type: [String], default: [] }, benefits: { type: [String], default: [] },
  applicationUrl: { type: String, trim: true, maxlength: 500, default: '' }, applicationDeadline: { type: Date, default: null }, applicationEmail: { type: String, trim: true, lowercase: true, maxlength: 160, default: '' },
  verifyTokenHash: { type: String, default: '', index: true }, verifyTokenExpires: { type: Date, default: null }, editTokenHash: { type: String, default: '', index: true }, editTokenExpires: { type: Date, default: null },
  verifiedAt: { type: Date, default: null }, revision: { type: Number, default: 1 }, adminMessage: { type: String, maxlength: 1000, default: '' }, adminNote: { type: String, maxlength: 1000, default: '' }, reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, reviewedAt: { type: Date, default: null }, publishedOpportunityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Opportunity', default: null },
  notifications: { type: [notificationSchema], default: [] }, createdAt: { type: Date, default: Date.now }, updatedAt: { type: Date, default: Date.now },
}, { versionKey: false });

schema.statics.hashToken = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
schema.statics.newToken = () => crypto.randomBytes(32).toString('base64url');
schema.statics.newReference = () => { const d = new Date(); const day = d.toISOString().slice(0, 10).replace(/-/g, ''); return 'OPP-' + day + '-' + crypto.randomBytes(3).toString('hex').toUpperCase(); };
schema.methods.toAdmin = function toAdmin() { const o = this.toObject(); return { ...o, id: String(o._id), publishedOpportunityId: o.publishedOpportunityId ? String(o.publishedOpportunityId) : null, notifications: (o.notifications || []).map((n) => ({ id: String(n._id), kind: n.kind, status: n.status, attempts: n.attempts, lastError: n.lastError, sentAt: n.sentAt })) }; };
schema.methods.toOrganizer = function toOrganizer() { const o = this.toObject(); return { reference: o.reference, status: o.status, revision: o.revision, adminMessage: o.adminMessage, editableUntil: o.editTokenExpires, organizationName: o.organizationName, contactName: o.contactName, contactEmail: o.contactEmail, contactPhone: o.contactPhone, title: o.title, summary: o.summary, description: o.description, category: o.category, opportunityType: o.opportunityType, remote: o.remote, city: o.city, durationText: o.durationText, responsibilities: o.responsibilities, requirements: o.requirements, qualifications: o.qualifications, benefits: o.benefits, applicationUrl: o.applicationUrl, applicationDeadline: o.applicationDeadline ? new Date(o.applicationDeadline).toISOString().slice(0, 10) : '', applicationEmail: o.applicationEmail }; };

schema.index({ status: 1, createdAt: -1 });
module.exports = mongoose.model('OpportunitySubmission', schema);
