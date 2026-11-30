/**
 * Posters of PENDING submissions: PRIVATE storage.
 *
 * - The folder is NOT under backend/uploads (which server.js serves publicly): it is backend/private-uploads/event-submissions (or EVENT_SUBMISSION_PRIVATE_ROOT).
 *   No static route points to it. The only way to read a file is the authenticated administrator route (routes/admin/eventSubmissions.js).
 * - Same guarantees as utils/eventPosterStorage.js for the content: real-bytes sniffing, decode + re-encode to WebP (no metadata, no polyglot payload),
 *   size and pixel limits, random file names, never overwrite ('wx').
 * - On approval, publishPoster() copies the (already re-encoded) file to the PUBLIC events folder under a NEW random name. The private name is never made public.
 * utils/eventPosterStorage.js is deliberately left untouched (it is deployed): only its exported constants and sniff() are reused.
 */
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const Posters = require('./eventPosterStorage');

const NAME_RE = Posters.NAME_RE;
const MAX_INPUT_PIXELS = 40 * 1000 * 1000;
const OUT_MAX_WIDTH = 1600; const OUT_MAX_HEIGHT = 2400;
const privateRoot = () => process.env.EVENT_SUBMISSION_PRIVATE_ROOT || path.join(__dirname, '..', 'private-uploads', 'event-submissions');
const fail = (message, statusCode = 400) => { const e = new Error(message); e.statusCode = statusCode; return e; };

async function encode(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw fail('Le fichier est vide.');
  if (buffer.length > Posters.MAX_BYTES) throw fail('L\'image dépasse 5 Mo.', 413);
  if (!Posters.sniff(buffer)) throw fail('Format non accepté : choisissez une image JPG, PNG ou WebP.');
  try {
    const img = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
    const meta = await img.metadata();
    if (!meta.width || !meta.height) throw fail('Image illisible.');
    const o = meta.orientation && meta.orientation >= 5 ? [meta.height, meta.width] : [meta.width, meta.height];
    if (Math.min(o[0], o[1]) < Posters.MIN_SIDE) throw fail('Image trop petite : au moins ' + Posters.MIN_SIDE + ' px de chaque côté.');
    if (Math.max(o[0], o[1]) > Posters.MAX_SIDE) throw fail('Image trop grande : ' + Posters.MAX_SIDE + ' px au maximum de chaque côté.');
    return await img.rotate().resize({ width: OUT_MAX_WIDTH, height: OUT_MAX_HEIGHT, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
  } catch (e) { if (e && e.statusCode) throw e; throw fail('Image illisible, corrompue ou trop grande.'); }
}
async function write(dir, out, mode) {
  const name = crypto.randomBytes(12).toString('hex') + '.webp'; const file = path.join(dir, name);
  try { await fs.mkdir(dir, { recursive: true, mode: 0o700 }); await fs.writeFile(file, out, { flag: 'wx', mode }); }
  catch (e) { if (!e || e.code !== 'EEXIST') await fs.unlink(file).catch(() => {}); throw fail('Enregistrement impossible sur le serveur. Réessayez plus tard.', 500); }
  return name;
}

/** Validates + re-encodes + stores a pending poster privately. Returns the private file name. */
async function savePrivatePoster(buffer) { return write(privateRoot(), await encode(buffer), 0o600); }
/** Absolute path of a private poster (name strictly validated), or null. */
function privatePath(name) { return typeof name === 'string' && NAME_RE.test(name) ? path.join(privateRoot(), name) : null; }
async function readPrivatePoster(name) { const p = privatePath(name); if (!p) return null; try { return await fs.readFile(p); } catch (e) { if (e && e.code === 'ENOENT') return null; throw e; } }
async function removePrivatePoster(name) { const p = privatePath(name); if (!p) return false; try { await fs.unlink(p); return true; } catch (e) { if (e && e.code === 'ENOENT') return false; throw e; } }
/** Copies a private poster to the PUBLIC events folder under a new random name; returns the public URL (/uploads/events/<name>.webp). */
async function publishPoster(privateName) {
  const buf = await readPrivatePoster(privateName); if (!buf) throw fail('Affiche introuvable.', 409);
  const name = await write(Posters.uploadRoot(), buf, 0o644); return Posters.publicUrl(name);
}

module.exports = { savePrivatePoster, readPrivatePoster, removePrivatePoster, publishPoster, privateRoot, privatePath };
