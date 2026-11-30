const mongoose = require('mongoose');

/**
 * Fixed-window counters for the public event-submission routes, shared by every Node process (the in-memory limiter of the first version was per process).
 * One document per (key, window): { key: sha-256 of "name:ip" or "name:e-mail" (no address is stored in clear), windowStart, count }.
 * The counter is incremented with ONE atomic upsert, so concurrent requests on several processes are counted exactly. A TTL index removes old windows by itself.
 */
const schema = new mongoose.Schema({
  key: { type: String, required: true },
  windowStart: { type: Number, required: true },
  count: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
}, { versionKey: false });
schema.index({ key: 1, windowStart: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('EventSubmissionRateLimit', schema);
