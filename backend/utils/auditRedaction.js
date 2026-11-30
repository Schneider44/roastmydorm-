/**
 * Audit-trail hygiene for AdminAction.previousState / newState.
 *
 * Two independent tools, no database access here (pure functions):
 *
 *  1. sanitizeAuditState(state)   - used for NEW audit entries. EXPLICIT ALLOWLIST: only technical identifiers and
 *     non-personal business fields survive. Anything not listed is dropped, so a field added to a model tomorrow is
 *     never copied into the audit by accident. Contact details and secrets can never pass, even inside an allowed key.
 *
 *  2. findSensitive / redactState - used by the migration for OLD entries. TARGETED REMOVAL of contact details and
 *     secrets only (everything else in the old entry is left exactly as it was).
 *
 * Neither function ever returns, logs or prints a removed value except `redactState().removed`, which exists so the
 * migration can write a restricted restore file; callers must never print it.
 */

// Keys (case-insensitive, matched anywhere in the tree) that carry contact details or secrets.
const SENSITIVE_KEY_RE = /^(contactinfo|phone|phonenumber|telephone|tel|mobile|whatsapp|email|emailaddress|mail|password|passwordhash|hash|salt|token|refreshtoken|accesstoken|resettoken|verificationtoken|verificationcode|secret|apikey|api_key|authorization|cookie|session|ssn|iban|cardnumber)$/i;

// Allowlist for NEW audit entries.
const ALLOWED_SCALARS = new Set([
  '_id', 'id', 'slug', 'name', 'title', 'status', 'propertyType', 'type', 'role', 'priority', 'resolution', 'outcomeStatus',
  'mediationStatus', 'isVerified', 'isActive', 'isBanned', 'isSuspended', 'isApproved', 'isFlagged', 'isAvailable', 'rating',
  'published', 'archived', 'featured', 'availableFrom', 'suspendedUntil', 'publishedAt', 'archivedAt', 'createdAt', 'updatedAt',
  'targetType', 'targetId', 'reason', 'count', 'total',
  // admin-assisted availability checks: the owner's answer, who reported it, and the dates (never a note)
  'mediationStatus', 'ownerResponse', 'reportedBy', 'respondedAt', 'openRequestedAt', 'sendConfirmedAt', 'contactConfirmed', 'origin', 'confirmedAt',
]);
// Keys that reference another record: keep only its identifier (a populated object is reduced to its _id).
const ALLOWED_REFS = new Set(['user', 'author', 'dorm', 'listing', 'reviewer', 'landlord', 'owner', 'targetUser', 'reporter', 'reported', 'admin', 'profile', 'review']);
// Allowed nested business fields: parent -> list of dotted child paths.
const ALLOWED_NESTED = {
  location: ['address.city', 'address.neighborhood'],
  pricing: ['baseRent', 'currency'],
  availability: ['isAvailable', 'availableFrom'],
  verification: ['isVerified'],
  colocation: ['available'],
};
const MAX_STRING = 200;

// Contact details written INSIDE free text (descriptions, notes, any string value), whatever the key is called.
const EMAIL_TEXT_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const PHONE_TEXT_RE = /(?:(?:\+|00)\d{1,3}[ .-]?(?:\(0\))?\d(?:[ .-]?\d){7,11}|\b0[5-7](?:[ .-]?\d{2}){4}\b)/g;
const TEXT_PLACEHOLDER = '[coordonnée retirée]';
/** Kinds of contact detail found in a string ('email', 'phone'); never returns the values. */
function textPiiKinds(str) {
  if (typeof str !== 'string') return [];
  const k = [];
  if (new RegExp(EMAIL_TEXT_RE.source).test(str)) k.push('email');
  if (new RegExp(PHONE_TEXT_RE.source).test(str)) k.push('phone');
  return k;
}
const redactText = (str) => String(str).replace(EMAIL_TEXT_RE, TEXT_PLACEHOLDER).replace(PHONE_TEXT_RE, TEXT_PLACEHOLDER);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !isObjectIdLike(v);
function isObjectIdLike(v) {
  return !!v && typeof v === 'object' && (v._bsontype === 'ObjectId' || v._bsontype === 'ObjectID' || (typeof v.toHexString === 'function'));
}
const idString = (v) => (isObjectIdLike(v) ? String(v) : (typeof v === 'string' ? v : null));
const toPlain = (v) => (v && typeof v.toObject === 'function' ? v.toObject() : v);

function cleanScalar(v) {
  if (v instanceof Date) return v.toISOString();
  if (isObjectIdLike(v)) return String(v);
  if (typeof v === 'string') return v.length > MAX_STRING ? v.slice(0, MAX_STRING) : v;
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  return undefined; // arrays, nested objects, functions: not allowed as scalars
}

function pick(obj, dotted) {
  let cur = obj;
  for (const part of dotted.split('.')) { if (cur == null || typeof cur !== 'object') return undefined; cur = cur[part]; }
  return cur;
}
function setPath(target, dotted, value) {
  const parts = dotted.split('.'); let cur = target;
  parts.slice(0, -1).forEach((p) => { cur = cur[p] = cur[p] || {}; });
  cur[parts[parts.length - 1]] = value;
}

/** Allowlist projection for NEW audit entries. Returns undefined for a non-object input. */
function sanitizeAuditState(state) {
  const src = toPlain(state);
  if (!isPlainObject(src)) return undefined;
  const out = {};
  for (const [key, val] of Object.entries(src)) {
    if (SENSITIVE_KEY_RE.test(key)) continue;
    if (ALLOWED_SCALARS.has(key)) { const c = cleanScalar(val); if (c !== undefined) out[key] = c; continue; }
    if (ALLOWED_REFS.has(key)) {
      const ref = idString(val) || (isPlainObject(val) ? idString(val._id) : null);
      if (ref) out[key] = ref;
      continue;
    }
    if (ALLOWED_NESTED[key] && isPlainObject(val)) {
      for (const path of ALLOWED_NESTED[key]) {
        const leaf = path.split('.').pop();
        if (SENSITIVE_KEY_RE.test(leaf)) continue;
        const c = cleanScalar(pick(val, path));
        if (c !== undefined) { out[key] = out[key] || {}; setPath(out[key], path, c); }
      }
    }
  }
  return out;
}

/** Paths (topmost first) of sensitive keys inside a state. Never returns values. */
function findSensitive(state, prefix = '') {
  const src = toPlain(state);
  const found = [];
  if (Array.isArray(src)) { src.forEach((item, i) => found.push(...findSensitive(item, prefix + '[' + i + ']'))); return found; }
  if (!isPlainObject(src)) return found;
  for (const [key, val] of Object.entries(src)) {
    const path = prefix ? prefix + '.' + key : key;
    if (SENSITIVE_KEY_RE.test(key)) { found.push(path); continue; } // do not descend: the whole subtree goes
    found.push(...findSensitive(val, path));
  }
  return found;
}

/** Paths (with the kinds found) of strings that embed an e-mail address or a phone number. Never returns values. */
function findTextPii(state, prefix = '') {
  const src = toPlain(state);
  const found = [];
  if (typeof src === 'string') { const kinds = textPiiKinds(src); if (kinds.length) found.push({ path: prefix, kinds }); return found; }
  if (Array.isArray(src)) { src.forEach((item, i) => found.push(...findTextPii(item, prefix + '[' + i + ']'))); return found; }
  if (!isPlainObject(src)) return found;
  for (const [key, val] of Object.entries(src)) {
    if (SENSITIVE_KEY_RE.test(key)) continue; // the whole subtree is handled by findSensitive
    found.push(...findTextPii(val, prefix ? prefix + '.' + key : key));
  }
  return found;
}

/** Deep copy without the sensitive subtrees, plus the removed subtrees (for the restricted restore file only). */
function redactState(state, opts = {}) {
  const removed = [];
  const walk = (node, prefix) => {
    const src = toPlain(node);
    if (Array.isArray(src)) return src.map((item, i) => walk(item, prefix + '[' + i + ']'));
    if (typeof src === 'string' && opts.text) { const r = redactText(src); if (r !== src) removed.push({ path: prefix, value: src, kind: 'text' }); return r; }
    if (!isPlainObject(src)) return src;
    const copy = {};
    for (const [key, val] of Object.entries(src)) {
      const path = prefix ? prefix + '.' + key : key;
      if (SENSITIVE_KEY_RE.test(key)) { removed.push({ path, value: val }); continue; }
      copy[key] = walk(val, path);
    }
    return copy;
  };
  return { state: walk(state, ''), removed };
}

/** Re-inserts removed subtrees (inverse of redactState) into a state. */
function restoreState(state, removed) {
  const out = JSON.parse(JSON.stringify(state));
  for (const { path, value } of removed) {
    const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.'); let cur = out;
    parts.slice(0, -1).forEach((p) => { if (cur[p] == null) cur[p] = {}; cur = cur[p]; });
    cur[parts[parts.length - 1]] = value;
  }
  return out;
}

module.exports = { textPiiKinds, redactText, findTextPii, SENSITIVE_KEY_RE, ALLOWED_SCALARS, ALLOWED_REFS, ALLOWED_NESTED, sanitizeAuditState, findSensitive, redactState, restoreState };
