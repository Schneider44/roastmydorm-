const mongoose = require('mongoose');
const crypto = require('crypto');
const { EVENT_CATEGORIES, CITIES } = require('../utils/beyondHousing');

/**
 * EventSubmission - a public "Proposer un événement" request, BEFORE it becomes an Event.
 *
 * Privacy: every contact detail (contactEmail, contactPhone, contactPerson, instagramUrl, websiteUrl, registrationContact) is private. Nothing here is ever
 * returned by a public route except to the organizer holding a valid modification token (their own data). `toAdmin` is the only full view (admin routes).
 * Tokens are never stored: only their SHA-256 hash and an expiry.
 *
 * Statuses: unverified (e-mail not confirmed: PRIVATE, never in the admin queue) -> pending (confirmed, waiting for review) -> approved | rejected,
 * or changes_requested (the organizer must edit; back to pending after the edit).
 */
const STATUSES = ['unverified', 'pending', 'changes_requested', 'approved', 'rejected'];
const PARTICIPATION = ['free', 'paid', 'registration_required', 'other'];
const NOTIFICATION_KINDS = ['verify', 'received', 'changes_requested', 'approved', 'rejected', 'admin_alert'];
const NOTIFICATION_STATUSES = ['pending', 'sending', 'sent', 'failed', 'abandoned'];

const notificationSchema = new mongoose.Schema({
  kind: { type: String, enum: NOTIFICATION_KINDS, required: true },
  status: { type: String, enum: NOTIFICATION_STATUSES, default: 'pending' },
  attempts: { type: Number, default: 0 },
  lastAttemptAt: { type: Date, default: null },
  nextAttemptAt: { type: Date, default: null },
  sentAt: { type: Date, default: null },
  lastError: { type: String, maxlength: 120, default: '' }, // a short error CLASS, never a provider message that could carry an address
  idempotencyKey: { type: String, maxlength: 200, default: '' },
  // No secret is stored in clear: every ATTEMPT mints a fresh token (its hash replaces the previous one), so a retry never needs the link of the failed attempt.
}, { _id: true, timestamps: false });

const submissionSchema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true },
  submissionKey: { type: String, default: '', index: true },       // idempotency key chosen by the browser (a retried POST returns the same submission)
  contentHash: { type: String, default: '', index: true },         // normalized (e-mail, title, start date): content-level de-duplication
  status: { type: String, enum: STATUSES, default: 'unverified', index: true },

  // organizer (PRIVATE)
  organizerName: { type: String, required: function () { return !this.erasedAt; }, trim: true, maxlength: 120 },
  contactPerson: { type: String, trim: true, maxlength: 120, default: '' },
  contactEmail: { type: String, required: function () { return !this.erasedAt; }, trim: true, lowercase: true, maxlength: 160 },
  contactPhone: { type: String, trim: true, maxlength: 30, default: '' },
  phonePublic: { type: Boolean, default: false },                  // explicit consent to publish the WhatsApp number (only meaningful when contactPhone is a valid number)
  instagramUrl: { type: String, trim: true, maxlength: 300, default: '' },
  websiteUrl: { type: String, trim: true, maxlength: 300, default: '' },
  registrationContact: { type: String, trim: true, maxlength: 160, default: '' },

  // event
  title: { type: String, required: true, trim: true, maxlength: 160 },
  category: { type: String, enum: EVENT_CATEGORIES, required: true },
  city: { type: String, enum: CITIES, required: true },
  venue: { type: String, trim: true, maxlength: 160, default: '' },
  startDate: { type: Date, required: true },
  startTime: { type: String, default: '' },
  endDate: { type: Date, default: null },
  endTime: { type: String, default: '' },
  participation: { type: String, enum: PARTICIPATION, required: true },
  price: { type: Number, min: 0, default: null },
  shortDescription: { type: String, trim: true, maxlength: 250, default: '' },
  description: { type: String, required: function () { return !this.erasedAt; }, trim: true, maxlength: 3000 },
  registrationUrl: { type: String, trim: true, maxlength: 500, default: '' },
  additionalInfo: { type: String, trim: true, maxlength: 500, default: '' },
  consentAt: { type: Date, required: true },

  // poster: PRIVATE until approval (file in a non-static folder, never a public URL)
  posterFile: { type: String, default: '' },                       // <24 hex>.webp inside the private folder
  posterRequested: { type: Boolean, default: false },              // an administrator asked for a poster

  // tokens (hashes only)
  verifyTokenHash: { type: String, default: '', index: true },
  verifyTokenExpires: { type: Date, default: null },
  editTokenHash: { type: String, default: '', index: true },
  editTokenExpires: { type: Date, default: null },
  verifySendCount: { type: Number, default: 0 },
  lastVerifySentAt: { type: Date, default: null },
  verifiedAt: { type: Date, default: null },

  // review
  revision: { type: Number, default: 1 },
  adminMessage: { type: String, maxlength: 1000, default: '' },    // shown to the organizer (changes requested / rejection reason)
  adminNote: { type: String, maxlength: 1000, default: '' },       // internal
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  publishedEventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', default: null },
  publishedSlug: { type: String, default: '' },

  notifications: { type: [notificationSchema], default: [] },
  erasedAt: { type: Date, default: null },                         // retention: private details were erased at this moment (see utils/eventSubmissionRetention.js)
  clientIpHash: { type: String, default: '' },                     // salted hash, abuse analysis only
}, { timestamps: true });

submissionSchema.index({ status: 1, createdAt: -1 });
submissionSchema.index({ erasedAt: 1, status: 1 });
submissionSchema.index({ 'notifications.status': 1, 'notifications.nextAttemptAt': 1 });
// A purge of never-verified submissions: unverified entries older than 14 days can be removed by the retry sweep (see routes/eventSubmissions.js).

submissionSchema.statics.hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
submissionSchema.statics.newToken = () => crypto.randomBytes(32).toString('base64url');
submissionSchema.statics.newReference = () => {
  const d = new Date(); const day = d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let s = ''; for (const b of crypto.randomBytes(4)) s += alphabet[b % alphabet.length];
  return 'EVT-' + day + '-' + s;
};

/** The only complete view (administrators). The e-mail tokens, the poster file name and the notification links are never included. */
submissionSchema.methods.toAdmin = function toAdmin() {
  const o = this.toObject();
  return {
    id: String(o._id), reference: o.reference, status: o.status, createdAt: o.createdAt, updatedAt: o.updatedAt, verifiedAt: o.verifiedAt, revision: o.revision,
    organizerName: o.organizerName, contactPerson: o.contactPerson, contactEmail: o.contactEmail, contactPhone: o.contactPhone, phonePublic: !!o.phonePublic,
    instagramUrl: o.instagramUrl, websiteUrl: o.websiteUrl, registrationContact: o.registrationContact,
    title: o.title, category: o.category, city: o.city, venue: o.venue, startDate: o.startDate, startTime: o.startTime, endDate: o.endDate, endTime: o.endTime,
    participation: o.participation, price: o.price, shortDescription: o.shortDescription, description: o.description, registrationUrl: o.registrationUrl, additionalInfo: o.additionalInfo,
    erasedAt: o.erasedAt || null, hasPoster: !!o.posterFile, posterRequested: !!o.posterRequested, adminMessage: o.adminMessage, adminNote: o.adminNote, reviewedAt: o.reviewedAt,
    publishedEventId: o.publishedEventId ? String(o.publishedEventId) : null, publishedSlug: o.publishedSlug,
    notifications: (o.notifications || []).map((n) => ({ id: String(n._id), kind: n.kind, status: n.status, attempts: n.attempts, lastAttemptAt: n.lastAttemptAt, nextAttemptAt: n.nextAttemptAt, sentAt: n.sentAt, lastError: n.lastError })),
  };
};

/** The organizer's own view (holder of a valid modification token): what they typed, never the review internals. */
submissionSchema.methods.toOrganizer = function toOrganizer() {
  const o = this.toObject(); const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
  return {
    reference: o.reference, status: o.status, revision: o.revision, adminMessage: o.adminMessage, posterRequested: !!o.posterRequested, hasPoster: !!o.posterFile, editableUntil: o.editTokenExpires,
    organizerName: o.organizerName, contactPerson: o.contactPerson, contactEmail: o.contactEmail, contactPhone: o.contactPhone, phonePublic: !!o.phonePublic,
    instagramUrl: o.instagramUrl, websiteUrl: o.websiteUrl, registrationContact: o.registrationContact,
    title: o.title, category: o.category, city: o.city, venue: o.venue, startDate: day(o.startDate), startTime: o.startTime, endDate: day(o.endDate), endTime: o.endTime,
    participation: o.participation, price: o.price, shortDescription: o.shortDescription, description: o.description, registrationUrl: o.registrationUrl, additionalInfo: o.additionalInfo,
  };
};

module.exports = mongoose.model('EventSubmission', submissionSchema);
module.exports.STATUSES = STATUSES;
module.exports.PARTICIPATION = PARTICIPATION;
module.exports.NOTIFICATION_KINDS = NOTIFICATION_KINDS;
