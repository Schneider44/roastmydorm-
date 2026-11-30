/**
 * Sitemap generation - the CORE builder (buildSitemapXml) is pure and
 * synchronous: given already-fetched data, it produces a validated XML
 * string. All I/O (reading properties.json, querying the Dorm collection,
 * writing the file) lives in the separate orchestration functions below
 * it, so the builder itself can be unit-tested with fixtures - never a
 * real database - per the audit's testing requirement.
 *
 * Architecture note (documented per the task): Hostinger's deploy here is
 * a manual file upload with no build/CI step, so "generate during
 * deployment" (the most-preferred option) isn't available. Instead this
 * module is designed to be called from two places that DO have
 * MONGODB_URI available at runtime:
 *   1. An admin-triggered endpoint (routes/admin/sitemap.js) for an
 *      on-demand "regenerate now" action.
 *   2. A best-effort, non-blocking hook fired after any Dorm mutation
 *      that changes what belongs in the sitemap (publish/unpublish/
 *      availability-toggle/archive/delete - see routes/admin/dorms.js).
 * A third layer (a host-level scheduled task hitting the admin endpoint,
 * or occasionally running scripts/build-sitemap.js) is recommended as a
 * safety net and documented in the session report, but not wired up here
 * since no deployment/hosting-config change is authorized in this pass.
 */
const fs = require('fs');
const path = require('path');
const { escapeXml } = require('./htmlEscape');
const {
  STATIC_PAGES,
  ORPHAN_PROPERTY_PAGES,
  DUPLICATE_OF_ANOTHER_LISTING,
  EXCLUDE_HTML,
} = require('../config/sitemapPages');

const BASE_URL = 'https://www.roastmydorm.com';

function encodePathSegments(relPath) {
  return relPath.split('/').map(encodeURIComponent).join('/');
}

function urlEntry(locPath, { lastmod, changefreq, priority } = {}) {
  const lines = [
    '  <url>',
    `    <loc>${escapeXml(BASE_URL + '/' + locPath)}</loc>`,
  ];
  // Static pages have no reliable last-modified source (they're
  // hand-authored HTML with no stored mtime this app tracks) - omitting
  // <lastmod> entirely is correct per the audit; writing today's date on
  // every page (the previous behavior) is a fabricated signal that tells
  // Google nothing real and was flagged as a defect, not a feature to
  // preserve.
  if (lastmod) lines.push(`    <lastmod>${escapeXml(lastmod)}</lastmod>`);
  if (changefreq) lines.push(`    <changefreq>${escapeXml(changefreq)}</changefreq>`);
  if (priority) lines.push(`    <priority>${escapeXml(priority)}</priority>`);
  lines.push('  </url>');
  return lines.join('\n');
}

/**
 * Pure builder - no filesystem or database access. `properties` is the
 * legacy static dataset (frontend/data/properties.json's parsed content),
 * `dormListings` is an array of plain objects `{ slug, updatedAt }` for
 * PUBLISHED Dorm documents only (the caller is responsible for that
 * filter - see generateSitemap() below, which queries
 * `{status:'published'}` explicitly).
 */
function buildSitemapXml({ properties = [], dormListings = [] } = {}) {
  const seen = new Set();
  const entries = [];

  function add(locPath, opts) {
    // Real bug found and fixed: `if (!locPath) return` treated the
    // homepage's loc:'' (a deliberate, valid empty path - see
    // config/sitemapPages.js's STATIC_PAGES[0]) as falsy and silently
    // dropped it from every sitemap ever generated. Only reject an
    // actually-missing path (null/undefined), never a legitimate empty
    // string.
    if (locPath === null || locPath === undefined) return;
    const absolute = BASE_URL + '/' + locPath;
    if (seen.has(absolute)) return; // dedupe
    seen.add(absolute);
    entries.push(urlEntry(locPath, opts));
  }

  for (const p of STATIC_PAGES) {
    add(p.loc, { changefreq: p.changefreq, priority: p.priority });
  }

  for (const prop of properties) {
    if (!prop || !prop._page) continue;
    if (prop.available === false) continue; // unavailable listings are not submitted for indexing
    if (DUPLICATE_OF_ANOTHER_LISTING.includes(prop._page)) continue;
    add(encodePathSegments(prop._page), { changefreq: 'weekly', priority: '0.5' });
  }

  for (const page of ORPHAN_PROPERTY_PAGES) {
    add(encodePathSegments(page), { changefreq: 'weekly', priority: '0.4' });
  }

  for (const dorm of dormListings) {
    // Require a real, non-empty canonical slug - a published Dorm with no
    // slug (shouldn't happen given the pre-save hook, but never trust
    // that from a sitemap generator) must never produce a bare
    // "/logement/" entry.
    if (!dorm || typeof dorm.slug !== 'string' || !dorm.slug.trim()) continue;
    const lastmod = dorm.updatedAt ? new Date(dorm.updatedAt).toISOString().slice(0, 10) : undefined;
    add('logement/' + encodeURIComponent(dorm.slug.trim()), { changefreq: 'weekly', priority: '0.6', lastmod });
  }

  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n\n'
    + entries.join('\n\n')
    + '\n\n</urlset>\n';
}

/**
 * Lightweight, dependency-free well-formedness check - not a full XML
 * validator, but sufficient to catch the failure modes that matter here
 * (an unescaped `&`/`<` breaking the document, a mismatched tag from a
 * bug in urlEntry()). No XML parser is currently a dependency of this
 * project; adding one for a single validation step wasn't worth the new
 * dependency surface.
 */
function validateSitemapXml(xml) {
  const errors = [];
  if (!xml.startsWith('<?xml')) errors.push('Missing XML declaration');
  if (!xml.includes('<urlset')) errors.push('Missing <urlset> root element');

  // Every literal `&` must start a real entity (&amp; &lt; &gt; &quot; &apos; or &#...;).
  const badAmpersand = xml.match(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/);
  if (badAmpersand) errors.push('Unescaped "&" found (not a valid XML entity)');

  // Simple tag-balance stack, ignoring the XML declaration and self-closing tags.
  const tagPattern = /<\/?([a-zA-Z][\w:-]*)[^>]*?(\/?)>/g;
  const stack = [];
  let match;
  while ((match = tagPattern.exec(xml)) !== null) {
    const [full, name, selfClosing] = match;
    if (full.startsWith('<?')) continue;
    if (selfClosing === '/') continue;
    if (full.startsWith('</')) {
      const top = stack.pop();
      if (top !== name) {
        errors.push(`Mismatched closing tag </${name}> (expected </${top || 'nothing'}>)`);
        break;
      }
    } else {
      stack.push(name);
    }
  }
  if (stack.length) errors.push(`Unclosed tag(s): ${stack.join(', ')}`);

  return { valid: errors.length === 0, errors };
}

/**
 * Atomic write: write to a temp sibling file, then rename over the real
 * target. A crash/interruption mid-write can never leave a truncated or
 * half-written sitemap.xml on disk - the rename is a single filesystem
 * operation.
 *
 * Temp filename uniqueness: pid + timestamp + an in-process call counter +
 * a random suffix. pid alone separates concurrent OS processes; timestamp
 * alone can collide for two calls inside the same millisecond (plausible
 * under Node's single-threaded event loop if two synchronous portions of
 * two generateSitemap() calls happen to write back-to-back); the counter
 * makes same-millisecond collisions inside one process impossible; the
 * random suffix is defense in depth. Each call only ever renames the ONE
 * temp file it just wrote - it never touches, deletes, or renames a temp
 * file created by another call or another process.
 */
let tmpFileCounter = 0;
function writeFileAtomic(targetPath, content) {
  tmpFileCounter += 1;
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${tmpFileCounter}-${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

/**
 * Best-effort startup hygiene: removes any leftover `<target>.tmp-*` file
 * next to targetPath. These can only exist if a previous process was
 * killed between writeFileSync and renameSync above - they are already
 * harmless (Apache/LiteSpeed only ever serves the exact filename
 * `sitemap.xml`, never a `.tmp-*` sibling, and nothing in this codebase
 * ever reads them back), this just avoids letting them accumulate forever
 * across repeated crashes/restarts. Never touches the real target file.
 */
function cleanupStaleTempFiles(targetPath) {
  const dir = path.dirname(targetPath);
  const prefix = `${path.basename(targetPath)}.tmp-`;
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch (err) {
    return [];
  }
  const removed = [];
  for (const name of entries) {
    if (!name.startsWith(prefix)) continue;
    try {
      fs.unlinkSync(path.join(dir, name));
      removed.push(name);
    } catch (err) {
      // Best-effort - another process may have already cleaned it up, or
      // permissions may block it; either way this must never throw and
      // block startup.
    }
  }
  return removed;
}

/**
 * Orchestration: does the real I/O (Mongo query + properties.json read +
 * atomic file write) and calls the pure builder above. `mongooseConn` is
 * accepted as a parameter rather than requiring a specific model/connect
 * call here, so tests can pass an in-memory connection and production
 * code can pass the app's real one - this function never opens or closes
 * a database connection itself.
 *
 * On any failure (DB query error, empty/invalid result), the existing
 * sitemap.xml on disk is left completely untouched - never partially
 * overwritten with an incomplete result. The caller decides how to
 * surface the failure (the admin route returns it as an error response;
 * a build/deploy script should treat it as a failed step).
 */
async function generateSitemap({ DormModel, propertiesJsonPath, targetPath }) {
  let dormListings = [];
  try {
    dormListings = await DormModel.find(
      { status: 'published', slug: { $exists: true, $ne: null, $ne: '' } },
      { slug: 1, updatedAt: 1 }
    ).lean();
  } catch (err) {
    return { success: false, error: `Dorm query failed: ${err.message}`, written: false };
  }

  let properties = [];
  try {
    if (propertiesJsonPath && fs.existsSync(propertiesJsonPath)) {
      properties = JSON.parse(fs.readFileSync(propertiesJsonPath, 'utf8'));
    }
  } catch (err) {
    return { success: false, error: `properties.json read/parse failed: ${err.message}`, written: false };
  }

  const xml = buildSitemapXml({ properties, dormListings });
  const { valid, errors } = validateSitemapXml(xml);
  if (!valid) {
    return { success: false, error: `Generated XML failed validation: ${errors.join('; ')}`, written: false };
  }

  try {
    writeFileAtomic(targetPath, xml);
  } catch (err) {
    return { success: false, error: `Write failed: ${err.message}`, written: false };
  }

  const urlCount = (xml.match(/<url>/g) || []).length;
  return {
    success: true,
    written: true,
    urlCount,
    dormListingsIncluded: dormListings.length,
    staticPagesIncluded: STATIC_PAGES.length,
    legacyPropertiesIncluded: properties.filter((p) => p._page && p.available !== false).length,
  };
}

module.exports = {
  buildSitemapXml,
  validateSitemapXml,
  writeFileAtomic,
  cleanupStaleTempFiles,
  generateSitemap,
  EXCLUDE_HTML,
};

