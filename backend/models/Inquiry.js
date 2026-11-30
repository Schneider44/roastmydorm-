const mongoose = require('mongoose');

const noteSchema = new mongoose.Schema({
  text:      { type: String, required: true, maxlength: 1000 },
  author:    { type: String, default: 'Admin' },
  createdAt: { type: Date, default: Date.now }
}, { _id: true });

const timelineSchema = new mongoose.Schema({
  event:     { type: String, required: true },   // e.g. "Status changed to contacted"
  actor:     { type: String, default: 'System' },
  meta:      { type: mongoose.Schema.Types.Mixed },
  createdAt: { type: Date, default: Date.now }
}, { _id: true });

const inquirySchema = new mongoose.Schema({
  // ── Contact info ──────────────────────────────────────────
  fullName:  { type: String, required: true, trim: true, maxlength: 120 },
  email:     { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  phone:     { type: String, required: true, trim: true, maxlength: 30 },   // full E.164 e.g. +212612345678
  message:   { type: String, trim: true, maxlength: 1000, default: '' },
  preferredContact: [{ type: String, enum: ['whatsapp', 'email', 'call'] }],

  // ── Listing info ──────────────────────────────────────────
  studioId:       { type: String, required: true },  // filename slug, e.g. "maarouf.html"
  studioTitle:    { type: String, required: true, maxlength: 200 },
  studioLocation: { type: String, maxlength: 200, default: '' },
  studioType:     { type: String, maxlength: 100, default: '' },
  studioRent:     { type: String, maxlength: 60,  default: '' },
  studioUrl:      { type: String, maxlength: 500,  default: '' },
  city:           { type: String, maxlength: 80,   default: '' },   // extracted for filtering

  // ── Lead management ───────────────────────────────────────
  status: {
    type: String,
    enum: ['new', 'contacted', 'qualified', 'closed_won', 'closed_lost'],
    default: 'new',
    index: true
  },
  priority:    { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
  assignedTo:  { type: mongoose.Schema.Types.ObjectId, ref: 'Agent', default: null, index: true },

  // ── Automation flags ──────────────────────────────────────
  waMessageSent:   { type: Boolean, default: false },
  waFallbackUrl:   { type: String,  default: '' },   // wa.me link if Cloud API not available
  emailSent:       { type: Boolean, default: false },
  adminNotified:   { type: Boolean, default: false },

  // ── CRM ───────────────────────────────────────────────────
  notes:    [noteSchema],
  timeline: [timelineSchema],

  // ── Source tracking ───────────────────────────────────────
  source:    { type: String, default: 'enquiry-modal' },
  userAgent: { type: String, maxlength: 300, default: '' },
  ip:        { type: String, maxlength: 60,  default: '' },

}, { timestamps: true });

// ── Indexes ────────────────────────────────────────────────
inquirySchema.index({ email: 1 });
inquirySchema.index({ createdAt: -1 });
inquirySchema.index({ studioId: 1 });
inquirySchema.index({ status: 1, createdAt: -1 });
inquirySchema.index({ city: 1, status: 1 });

// ── Helper: push a timeline event ─────────────────────────
inquirySchema.methods.addTimelineEvent = function(event, actor = 'System', meta = {}) {
  this.timeline.push({ event, actor, meta, createdAt: new Date() });
};

module.exports = mongoose.model('Inquiry', inquirySchema);
