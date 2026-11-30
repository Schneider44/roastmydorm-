/**
 * Event posters (affiches): validation, re-encoding and storage of an image uploaded by an ADMINISTRATOR from the event form.
 *
 * What is guaranteed here, whatever the client sends:
 *  - only JPEG, PNG or WebP, decided by the REAL bytes of the file (magic numbers), never by the file name or the declared type;
 *  - the image is DECODED and RE-ENCODED to WebP (sharp): scripts hidden in a polyglot file, EXIF / GPS data and every other metadata are dropped, the orientation is applied;
 *  - size limits (5 MB uploaded, 40 megapixels decoded, 200..10000 px per side); the poster keeps its aspect ratio and is never cropped (longest side limited to 1600 x 2400);
 *  - the stored name is random (24 hex characters + .webp): the original file name is never used, nothing can overwrite an existing file or leave the folder;
 *  - the public address is /uploads/events/<name>.webp, a path the event API already accepts (utils/beyondHousing.js isSafeImage).
 * No database access here: the route decides whether a poster may be deleted (not while an event uses it).
 */
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40 * 1000 * 1000;
const MIN_SIDE = 200; const MAX_SIDE = 10000;
const OUT_MAX_WIDTH = 1600; const OUT_MAX_HEIGHT = 2400;
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];
const NAME_RE = /^[a-f0-9]{24}\.webp$/;

const uploadRoot = () => process.env.EVENT_UPLOAD_ROOT || path.join(__dirname, '..', 'uploads', 'events');
const publicUrl = (name) => '/uploads/events/' + name;
const fail = (message, statusCode = 400) => { const e = new Error(message); e.statusCode = statusCode; return e; };

/** 'jpeg' | 'png' | 'webp' from the first bytes, or null. */
function sniff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

/** Validates, re-encodes and stores one poster. Returns { name, url, width, height, bytes, format }. Throws an Error with statusCode 400/413 and a French message. */
async function savePoster(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw fail('Le fichier est vide.');
  if (buffer.length > MAX_BYTES) throw fail('L\'image dépasse 5 Mo.', 413);
  const format = sniff(buffer);
  if (!format) throw fail('Format non accepté : choisissez une image JPG, PNG ou WebP.');
  let out; let info;
  try {
    const img = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
    const meta = await img.metadata();
    if (!meta.width || !meta.height) throw fail('Image illisible.');
    const oriented = meta.orientation && meta.orientation >= 5 ? [meta.height, meta.width] : [meta.width, meta.height];
    if (Math.min(oriented[0], oriented[1]) < MIN_SIDE) throw fail('Image trop petite : au moins ' + MIN_SIDE + ' px de chaque côté.');
    if (Math.max(oriented[0], oriented[1]) > MAX_SIDE) throw fail('Image trop grande : ' + MAX_SIDE + ' px au maximum de chaque côté.');
    ({ data: out, info } = await img.rotate().resize({ width: OUT_MAX_WIDTH, height: OUT_MAX_HEIGHT, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer({ resolveWithObject: true }));
  } catch (e) {
    if (e && e.statusCode) throw e;
    throw fail('Image illisible, corrompue ou trop grande.');
  }
  const dir = uploadRoot(); const name = crypto.randomBytes(12).toString('hex') + '.webp'; const file = path.join(dir, name);
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(file, out, { flag: 'wx', mode: 0o644 }); // 'wx': never overwrites an existing file
  } catch (e) {
    if (!e || e.code !== 'EEXIST') await fs.unlink(file).catch(() => {}); // a partial file left by a full disk or a permission problem is removed; an existing file is never touched
    throw fail('Enregistrement impossible sur le serveur (espace disque ou droits). Réessayez plus tard.', 500);
  }
  return { name, url: publicUrl(name), width: info.width, height: info.height, bytes: out.length, format: 'webp' };
}

/** Deletes a poster created by savePoster. Only a name of the exact form <24 hex>.webp is accepted (no path, no traversal). Returns true if a file was removed. */
async function removePoster(name) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) throw fail('Nom de fichier invalide.');
  try { await fs.unlink(path.join(uploadRoot(), name)); return true; } catch (e) { if (e && e.code === 'ENOENT') return false; throw e; }
}

module.exports = { savePoster, removePoster, sniff, publicUrl, uploadRoot, NAME_RE, MAX_BYTES, ALLOWED_MIME, MAX_SIDE, MIN_SIDE };
