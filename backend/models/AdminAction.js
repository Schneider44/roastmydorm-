const mongoose = require('mongoose');
const { sanitizeAuditState, redactText } = require('../utils/auditRedaction');
const { sanitizeBeyondState, isBeyondEntry, redactText: redactBeyondText } = require('../utils/beyondAudit');

/**
 * AdminAction Model
 * Tracks all administrative actions for auditing and security
 */
const adminActionSchema = new mongoose.Schema({
  // Admin who performed the action
  admin: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },

  // Type of action performed
  actionType: {
    type: String,
    required: true,
    enum: [
      // User actions
      'user_view',
      'user_ban',
      'user_suspend',
      'user_unban',
      'user_verify',
      'user_delete',
      'user_edit',
      'user_role_change',
      
      // Dorm actions
      'dorm_create',
      'dorm_edit',
      'dorm_delete',
      'dorm_approve',
      'dorm_reject',
      'dorm_feature',
      'dorm_unfeature',
      'dorm_publish',
      'dorm_unpublish',
      'dorm_archive',
      'dorm_duplicate',
      'dorm_availability',
      
      // Review actions
      'review_approve',
      'review_delete',
      'review_flag',
      'review_unflag',
      'review_verify',
      
      // Roommate actions
      'roommate_delete',
      'roommate_flag',
      
      // Report actions
      'report_resolve',
      'report_dismiss',
      'report_escalate',
      
      // Dorm inquiry (landlord-contact tracking) actions
      'dorm_inquiry_status_update',
      'dorm_inquiry_rental_confirm',
      'dorm_inquiry_retry_landlord_followup',
      'dorm_marked_rented',

      // Admin-mediated housing-request actions (routes/admin/housingRequests.js)
      'housing_request_mediation_status_update',
      'housing_request_close',
      'housing_request_status_correct',
      'housing_request_note_added',
      'housing_request_retry_notification',

      // Admin-assisted WhatsApp availability checks
      'housing_request_whatsapp_open_requested',
      'housing_request_whatsapp_send_confirmed',
      'housing_request_whatsapp_response',
      'housing_request_whatsapp_contact_confirmed',

      // Student housing needs ("Décrivez votre besoin", routes/admin/housingNeeds.js)
      'housing_need_status_update',
      'housing_need_note_added',
      'housing_need_recommendation_sent',
      'housing_need_recommendation_retry',

      // Beyond Housing content (routes/admin/events.js, routes/admin/opportunities.js)
      'event_create',
      'event_edit',
      'event_status',
      'event_delete',
      'event_poster_upload',
      'event_poster_delete',
      // Public event submissions review (routes/admin/eventSubmissions.js)
      'event_submission_approve',
      'event_submission_reject',
      'event_submission_request_changes',
      'event_submission_retry_email',
      'opportunity_submission_approve',
      'opportunity_submission_reject',
      'opportunity_submission_request_changes',
      'opportunity_create',
      'opportunity_edit',
      'opportunity_status',
      'opportunity_delete',

      // System actions
      'settings_update',
      'bulk_action',
      'export_data',
      'login',
      'logout'
    ]
  },

  // Target entity type
  targetType: {
    type: String,
    enum: ['user', 'dorm', 'review', 'roommate', 'report', 'system', 'settings', 'dorm_inquiry', 'housing_need', 'event', 'opportunity', 'event_submission']
  },

  // Target entity ID
  targetId: {
    type: mongoose.Schema.Types.ObjectId
  },

  // Description of the action
  description: {
    type: String,
    required: true,
    maxlength: 500
  },

  // Previous state (for edit actions)
  previousState: {
    type: mongoose.Schema.Types.Mixed
  },

  // New state (for edit actions)
  newState: {
    type: mongoose.Schema.Types.Mixed
  },

  // Additional metadata
  metadata: {
    reason: String,
    notes: String,
    duration: Number, // For suspensions (in days)
    ipAddress: String,
    userAgent: String
  },

  // Operations run by a script / the system (not by an administrator session). The `admin` field above is required by
  // this schema; for these entries it is only a formal reference to the sole administrator account, and THIS block says
  // who really executed the operation and who authorised it.
  systemOperation: {
    executedBy: String,   // e.g. 'script'
    authorisedBy: String, // e.g. 'site owner'
    authorisedOn: Date,
    note: String
  },

  // Set by the contact-details redaction migration: which paths were removed from previousState/newState, and when.
  redaction: {
    at: Date,
    fields: [String],
    reason: String
  },

  // Status of the action
  status: {
    type: String,
    enum: ['success', 'failed', 'pending'],
    default: 'success'
  },

  // Error details if failed
  error: {
    message: String,
    code: String
  }
}, {
  timestamps: true
});

// New audit entries keep an EXPLICIT ALLOWLIST of fields (utils/auditRedaction.js): technical identifiers and
// non-personal business fields only. Contact details and secrets are never written to the audit trail.
// Events and opportunities ("Vie étudiante") have their OWN allowlist (utils/beyondAudit.js): it keeps what an auditor needs (title, category, publication and
// registration status, dates, "is a poster / link / WhatsApp number / internal note present" booleans) and never the WhatsApp number, the internal note, the contact
// e-mail or any other private value. It runs here, before the entry is written, so it covers create, edit, publish, unpublish and delete whatever the route sends.
adminActionSchema.pre('validate', function(next) {
  if (this.isNew && isBeyondEntry(this.targetType, this.actionType)) {
    this.previousState = this.previousState === undefined || this.previousState === null ? this.previousState : sanitizeBeyondState(this.previousState);
    this.newState = this.newState === undefined || this.newState === null ? this.newState : sanitizeBeyondState(this.newState);
    for (const k of ['reason', 'notes']) { const v = this.get('metadata.' + k); if (typeof v === 'string') this.set('metadata.' + k, redactBeyondText(v).slice(0, 500)); }
    if (typeof this.description === 'string') this.description = redactBeyondText(this.description);
    return next();
  }
  if (this.isNew) {
    if (this.previousState !== undefined && this.previousState !== null) this.previousState = sanitizeAuditState(this.previousState);
    if (this.newState !== undefined && this.newState !== null) this.newState = sanitizeAuditState(this.newState);
    // Free text written next to the states may also carry a contact detail: only the detail is replaced.
    if (typeof this.description === 'string') this.description = redactText(this.description);
    if (typeof this.error === 'string') this.error = redactText(this.error);
  }
  next();
});

// Indexes
adminActionSchema.index({ admin: 1, createdAt: -1 });
adminActionSchema.index({ actionType: 1, createdAt: -1 });
adminActionSchema.index({ targetType: 1, targetId: 1 });
adminActionSchema.index({ createdAt: -1 });

// Static method to log an action
adminActionSchema.statics.logAction = async function(data) {
  try {
    const action = new this(data);
    await action.save();
    return action;
  } catch (error) {
    console.error('Failed to log admin action:', error);
    return null;
  }
};

// Static method to get recent actions
adminActionSchema.statics.getRecentActions = async function(limit = 50) {
  return this.find()
    .populate('admin', 'firstName lastName email')
    .sort({ createdAt: -1 })
    .limit(limit);
};

// Static method to get actions by admin
adminActionSchema.statics.getByAdmin = async function(adminId, options = {}) {
  const { limit = 50, skip = 0, actionType } = options;
  const query = { admin: adminId };
  
  if (actionType) {
    query.actionType = actionType;
  }
  
  return this.find(query)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit);
};

// Static method to get actions for a target
adminActionSchema.statics.getByTarget = async function(targetType, targetId) {
  return this.find({ targetType, targetId })
    .populate('admin', 'firstName lastName email')
    .sort({ createdAt: -1 });
};

module.exports = mongoose.model('AdminAction', adminActionSchema);
