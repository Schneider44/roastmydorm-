/**
 * Single source of truth for the sitemap's STATIC (non-Dorm-database)
 * pages, shared by scripts/build-sitemap.js (the manual/local generator)
 * and utils/sitemapGenerator.js (the admin-triggered/automatic
 * regenerator used from the running server). Previously this list only
 * existed inside scripts/build-sitemap.js - duplicating it into a second
 * generator (as backend/utils/seo.js's separate, now-confirmed-dead
 * generator already did, with a different and inconsistent page list)
 * is exactly the kind of divergence the SEO audit flagged. Only one
 * copy now exists.
 *
 * None of these carry a `lastmod` here - see sitemapGenerator.js's
 * comment on why real per-static-page modification dates aren't
 * available, and why a fabricated one is worse than omitting the tag.
 */

const STATIC_PAGES = [
  { loc: '', priority: '1.0', changefreq: 'weekly' }, // homepage
  { loc: 'casablanca-dorms.html', priority: '0.9', changefreq: 'weekly' },
  { loc: 'rabat-dorms.html', priority: '0.9', changefreq: 'weekly' },
  { loc: 'marrakech-dorms.html', priority: '0.9', changefreq: 'weekly' },
  { loc: 'settat-logement.html', priority: '0.9', changefreq: 'weekly' },
  { loc: 'guide-logement-casablanca.html', priority: '0.7', changefreq: 'monthly' },
  { loc: 'guide-logement-rabat.html', priority: '0.7', changefreq: 'monthly' },
  { loc: 'guide-logement-marrakech.html', priority: '0.7', changefreq: 'monthly' },
  { loc: 'housing-near-cadi-ayyad-university.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'housing-near-emsi.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'housing-near-encg-casablanca.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'housing-near-ensias.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'housing-near-ispits.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'housing-near-mohammed-v-university.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'housing-near-uir.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'housing-near-um6p.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'housing-near-upm.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'how-it-works.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'for-landlords.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'blog.html', priority: '0.5', changefreq: 'weekly' },
  { loc: 'contact.html', priority: '0.4', changefreq: 'yearly' },
  { loc: 'safety.html', priority: '0.4', changefreq: 'yearly' },
  { loc: 'privacy.html', priority: '0.3', changefreq: 'yearly' },
  { loc: 'terms.html', priority: '0.3', changefreq: 'yearly' },
  { loc: 'observatoire-logement-etudiant.html', priority: '0.6', changefreq: 'monthly' },
  { loc: 'chat-support.html', priority: '0.3', changefreq: 'yearly' },
];

// Real legacy property pages that exist as genuine content but aren't
// linked from any city browse page, so they have no canonical record in
// properties.json. See the session report for the follow-up to wire them
// into the canonical dataset properly.
const ORPHAN_PROPERTY_PAGES = [
  'Agdal.html', 'Al Irfane Studio.html', 'AL Manzah.html', 'al ouhda 5.html',
  'Bouitate app.html', 'budget-room-ain-sebaa.html', 'capital-city-studio-rabat.html',
  'cozy-room-medina-marrakech.html', 'Daoudiat.html', 'Derb Ghlef-roomate.html',
  'executive-studio-hay-riad.html', 'Hassan.html', 'Hay al Mouadda.html', 'Hay mabrouka app.html',
  'hay nahda app.html', 'Hay Qods-Bernoussi.html', 'In Boutana sale.html',
  'Izdihar apartement.html', 'Izdihar app.html', 'Jenan Awrad app.html',
  'Kabibat-Apt.html', 'kebibat app.html', 'loccean.html', 'luxury-studio-anfa.html',
  'luxury-studio-gueliz.html', 'luxury-studio-rabat.html', 'luxury-villa-souissi.html',
  'massira rabat.html', 'modern-apartment-hassan.html', 'modern-apartment-maarif.html',
  'modern-studio-cadi-ayyad.html', 'Place Joulane.html', 'Route Asfi.html', 'Route fes app.html',
  'saada app.html', 'sale el jadida app.html', 'sale el jadida.html',
  'semlaliya.html', 'shared-apartment-2-bedrooms-marrakech.html', 'shared-apartment-maarif.html',
  'shared-studio-bourgone.html', 'shared-studio-rabat.html',
  // NOTE: "Sidi Maarouf.html" deliberately excluded - the file on disk is a
  // 45-byte stub (just a stray <script> tag), not real content.
  'single-room-hay-riad.html', 'student-residence-agdal.html', 'yaacoub mansour.html',
  // NOTE: 'ap Agdal.html', 'hay riad.html', 'izdihar.html', 'Sale el Jadida 2.html'
  // deliberately excluded - confirmed true duplicate content of another
  // real listing; their canonical points to the primary page instead.
];

// Confirmed true duplicate of another canonical-dataset listing.
const DUPLICATE_OF_ANOTHER_LISTING = ['Room Hassan2.html'];

// Explicitly excluded: private/account pages, admin, transactional
// confirmations, dead/orphaned templates, and roommate-app pages that
// require a logged-in session to mean anything.
const EXCLUDE_HTML = [
  'admin.html', 'admin-dashboard.html', 'admin-inquiries.html',
  'login.html', 'settings.html', 'user-profile.html',
  'subscription-success.html', 'subscription-cancel.html',
  'review-form.html', 'profile-card-design.html',
  'property.html', 'property-detail.html', 'city-dorms.html', 'blog-article.html',
  'find-roommate.html', 'find-roommate-chat.html', 'find-roommate-matches.html', 'find-roommate-profile.html',
  'Sidi Maarouf.html', // 45-byte stub file, not real content
  '404.html', // marked noindex
];

module.exports = { STATIC_PAGES, ORPHAN_PROPERTY_PAGES, DUPLICATE_OF_ANOTHER_LISTING, EXCLUDE_HTML };

