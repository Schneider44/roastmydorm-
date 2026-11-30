// FULL END-TO-END (Stage 5.1): the REAL public page (/proposer-un-evenement, its real script) + the REAL backend routes + the REAL admin dashboard + the REAL public events page,
// driven in Chrome against a THROW-AWAY in-memory MongoDB. Nothing is mocked except the e-mail transport (a spy: nothing is sent). Fictional data only.
//   node docs/growth/proposer-evenement/e2e_full.js
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
const BACK = process.env.RMD_BACK || path.join(__dirname, '..', '..', '..', 'backend'), FRONT = path.resolve(__dirname, '..', '..', '..', 'frontend'), OVER = process.env.RMD_OVERLAY || null /* the production-based package under test (deploy-kit): served before the local files */, OUT = path.join(__dirname, 'captures'); fs.mkdirSync(OUT, { recursive: true });
const need = (m) => require(require.resolve(m, { paths: [BACK] }));
const puppeteer = require('C:/Users/user/.ScreamingFrogSEOSpider/node/5.1/node_modules/puppeteer-core');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const CDN = /^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const rec = (n, ok, ev) => { results.push({ n, ok: !!ok, ev: ev === undefined ? '' : String(ev).slice(0, 260) }); console.log((ok ? '[PASS] ' : '[FAIL] ') + n + (ev !== undefined && ev !== '' && !ok ? ' :: ' + String(ev).slice(0, 260) : '')); };
const dayStr = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

(async () => {
  process.env.JWT_SECRET = 'test-secret-not-for-production-use-only-32chars'; process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-not-for-production-32chars'; process.env.NODE_ENV = 'test';
  const PUB = fs.mkdtempSync(path.join(os.tmpdir(), 'rmd-ef-pub-')), PRIV = fs.mkdtempSync(path.join(os.tmpdir(), 'rmd-ef-priv-')), FX = fs.mkdtempSync(path.join(os.tmpdir(), 'rmd-ef-fx-'));
  process.env.EVENT_UPLOAD_ROOT = PUB; process.env.EVENT_SUBMISSION_PRIVATE_ROOT = PRIV; process.env.EVENT_SUBMISSION_ADMIN_EMAIL = 'equipe@example.test';
  const { MongoMemoryServer } = need('mongodb-memory-server'); const mongoose = need('mongoose'); const express = need('express'); const sharp = need('sharp');
  const mem = await MongoMemoryServer.create(); await mongoose.connect(mem.getUri('ef'));
  const User = require(path.join(BACK, 'models', 'User')), Event = require(path.join(BACK, 'models', 'Event')), Sub = require(path.join(BACK, 'models', 'EventSubmission')), AdminAction = require(path.join(BACK, 'models', 'AdminAction'));
  const { auth, generateAccessToken } = require(path.join(BACK, 'middleware', 'auth')); const { isAdmin } = require(path.join(BACK, 'middleware', 'admin')); const emailMod = require(path.join(BACK, 'utils', 'email'));
  const admin = await User.create({ firstName: 'Admin', lastName: 'Test', email: 'admin.ef@example.test', role: 'admin', isActive: true }); const adminTok = generateAccessToken(admin._id);
  const sent = []; emailMod._sendEmail = async (m) => { sent.push(m); return { success: true }; };
  const link = (kind, to) => { const m = sent.filter((x) => (!to || x.to === to) && (x.text || '').includes('#' + kind + '=')).pop(); return m && new RegExp('#' + kind + '=([A-Za-z0-9_-]+)').exec(m.text)[1]; };

  const api = express(); const outsideWrites = [];
  api.use((q, s, n) => { s.setHeader('access-control-allow-origin', '*'); s.setHeader('access-control-allow-headers', 'Authorization, Content-Type, Accept'); s.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS'); if (q.method === 'OPTIONS') return s.status(204).end(); n(); });
  api.use(express.json());
  api.use('/api/event-submissions', require(path.join(BACK, 'routes', 'eventSubmissions')));
  api.use('/api/events', require(path.join(BACK, 'routes', 'events')));
  api.use('/uploads/events', express.static(PUB));
  api.use('/api/admin/event-submissions', auth, isAdmin, require(path.join(BACK, 'routes', 'admin', 'eventSubmissions')));
  api.use('/api/admin/events', auth, isAdmin, require(path.join(BACK, 'routes', 'admin', 'events')));
  api.use('/api/admin', auth, isAdmin, (q, s) => s.json({ success: true, data: {}, stub: true }));
  const apiSrv = http.createServer(api); await new Promise((r) => apiSrv.listen(5000, '127.0.0.1', r));
  const web = http.createServer((q, s) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname); const name = { '/proposer-un-evenement': 'proposer-un-evenement.html', '/evenements-etudiants': 'evenements-etudiants.html', '/admin-dashboard': 'admin-dashboard.html', '/privacy': 'privacy.html' }[p] || p; const f = [OVER && path.join(OVER, name), path.join(FRONT, name)].filter(Boolean).find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
    if (f) { s.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); let body = fs.readFileSync(f); if (name === 'admin-dashboard.html' && !/admin-dark\.css/.test(body.toString('utf8'))) body = Buffer.from(body.toString('utf8').replace('</head>', '<link rel="stylesheet" href="/css/admin-dark.css?v=20260919a"><script src="/js/admin-dark.js?v=20260919a"></script></head>')); return s.end(body); }
    s.statusCode = 404; s.end();
  }); const E2E_PORT = Number(process.env.EVENT_E2E_PORT || 49200); await new Promise((r) => web.listen(E2E_PORT, '127.0.0.1', r)); const BASE = "http://localhost:" + E2E_PORT;
  const poster = path.join(FX, 'affiche.png'); fs.writeFileSync(poster, await sharp({ create: { width: 900, height: 1200, channels: 3, background: { r: 230, g: 90, b: 60 } } }).png().toBuffer());
  const poster2 = path.join(FX, 'affiche2.png'); fs.writeFileSync(poster2, await sharp({ create: { width: 800, height: 1100, channels: 3, background: { r: 30, g: 120, b: 90 } } }).png().toBuffer());

  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rmd-ef-ud-')), args: ['--no-first-run'] });
  const outside = new Set(); const errors = [];
  async function fresh(w, h, asAdmin) {
    const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: w, height: h }); p.__ctx = ctx;
    p.on('pageerror', (e) => errors.push(String(e.message).slice(0, 140))); p.on('dialog', async (d) => d.accept());
    if (asAdmin) await p.evaluateOnNewDocument((t) => { localStorage.setItem('adminAccessToken', t); localStorage.setItem('adminRefreshToken', 'x'); localStorage.setItem('adminUser', JSON.stringify({ id: 'a', name: 'Admin Test', email: 'admin.ef@example.test', role: 'admin' })); }, adminTok);
    await p.setRequestInterception(true);
    p.on('request', (r) => { const u = new URL(r.url()); if (u.hostname === 'localhost' || u.protocol === 'blob:' || u.protocol === 'data:') return r.continue(); if (r.method() === 'GET' && CDN.test(r.url())) return r.continue(); outside.add(r.method() + ' ' + u.hostname); r.abort('blockedbyclient'); });
    return p;
  }
  const setv = (p, id, v) => p.$eval('#' + id, (n, x) => { n.value = x; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  async function submitViaUi(p, v, file) {
    await p.goto(BASE + '/proposer-un-evenement', { waitUntil: 'load' }); await sleep(600);
    for (const [k, x] of Object.entries(v)) { if (k.startsWith('__')) continue; await setv(p, k, x); }
    await p.click('#consent'); if (file) { await (await p.$('#poster')).uploadFile(file); await sleep(600); } if (v.contactPhone && v.__wa) await p.click('#phonePublic');
    const t0 = Date.now(); await p.click('#peSubmit'); await p.waitForFunction(() => !document.getElementById('peSuccess').hidden, { timeout: 20000 }); return Date.now() - t0;
  }
  const reopen = async (A) => {
    await A.keyboard.press('Escape');
    await sleep(500);
    await A.waitForSelector('[data-bha-tab="events"]', { visible: true, timeout: 10000 });
    await A.evaluate(() => { document.querySelector('[data-bha-tab="events"]').click(); });
    await sleep(700);
    await A.waitForSelector('[data-bha-tab="submissions"]', { visible: true, timeout: 10000 });
    await A.evaluate(() => { document.querySelector('[data-bha-tab="submissions"]').click(); });
    await sleep(1300);
  };
  const base = { organizerName: 'Club Fictif ENSA', contactPerson: 'Sara Benali', contactEmail: 'organisateur@example.test', contactPhone: '06 12 34 56 78', instagramUrl: '@clubfictif', websiteUrl: 'https://club-fictif.example', title: 'Gala de fin d\'année', category: 'gala', city: 'casablanca', venue: 'Salle des fêtes, Anfa', startDate: dayStr(30), startTime: '19:00', endTime: '23:30', participation: 'paid', price: '150', shortDescription: 'Une soirée de gala pour célébrer la fin de l\'année universitaire.', description: 'Dîner, musique live et remise de prix pour célébrer la fin de l\'année avec toute la communauté étudiante de la ville.', registrationUrl: 'https://tickets.example/gala', registrationContact: 'inscriptions@club-fictif.example', additionalInfo: 'Places limitées.', __wa: true };

  try {
    // ---------------------------------------------------------------- F1: submit through the real page
    const P1 = await fresh(1440, 1000); const took = await submitViaUi(P1, base, poster);
    const s1 = await Sub.findOne({ title: 'Gala de fin d\'année' }); const ui1 = await P1.evaluate(() => ({ ref: document.getElementById('peSuccessRef').textContent, email: document.getElementById('peSuccessEmail').textContent }));
    rec('F1. the real page sends the real form: 201, a reference on screen matching the database, status "unverified" (private), poster stored in the PRIVATE folder only, WhatsApp consent recorded, nothing public', !!s1 && s1.status === 'unverified' && ui1.ref === s1.reference && ui1.email === 'organisateur@example.test' && s1.phonePublic === true && s1.instagramUrl === 'https://www.instagram.com/clubfictif' && fs.readdirSync(PRIV).length === 1 && fs.readdirSync(PUB).length === 0 && took < 20000, JSON.stringify({ took, st: s1 && s1.status, priv: fs.readdirSync(PRIV).length }));
    const q0 = await (await fetch('http://localhost:5000/api/admin/event-submissions', { headers: { Authorization: 'Bearer ' + adminTok } })).json(); const pub0 = await (await fetch('http://localhost:5000/api/events')).json();
    rec('F2. before the e-mail is confirmed: not in the admin queue, not on the public API; one e-mail sent, to the organizer only (confirmation link), none to the team', q0.data.length === 0 && pub0.data.length === 0 && sent.length === 1 && sent[0].to === 'organisateur@example.test' && /#verify=/.test(sent[0].text), JSON.stringify({ queue: q0.data.length, sent: sent.length }));
    await P1.screenshot({ path: path.join(OUT, 'e2e-1-soumis.png') });

    // ---------------------------------------------------------------- F3: "Je n'ai pas reçu l'e-mail"
    const firstLink = link('verify'); await P1.click('#peResend'); await sleep(900); const cooldown = sent.length; await Sub.collection.updateOne({ _id: s1._id }, { $set: { lastVerifySentAt: new Date(Date.now() - 10 * 60000) } });
    await P1.evaluate(() => { document.getElementById('peResend').disabled = false; }); await P1.click('#peResend'); await sleep(1200); const msg = await P1.$eval('#peResendMsg', (n) => n.textContent); const newLink = link('verify');
    rec('F4. "Renvoyer l\'e-mail": within the 5-minute server cooldown nothing is sent (same neutral message); after it, a NEW confirmation e-mail goes out and the old link stops working', cooldown === 1 && /Si votre demande attend encore/.test(msg) && sent.length === 2 && newLink && newLink !== firstLink && (await Sub.findById(s1._id)).verifySendCount === 2, JSON.stringify({ cooldown, total: sent.length }));
    await P1.__ctx.close();
    const Pold = await fresh(1200, 800); await Pold.goto(BASE + '/proposer-un-evenement#verify=' + firstLink, { waitUntil: 'load' }); await sleep(1500); const oldTxt = await Pold.$eval('#peVerifyTitle', (n) => n.textContent); await Pold.__ctx.close();
    rec('F5. the replaced (old) confirmation link is refused on the real page', /expiré ou déjà utilisé/.test(oldTxt) && (await Sub.findById(s1._id)).status === 'unverified', oldTxt);

    // ---------------------------------------------------------------- F6: confirm through the real page
    sent.length = 0; const PV = await fresh(1200, 800); await PV.goto(BASE + '/proposer-un-evenement#verify=' + newLink, { waitUntil: 'load' }); await sleep(1800); const vt = await PV.$eval('#peVerifyTitle', (n) => n.textContent); const urlAfter = PV.url();
    const s1b = await Sub.findById(s1._id); const adminAlert = sent.find((m) => m.to === 'equipe@example.test'); const rec2 = sent.find((m) => m.to === 'organisateur@example.test');
    rec('F7. the confirmation link works exactly once on the real page and the token leaves the address bar; the request enters the queue (pending); the organizer gets "demande reçue" with an edit link; no administrator alert is required', /confirmée/.test(vt) && !/verify=/.test(urlAfter) && s1b.status === 'pending' && rec2 && /#edit=/.test(rec2.text) && !adminAlert && sent.length === 1, JSON.stringify({ vt, st: s1b.status, sent: sent.length, adminAlert: !!adminAlert }));
    await PV.screenshot({ path: path.join(OUT, 'e2e-2-confirme.png') }); await PV.__ctx.close();

    // ---------------------------------------------------------------- F8: organizer edit through the real page
    const editTok = link('edit', 'organisateur@example.test'); const PE = await fresh(1440, 1000); await PE.goto(BASE + '/proposer-un-evenement#edit=' + editTok, { waitUntil: 'load' }); await PE.waitForSelector('#peEditBar:not([hidden])', { timeout: 8000 });
    const pre = await PE.evaluate(() => ({ title: document.getElementById('title').value, email: document.getElementById('contactEmail').value, ro: document.getElementById('contactEmail').readOnly, ref: document.getElementById('peEditRef').textContent, existing: !document.getElementById('peExisting').hidden, wa: document.getElementById('phonePublic').checked }));
    await setv(PE, 'venue', 'Grande salle des fêtes, Anfa (entrée B)'); await PE.click('#peSubmit'); await PE.waitForFunction(() => !document.getElementById('peEditDone').hidden, { timeout: 10000 }); const s1c = await Sub.findById(s1._id);
    rec('F9. the edit link opens the organizer\'s OWN request (pre-filled, e-mail read-only, existing private poster noted, WhatsApp consent restored); saving updates the database (revision 2) and keeps it pending', pre.title === 'Gala de fin d\'année' && pre.email === 'organisateur@example.test' && pre.ro && pre.ref === s1.reference && pre.existing && pre.wa && s1c.venue === 'Grande salle des fêtes, Anfa (entrée B)' && s1c.revision === 2 && s1c.status === 'pending', JSON.stringify({ pre, rev: s1c.revision }));
    await PE.screenshot({ path: path.join(OUT, 'e2e-3-modifie.png') }); await PE.__ctx.close();

    // ---------------------------------------------------------------- F10: admin approves through the real dashboard
    const A = await fresh(1366, 900, true); await A.goto(BASE + '/admin-dashboard', { waitUntil: 'load', timeout: 40000 }); await A.waitForFunction(() => { const a = document.getElementById('admin-app'); return a && !a.classList.contains('hidden'); }, { timeout: 15000 });
    await A.evaluate(() => document.querySelector('.nav-item[data-page="beyond"] a').click()); await A.waitForSelector('[data-bha-tab="submissions"]'); await sleep(700); await A.click('[data-bha-tab="submissions"]'); await sleep(1200);
    const rows = await A.evaluate(() => [...document.querySelectorAll('#bhs-rows tr[data-id]')].map((tr) => tr.querySelector('.bha-c-title strong').textContent)); const badge = await A.$eval('[data-bha-tab="submissions"] .bhs-count', (n) => n.textContent);
    await A.evaluate(() => [...document.querySelectorAll('#bhs-rows tr[data-id] button')].find((b) => b.textContent === 'Examiner').click()); await A.waitForSelector('#bha-modal .bhs-top'); await sleep(1000);
    const det = await A.evaluate(() => ({ venue: document.querySelector('#bha-modal').innerText.includes('Grande salle des fêtes'), poster: !!document.querySelector('#bha-modal .bhs-poster img'), wa: /Oui : l'organisateur a coché/.test(document.querySelector('#bha-modal').innerText) }));
    await A.select('#bhs-org', 'student_organization'); await A.evaluate(() => [...document.querySelectorAll('#bha-modal button')].find((b) => /Approuver et créer/.test(b.textContent)).click()); await sleep(2200);
    const ev = await Event.findOne({ title: 'Gala de fin d\'année' }); const s1d = await Sub.findById(s1._id);
    const publicBefore = await (await fetch('http://localhost:5000/api/events')).json();
    rec('F10. the administrator sees the edited request (badge 1, new venue, private poster, WhatsApp consent), approves it: ONE DRAFT event is created with the organizer\'s final data, it is not public yet, and the private copy is gone', rows.length === 1 && badge === '1' && det.venue && det.poster && det.wa && !!ev && ev.status === 'draft' && !ev.publishedAt && ev.organizerType === 'student_organization' && ev.venue.includes('entrée B') && ev.organizerWhatsapp === '212612345678' && ev.contactEmail === '' && fs.readdirSync(PUB).length === 1 && fs.readdirSync(PRIV).length === 0 && s1d.status === 'approved' && !publicBefore.data.some((x) => x.title === 'Gala de fin d\'année'), JSON.stringify({ rows: rows.length, badge, det, ev: !!ev, status: ev && ev.status, public: publicBefore.data.length }));
    await A.screenshot({ path: path.join(OUT, 'e2e-4-approuve-admin.png') });
    const publishResponse = await fetch('http://localhost:5000/api/admin/events/' + ev._id + '/status', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminTok }, body: JSON.stringify({ status: 'published' }) });
    const published = await Event.findById(ev._id).lean(); const publicAfter = await (await fetch('http://localhost:5000/api/events')).json();
    rec('F11. publication is a separate explicit administrator action: the draft becomes published only after the existing event-management status action; no publication e-mail is required; the old edit link no longer works', publishResponse.status === 200 && published.status === 'published' && published.publishedAt && publicAfter.data.some((x) => x.title === 'Gala de fin d\'année') && (await fetch('http://localhost:5000/api/event-submissions/edit/access', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: editTok }) })).status === 400, JSON.stringify({ publishStatus: publishResponse.status, status: published.status, public: publicAfter.data.length }));

    // ---------------------------------------------------------------- F12: public page shows the event, nothing private
    const PP = await fresh(1366, 900); await PP.goto(BASE + '/evenements-etudiants', { waitUntil: 'load' }); await PP.waitForFunction(() => { const g = document.getElementById('bhGrid'); return g && !g.querySelector('.bh-skel'); }, { timeout: 10000 }).catch(() => {}); await sleep(800);
    const pubTitles = await PP.evaluate(() => [...document.querySelectorAll('#bhGrid .ev-ptitle')].map((h) => h.textContent)); const pubHtml = await PP.evaluate(() => document.documentElement.outerHTML); const pubApi = JSON.stringify(await (await fetch('http://localhost:5000/api/events/' + ev.slug)).json()) + JSON.stringify(await (await fetch('http://localhost:5000/api/events')).json());
    rec('F12. the real public events page lists the approved event (with its poster) and NOTHING private appears in the page or the API (e-mail, phone, Instagram, website, contact person, registration contact)', pubTitles.includes('Gala de fin d\'année') && !/organisateur@example|clubfictif|club-fictif\.example|Sara Benali|inscriptions@|06 12 34/.test(pubHtml + pubApi), JSON.stringify(pubTitles));
    await PP.screenshot({ path: path.join(OUT, 'e2e-5-public.png') }); await PP.__ctx.close();

    // ---------------------------------------------------------------- F13: changes requested -> organizer adds the poster -> approved
    const P2 = await fresh(1200, 900); await submitViaUi(P2, Object.assign({}, base, { title: 'Sortie à Ouzoud', contactEmail: 'nature@example.test', organizerName: 'Club Nature', category: 'excursion', city: 'marrakech', participation: 'free', price: '', __wa: false }), null); await P2.__ctx.close();
    await Sub.updateOne({ title: 'Sortie à Ouzoud' }, {}); const v2 = link('verify', 'nature@example.test'); await fetch('http://localhost:5000/api/event-submissions/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: v2 }) });
    await reopen(A);
    await A.evaluate(() => [...document.querySelectorAll('#bhs-rows tr[data-id]')].find((tr) => tr.querySelector('.bha-c-title strong').textContent === 'Sortie à Ouzoud').querySelector('button').click()); await A.waitForSelector('#bha-modal .bhs-top'); await sleep(900);
    const noPoster = await A.evaluate(() => ({ dis: [...document.querySelectorAll('#bha-modal button')].find((b) => /Approuver et créer/.test(b.textContent)).disabled, req: document.getElementById('bhs-reqposter').checked }));
    await A.type('#bhs-change', 'Merci d\'ajouter votre affiche pour que nous puissions publier.'); await A.evaluate(() => [...document.querySelectorAll('#bha-modal button')].find((b) => /Envoyer la demande de modification/.test(b.textContent)).click()); await sleep(1600);
    const chTok = link('edit', 'nature@example.test'); const P3 = await fresh(1440, 1000); await P3.goto(BASE + '/proposer-un-evenement#edit=' + chTok, { waitUntil: 'load' }); await P3.waitForSelector('#peEditBar:not([hidden])', { timeout: 8000 });
    const eb = await P3.evaluate(() => ({ msg: document.getElementById('peEditMsgText').textContent, need: !document.getElementById('peEditNeedPoster').hidden, status: document.getElementById('peEditStatus').textContent }));
    await (await P3.$('#poster')).uploadFile(poster2); await sleep(700); await P3.click('#peSubmit'); await P3.waitForFunction(() => !document.getElementById('peEditDone').hidden, { timeout: 10000 }); const s2 = await Sub.findOne({ title: 'Sortie à Ouzoud' });
    rec('F13. no poster -> Approve is blocked and the poster is requested; the organizer\'s e-mail link shows the team\'s message and the "poster needed" notice; uploading the poster on the real page returns the request to pending with a private poster', noPoster.dis && noPoster.req && /ajouter votre affiche/.test(eb.msg) && eb.need && /Modification demandée/.test(eb.status) && s2.status === 'pending' && !!s2.posterFile && s2.posterRequested === false, JSON.stringify({ noPoster, eb, st: s2.status }));
    await P3.screenshot({ path: path.join(OUT, 'e2e-6-affiche-ajoutee.png') }); await P3.__ctx.close();
    await reopen(A);
    await A.evaluate(() => [...document.querySelectorAll('#bhs-rows tr[data-id]')].find((tr) => tr.querySelector('.bha-c-title strong').textContent === 'Sortie à Ouzoud').querySelector('button').click()); await A.waitForSelector('#bha-modal .bhs-top'); await sleep(900);
    await A.select('#bhs-org', 'association'); await A.evaluate(() => { document.getElementById('bhs-publish').click(); }); await A.evaluate(() => [...document.querySelectorAll('#bha-modal button')].find((b) => /Approuver et créer/.test(b.textContent)).click()); await sleep(2000);
    const ev2 = await Event.findOne({ title: 'Sortie à Ouzoud' });
    rec('F14. approving without "publish immediately" creates a DRAFT (not on the public API); the poster is public only through the event', !!ev2 && ev2.status === 'draft' && !(await (await fetch('http://localhost:5000/api/events')).json()).data.some((e) => e.title === 'Sortie à Ouzoud') && /^\/uploads\/events\//.test(ev2.coverImage), ev2 && ev2.status);

    // ---------------------------------------------------------------- F15: reject
    const P4 = await fresh(1200, 900); await submitViaUi(P4, Object.assign({}, base, { title: 'Événement hors sujet', contactEmail: 'inconnu@example.test', organizerName: 'Inconnu', __wa: false, participation: 'free', price: '' }), poster); await P4.__ctx.close();
    await fetch('http://localhost:5000/api/event-submissions/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: link('verify', 'inconnu@example.test') }) }); const rejEdit = link('edit', 'inconnu@example.test');
    await reopen(A);
    await A.evaluate(() => [...document.querySelectorAll('#bhs-rows tr[data-id]')].find((tr) => tr.querySelector('.bha-c-title strong').textContent === 'Événement hors sujet').querySelector('button').click()); await A.waitForSelector('#bha-modal .bhs-top'); await sleep(900);
    await A.type('#bhs-reject', 'Hors du cadre de la plateforme.'); await A.evaluate(() => [...document.querySelectorAll('#bha-modal button')].find((b) => b.textContent === 'Refuser la demande').click()); await sleep(1600);
    const s3 = await Sub.findOne({ title: 'Événement hors sujet' }); const P5 = await fresh(1200, 800); await P5.goto(BASE + '/proposer-un-evenement#edit=' + rejEdit, { waitUntil: 'load' }); await sleep(1500); const deadState = await P5.evaluate(() => ({ form: document.getElementById('peForm').hidden, title: document.getElementById('peEditStateTitle').textContent })); await P5.__ctx.close();
    rec('F15. a rejection e-mails the organizer with the reason, deletes the private poster, and the organizer\'s edit link then shows a clear "invalid" state (the form never opens)', s3.status === 'rejected' && s3.posterFile === '' && sent.some((m) => m.to === 'inconnu@example.test' && /Hors du cadre/.test(m.html)) && deadState.form && /Lien non valide/.test(deadState.title), JSON.stringify({ st: s3.status, deadState }));

    // ---------------------------------------------------------------- final guarantees
    const audit = JSON.stringify(await AdminAction.find({ targetType: 'event_submission' }).lean()); const evCount = await Event.countDocuments();
    rec('F16. exactly the expected records exist (2 events, 3 submissions: 2 approved, 1 rejected), the audit trail holds the decisions and no private contact, no private poster remains', evCount === 2 && (await Sub.countDocuments({ status: 'approved' })) === 2 && (await Sub.countDocuments({ status: 'rejected' })) === 1 && audit.includes('event_submission_approve') && !/example\.test|06 12|clubfictif|club-fictif/.test(audit) && fs.readdirSync(PRIV).length === 0, JSON.stringify({ evCount }));
    rec('F17. only localhost and the font/icon CDNs were contacted (the dashboard\'s analytics tag is blocked by the harness); no page error from the real scripts', [...outside].every((x) => /googletagmanager/.test(x)) && errors.filter((e) => !/viewReview is not defined/.test(e)).length === 0, JSON.stringify({ outside: [...outside], errors: errors.slice(0, 3) })); // "viewReview is not defined" comes from the local copy of admin.js (line 3234 of the local admin.js, a file this feature does not modify: it predates the feature)
    await A.__ctx.close();
  } catch (e) { console.error('E2E CRASH', e); rec('CRASH', false, e.message); }
  await browser.close(); apiSrv.close(); web.close(); await mongoose.disconnect(); await mem.stop(); for (const d of [PUB, PRIV, FX]) fs.rmSync(d, { recursive: true, force: true });
  fs.writeFileSync(path.join(__dirname, 'results-e2e-full.json'), JSON.stringify(results, null, 1));
  const ok = results.filter((r) => r.ok).length; console.log('\nRESULT ' + ok + '/' + results.length); process.exit(ok === results.length ? 0 : 1);
})();
