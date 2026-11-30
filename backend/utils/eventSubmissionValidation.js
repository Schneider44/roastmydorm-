/**
 * Validation of a PUBLIC event submission (and of an organizer's later edit). The browser applies the same rules for comfort; this is the one that counts.
 * Pure functions: no database, no side effect. Returns { errors: {field: message}, clean: {...} } with French messages (shown next to the field by the page).
 * Every text is stripped of control characters and HTML tags (it is stored as plain text and always displayed as text).
 */
const B = require('./beyondHousing');
const { PARTICIPATION } = require('../models/EventSubmission');

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const TAGS = /<\/?[a-zA-Z!][^>]*>/g;
const line = (s) => String(s).replace(TAGS, ' ').replace(CONTROL, '').replace(/\s+/g, ' ').trim();
const block = (s) => String(s).replace(TAGS, ' ').replace(/\r\n?/g, '\n').replace(CONTROL, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim();

const EDITABLE = ['organizerName', 'contactPerson', 'contactEmail', 'contactPhone', 'phonePublic', 'instagramUrl', 'websiteUrl', 'registrationContact', 'title', 'category', 'city', 'venue',
  'startDate', 'startTime', 'endDate', 'endTime', 'participation', 'price', 'shortDescription', 'description', 'registrationUrl', 'additionalInfo'];

function normalizeInstagram(s) {
  const m = /^@?([A-Za-z0-9._]{1,30})$/.exec(s); if (m) return 'https://www.instagram.com/' + m[1];
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s);
    if (/^(www\.)?instagram\.com$/i.test(u.hostname) && /^\/[A-Za-z0-9._]{1,30}\/?$/.test(u.pathname) && !u.username && !u.password) return 'https://www.instagram.com' + u.pathname.replace(/\/$/, '');
  } catch (e) { /* not a link */ }
  return null;
}
const truthy = (v) => v === true || v === 'true' || v === 'on' || v === '1';

/**
 * @param {object} body  multipart fields (strings) or JSON
 * @param {object} opts  { partial } for an edit: only the keys present are validated (but the ones the model requires can never be emptied)
 */
function validateSubmission(body, { partial = false, now = new Date() } = {}) {
  const errors = {}; const clean = {}; const b = body && typeof body === 'object' ? body : {};
  const err = (k, m) => { if (!errors[k]) errors[k] = m; };
  const has = (k) => !partial || Object.prototype.hasOwnProperty.call(b, k);
  const text = (k, { required, max, min = 0, label, multi = false, msgRequired }) => {
    if (!has(k)) return undefined;
    const raw = b[k]; if (raw !== undefined && raw !== null && typeof raw !== 'string') { err(k, label + ' doit être un texte.'); return undefined; }
    const v = raw ? (multi ? block(raw) : line(raw)) : '';
    if (!v) { if (required) err(k, msgRequired || (label + ' est obligatoire.')); else clean[k] = ''; return undefined; }
    if (v.length > max) { err(k, max + ' caractères au maximum.'); return undefined; }
    if (v.length < min) { err(k, label + ' : ' + min + ' caractères minimum.'); return undefined; }
    clean[k] = v; return v;
  };

  text('organizerName', { required: true, max: 120, label: 'Le nom de l\'organisateur', msgRequired: 'Indiquez le nom de votre club, association ou organisation.' });
  text('contactPerson', { required: false, max: 120, label: 'La personne de contact' });
  if (has('contactEmail')) {
    const v = typeof b.contactEmail === 'string' ? line(b.contactEmail).toLowerCase() : '';
    if (!v) err('contactEmail', 'Indiquez une adresse e-mail pour recevoir le lien de confirmation.'); else if (!B.isEmail(v)) err('contactEmail', 'Cette adresse e-mail ne semble pas valide.'); else clean.contactEmail = v;
  }
  let phoneIntl = null;
  if (has('contactPhone')) {
    const v = typeof b.contactPhone === 'string' ? line(b.contactPhone) : '';
    if (!v) clean.contactPhone = ''; else { phoneIntl = B.normalizeWhatsapp(v); if (!phoneIntl) err('contactPhone', 'Numéro non reconnu : utilisez un numéro marocain (06 12 34 56 78) ou international avec son préfixe (+33 …).'); else clean.contactPhone = v; }
  }
  if (has('phonePublic')) {
    const wants = truthy(b.phonePublic);
    if (wants && !(clean.contactPhone && phoneIntl)) err('phonePublic', 'Renseignez d\'abord un numéro valide pour autoriser son affichage.'); else clean.phonePublic = wants && !!clean.contactPhone;
  }
  if (has('instagramUrl')) {
    const v = typeof b.instagramUrl === 'string' ? line(b.instagramUrl) : '';
    if (!v) clean.instagramUrl = ''; else { const ig = normalizeInstagram(v); if (!ig) err('instagramUrl', 'Indiquez un profil Instagram valide (@votreclub ou lien instagram.com).'); else clean.instagramUrl = ig; }
  }
  if (has('websiteUrl')) {
    const v = typeof b.websiteUrl === 'string' ? line(b.websiteUrl) : '';
    if (!v) clean.websiteUrl = ''; else if (v.length > 300 || !B.isHttpsUrl(v)) err('websiteUrl', 'Indiquez une adresse https valide (https://…).'); else clean.websiteUrl = v;
  }
  text('registrationContact', { required: false, max: 160, label: 'Le contact pour les inscriptions' });

  text('title', { required: true, max: 120, min: 3, label: 'Le titre', msgRequired: 'Indiquez le titre de l\'événement.' });
  if (has('category')) { if (!B.EVENT_CATEGORIES.includes(b.category)) err('category', 'Choisissez une catégorie.'); else clean.category = b.category; }
  if (has('city')) { if (!B.CITIES.includes(b.city)) err('city', 'Choisissez une ville.'); else clean.city = b.city; }
  text('venue', { required: false, max: 160, label: 'Le lieu' });

  const today = B.casablancaToday(now);
  if (has('startDate')) {
    const d = B.parseDay(typeof b.startDate === 'string' ? b.startDate : null);
    if (!d) err('startDate', 'Indiquez la date de début.'); else if (d < today) err('startDate', 'La date de début ne peut pas être dans le passé.'); else if (d > new Date(today.getTime() + 2 * 365 * 86400000)) err('startDate', 'La date est trop éloignée.'); else clean.startDate = d;
  }
  if (has('endDate')) {
    const raw = typeof b.endDate === 'string' ? b.endDate.trim() : '';
    if (!raw) clean.endDate = null; else { const d = B.parseDay(raw); if (!d) err('endDate', 'Date de fin invalide.'); else clean.endDate = d; }
  }
  for (const [k, label] of [['startTime', 'L\'heure de début'], ['endTime', 'L\'heure de fin']]) {
    if (!has(k)) continue; const v = typeof b[k] === 'string' ? b[k].trim() : '';
    if (!v) clean[k] = ''; else if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) err(k, label + ' est invalide (HH:MM).'); else clean[k] = v;
  }
  if (clean.startDate && clean.endDate && clean.endDate < clean.startDate) err('endDate', 'La date de fin ne peut pas précéder la date de début.');
  if (clean.startTime && clean.endTime && clean.startDate && clean.endDate && B.toDayString(clean.startDate) === B.toDayString(clean.endDate) && clean.endTime < clean.startTime) err('endTime', 'L\'heure de fin ne peut pas précéder l\'heure de début.');

  if (has('participation')) { if (!PARTICIPATION.includes(b.participation)) err('participation', 'Choisissez le type de participation.'); else clean.participation = b.participation; }
  if (has('price') || has('participation')) {
    const part = clean.participation || (partial ? undefined : b.participation);
    const raw = b.price === undefined || b.price === null ? '' : String(b.price).trim().replace(',', '.');
    if (!raw || (part && part !== 'paid')) clean.price = null;
    else { const n = Number(raw); if (!/^\d{1,7}(\.\d{1,2})?$/.test(raw) || !Number.isFinite(n)) err('price', 'Le prix doit être un nombre positif (MAD).'); else clean.price = n; }
  }
  text('shortDescription', { required: true, max: 250, label: 'La description courte', msgRequired: 'Ajoutez une description courte.' });
  text('description', { required: true, max: 3000, min: 30, multi: true, label: 'La description', msgRequired: 'Ajoutez une description complète.' });
  if (has('registrationUrl')) {
    const v = typeof b.registrationUrl === 'string' ? line(b.registrationUrl) : '';
    if (!v) clean.registrationUrl = ''; else if (!B.isHttpsUrl(v)) err('registrationUrl', 'Le lien d\'inscription doit être une adresse https valide.'); else clean.registrationUrl = v;
  }
  text('additionalInfo', { required: false, max: 500, multi: true, label: 'Les informations complémentaires' });
  return { errors, clean };
}

/** The part of the answer that never contains private data: what a duplicate check or a log may use. */
const normalizeForHash = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

module.exports = { validateSubmission, normalizeInstagram, normalizeForHash, EDITABLE, line, block, truthy };
