/**
 * Admin tab "Demandes d'événements" (inside the "Vie étudiante / Beyond Housing" page): review of the PUBLIC event submissions.
 * API: /api/admin/event-submissions (list, detail, private poster, note, request-changes, reject, approve, notification retry).
 * Loaded after admin-beyond.js, which hands the tab over (window.AdminEventSubmissions.open) and shares its authenticated request helper (AdminBeyond.call).
 * Privacy: the organizer's contact details are shown to the administrator only, in a section that says so; the poster is fetched with the administrator's token
 * (an authenticated stream, never a public URL) and shown from a temporary object URL that is revoked as soon as the dialog closes.
 * Everything dynamic is inserted with textContent (never innerHTML); there are no inline handlers.
 */
(function () {
  'use strict';
  var CAT = { gala: 'Gala étudiant', party: 'Soirée & fête', excursion: 'Excursion', activity: 'Activité', volunteering: 'Bénévolat & volontariat' };
  var CITY = { casablanca: 'Casablanca', rabat: 'Rabat', marrakech: 'Marrakech', settat: 'Settat', other: 'Autre ville' };
  var PART = { free: 'Gratuit', paid: 'Payant', registration_required: 'Inscription obligatoire', other: 'Autre (voir la description)' };
  var ORG = [['association', 'Association'], ['university', 'Université / établissement'], ['agency', 'Agence événementielle'], ['student_organization', 'Organisation étudiante'], ['other', 'Autre']];
  var STATUS = { pending: ['À examiner', 'pending'], changes_requested: ['Modification demandée', 'inactive'], approved: ['Approuvée', 'active'], rejected: ['Refusée', 'flagged'] };
  var KIND = { verify: 'Confirmation de l\'adresse', received: 'Demande reçue', changes_requested: 'Modification demandée', approved: 'Événement approuvé', rejected: 'Demande refusée', admin_alert: 'Alerte à l\'équipe' };
  var NSTATUS = { pending: ['En attente d\'envoi', 'pending'], sending: ['Envoi en cours', 'pending'], sent: ['Envoyé', 'active'], failed: ['Échec, nouvelle tentative prévue', 'flagged'], abandoned: ['Abandonné', 'flagged'] };
  var NERR = { provider_domain_unverified: 'Domaine d\'envoi non vérifié chez le fournisseur', provider_auth: 'Identifiants du service d\'envoi refusés', network: 'Réseau indisponible', send_failed: 'Envoi refusé', no_recipient: 'Aucune adresse destinataire configurée' };

  var state = { status: 'pending', q: '', page: 1, wired: false, urls: [], timer: null, detailId: null };
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) { if (k === 'text') n.textContent = props[k]; else if (k === 'class') n.className = props[k]; else if (props[k] !== undefined && props[k] !== null && props[k] !== false) n.setAttribute(k, props[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n;
  }
  function B() { return window.AdminBeyond || {}; }
  function call(path, method, body) { return B().call('/admin/event-submissions' + path, method || 'GET', body); }
  function toast(m, t) { if (window.showToast) window.showToast(m, t); }
  function day(v) { var s = v ? String(v).slice(0, 10) : ''; return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : ''; }
  function stamp(v) { if (!v) return '—'; var d = new Date(v); if (isNaN(d)) return '—'; try { return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Casablanca', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d); } catch (e) { return d.toISOString().slice(0, 16).replace('T', ' '); } }
  function when(i) { var a = day(i.startDate); var b = day(i.endDate); return a ? a + (b && b !== a ? ' → ' + b : '') + (i.startTime ? ' · ' + i.startTime : '') + (i.endTime ? ' – ' + i.endTime : '') : ''; }
  function badge(map, k) { var m = map[k] || [k, 'inactive']; return el('span', { class: 'status-badge ' + m[1], text: m[0] }); }
  function btn(text, cls, fn) { var b = el('button', { type: 'button', class: cls || 'btn btn-secondary btn-sm', text: text }); b.addEventListener('click', fn); return b; }
  function failedMail(i) { return (i.notifications || []).some(function (n) { return n.status === 'failed' || n.status === 'abandoned'; }); }

  // ---------------------------------------------------------------- the tab (list)
  function build() {
    if ($('bhs-root')) return;
    var root = el('div', { id: 'bhs-root', class: 'bhs-root' }, [
      el('div', { class: 'bha-head' }, [el('h2', { text: 'Demandes d\'événements' }), el('p', { text: 'Propositions envoyées par les organisateurs, dont l\'adresse e-mail est confirmée. Les coordonnées de l\'organisateur restent privées : elles ne sont jamais copiées dans l\'événement public (sauf le WhatsApp, avec son consentement).' })]),
      el('div', { class: 'stats-row', id: 'bhs-stats' }),
      el('div', { class: 'page-toolbar' }, [
        el('div', { class: 'toolbar-left' }, [
          el('div', { class: 'search-filter' }, [el('i', { class: 'fas fa-search', 'aria-hidden': 'true' }), el('input', { type: 'text', id: 'bhs-search', placeholder: 'Titre, organisateur, référence…', 'aria-label': 'Rechercher une demande' })]),
          el('select', { id: 'bhs-status', class: 'filter-select', 'aria-label': 'Statut de la demande' }, Object.keys(STATUS).map(function (k) { return el('option', { value: k, text: STATUS[k][0] }); })),
        ]),
        el('div', { class: 'toolbar-right' }, [el('button', { type: 'button', class: 'btn btn-secondary', id: 'bhs-refresh' }, [el('i', { class: 'fas fa-rotate', 'aria-hidden': 'true' }), ' Actualiser'])]),
      ]),
      el('div', { class: 'data-table-container' }, [el('table', { class: 'data-table', id: 'bhs-table' }, [
        el('thead', null, [el('tr', null, ['Événement', 'Organisateur', 'Catégorie', 'Date', 'Statut', 'Actions'].map(function (h) { return el('th', { text: h }); }))]),
        el('tbody', { id: 'bhs-rows' }, [el('tr', null, [el('td', { colspan: '6', class: 'loading-row', text: 'Chargement…' })])]),
      ])]),
      el('div', { class: 'pagination' }, [
        el('button', { type: 'button', class: 'pagination-btn', id: 'bhs-prev', disabled: 'disabled', 'aria-label': 'Page précédente' }, [el('i', { class: 'fas fa-chevron-left', 'aria-hidden': 'true' })]),
        el('span', { class: 'pagination-info' }, ['Page ', el('span', { id: 'bhs-page', text: '1 / 1' })]),
        el('button', { type: 'button', class: 'pagination-btn', id: 'bhs-next', 'aria-label': 'Page suivante' }, [el('i', { class: 'fas fa-chevron-right', 'aria-hidden': 'true' })]),
      ]),
    ]);
    var page = $('beyond-page'); page.insertBefore(root, $('bha-modal'));
    $('bhs-search').addEventListener('input', function () { clearTimeout(state.timer); state.timer = setTimeout(function () { state.q = $('bhs-search').value.trim(); state.page = 1; load(); }, 300); });
    $('bhs-status').addEventListener('change', function () { state.status = $('bhs-status').value; state.page = 1; load(); });
    $('bhs-refresh').addEventListener('click', function () { load(); });
    $('bhs-prev').addEventListener('click', function () { if (state.page > 1) { state.page -= 1; load(); } });
    $('bhs-next').addEventListener('click', function () { state.page += 1; load(); });
    // the object URL of a private poster is revoked as soon as the dialog is closed, by any means (button, Escape, click outside)
    new MutationObserver(function () { if (!$('bha-modal').classList.contains('open')) revoke(); }).observe($('bha-modal'), { attributes: true, attributeFilter: ['class'] });
  }
  function revoke() { state.urls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } }); state.urls = []; state.detailId = null; }

  async function load() {
    var tbody = $('bhs-rows'); if (!tbody) return;
    tbody.textContent = ''; tbody.appendChild(el('tr', null, [el('td', { colspan: '6', class: 'loading-row', text: 'Chargement…' })]));
    try {
      var p = new URLSearchParams({ status: state.status, page: state.page, limit: 20 }); if (state.q) p.set('q', state.q);
      var r = await call('?' + p.toString()); stats(r); rows(r.data); pager(r.pagination); badgeCount(r.counts);
    } catch (e) { tbody.textContent = ''; tbody.appendChild(el('tr', null, [el('td', { colspan: '6', class: 'loading-row', text: 'Erreur : ' + e.message })])); }
  }
  function stats(r) {
    var box = $('bhs-stats'); box.textContent = ''; var c = r.counts || {};
    [['pending', 'À examiner'], ['changes_requested', 'Modification demandée'], ['approved', 'Approuvées'], ['rejected', 'Refusées']].forEach(function (s) {
      var b = el('button', { type: 'button', class: 'mini-stat bhs-stat' + (s[0] === 'pending' && c.pending ? ' urgent' : '') + (state.status === s[0] ? ' is-on' : ''), 'aria-pressed': String(state.status === s[0]), 'aria-label': s[1] + ' : ' + (c[s[0]] || 0) }, [el('span', { class: 'mini-stat-value', text: String(c[s[0]] || 0) }), el('span', { class: 'mini-stat-label', text: s[1] })]);
      b.addEventListener('click', function () { state.status = s[0]; $('bhs-status').value = s[0]; state.page = 1; load(); }); box.appendChild(b);
    });
    if (r.failedNotifications) box.appendChild(el('div', { class: 'mini-stat urgent', title: 'E-mails dont l\'envoi a échoué (nouvelle tentative automatique toutes les 5 minutes, ou relance manuelle dans la demande)' }, [el('span', { class: 'mini-stat-value', text: String(r.failedNotifications) }), el('span', { class: 'mini-stat-label', text: 'E-mails en échec' })]));
  }
  function badgeCount(c) { var n = c ? (c.pending || 0) : 0; document.querySelectorAll('[data-bha-tab="submissions"]').forEach(function (b) { var old = b.querySelector('.bhs-count'); if (old) old.remove(); if (n) b.appendChild(el('span', { class: 'bhs-count', text: String(n), 'aria-label': n + ' à examiner' })); }); }
  function rows(items) {
    var tbody = $('bhs-rows'); tbody.textContent = '';
    if (!items.length) { tbody.appendChild(el('tr', null, [el('td', { colspan: '6', class: 'loading-row', text: state.q ? 'Aucune demande pour cette recherche.' : 'Aucune demande dans cette catégorie.' })])); return; }
    items.forEach(function (i) {
      var st = [badge(STATUS, i.status)]; if (!i.hasPoster) st.push(el('span', { class: 'status-badge flagged bha-reg', text: 'Sans affiche' })); if (failedMail(i)) st.push(el('span', { class: 'status-badge flagged bha-reg', text: 'E-mail en échec' }));
      var open = btn('Examiner', 'btn btn-primary btn-sm', function () { openDetail(i.id); });
      tbody.appendChild(el('tr', { 'data-id': i.id }, [
        el('td', { class: 'bha-c-title' }, [el('strong', { text: i.title }), el('div', { class: 'bhs-ref', text: i.reference })]),
        el('td', { 'data-label': 'Organisateur', text: i.organizerName }), el('td', { 'data-label': 'Catégorie', text: (CAT[i.category] || i.category) + ' · ' + (CITY[i.city] || i.city) }),
        el('td', { 'data-label': 'Date', text: when(i) }), el('td', { 'data-label': 'Statut' }, st), el('td', { class: 'bha-c-actions' }, [el('div', { class: 'bha-actions' }, [open])]),
      ]));
    });
  }
  function pager(pg) { var pages = Math.max(1, Math.ceil(pg.total / pg.limit)); $('bhs-page').textContent = pg.page + ' / ' + pages; $('bhs-prev').disabled = pg.page <= 1; $('bhs-next').disabled = pg.page >= pages; }

  // ---------------------------------------------------------------- the detail dialog
  function row(label, value, cls) { var v = el('dd', { class: cls || '' }); if (value && value.nodeType) v.appendChild(value); else v.textContent = value == null || value === '' ? '—' : String(value); return [el('dt', { text: label }), v]; }
  function dl(pairs) { var d = el('dl', { class: 'bhs-dl' }); pairs.forEach(function (p) { row(p[0], p[1], p[2]).forEach(function (n) { d.appendChild(n); }); }); return d; }
  function section(title, kids, note) { return el('section', { class: 'bhs-sec' }, [el('h3', { class: 'bhs-h', text: title }), note ? el('p', { class: 'bhs-note', text: note }) : null].concat(kids)); }
  function linkOrText(u) { if (u && /^https:\/\/[^\s]+$/.test(u)) { var a = el('a', { href: u, target: '_blank', rel: 'noopener noreferrer nofollow', text: u }); return a; } return u || ''; }

  async function openDetail(id) {
    var ov = $('bha-modal'); revoke(); state.detailId = id; ov.textContent = '';
    var sheet = el('div', { class: 'bha-sheet bhs-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'bhs-title' }, [el('h2', { id: 'bhs-title', text: 'Chargement…' })]); ov.appendChild(sheet); ov.classList.add('open');
    try { var r = await call('/' + id); paintDetail(sheet, r.data); }
    catch (e) { sheet.textContent = ''; sheet.appendChild(el('h2', { id: 'bhs-title', text: 'Demande introuvable' })); sheet.appendChild(el('p', { class: 'bha-msg', role: 'alert', text: e.message })); sheet.appendChild(btn('Fermer', 'btn btn-secondary', close)); }
  }
  function close() { var ov = $('bha-modal'); ov.classList.remove('open'); ov.textContent = ''; }
  async function refresh(id) { var sheet = document.querySelector('#bha-modal .bhs-sheet'); try { var r = await call('/' + id); if (sheet) paintDetail(sheet, r.data); } catch (e) { toast(e.message, 'error'); } load(); }

  function paintDetail(sheet, d) {
    sheet.textContent = ''; var open = (d.status === 'pending' || d.status === 'changes_requested') && !d.erasedAt;
    sheet.appendChild(el('div', { class: 'bhs-top' }, [el('div', null, [el('h2', { id: 'bhs-title', text: d.title }), el('p', { class: 'bhs-meta' }, [badge(STATUS, d.status), ' ', el('span', { class: 'bhs-ref', text: d.reference }), ' · reçue le ' + stamp(d.verifiedAt || d.createdAt) + ' · version ' + d.revision])]), btn('Fermer', 'btn btn-secondary btn-sm', close)]));

    if (d.erasedAt) sheet.appendChild(el('p', { class: 'bhs-done', role: 'note', text: 'Coordonnées et textes de l\'organisateur supprimés le ' + stamp(d.erasedAt) + ' (durée de conservation écoulée). Seul l\'historique administratif est conservé.' }));

    // poster (private)
    var tileBox = el('div', { class: 'bhs-poster' }); posterTile(tileBox, d);
    var evSec = section('Événement', [dl([['Catégorie', CAT[d.category] || d.category], ['Ville', CITY[d.city] || d.city], ['Lieu', d.venue], ['Date et heure', when(d)], ['Participation', (PART[d.participation] || d.participation) + (d.participation === 'paid' && d.price != null ? ' · ' + d.price + ' MAD' : '')],
      ['Description courte', d.shortDescription, 'bhs-pre'], ['Description', d.description, 'bhs-pre'], ['Lien d\'inscription (public)', linkOrText(d.registrationUrl)], ['Informations complémentaires', d.additionalInfo, 'bhs-pre']])]);
    sheet.appendChild(el('div', { class: 'bhs-cols' }, [el('div', { class: 'bhs-main' }, [evSec]), el('aside', { class: 'bhs-side' }, [section('Affiche (privée)', [tileBox], 'Visible par l\'équipe uniquement tant que l\'événement n\'est pas publié.')])]));

    sheet.appendChild(section('Organisateur', [dl([['Organisation', d.organizerName], ['Personne de contact', d.contactPerson], ['E-mail (confirmé)', d.contactEmail], ['Téléphone', d.contactPhone],
      ['Numéro WhatsApp public', d.contactPhone ? (d.phonePublic ? 'Oui : l\'organisateur a coché l\'autorisation, le numéro sera affiché sur l\'événement' : 'Non : le numéro reste privé') : '—'], ['Instagram', linkOrText(d.instagramUrl)], ['Site web', linkOrText(d.websiteUrl)], ['Contact pour les inscriptions', d.registrationContact]])],
      'Coordonnées privées : jamais copiées dans l\'événement public. Seul le WhatsApp peut l\'être, avec le consentement ci-dessous.'));

    if (d.adminMessage) sheet.appendChild(section(d.status === 'rejected' ? 'Motif communiqué à l\'organisateur' : 'Dernier message à l\'organisateur', [el('p', { class: 'bhs-pre bhs-quote', text: d.adminMessage })]));

    // internal note
    var note = el('textarea', { id: 'bhs-note', rows: '3', maxlength: '1000', 'aria-label': 'Note interne' }); note.value = d.adminNote || ''; var nmsg = el('span', { class: 'bha-upstatus', 'aria-live': 'polite' });
    var nsave = btn('Enregistrer la note', 'btn btn-secondary btn-sm', async function () { nsave.disabled = true; try { await call('/' + d.id + '/note', 'PATCH', { adminNote: note.value }); nmsg.textContent = 'Note enregistrée.'; nmsg.className = 'bha-upstatus'; } catch (e) { nmsg.textContent = e.message; nmsg.className = 'bha-upstatus is-bad'; } finally { nsave.disabled = false; } });
    sheet.appendChild(section('Note interne', [el('div', { class: 'bha-field' }, [note]), el('div', { class: 'bha-up' }, [nsave, nmsg])], 'Jamais visible par l\'organisateur ni sur le site.'));

    // notifications
    sheet.appendChild(section('E-mails liés à cette demande', [notifTable(d)], 'Une nouvelle tentative est faite automatiquement toutes les 5 minutes (6 essais au maximum). Un envoi déjà réussi n\'est jamais renvoyé.'));

    // decisions
    if (d.status === 'approved') sheet.appendChild(section('Décision', [el('p', { class: 'bhs-done', text: 'Demande approuvée' + (d.reviewedAt ? ' le ' + stamp(d.reviewedAt) : '') + '. L\'événement a été créé' + (d.publishedSlug ? ' (' + d.publishedSlug + ')' : '') + ' : retrouvez-le dans l\'onglet « Événements étudiants » pour le modifier ou le dépublier.' })]));
    else if (d.status === 'rejected') sheet.appendChild(section('Décision', [el('p', { class: 'bhs-done', text: 'Demande refusée' + (d.reviewedAt ? ' le ' + stamp(d.reviewedAt) : '') + '. L\'affiche privée a été supprimée.' })]));
    if (open) sheet.appendChild(decisions(d));
  }

  function posterTile(box, d) {
    box.textContent = '';
    if (!d.hasPoster) { box.appendChild(el('div', { class: 'bhs-noposter' }, [el('i', { class: 'fas fa-image', 'aria-hidden': 'true' }), el('strong', { text: 'Aucune affiche' }), el('span', { text: d.posterRequested ? 'Affiche déjà demandée à l\'organisateur.' : 'Obligatoire avant publication : demandez-la avec « Demander des modifications ».' })])); return; }
    var frame = el('div', { class: 'bha-frame' }, [el('div', { class: 'bha-fb' }, [el('i', { class: 'fas fa-spinner fa-spin', 'aria-hidden': 'true' }), el('span', { text: 'Chargement de l\'affiche…' })])]); box.appendChild(frame);
    var token = state.detailId;
    B().blob('/admin/event-submissions/' + d.id + '/poster').then(function (blob) {
      if (state.detailId !== token) return; var u = URL.createObjectURL(blob); state.urls.push(u); frame.textContent = '';
      var im = el('img', { src: u, alt: 'Affiche de « ' + d.title + ' »', decoding: 'async' }); im.addEventListener('error', function () { frame.textContent = ''; frame.appendChild(el('div', { class: 'bha-fb' }, [el('i', { class: 'fas fa-triangle-exclamation', 'aria-hidden': 'true' }), el('span', { text: 'Image illisible' })])); });
      frame.appendChild(im); frame.classList.add('is-zoomable'); frame.setAttribute('title', 'Cliquer pour agrandir'); frame.addEventListener('click', function () { box.classList.toggle('is-large'); });
    }).catch(function () { frame.textContent = ''; frame.appendChild(el('div', { class: 'bha-fb' }, [el('i', { class: 'fas fa-triangle-exclamation', 'aria-hidden': 'true' }), el('span', { text: 'Affiche introuvable' })])); });
  }

  function notifTable(d) {
    var ns = d.notifications || []; if (!ns.length) return el('p', { class: 'bhs-note', text: 'Aucun e-mail enregistré.' });
    var tb = el('tbody'); ns.forEach(function (n) {
      var act = el('td', { 'data-label': 'Action' }); if (n.status === 'failed' || n.status === 'abandoned') { var b = btn('Renvoyer', 'btn btn-secondary btn-sm', async function () { b.disabled = true; try { var r = await call('/' + d.id + '/notifications/' + n.id + '/retry', 'POST'); toast(r.data.outcome === 'sent' ? 'E-mail envoyé.' : 'Échec : nouvelle tentative prévue.', r.data.outcome === 'sent' ? 'success' : 'error'); refresh(d.id); } catch (e) { toast(e.message, 'error'); b.disabled = false; } }); act.appendChild(b); }
      tb.appendChild(el('tr', null, [el('td', { 'data-label': 'E-mail', text: KIND[n.kind] || n.kind }), el('td', { 'data-label': 'État' }, [badge(NSTATUS, n.status)]), el('td', { 'data-label': 'Essais', text: String(n.attempts) }),
        el('td', { 'data-label': 'Dernier essai', text: stamp(n.lastAttemptAt) }), el('td', { 'data-label': 'Prochain essai', text: n.status === 'failed' ? stamp(n.nextAttemptAt) : '—' }), el('td', { 'data-label': 'Cause', text: n.lastError ? (NERR[n.lastError] || n.lastError) : '—' }), act]));
    });
    return el('div', { class: 'bhs-tablewrap' }, [el('table', { class: 'bhs-ntable' }, [el('thead', null, [el('tr', null, ['E-mail', 'État', 'Essais', 'Dernier essai', 'Prochain essai', 'Cause', ''].map(function (h) { return el('th', { text: h }); }))]), tb])]);
  }

  function decisions(d) {
    var wrap = el('section', { class: 'bhs-sec bhs-decide' }, [el('h3', { class: 'bhs-h', text: 'Décision' })]); var msg = el('p', { class: 'bha-msg', role: 'alert' });
    function fail(e) { msg.textContent = ''; var lines = [e.message]; if (e.fields) Object.keys(e.fields).forEach(function (k) { lines.push('• ' + e.fields[k]); }); msg.textContent = lines.join('\n'); msg.style.whiteSpace = 'pre-line'; }
    function card(title, kids) { return el('div', { class: 'bhs-card' }, [el('h4', { text: title })].concat(kids)); }

    // approve
    if (d.status === 'pending') {
      var org = el('select', { id: 'bhs-org', 'aria-describedby': 'bhs-org-hint' }, [el('option', { value: '', text: 'Choisir…' })].concat(ORG.map(function (o) { return el('option', { value: o[0], text: o[1] }); })));
      var pub = el('input', { type: 'checkbox', id: 'bhs-publish', disabled: true }); pub.checked = false;
      var ok = btn('Approuver et créer l\'événement', 'btn btn-primary', async function () {
        msg.textContent = ''; if (!org.value) { msg.textContent = 'Choisissez le type d\'organisateur.'; org.focus(); return; }
        if (!window.confirm((pub.checked ? 'Publier immédiatement « ' : 'Créer le brouillon de « ') + d.title + ' » ? Les coordonnées privées ne seront pas copiées.')) return;
        ok.disabled = true; try { await call('/' + d.id + '/approve', 'POST', { organizerType: org.value, publish: pub.checked }); toast(pub.checked ? 'Événement approuvé et publié.' : 'Événement créé en brouillon.', 'success'); refresh(d.id); } catch (e) { fail(e); ok.disabled = !d.hasPoster; }
      });
      if (!d.hasPoster) ok.disabled = true;
      wrap.appendChild(card('Approuver', [
        el('div', { class: 'bha-field' }, [el('label', { for: 'bhs-org', text: 'Type d\'organisateur *' }), org, el('span', { class: 'bha-hint', id: 'bhs-org-hint', text: 'Choisi par l\'administrateur : l\'organisateur ne le renseigne pas.' })]),
        el('div', { class: 'bha-field check' }, [pub, el('label', { for: 'bhs-publish', text: 'Publier immédiatement (sinon : brouillon à publier plus tard)' })]),
        d.hasPoster ? null : el('p', { class: 'bhs-warn', text: 'Approbation impossible : une affiche est obligatoire. Utilisez « Demander des modifications » en cochant la demande d\'affiche.' }), ok,
      ]));
    } else wrap.appendChild(el('p', { class: 'bhs-note', text: 'Une demande en attente de modifications ne peut être approuvée qu\'après la mise à jour de l\'organisateur : elle repasse alors « À examiner ».' }));

    // request changes
    var cm = el('textarea', { id: 'bhs-change', rows: '3', maxlength: '1000', 'aria-label': 'Message à l\'organisateur' }); var rp = el('input', { type: 'checkbox', id: 'bhs-reqposter' }); rp.checked = !d.hasPoster;
    var ch = btn('Envoyer la demande de modification', 'btn btn-secondary', async function () {
      msg.textContent = ''; if (cm.value.trim().length < 5) { msg.textContent = 'Expliquez la modification demandée (5 caractères au minimum).'; cm.focus(); return; }
      ch.disabled = true; try { await call('/' + d.id + '/request-changes', 'POST', { message: cm.value.trim(), requestPoster: rp.checked }); toast('Demande de modification envoyée.', 'success'); refresh(d.id); } catch (e) { fail(e); ch.disabled = false; }
    });
    wrap.appendChild(card('Demander des modifications', [el('div', { class: 'bha-field' }, [el('label', { for: 'bhs-change', text: 'Message envoyé à l\'organisateur (avec un lien de modification valable 14 jours)' }), cm]), el('div', { class: 'bha-field check' }, [rp, el('label', { for: 'bhs-reqposter', text: 'Demander une affiche' })]), ch]));

    // reject
    var rj = el('textarea', { id: 'bhs-reject', rows: '2', maxlength: '1000', 'aria-label': 'Motif du refus' });
    var rb = btn('Refuser la demande', 'btn btn-secondary bhs-danger', async function () {
      msg.textContent = ''; if (!window.confirm('Refuser « ' + d.title + ' » ? L\'organisateur sera prévenu par e-mail et son affiche privée sera supprimée.')) return;
      rb.disabled = true; try { await call('/' + d.id + '/reject', 'POST', { reason: rj.value.trim() }); toast('Demande refusée.', 'success'); refresh(d.id); } catch (e) { fail(e); rb.disabled = false; }
    });
    wrap.appendChild(card('Refuser', [el('div', { class: 'bha-field' }, [el('label', { for: 'bhs-reject', text: 'Motif transmis à l\'organisateur (facultatif)' }), rj]), rb]));
    wrap.appendChild(msg); return wrap;
  }

  function open() { build(); if (!state.wired) { state.wired = true; } state.status = 'pending'; state.q = ''; state.page = 1; $('bhs-search').value = ''; $('bhs-status').value = 'pending'; load(); }
  function badgeOnly() { build(); call('?status=pending&limit=1').then(function (r) { badgeCount(r.counts); }).catch(function () { /* the badge is a convenience */ }); }
  window.AdminEventSubmissions = { open: open, badge: badgeOnly };
})();
