/**
 * Beyond Housing - shared constants, validation, visibility rules and public views for Events and Opportunities.
 * No database access here (pure functions), so every rule is unit-testable.
 *
 * Conventions kept from the rest of the codebase: camelCase fields, lowercase city codes (casablanca, rabat, marrakech, settat, other),
 * Africa/Casablanca as the calendar of reference, French labels live in the frontend.
 */
const mongoose = require('mongoose');

const STATUSES = ['draft', 'pending_review', 'published', 'rejected', 'expired'];
const CITIES = ['casablanca', 'rabat', 'marrakech', 'settat', 'other'];
// The five kinds of student-life events RoastMyDorm actually publishes (galas, parties, trips, activities, volunteering). Values are stored in English snake_case like the rest of the codebase; French labels live in the frontend.
const EVENT_CATEGORIES = ['gala', 'party', 'excursion', 'activity', 'volunteering'];
const ORGANIZER_TYPES = ['association', 'university', 'agency', 'student_organization', 'other'];
const OPPORTUNITY_CATEGORIES = ['internship', 'student_job', 'scholarship', 'training', 'volunteering', 'exchange', 'professional'];
const OPPORTUNITY_TYPES = ['internship', 'part_time', 'full_time', 'fixed_term', 'freelance', 'scholarship', 'program', 'volunteer', 'other'];

const LIMITS = {
  title: 160, summary: 280, description: 6000, organizer: 120, venue: 160, priceNote: 160, registrationInfo: 600, url: 500, email: 160, duration: 80, whatsapp: 30,
  listItem: 300, listMax: 20, galleryMax: 8, searchQuery: 80, adminNote: 1000,
};

// ---------------------------------------------------------------- dates (calendar of Morocco)
/** Today's calendar date in Africa/Casablanca, as a Date at 00:00 UTC of that date. Days are stored as date-only values (00:00 UTC). */
function casablancaToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return new Date(parts + 'T00:00:00.000Z');
}
/** 'YYYY-MM-DD' (a real calendar date) -> Date at 00:00 UTC, otherwise null. */
function parseDay(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? d : null;
}
const toDayString = (d) => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null);
const parseTime = (v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);

// ---------------------------------------------------------------- text, urls, e-mails
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const cleanLine = (s) => String(s).replace(CONTROL, '').replace(/\s+/g, ' ').trim();
const cleanBlock = (s) => String(s).replace(/\r\n?/g, '\n').replace(CONTROL, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
function isHttpUrl(s) {
  if (typeof s !== 'string' || s.length > LIMITS.url || /\s/.test(s)) return false;
  try { const u = new URL(s); return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname && !u.username && !u.password; } catch (e) { return false; }
}
/** An image is an https URL, or a path of this site under /images/ or /uploads/. */
function isSafeImage(s) {
  if (typeof s !== 'string' || s.length > LIMITS.url || /\s/.test(s)) return false;
  if (s.startsWith('/')) return /^\/(images|uploads)\/[A-Za-z0-9_./%-]+$/.test(s) && !s.includes('..') && !s.includes('//');
  try { const u = new URL(s); return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password; } catch (e) { return false; }
}
/** A registration destination: https only (an organizer's form, Eventbrite, a website). http:, javascript:, data: and credentials in the URL are refused. */
function isHttpsUrl(s) {
  if (typeof s !== 'string' || s.length > LIMITS.url || /\s/.test(s)) return false;
  try { const u = new URL(s); return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password; } catch (e) { return false; }
}
/**
 * A WhatsApp number -> international digits without "+" (what wa.me expects), or null when it cannot be read with certainty (nothing is ever guessed).
 *   "06 12 34 56 78" | "0612345678" | "+212 6 12 34 56 78" | "00212612345678" | "212612345678"  ->  "212612345678"
 *   another country needs its explicit prefix: "+33 6 12 34 56 78" | "0033612345678" -> "33612345678".
 * A Moroccan number is 212 + 9 digits starting with 5, 6, 7 or 8. A bare national number without its leading 0 (612345678) is refused: it is ambiguous.
 */
function normalizeWhatsapp(input) {
  if (typeof input !== 'string') return null;
  const s = input.trim(); if (!s || s.length > LIMITS.whatsapp || !/^\+?[\d\s().-]+$/.test(s)) return null;
  const digits = s.replace(/\D/g, ''); let intl;
  if (s.startsWith('+')) intl = digits;
  else if (digits.startsWith('00')) intl = digits.slice(2);
  else if (digits.startsWith('0')) intl = '212' + digits.slice(1);
  else if (digits.startsWith('212')) intl = digits;
  else return null;
  if (!/^[1-9]\d{7,14}$/.test(intl)) return null;
  if (intl.startsWith('212') && !/^212[5-8]\d{8}$/.test(intl)) return null;
  return intl;
}
const isEmail = (s) => typeof s === 'string' && s.length <= LIMITS.email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Search that ignores case AND accents (French): MongoDB's regex /i does not fold accented letters, so 'universite' would never find 'Université'.
const ACCENT_CLASSES = { a: 'aAàÀâÂäÄáÁ', e: 'eEéÉèÈêÊëË', i: 'iIîÎïÏíÍ', o: 'oOôÔöÖóÓ', u: 'uUùÙûÛüÜúÚ', c: 'cCçÇ', n: 'nNñÑ', y: 'yYÿŸ' };
function searchRegex(q) {
  const plain = String(q).normalize('NFD').replace(/[̀-ͯ]/g, '');
  let out = '';
  for (const ch of plain) { const cls = ACCENT_CLASSES[ch.toLowerCase()]; out += cls ? '[' + cls + ']' : escapeRegex(ch); }
  return new RegExp(out, 'i');
}
const one = (v) => (Array.isArray(v) ? v[v.length - 1] : v); // a repeated query parameter keeps its last value
const qs = (v, max = 100) => (typeof one(v) === 'string' ? one(v).slice(0, max) : '');

function slugify(text) {
  return String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'item';
}
async function uniqueSlug(Model, title) {
  const base = slugify(title); let slug = base; let n = 1;
  // eslint-disable-next-line no-await-in-loop
  while (await Model.exists({ slug })) { n += 1; slug = base.slice(0, 74) + '-' + n; if (n > 50) { slug = base.slice(0, 66) + '-' + Date.now().toString(36); break; } }
  return slug;
}

// ---------------------------------------------------------------- field validation (shared helpers)
function makeCollector() {
  const errors = {}; const clean = {};
  return { errors, clean, err: (k, m) => { if (!errors[k]) errors[k] = m; } };
}
function textField(c, body, key, { required, always, max, block, label }) { // always: a field the model requires must never be emptied, even in a partial update
  if (!(key in body)) { if (required) c.err(key, label + ' est obligatoire.'); return; }
  const v = body[key];
  if (v === null || v === undefined || v === '') { if (required || always) c.err(key, label + ' est obligatoire.'); else c.clean[key] = ''; return; }
  if (typeof v !== 'string') return c.err(key, label + ' doit être un texte.');
  const t = block ? cleanBlock(v) : cleanLine(v);
  if (!t && (required || always)) return c.err(key, label + ' est obligatoire.');
  if (t.length > max) return c.err(key, label + ' ne doit pas dépasser ' + max + ' caractères.');
  c.clean[key] = t;
}
function enumField(c, body, key, values, { required, label }) {
  if (!(key in body)) { if (required) c.err(key, label + ' est obligatoire.'); return; }
  const v = body[key];
  if (v === null || v === undefined || v === '') { if (required) c.err(key, label + ' est obligatoire.'); return; }
  if (typeof v !== 'string' || !values.includes(v)) return c.err(key, label + ' : valeur non autorisée.');
  c.clean[key] = v;
}
function urlField(c, body, key, label) {
  if (!(key in body)) return; const v = body[key];
  if (v === null || v === undefined || v === '') { c.clean[key] = ''; return; }
  if (!isHttpUrl(v)) return c.err(key, label + ' doit être une adresse http(s) valide.');
  c.clean[key] = v;
}
function imageField(c, body, key, label) {
  if (!(key in body)) return; const v = body[key];
  if (v === null || v === undefined || v === '') { c.clean[key] = ''; return; }
  if (!isSafeImage(v)) return c.err(key, label + ' doit être une adresse https ou un chemin /images/… ou /uploads/….');
  c.clean[key] = v;
}
function httpsUrlField(c, body, key, label) {
  if (!(key in body)) return; const v = body[key];
  if (v === null || v === undefined || v === '') { c.clean[key] = ''; return; }
  if (!isHttpsUrl(v)) return c.err(key, label + ' doit être une adresse https valide (ex. https://forms.gle/…).');
  c.clean[key] = v;
}
function whatsappField(c, body, key, label) {
  if (!(key in body)) return; const v = body[key];
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) { c.clean[key] = ''; return; }
  const n = normalizeWhatsapp(v);
  if (!n) return c.err(key, label + ' n\'est pas un numéro valide. Exemples : 06 12 34 56 78, +212 6 12 34 56 78 ou +33 6 12 34 56 78.');
  c.clean[key] = n;
}
function emailField(c, body, key, label) {
  if (!(key in body)) return; const v = body[key];
  if (v === null || v === undefined || v === '') { c.clean[key] = ''; return; }
  if (!isEmail(v)) return c.err(key, label + ' doit être une adresse e-mail valide.');
  c.clean[key] = String(v).toLowerCase();
}
function dayField(c, body, key, { required, always, label }) {
  if (!(key in body)) { if (required) c.err(key, label + ' est obligatoire.'); return; }
  const v = body[key];
  if (v === null || v === undefined || v === '') { if (required || always) c.err(key, label + ' est obligatoire.'); else c.clean[key] = null; return; }
  const d = parseDay(v); if (!d) return c.err(key, label + ' doit être une date AAAA-MM-JJ valide.'); c.clean[key] = d;
}
function timeField(c, body, key, label) {
  if (!(key in body)) return; const v = body[key];
  if (v === null || v === undefined || v === '') { c.clean[key] = ''; return; }
  if (!parseTime(v)) return c.err(key, label + ' doit être une heure HH:MM.'); c.clean[key] = v;
}
function listField(c, body, key, label) {
  if (!(key in body)) return; const v = body[key];
  if (v === null || v === undefined) { c.clean[key] = []; return; }
  if (!Array.isArray(v)) return c.err(key, label + ' doit être une liste.');
  if (v.length > LIMITS.listMax) return c.err(key, label + ' : ' + LIMITS.listMax + ' éléments au maximum.');
  const out = [];
  for (const item of v) { if (typeof item !== 'string') return c.err(key, label + ' ne doit contenir que du texte.'); const t = cleanLine(item); if (t.length > LIMITS.listItem) return c.err(key, label + ' : ' + LIMITS.listItem + ' caractères par élément au maximum.'); if (t) out.push(t); }
  c.clean[key] = out;
}

// ---------------------------------------------------------------- Events
function validateEvent(body, { partial = false } = {}) {
  const c = makeCollector(); const b = body && typeof body === 'object' ? body : {}; const req = !partial;
  textField(c, b, 'title', { required: req, always: true, max: LIMITS.title, label: 'Le titre' });
  textField(c, b, 'summary', { required: false, max: LIMITS.summary, label: 'Le résumé' });
  textField(c, b, 'description', { required: req, always: true, max: LIMITS.description, block: true, label: 'La description' });
  imageField(c, b, 'coverImage', 'L\'image de couverture');
  if ('gallery' in b) {
    if (!Array.isArray(b.gallery)) c.err('gallery', 'La galerie doit être une liste.');
    else if (b.gallery.length > LIMITS.galleryMax) c.err('gallery', 'La galerie ne peut pas dépasser ' + LIMITS.galleryMax + ' images.');
    else if (!b.gallery.every(isSafeImage)) c.err('gallery', 'Chaque image de la galerie doit être une adresse https ou un chemin /images/… ou /uploads/….');
    else c.clean.gallery = b.gallery.slice();
  }
  textField(c, b, 'organizerName', { required: req, always: true, max: LIMITS.organizer, label: 'Le nom de l\'organisateur' });
  enumField(c, b, 'organizerType', ORGANIZER_TYPES, { required: req, label: 'Le type d\'organisateur' });
  enumField(c, b, 'category', EVENT_CATEGORIES, { required: req, label: 'La catégorie' });
  enumField(c, b, 'city', CITIES, { required: req, label: 'La ville' });
  textField(c, b, 'venue', { required: false, max: LIMITS.venue, label: 'Le lieu' });
  dayField(c, b, 'startDate', { required: req, always: true, label: 'La date de début' });
  dayField(c, b, 'endDate', { required: false, label: 'La date de fin' });
  timeField(c, b, 'startTime', 'L\'heure de début'); timeField(c, b, 'endTime', 'L\'heure de fin');
  if ('isFree' in b) { if (typeof b.isFree !== 'boolean') c.err('isFree', 'L\'indication de gratuité doit être vrai ou faux.'); else c.clean.isFree = b.isFree; }
  if ('priceAmount' in b) {
    if (b.priceAmount === null || b.priceAmount === '') c.clean.priceAmount = null;
    else if (typeof b.priceAmount !== 'number' || !Number.isFinite(b.priceAmount) || b.priceAmount < 0 || b.priceAmount > 1000000) c.err('priceAmount', 'Le prix doit être un nombre positif (MAD).');
    else c.clean.priceAmount = Math.round(b.priceAmount * 100) / 100;
  }
  textField(c, b, 'priceNote', { required: false, max: LIMITS.priceNote, label: 'La précision sur le prix' });
  textField(c, b, 'registrationInfo', { required: false, max: LIMITS.registrationInfo, block: true, label: 'Les informations d\'inscription' });
  httpsUrlField(c, b, 'registrationUrl', 'Le lien d\'inscription'); emailField(c, b, 'contactEmail', 'L\'e-mail de contact');
  whatsappField(c, b, 'organizerWhatsapp', 'Le numéro WhatsApp de l\'organisateur');
  enumField(c, b, 'registrationStatus', ['open', 'closed'], { required: false, label: 'Le statut des inscriptions' });
  dayField(c, b, 'registrationDeadline', { required: false, label: 'La date limite d\'inscription' });
  if (c.clean.isFree === true && c.clean.priceAmount) c.err('priceAmount', 'Un événement gratuit n\'a pas de prix.');
  const s = c.clean.startDate; const e = c.clean.endDate;
  if (s && e && e < s) c.err('endDate', 'La date de fin ne peut pas précéder la date de début.');
  if (c.clean.startTime && c.clean.endTime && c.clean.endTime < c.clean.startTime && s && e && toDayString(s) === toDayString(e)) c.err('endTime', 'L\'heure de fin ne peut pas précéder l\'heure de début le même jour.');
  return { errors: c.errors, clean: c.clean };
}

// ---------------------------------------------------------------- Opportunities
function validateOpportunity(body, { partial = false } = {}) {
  const c = makeCollector(); const b = body && typeof body === 'object' ? body : {}; const req = !partial;
  textField(c, b, 'title', { required: req, always: true, max: LIMITS.title, label: 'Le titre' });
  textField(c, b, 'summary', { required: false, max: LIMITS.summary, label: 'Le résumé' });
  textField(c, b, 'description', { required: req, always: true, max: LIMITS.description, block: true, label: 'La description' });
  textField(c, b, 'organizationName', { required: req, always: true, max: LIMITS.organizer, label: 'Le nom de l\'organisation' });
  imageField(c, b, 'organizationLogo', 'Le logo');
  enumField(c, b, 'category', OPPORTUNITY_CATEGORIES, { required: req, label: 'La catégorie' });
  enumField(c, b, 'opportunityType', OPPORTUNITY_TYPES, { required: req, label: 'Le type d\'opportunité' });
  if ('remote' in b) { if (typeof b.remote !== 'boolean') c.err('remote', 'Le télétravail doit être vrai ou faux.'); else c.clean.remote = b.remote; }
  enumField(c, b, 'city', CITIES, { required: false, label: 'La ville' });
  // NOT named `duration`: the audit middleware (middleware/admin.js logAdminAction) reads req.body.duration as a number of days for user suspensions and would fail to log the action.
  textField(c, b, 'durationText', { required: false, max: LIMITS.duration, label: 'La durée' });
  listField(c, b, 'requirements', 'Les prérequis'); listField(c, b, 'responsibilities', 'Les missions'); listField(c, b, 'qualifications', 'Les qualifications');
  urlField(c, b, 'applicationUrl', 'Le lien de candidature'); emailField(c, b, 'applicationEmail', 'L\'e-mail de candidature');
  dayField(c, b, 'applicationDeadline', { required: false, label: 'La date limite de candidature' });
  return { errors: c.errors, clean: c.clean };
}

// ---------------------------------------------------------------- publication readiness (applied when a status becomes "published")
function eventReadiness(doc) {
  const e = {};
  if (!doc.title) e.title = 'Le titre est obligatoire.';
  if (!doc.description || doc.description.length < 30) e.description = 'La description doit contenir au moins 30 caractères.';
  if (!doc.organizerName) e.organizerName = 'Le nom de l\'organisateur est obligatoire.';
  if (!doc.startDate) e.startDate = 'La date de début est obligatoire.';
  if (!doc.city) e.city = 'La ville est obligatoire.';
  if (!doc.category) e.category = 'La catégorie est obligatoire.';
  if (!doc.isFree && !(doc.priceAmount > 0) && !doc.priceNote) e.priceAmount = 'Indiquez « gratuit », un prix ou une précision sur le prix.';
  return e;
}
function opportunityReadiness(doc) {
  const e = {};
  if (!doc.title) e.title = 'Le titre est obligatoire.';
  if (!doc.description || doc.description.length < 30) e.description = 'La description doit contenir au moins 30 caractères.';
  if (!doc.organizationName) e.organizationName = 'Le nom de l\'organisation est obligatoire.';
  if (!doc.category) e.category = 'La catégorie est obligatoire.';
  if (!doc.opportunityType) e.opportunityType = 'Le type d\'opportunité est obligatoire.';
  if (!doc.remote && !doc.city) e.city = 'Indiquez une ville ou « à distance ».';
  if (!doc.applicationUrl && !doc.applicationEmail) e.applicationUrl = 'Fournissez un lien ou un e-mail de candidature réels.';
  return e;
}

// ---------------------------------------------------------------- visibility (a public entry is published AND not past)
const eventVisibleFilter = (today) => ({ status: 'published', $or: [{ endDate: { $gte: today } }, { endDate: null, startDate: { $gte: today } }] });
const opportunityVisibleFilter = (today) => ({ status: 'published', $or: [{ applicationDeadline: null }, { applicationDeadline: { $gte: today } }] });
const eventIsPast = (d, today) => { const last = d.endDate || d.startDate; return !!last && last < today; };
const opportunityIsPast = (d, today) => !!d.applicationDeadline && d.applicationDeadline < today;
/** The status an administrator should see: a published entry whose date has passed is "expired". */
const effectiveStatus = (kind, d, today) => (d.status === 'published' && (kind === 'event' ? eventIsPast(d, today) : opportunityIsPast(d, today)) ? 'expired' : d.status);

// ---------------------------------------------------------------- public views (whitelists: nothing internal ever leaves)
function eventPublicView(d, today, { detail = false } = {}) {
  const v = {
    id: String(d._id), slug: d.slug, title: d.title, summary: d.summary || '', coverImage: d.coverImage || '', organizerName: d.organizerName, organizerType: d.organizerType,
    category: d.category, city: d.city, venue: d.venue || '', startDate: toDayString(d.startDate), endDate: toDayString(d.endDate), startTime: d.startTime || '', endTime: d.endTime || '',
    isFree: !!d.isFree, priceAmount: d.priceAmount == null ? null : d.priceAmount, priceNote: d.priceNote || '', registrationInfo: d.registrationInfo || '', registrationUrl: d.registrationUrl || '', registrationDeadline: toDayString(d.registrationDeadline),
    organizerWhatsapp: normalizeWhatsapp(d.organizerWhatsapp || '') || '', registrationStatus: d.registrationStatus === 'closed' ? 'closed' : 'open', // the number is public on purpose: it is the organizer's contact, used to build a wa.me link
    registrationClosed: d.registrationStatus === 'closed' || (!!d.registrationDeadline && d.registrationDeadline < today), expired: eventIsPast(d, today),
    description: d.description || '', // the poster dialog shows the full text from the list data: no request per event
  };
  if (detail) { v.gallery = Array.isArray(d.gallery) ? d.gallery : []; v.contactEmail = d.contactEmail || ''; v.publishedAt = d.publishedAt || null; } else if (!v.summary) v.summary = String(d.description || '').slice(0, 200);
  return v;
}
function opportunityPublicView(d, today, { detail = false } = {}) {
  const v = {
    id: String(d._id), slug: d.slug, title: d.title, summary: d.summary || '', organizationName: d.organizationName, organizationLogo: d.organizationLogo || '', category: d.category, opportunityType: d.opportunityType,
    city: d.city || '', remote: !!d.remote, duration: d.durationText || '', publishedAt: d.publishedAt || d.createdAt || null, applicationDeadline: toDayString(d.applicationDeadline), applicationUrl: d.applicationUrl || '', expired: opportunityIsPast(d, today),
  };
  if (detail) { v.description = d.description; v.requirements = d.requirements || []; v.responsibilities = d.responsibilities || []; v.qualifications = d.qualifications || []; v.applicationEmail = d.applicationEmail || ''; } else if (!v.summary) v.summary = String(d.description || '').slice(0, 200);
  return v;
}

const isObjectId = (id) => mongoose.isValidObjectId(id) && String(id).length === 24;
function pageParams(query, { max = 24, def = 12 } = {}) {
  const page = Math.max(1, parseInt(one(query.page), 10) || 1); const limit = Math.min(max, Math.max(1, parseInt(one(query.limit), 10) || def));
  return { page, limit, skip: (page - 1) * limit };
}

module.exports = {
  STATUSES, CITIES, EVENT_CATEGORIES, ORGANIZER_TYPES, OPPORTUNITY_CATEGORIES, OPPORTUNITY_TYPES, LIMITS,
  casablancaToday, parseDay, toDayString, parseTime, isHttpUrl, isHttpsUrl, normalizeWhatsapp, isSafeImage, isEmail, escapeRegex, searchRegex, one, qs, slugify, uniqueSlug,
  validateEvent, validateOpportunity, eventReadiness, opportunityReadiness,
  eventVisibleFilter, opportunityVisibleFilter, eventIsPast, opportunityIsPast, effectiveStatus, eventPublicView, opportunityPublicView, isObjectId, pageParams,
};
