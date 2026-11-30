/**
 * Audit snapshots for Beyond Housing / "Vie étudiante" content (events and opportunities).
 *
 * The admin API answers with the FULL record (the administrator needs the WhatsApp number, the internal note, the contact e-mail...), and the audit middleware
 * (middleware/admin.js logAdminAction) used to copy that answer into AdminAction.newState. This module is applied by the AdminAction model BEFORE the entry is written
 * (pre-validate hook), so no code path can store those values, whatever the route sends.
 *
 * EXPLICIT ALLOWLIST: only technical identifiers and non-sensitive operational fields survive. Anything else is dropped (a field added to the model tomorrow is never
 * copied by accident), nested objects and arrays are never copied, and a contact detail typed inside an allowed text (the title) is replaced. For the sensitive
 * fields only a boolean "is it filled in" is kept (hasOrganizerWhatsapp, hasInternalNote...), never the value.
 *
 * Pure functions, no database access, no dependency on other audit utilities (this file can be deployed on its own).
 */
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const PHONE_RE = /(?:(?:\+|00)\d{1,3}[ .()-]*\d(?:[ .()-]?\d){7,13}|\b0[1-9](?:[ .-]?\d){8}\b|\b\d{9,15}\b)/g;
const PLACEHOLDER = '[coordonnée retirée]';
const redactText = (v) => String(v).replace(EMAIL_RE, PLACEHOLDER).replace(PHONE_RE, PLACEHOLDER);

const BEYOND_TARGETS = ['event', 'opportunity', 'event_submission'];
/** Is this audit entry about events / opportunities? (by target type, or by the action name for entries written without one) */
const isBeyondEntry = (targetType, actionType) => BEYOND_TARGETS.includes(targetType) || /^(event|opportunity)_/.test(String(actionType || ''));

const COMMON = ['slug', 'category', 'city', 'status', 'effectiveStatus', 'startDate', 'endDate', 'registrationDeadline', 'applicationDeadline', 'publishedAt', 'createdAt', 'updatedAt'];
const ENUMS = ['registrationStatus', 'organizerType', 'opportunityType'];
const BOOLS = ['isFree', 'remote', 'deleted'];
// sensitive or free-text fields: only "is it filled in" is recorded
const PRESENCE = {
  hasPoster: 'coverImage', hasRegistrationUrl: 'registrationUrl', hasOrganizerWhatsapp: 'organizerWhatsapp', hasContactEmail: 'contactEmail', hasInternalNote: 'adminNote',
  hasApplicationUrl: 'applicationUrl', hasApplicationEmail: 'applicationEmail', hasOrganizationLogo: 'organizationLogo',
};
const SLUG_RE = /^[a-z0-9-]{1,100}$/;
const ENUM_RE = /^[a-z_]{1,40}$/;

const toPlain = (v) => (v && typeof v.toObject === 'function' ? v.toObject() : v);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !(v && (v._bsontype === 'ObjectId' || v._bsontype === 'ObjectID' || typeof v.toHexString === 'function'));
const idOf = (v) => (v && (v._bsontype === 'ObjectId' || v._bsontype === 'ObjectID' || typeof v.toHexString === 'function') ? String(v) : (typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v) ? v : null));
const dayOf = (v) => { const d = v instanceof Date ? v : (typeof v === 'string' ? new Date(v) : null); return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null; };
const filled = (v) => (typeof v === 'string' ? v.trim().length > 0 : Array.isArray(v) ? v.length > 0 : !!v);

/** Snapshot safe to store for an event or an opportunity record (or the {_id, deleted} answer of a deletion). Returns null when there is nothing usable. */
function sanitizeBeyondState(state) {
  const s = toPlain(state);
  if (!isPlainObject(s)) return null;
  const out = {};
  const id = idOf(s._id) || idOf(s.id); if (id) out.id = id;
  if (typeof s.title === 'string') out.title = redactText(s.title.replace(/\s+/g, ' ').trim()).slice(0, 160);
  for (const k of COMMON) {
    const v = s[k]; if (v === undefined || v === null) continue;
    if (/Date$|At$/.test(k)) { const d = dayOf(v); if (d) out[k] = d; } else if (k === 'slug') { if (typeof v === 'string' && SLUG_RE.test(v)) out.slug = v; } else if (typeof v === 'string' && ENUM_RE.test(v)) out[k] = v;
  }
  if (typeof s.reference === 'string' && /^EVT-\d{8}-[A-Z0-9]{4}$/.test(s.reference)) out.reference = s.reference; // public event submissions
  for (const k of ENUMS) if (typeof s[k] === 'string' && ENUM_RE.test(s[k])) out[k] = s[k];
  for (const k of BOOLS) if (typeof s[k] === 'boolean') out[k] = s[k];
  for (const [flag, field] of Object.entries(PRESENCE)) if (field in s) out[flag] = filled(s[field]);
  return Object.keys(out).length ? out : null;
}

/** The free-text metadata next to a snapshot (reason, notes) may carry a contact detail typed by an administrator: only the detail is replaced. */
function sanitizeBeyondMetadata(meta) {
  if (!meta || typeof meta !== 'object') return meta;
  for (const k of ['reason', 'notes']) if (typeof meta[k] === 'string') meta[k] = redactText(meta[k]).slice(0, 500);
  return meta;
}

module.exports = { sanitizeBeyondState, sanitizeBeyondMetadata, isBeyondEntry, redactText, BEYOND_TARGETS };
