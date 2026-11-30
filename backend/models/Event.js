const mongoose = require('mongoose');
const { STATUSES, CITIES, EVENT_CATEGORIES, ORGANIZER_TYPES } = require('../utils/beyondHousing');

/**
 * Event - Beyond Housing. Days (startDate, endDate, registrationDeadline) are date-only values stored at 00:00 UTC of the calendar day in Morocco.
 * Public visibility is decided by utils/beyondHousing.js (published AND not past); `expired` can also be set by an administrator.
 */
const eventSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 160 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  summary: { type: String, trim: true, maxlength: 280, default: '' },
  description: { type: String, required: true, trim: true, maxlength: 6000 },
  coverImage: { type: String, trim: true, maxlength: 500, default: '' },
  gallery: { type: [{ type: String, maxlength: 500 }], default: [], validate: [(v) => v.length <= 8, 'gallery is limited to 8 images'] },
  organizerName: { type: String, required: true, trim: true, maxlength: 120 },
  organizerType: { type: String, enum: ORGANIZER_TYPES, required: true },
  category: { type: String, enum: EVENT_CATEGORIES, required: true },
  city: { type: String, enum: CITIES, required: true },
  venue: { type: String, trim: true, maxlength: 160, default: '' },
  startDate: { type: Date, required: true },
  endDate: { type: Date, default: null },
  startTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/, default: '' },
  endTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/, default: '' },
  isFree: { type: Boolean, default: false },
  priceAmount: { type: Number, min: 0, default: null },
  priceNote: { type: String, trim: true, maxlength: 160, default: '' },
  registrationInfo: { type: String, trim: true, maxlength: 600, default: '' }, // how to register, written by the administrator (shown on the public card and detail)
  registrationUrl: { type: String, trim: true, maxlength: 500, default: '' },
  contactEmail: { type: String, trim: true, lowercase: true, maxlength: 160, default: '' },
  registrationDeadline: { type: Date, default: null },
  registrationStatus: { type: String, enum: ['open', 'closed'], default: 'open' }, // set by the administrator; the public view is also closed once registrationDeadline has passed
  organizerWhatsapp: { type: String, trim: true, maxlength: 20, default: '' }, // international digits without '+', normalized by utils/beyondHousing.js (wa.me format); the organizer's own contact, never guessed
  status: { type: String, enum: STATUSES, default: 'draft', index: true },
  adminNote: { type: String, trim: true, maxlength: 1000, default: '' }, // internal: never exposed by the public API
  publishedAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

eventSchema.index({ status: 1, startDate: 1 });
eventSchema.index({ category: 1, city: 1, startDate: 1 });

module.exports = mongoose.model('Event', eventSchema);
