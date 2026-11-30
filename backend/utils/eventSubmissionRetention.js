/**
 * Retention of public event submissions (decisions of the owner, documented in docs/growth/proposer-evenement/RETENTION.md).
 *
 *   unverified                      deleted entirely 14 days after creation (with its private poster).
 *   approved                        private details erased 12 months after the event ENDS (start date when there is no end date).
 *   rejected                        private details erased 12 months after the rejection.
 *   pending / changes_requested     (abandoned requests) private details erased 12 months after the event ends, same rule as approved.
 *
 * "Erased" keeps only the minimum, NON-personal administrative history: reference, title, category, city, dates, participation, status, review dates, link to the
 * published event, and the technical state of the e-mails (kind / status / attempts, never an address). Everything that identifies or contacts a person, every free text
 * they wrote, every token hash, the IP hash, the idempotency / content hashes (derived from the e-mail) and the private poster are removed.
 *
 * Reliability: idempotent (a record already erased is never selected again), batched, the poster file is removed FIRST and a record whose file could not be removed
 * is left untouched and retried on the next run (never "erased" while a file remains), one failing record never stops the others, counts only are logged.
 * Runs from the 5-minute scheduler. It never touches AdminAction (audit entries never hold private contact details: see utils/beyondAudit.js) and never the public Event.
 */
const EventSubmission = require('../models/EventSubmission');
const Store = require('./eventSubmissionStorage');

const DAY = 86400000;
const UNVERIFIED_DAYS = 14;
const MONTHS = 12;
const BATCH = 200;

/** `date` + n calendar months (UTC), without overflowing into the next month (31 Jan + 1 month = 28/29 Feb). */
function addMonths(date, n) {
  const d = new Date(date.getTime()); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return d;
}
/** The moment from which the private details of this submission must no longer be kept, or null while it cannot be decided yet. */
function erasureDate(s) {
  if (s.status === 'rejected') return addMonths(s.reviewedAt || s.updatedAt || s.createdAt, MONTHS);
  const eventEnd = s.endDate || s.startDate; return eventEnd ? addMonths(eventEnd, MONTHS) : null;
}

const ERASED_FIELDS = {
  organizerName: '', contactPerson: '', contactEmail: '', contactPhone: '', phonePublic: false, instagramUrl: '', websiteUrl: '', registrationContact: '',
  description: '', shortDescription: '', additionalInfo: '', venue: '', registrationUrl: '', startTime: '', endTime: '', price: null, adminNote: '', adminMessage: '',
  posterFile: '', posterRequested: false, verifyTokenHash: '', verifyTokenExpires: null, editTokenHash: '', editTokenExpires: null, clientIpHash: '', submissionKey: '', contentHash: '',
};

/** Deletes the never-confirmed submissions older than 14 days. Returns the number removed. */
async function purgeUnverified(now) {
  let removed = 0;
  const old = await EventSubmission.find({ status: 'unverified', createdAt: { $lt: new Date(now.getTime() - UNVERIFIED_DAYS * DAY) } }).select('posterFile').limit(BATCH);
  for (const s of old) {
    try {
      if (s.posterFile) await Store.removePrivatePoster(s.posterFile); // a failure leaves the record for the next run
      const r = await EventSubmission.deleteOne({ _id: s._id, status: 'unverified' }); removed += r.deletedCount || 0;
    } catch (e) { console.error('[event-submission-retention] purge failed for one record:', e && e.name); }
  }
  return removed;
}

/** Erases the private details of the submissions whose retention period is over. Returns { erased, failed }. */
async function eraseExpired(now) {
  let erased = 0; let failed = 0;
  // candidates by status; the exact 12-month date is checked in code (calendar months), the query only narrows it
  const candidates = await EventSubmission.find({ erasedAt: null, status: { $in: ['approved', 'rejected', 'pending', 'changes_requested'] }, startDate: { $lt: new Date(now.getTime() - 300 * DAY) } }).limit(BATCH * 5);
  const rejected = await EventSubmission.find({ erasedAt: null, status: 'rejected', reviewedAt: { $lt: new Date(now.getTime() - 300 * DAY) } }).limit(BATCH);
  const seen = new Set(); const todo = [];
  for (const s of candidates.concat(rejected)) { const k = String(s._id); if (seen.has(k)) continue; seen.add(k); const due = erasureDate(s); if (due && due <= now) todo.push(s); if (todo.length >= BATCH) break; }
  for (const s of todo) {
    try {
      if (s.posterFile) await Store.removePrivatePoster(s.posterFile); // first: never "erased" while a poster file remains
      const r = await EventSubmission.updateOne({ _id: s._id, erasedAt: null }, { $set: Object.assign({ erasedAt: now }, ERASED_FIELDS) });
      if (r.modifiedCount) erased += 1;
    } catch (e) { failed += 1; console.error('[event-submission-retention] erase failed for one record:', e && e.name); }
  }
  return { erased, failed };
}

/** One retention pass. Never throws. */
async function run(now = new Date()) {
  try { const purged = await purgeUnverified(now); const { erased, failed } = await eraseExpired(now); if (purged || erased || failed) console.log('[event-submission-retention] purged=' + purged + ' erased=' + erased + ' failed=' + failed); return { purged, erased, failed }; }
  catch (e) { console.error('[event-submission-retention] run failed:', e && e.name); return { purged: 0, erased: 0, failed: 0, error: true }; }
}

module.exports = { run, purgeUnverified, eraseExpired, erasureDate, addMonths, ERASED_FIELDS, UNVERIFIED_DAYS, MONTHS };
