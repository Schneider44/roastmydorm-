const B = require('./beyondHousing');

function validate(body, { partial = false } = {}) {
  const b = body && typeof body === 'object' ? { ...body } : {};
  const errors = {};
  const required = ['organizationName', 'contactEmail', 'title', 'description', 'category', 'opportunityType'];
  if (!partial) for (const k of required) if (typeof b[k] !== 'string' || !b[k].trim()) errors[k] = 'Ce champ est obligatoire.';
  const { errors: offerErrors, clean } = B.validateOpportunity(b, { partial }); Object.assign(errors, offerErrors);
  for (const k of ['organizationName', 'contactName', 'contactPhone']) if (k in b && typeof b[k] !== 'string') errors[k] = 'Ce champ doit être un texte.';
  if ('contactEmail' in b && !B.isEmail(String(b.contactEmail).trim())) errors.contactEmail = 'Adresse e-mail invalide.';
  if ('contactPhone' in b && b.contactPhone && String(b.contactPhone).length > 30) errors.contactPhone = 'Numéro trop long.';
  if ('contactEmail' in b) clean.contactEmail = String(b.contactEmail).trim().toLowerCase();
  if ('organizationName' in b) clean.organizationName = String(b.organizationName).trim().slice(0, 120);
  if ('contactName' in b) clean.contactName = String(b.contactName || '').trim().slice(0, 120);
  if ('contactPhone' in b) clean.contactPhone = String(b.contactPhone || '').trim().slice(0, 30);
  return { errors, clean };
}

module.exports = { validate };
