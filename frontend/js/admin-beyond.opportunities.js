/**
 * Admin page "Beyond Housing": management and moderation of student events and opportunities (API: /api/admin/events and /api/admin/opportunities).
 * Loaded after admin.js; reuses its globals (apiRequest, state, API_BASE_URL, showToast). Everything dynamic is inserted with textContent (never innerHTML) and there are no inline handlers.
 * Nothing is ever generated: an administrator enters real content; a registration / application link must be the organizer's own https page (the API refuses http:, javascript: and other schemes).
 *
 * VERSION "Stages & Opportunités": this file is the Window-B version of admin-beyond.js (the 3rd tab hook and the authenticated helpers are kept as they are) PLUS the opportunities management of
 * the approved specification: statuses closed / archived, archiving instead of deletion, an https application link, the new fields, the filters (company, group, "À compléter"), sorting, the featured
 * toggle, close / reopen, the preview of what students will see, and the "À compléter" flag of legacy listings. It is kept apart from admin-beyond.js on purpose: the event-submission kit verifies
 * that file byte for byte (+11/-2 against production). A later, separately authorised lot installs this file as js/admin-beyond.js once Window B is done.
 */
(function () {
  'use strict';
  var CITY = [['casablanca', 'Casablanca'], ['rabat', 'Rabat'], ['marrakech', 'Marrakech'], ['settat', 'Settat'], ['other', 'Autre ville']];
  var STATUS = { draft: ['Brouillon', 'inactive'], pending_review: ['En attente de relecture', 'pending'], published: ['Publié', 'active'], closed: ['Clôturé', 'inactive'], rejected: ['Rejeté', 'flagged'], expired: ['Expiré', 'inactive'], archived: ['Archivé', 'inactive'] };
  var KINDS = {
    events: {
      label: 'Événements étudiants', heading: 'Gestion des événements étudiants', sub: 'Seul l\'administrateur ajoute, modifie, publie et supprime les événements. Les propositions du public sont examinées dans l\'onglet « Demandes d\'événements ».', statuses: ['draft', 'published', 'expired'], path: '/admin/events', mainCol: 'Organisateur', dateCol: 'Date',
      categories: [['gala', 'Gala étudiant'], ['party', 'Soirée & fête'], ['excursion', 'Excursion'], ['activity', 'Activité'], ['volunteering', 'Bénévolat & volontariat']],
      fields: [
        { sec: 'Informations générales', k: 'title', l: 'Titre *', t: 'text', full: true }, { k: 'summary', l: 'Résumé (affiché sur la carte, 280 caractères)', t: 'text', full: true },
        { k: 'description', l: 'Description complète *', t: 'textarea', full: true },
        { k: 'organizerName', l: 'Organisateur *', t: 'text' }, { k: 'organizerType', l: 'Type d\'organisateur *', t: 'select', o: [['association', 'Association'], ['university', 'Université / établissement'], ['agency', 'Agence événementielle'], ['student_organization', 'Organisation étudiante'], ['other', 'Autre']] },
        { k: 'category', l: 'Catégorie *', t: 'select', o: 'categories' }, { k: 'city', l: 'Ville *', t: 'select', o: CITY }, { k: 'venue', l: 'Lieu', t: 'text', full: true },
        { sec: 'Date et horaires', k: 'startDate', l: 'Date de début *', t: 'date' }, { k: 'endDate', l: 'Date de fin', t: 'date' }, { k: 'startTime', l: 'Heure de début', t: 'time' }, { k: 'endTime', l: 'Heure de fin', t: 'time' },
        { sec: 'Tarif', k: 'isFree', l: 'Entrée gratuite', t: 'checkbox' }, { k: 'priceAmount', l: 'Prix (MAD)', t: 'number' }, { k: 'priceNote', l: 'Précision sur le prix', t: 'text', full: true },
        { sec: 'Visuels', k: 'coverImage', l: 'Affiche principale (https ou /images/… ; format portrait 3:4 conseillé)', t: 'text', full: true, preview: 'cover', upload: 'cover', h: 'Téléversez un fichier (JPG, PNG ou WebP, 5 Mo maximum) ou indiquez son adresse (https://…) ou un chemin du site (/images/…). C\'est l\'image affichée sur la page publique, toujours en entier (jamais rognée). Sans affiche, un visuel de la catégorie est utilisé.' },
        { k: 'gallery', l: 'Galerie : une adresse d\'image par ligne (8 max)', t: 'lines', full: true, preview: 'gallery', upload: 'gallery', h: 'Ajoutez des fichiers (JPG, PNG ou WebP, 5 Mo maximum chacun) ou écrivez une adresse par ligne (https://… ou /images/…), 8 images au maximum. Les lignes vides sont ignorées. Une vignette est affichée pour chaque ligne ; une adresse non valide ou une image introuvable est signalée.' },
        { sec: 'Inscription', k: 'registrationInfo', l: 'Informations d\'inscription (affichées dans la fenêtre de l\'événement ; 600 caractères)', t: 'textarea', full: true },
        { k: 'registrationUrl', l: 'Lien d\'inscription externe (facultatif)', t: 'text', full: true, h: 'Adresse https fournie par l\'organisateur (Google Forms, Eventbrite, son site…). Le bouton « S\'inscrire maintenant » n\'apparaît que si ce lien est renseigné.' },
        { k: 'organizerWhatsapp', l: 'Numéro WhatsApp de l\'organisateur (facultatif)', t: 'text', h: 'Sert à créer un lien WhatsApp direct. Ex. 06 12 34 56 78 ou +212 6 12 34 56 78. Le bouton « Contacter l\'organisateur » n\'apparaît que si ce numéro est renseigné et valide ; il sera visible publiquement dans le lien.' },
        { k: 'registrationStatus', l: 'Statut des inscriptions', t: 'select', o: [['open', 'Inscriptions ouvertes'], ['closed', 'Inscriptions closes']], nb: true, d: 'open', h: 'Les inscriptions sont aussi considérées closes quand la date limite est dépassée.' },
        { k: 'registrationDeadline', l: 'Date limite d\'inscription', t: 'date' }, { k: 'contactEmail', l: 'E-mail de contact (interne : non affiché sur la page publique)', t: 'text' },
        { sec: 'Gestion interne', k: 'adminNote', l: 'Note interne (jamais publique)', t: 'textarea', full: true },
      ],
      main: function (i) { return i.organizerName; }, when: function (i) { var d = function (v) { return v ? String(v).slice(0, 10) : ''; }; return d(i.startDate) ? d(i.startDate) + (d(i.endDate) && d(i.endDate) !== d(i.startDate) ? ' → ' + d(i.endDate) : '') + (i.startTime ? ' · ' + i.startTime : '') : ''; },
    },
    opportunities: {
      label: 'Opportunités', heading: 'Gestion des opportunités', sub: 'Stages, PFE, emplois, programmes et formations publiés par des organisations. La candidature se fait toujours sur le site officiel de l\'organisation : un lien https est obligatoire pour publier. Une opportunité n\'est jamais supprimée : elle est archivée (et peut être restaurée).', statuses: ['draft', 'pending_review', 'published', 'closed', 'rejected', 'expired', 'archived'], path: '/admin/opportunities', mainCol: 'Organisation', dateCol: 'Date limite',
      categories: [['internship', 'Stage'], ['student_job', 'Job étudiant'], ['scholarship', 'Bourse d\'études'], ['training', 'Formation'], ['volunteering', 'Volontariat'], ['exchange', 'Programme d\'échange'], ['professional', 'Opportunité professionnelle']],
      groups: [['stages', 'Stages & PFE'], ['emplois', 'Emplois'], ['programmes', 'Programmes & formations'], ['autres', 'Autres opportunités']],
      fields: [
        { sec: 'Organisation', k: 'organizationName', l: 'Organisation *', t: 'text' }, { k: 'organizationLogo', l: 'Logo (adresse https ou /images/…)', t: 'text' }, { k: 'companyWebsite', l: 'Site de l\'organisation (https)', t: 'text', full: true },
        { k: 'sourceName', l: 'Source de l\'offre (si l\'offre vient d\'un autre site)', t: 'text', h: 'Affichée aux étudiants : « Source de l\'offre : … ». Laisser vide si l\'organisation publie elle-même.' },
        { k: 'publisherType', l: 'Statut de l\'organisation', t: 'select', nb: true, d: 'organization', o: [['organization', 'Organisation (publicateur)'], ['external_source', 'Source externe'], ['partner', 'Partenaire confirmé']], h: 'Choisir « Partenaire confirmé » uniquement si le partenariat est réellement confirmé et autorisé : le badge « Partenaire » est alors affiché publiquement.' },
        { sec: 'Opportunité', k: 'title', l: 'Titre *', t: 'text', full: true }, { k: 'summary', l: 'Résumé (affiché sur la carte, 280 caractères)', t: 'text', full: true },
        { k: 'category', l: 'Catégorie *', t: 'select', o: 'categories' }, { k: 'opportunityType', l: 'Type *', t: 'select', o: [['internship', 'Stage'], ['pfe', 'PFE (stage de fin d\'études)'], ['part_time', 'Temps partiel'], ['full_time', 'CDI / temps plein'], ['fixed_term', 'CDD'], ['freelance', 'Freelance'], ['scholarship', 'Bourse'], ['program', 'Programme'], ['volunteer', 'Bénévolat'], ['other', 'Autre']] },
        { k: 'workArrangement', l: 'Mode de travail', t: 'select', o: [['on_site', 'Sur site'], ['hybrid', 'Hybride'], ['remote', 'À distance']] }, { k: 'city', l: 'Ville (obligatoire sauf à distance)', t: 'select', o: CITY }, { k: 'durationText', l: 'Durée (ex. 3 à 6 mois)', t: 'text' },
        { k: 'description', l: 'Description complète *', t: 'textarea', full: true },
        { k: 'responsibilities', l: 'Missions : une par ligne', t: 'lines', full: true }, { k: 'requirements', l: 'Prérequis : un par ligne', t: 'lines', full: true }, { k: 'qualifications', l: 'Qualifications : une par ligne', t: 'lines', full: true }, { k: 'benefits', l: 'Avantages : un par ligne', t: 'lines', full: true },
        { sec: 'Candidature', k: 'applicationUrl', l: 'Lien de candidature (https, obligatoire pour publier)', t: 'text', full: true, h: 'Adresse https de la page de candidature de l\'organisation (son site officiel ou sa plateforme de recrutement). Les étudiants y sont redirigés : ils ne postulent jamais sur RoastMyDorm.' },
        { k: 'applicationDeadline', l: 'Date limite de candidature', t: 'date' }, { k: 'applicationEmail', l: 'Ancien e-mail de candidature (jamais affiché publiquement)', t: 'text', h: 'Conservé tel quel pour mémoire. Il n\'est plus affiché aux étudiants : ajoute le lien https ci-dessus.', showIf: function (it) { return !!(it && it.applicationEmail); } },
        { sec: 'Gestion interne', k: 'adminNote', l: 'Note interne (jamais publique)', t: 'textarea', full: true },
      ],
      main: function (i) { return i.organizationName; }, when: function (i) { return i.applicationDeadline ? String(i.applicationDeadline).slice(0, 10) : 'Sans date limite'; },
    },
  };
  var EMPTY_FILTERS = function () { return { q: '', status: '', company: '', group: '', sort: '', legacy: false }; };
  var kind = 'events'; var pageNo = 1; var filters = EMPTY_FILTERS(); var current = null; var debounce = null; var sessionUploads = []; var lastSaved = null;
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) { if (k === 'text') n.textContent = props[k]; else if (k === 'class') n.className = props[k]; else if (props[k] !== undefined && props[k] !== null && props[k] !== false) n.setAttribute(k, props[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n;
  }
  function toast(m, t) { if (window.showToast) window.showToast(m, t); }
  function opts(f, K) { return f.o === 'categories' ? K.categories : f.o; }
  function label(list, v) { for (var i = 0; i < list.length; i += 1) if (list[i][0] === v) return list[i][1]; return v || ''; }

  // A request that keeps the per-field errors of the API (apiRequest only keeps the first message).
  async function call(path, method, body) {
    var res = await fetch(API_BASE_URL + path, { method: method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + state.accessToken }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 401 && window.apiRequest) { await window.apiRequest('/admin/dashboard'); return call(path, method, body); } // refreshes the session, then retries once
    var data = null; try { data = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok) { var err = new Error((data && data.message) || 'La requête a échoué.'); err.fields = data && data.errors; throw err; }
    return data;
  }

  function safeThumb(u) { return typeof u === 'string' && (/^https:\/\/[^\s]+$/i.test(u) || /^\/(images|uploads)\/[A-Za-z0-9_./%-]+$/.test(u)) && u.indexOf('..') === -1 ? u : ''; }
  function todayMa() { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); } catch (e) { return new Date().toISOString().slice(0, 10); } }
  function regClosed(i) { return i.registrationStatus === 'closed' || (!!i.registrationDeadline && String(i.registrationDeadline).slice(0, 10) < todayMa()); }
  function badge(s) { var m = STATUS[s] || [s, 'inactive']; return el('span', { class: 'status-badge ' + m[1], text: m[0] }); }
  function btn(text, cls, fn) { var b = el('button', { type: 'button', class: cls || 'btn btn-secondary btn-sm', text: text }); b.addEventListener('click', fn); return b; }

  async function load() {
    var K = KINDS[kind]; var tbody = $('bha-rows'); if (!tbody) return;
    tbody.textContent = ''; tbody.appendChild(el('tr', null, [el('td', { colspan: '6', class: 'loading-row', text: 'Chargement…' })]));
    try {
      var p = new URLSearchParams({ page: pageNo, limit: 20 }); if (filters.q) p.set('q', filters.q); if (filters.status) p.set('status', filters.status);
      if (kind === 'opportunities') { if (filters.company) p.set('company', filters.company); if (filters.group) p.set('group', filters.group); if (filters.sort) { p.set('sort', filters.sort.split(':')[0]); p.set('dir', filters.sort.split(':')[1] || 'desc'); } if (filters.legacy) p.set('legacy', 'true'); }
      var r = await call(K.path + '?' + p.toString(), 'GET');
      renderStats(r.counts); renderRows(r.data, K); renderPager(r.pagination);
    } catch (e) { tbody.textContent = ''; tbody.appendChild(el('tr', null, [el('td', { colspan: '6', class: 'loading-row', text: 'Erreur : ' + e.message })])); }
  }
  function renderStats(c) {
    var box = $('bha-stats'); box.textContent = '';
    var shown = KINDS[kind].statuses; var all = [['draft', 'Brouillons'], ['pending_review', 'À relire'], ['published', 'Publiés'], ['closed', 'Clôturés'], ['rejected', 'Rejetés'], ['expired', 'Expirés'], ['archived', 'Archivés']];
    if (kind === 'opportunities') all.push(['legacy', 'À compléter']); // legacy listings: no https application link yet
    all.filter(function (s) { return s[0] === 'legacy' ? kind === 'opportunities' : shown.indexOf(s[0]) !== -1; }).forEach(function (s) {
      box.appendChild(el('div', { class: 'mini-stat' + ((s[0] === 'pending_review' || s[0] === 'legacy') && c[s[0]] ? ' urgent' : '') }, [el('span', { class: 'mini-stat-value', text: String(c[s[0]] || 0) }), el('span', { class: 'mini-stat-label', text: s[1] })]));
    });
  }
  // Opportunities: the lifecycle of the approved specification (the server enforces the same transition table). Nothing is deleted: "Archiver" is the way out, "Restaurer" the way back.
  function oppActions(item) {
    var s = item.status; var box = el('div', { class: 'bha-actions' });
    var set = function (status, ask, ok) { return function () { if (ask && !window.confirm(ask)) return; changeStatus(item, status, ok); }; };
    if (s === 'draft') { box.appendChild(btn('Soumettre', 'btn btn-secondary btn-sm', set('pending_review'))); box.appendChild(btn('Publier', 'btn btn-primary btn-sm', set('published'))); }
    if (s === 'pending_review') { box.appendChild(btn('Publier', 'btn btn-primary btn-sm', set('published'))); box.appendChild(btn('Rejeter', 'btn btn-secondary btn-sm', set('rejected'))); }
    if (s === 'published') {
      box.appendChild(btn('Clôturer', 'btn btn-secondary btn-sm', set('closed', 'Clôturer cette opportunité ? Elle disparaît des listes ; sa page reste accessible avec la mention « clôturée » et sans bouton de candidature.', 'Opportunité clôturée.')));
      box.appendChild(btn('Dépublier', 'btn btn-secondary btn-sm', set('draft', 'Retirer cette entrée du site ? Elle repassera en brouillon.')));
    }
    if (s === 'closed') box.appendChild(btn('Rouvrir', 'btn btn-secondary btn-sm', set('published', null, 'Opportunité rouverte.')));
    if (s === 'published' || s === 'closed') box.appendChild(btn(item.featured ? 'Retirer de la une' : 'Mettre à la une', 'btn btn-secondary btn-sm', function () { toggleFeatured(item); }));
    if (s === 'rejected' || s === 'expired') box.appendChild(btn('Remettre en brouillon', 'btn btn-secondary btn-sm', set('draft')));
    if (s === 'archived') box.appendChild(btn('Restaurer', 'btn btn-secondary btn-sm', set('draft', null, 'Restaurée en brouillon.')));
    box.appendChild(btn('Aperçu', 'btn btn-secondary btn-sm', function () { openPreview(item); }));
    box.appendChild(btn('Modifier', 'btn btn-secondary btn-sm', function () { openForm(item); }));
    if (s !== 'archived') box.appendChild(btn('Archiver', 'btn btn-secondary btn-sm', set('archived', 'Archiver « ' + item.title + ' » ? Elle disparaît des listes et du site ; rien n\'est supprimé et tu pourras la restaurer.', 'Opportunité archivée.')));
    return box;
  }
  async function toggleFeatured(item) {
    try { await call(KINDS.opportunities.path + '/' + item.id + '/featured', 'PATCH', { featured: !item.featured }); toast(item.featured ? 'Retirée de la une.' : 'Mise à la une.', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  }
  function actions(item, K) {
    if (kind === 'opportunities') return oppActions(item);
    var s = item.effectiveStatus; var box = el('div', { class: 'bha-actions' });
    var set = function (status, ask) { return function () { if (ask && !window.confirm(ask)) return; changeStatus(item, status); }; };
    if (s === 'draft') { if (kind !== 'events') box.appendChild(btn('Soumettre', 'btn btn-secondary btn-sm', set('pending_review'))); box.appendChild(btn('Publier', 'btn btn-primary btn-sm', set('published'))); }
    if (s === 'pending_review') { box.appendChild(btn('Publier', 'btn btn-primary btn-sm', set('published'))); box.appendChild(btn('Rejeter', 'btn btn-secondary btn-sm', set('rejected'))); }
    if (s === 'published') { box.appendChild(btn('Dépublier', 'btn btn-secondary btn-sm', set('draft', 'Retirer cette entrée du site ? Elle repassera en brouillon.'))); }
    if (s === 'rejected' || s === 'expired') { box.appendChild(btn('Remettre en brouillon', 'btn btn-secondary btn-sm', set('draft'))); }
    box.appendChild(btn('Modifier', 'btn btn-secondary btn-sm', function () { openForm(item); }));
    box.appendChild(btn('Supprimer', 'btn btn-secondary btn-sm', function () { if (window.confirm('Supprimer définitivement « ' + item.title + ' » ?')) del(item); }));
    return box;
  }
  function renderRows(items, K) {
    var tbody = $('bha-rows'); tbody.textContent = '';
    if (!items.length) { tbody.appendChild(el('tr', null, [el('td', { colspan: '6', class: 'loading-row', text: 'Aucune entrée pour ces filtres.' })])); return; }
    items.forEach(function (i) {
      var isEv = kind === 'events'; var src = isEv ? safeThumb(i.coverImage) : ''; var thumb = null;
      if (isEv) { thumb = src ? el('img', { class: 'bha-thumb', src: src, alt: 'Affiche de ' + i.title, loading: 'lazy' }) : el('span', { class: 'bha-thumb bha-thumb--none', 'aria-label': 'Pas d\'affiche', title: 'Pas d\'affiche' }, ['—']); if (src) thumb.addEventListener('error', function () { var ph = el('span', { class: 'bha-thumb bha-thumb--none', 'aria-label': 'Affiche illisible', title: 'Affiche illisible' }, ['!']); thumb.replaceWith(ph); }); }
      var cat = label(K.categories, i.category) + (isEv && i.city ? ' · ' + label(CITY, i.city) : '');
      var st = [badge(i.effectiveStatus)];
      if (kind === 'opportunities') { if (i.featured) st.push(el('span', { class: 'status-badge active bha-reg', text: 'À la une' })); if (i.legacy) st.push(el('span', { class: 'status-badge flagged bha-reg', text: 'À compléter', title: 'Pas de lien de candidature https : ajoute-le pour pouvoir republier. Aucun bouton « Postuler » n\'est affiché en attendant.' })); }
      if (isEv) st.push(el('span', { class: 'status-badge ' + (regClosed(i) ? 'flagged' : 'active') + ' bha-reg', text: regClosed(i) ? 'Inscriptions closes' : 'Inscriptions ouvertes' }));
      tbody.appendChild(el('tr', { 'data-id': i.id }, [el('td', { class: 'bha-c-title' }, [el('div', { class: 'bha-titlewrap' }, [thumb, el('strong', { text: i.title })])]), el('td', { 'data-label': K.mainCol, text: K.main(i) || '' }), el('td', { 'data-label': 'Catégorie', text: cat }), el('td', { 'data-label': K.dateCol, text: K.when(i) }), el('td', { 'data-label': 'Statut' }, st), el('td', { class: 'bha-c-actions' }, [actions(i, K)])]));
    });
  }
  function renderPager(pg) {
    $('bha-page').textContent = pg.page + ' / ' + pg.pages; $('bha-prev').disabled = pg.page <= 1; $('bha-next').disabled = pg.page >= pg.pages;
  }
  async function changeStatus(item, status, okText) {
    try { await call(KINDS[kind].path + '/' + item.id + '/status', 'PATCH', { status: status }); toast(okText || (status === 'published' ? 'Publié.' : 'Statut mis à jour.'), 'success'); load(); }
    catch (e) { toast(e.message, 'error'); if (e.fields) alert(Object.keys(e.fields).map(function (k) { return '• ' + e.fields[k]; }).join('\n')); }
  }
  async function del(item) { try { await call(KINDS[kind].path + '/' + item.id, 'DELETE'); toast('Supprimé.', 'success'); load(); } catch (e) { toast(e.message, 'error'); } }

  // ---------- image previews (cover poster + gallery): reading only what the administrator typed; nothing private is ever shown ----------
  var IMG_PATH = /^\/(images|uploads)\/[A-Za-z0-9_.\/%-]+$/;
  function imgCheck(u) { // '' = acceptable address, otherwise why not (same rule as the API: isSafeImage)
    if (!u) return 'empty';
    if (u.length > 500 || /\s/.test(u)) return 'invalid';
    if (u.charAt(0) === '/') return IMG_PATH.test(u) && u.indexOf('..') === -1 && u.indexOf('//') === -1 ? '' : 'invalid';
    try { var p = new URL(u); return p.protocol === 'https:' && p.hostname && !p.username && !p.password ? '' : 'invalid'; } catch (e) { return 'invalid'; }
  }
  // One tile: the whole image (object-fit: contain, never cropped), or a clean fallback when the address is empty, invalid or the image cannot be loaded.
  function previewTile(url, alt, emptyText, caption, onChange) {
    var tile = el('figure', { class: 'bha-tile' }); var frame = el('div', { class: 'bha-frame' }); var cap = el('figcaption'); var st = imgCheck(url);
    function fallback(kind) {
      tile.className = 'bha-tile is-' + kind; frame.textContent = '';
      frame.appendChild(el('div', { class: 'bha-fb' }, [el('i', { class: 'fas ' + (kind === 'empty' ? 'fa-image' : 'fa-triangle-exclamation'), 'aria-hidden': 'true' }), el('span', { text: kind === 'empty' ? 'Aucune image' : kind === 'invalid' ? 'Adresse non valide' : 'Image introuvable' })]));
      cap.textContent = (caption ? caption + ' : ' : '') + (kind === 'empty' ? emptyText : kind === 'invalid' ? 'adresse non valide (https://… ou /images/…)' : 'image introuvable ou illisible');
      if (onChange) onChange();
    }
    if (st) fallback(st);
    else {
      tile.className = 'bha-tile is-ok'; var im = el('img', { src: url, alt: alt, referrerpolicy: 'no-referrer', decoding: 'async' }); im.addEventListener('error', function () { fallback('broken'); });
      frame.appendChild(im); cap.textContent = caption || 'Aperçu';
    }
    tile.appendChild(frame); tile.appendChild(cap); return tile;
  }
  function buildPreview(kind, input) {
    var box = el('div', { class: 'bha-prev bha-prev--' + kind, 'aria-live': 'polite' }); var timer = null;
    function paint() {
      box.textContent = ''; var v = input.value;
      if (kind === 'cover') { box.appendChild(previewTile(v.trim(), 'Aperçu de l\'affiche', 'aucune affiche : un visuel de la catégorie sera utilisé', 'Aperçu de l\'affiche, affichée en entier')); return; }
      var urls = v.split('\n').map(function (s) { return s.trim(); }).filter(Boolean); var sum = el('p', { class: 'bha-prev-sum' }); var list = el('ul', { class: 'bha-gal' });
      function summarize() {
        var bad = list.querySelectorAll('.is-invalid, .is-broken').length; var txt = urls.length + (urls.length > 1 ? ' images' : ' image') + (urls.length > 8 ? ' : seules 8 sont acceptées, retirez les autres' : '') + (bad ? ' · ' + bad + ' à corriger' : urls.length ? ' · toutes valides' : '');
        sum.textContent = urls.length ? txt : 'Aucune image dans la galerie (facultatif).'; sum.className = 'bha-prev-sum' + (bad || urls.length > 8 ? ' is-bad' : '');
      }
      urls.slice(0, 8).forEach(function (u, i) { list.appendChild(el('li', null, [previewTile(u, 'Aperçu de l\'image ' + (i + 1), 'vide', 'Image ' + (i + 1), summarize)])); });
      box.appendChild(sum); if (urls.length) box.appendChild(list); summarize();
    }
    input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(paint, 250); }); paint(); return box;
  }

  // ---------- poster upload (POST /api/admin/events/poster): the server re-encodes the image and answers with its address, which is written into the field ----------
  var UP_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  async function uploadPoster(file, retried) {
    if (UP_TYPES.indexOf(file.type) === -1) throw new Error('format non accepté (JPG, PNG ou WebP).');
    if (file.size > 5 * 1024 * 1024) throw new Error('l\'image dépasse 5 Mo.');
    var fd = new FormData(); fd.append('image', file);
    var res = await fetch(API_BASE_URL + '/admin/events/poster', { method: 'POST', headers: { Authorization: 'Bearer ' + state.accessToken }, body: fd });
    if (res.status === 401 && !retried && window.apiRequest) { await window.apiRequest('/admin/dashboard'); return uploadPoster(file, true); } // refreshes the session, then retries once
    var data = null; try { data = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok || !data || !data.data) throw new Error((data && data.message) || 'le téléversement a échoué.');
    return data.data;
  }
  function posterNames(values) { // names of the uploaded posters an event record points to
    var out = []; if (!values) return out; var all = [values.coverImage].concat(Array.isArray(values.gallery) ? values.gallery : []);
    all.forEach(function (u) { var m = /^\/uploads\/events\/([a-f0-9]{24}\.webp)$/.exec(String(u || '')); if (m) out.push(m[1]); }); return out;
  }
  function cleanupUploads(keep) { // an upload the administrator did not keep (cancelled form, replaced image) is removed; the server refuses to remove one an event uses
    var drop = sessionUploads.filter(function (n) { return keep.indexOf(n) === -1; }); sessionUploads = [];
    drop.forEach(function (n) { call('/admin/events/poster/' + n, 'DELETE').catch(function () { /* best effort */ }); });
  }
  function buildUploader(kind, input) {
    var multiple = kind === 'gallery';
    var file = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', class: 'bha-file', hidden: 'hidden', tabindex: '-1', 'aria-label': multiple ? 'Choisir des images à téléverser' : 'Choisir l\'affiche à téléverser', multiple: multiple ? 'multiple' : undefined });
    var btn = el('button', { type: 'button', class: 'btn btn-secondary btn-sm bha-upbtn' }, [el('i', { class: 'fas fa-upload', 'aria-hidden': 'true' }), multiple ? ' Ajouter des images' : ' Téléverser une affiche']);
    var status = el('span', { class: 'bha-upstatus', 'aria-live': 'polite' });
    function say(text, bad) { status.textContent = text; status.className = 'bha-upstatus' + (bad ? ' is-bad' : ''); }
    btn.addEventListener('click', function () { file.click(); });
    file.addEventListener('change', async function () {
      var list = Array.prototype.slice.call(file.files || []); if (!list.length) return;
      var lines = multiple ? input.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean) : []; var room = multiple ? 8 - lines.length : 1; var cut = '';
      if (room <= 0) { say('La galerie contient déjà 8 images.', true); file.value = ''; return; }
      if (list.length > room) { cut = ' (seules ' + room + ' images ont été prises en compte)'; list = list.slice(0, room); }
      btn.disabled = true; var ok = []; var errs = [];
      for (var i = 0; i < list.length; i += 1) {
        say('Téléversement ' + (i + 1) + '/' + list.length + '…', false);
        try { var r = await uploadPoster(list[i]); sessionUploads.push(r.url.split('/').pop()); ok.push(r); if (multiple) lines.push(r.url); else input.value = r.url; } catch (e) { errs.push(list[i].name + ' : ' + e.message); }
      }
      if (multiple) input.value = lines.join('\n'); if (ok.length) input.dispatchEvent(new Event('input', { bubbles: true }));
      btn.disabled = false; file.value = '';
      var last = ok[ok.length - 1]; var kb = last ? Math.max(1, Math.round(last.bytes / 1024)) : 0;
      if (errs.length) say((ok.length ? ok.length + ' image(s) téléversée(s). ' : '') + 'Refusé : ' + errs.join(' ; ') + cut, true);
      else say(ok.length > 1 ? ok.length + ' images téléversées' + cut + '.' : 'Image téléversée : ' + last.width + ' × ' + last.height + ' px, ' + kb + ' Ko (convertie en WebP).', false);
    });
    return el('div', { class: 'bha-up' }, [btn, file, status]);
  }

  // ---------- form ----------
  function field(f, K, item) {
    var id = 'bha-f-' + f.k; var val = item ? item[f.k] : undefined; var input;
    if (f.t === 'textarea' || f.t === 'lines') { input = el('textarea', { id: id, rows: f.t === 'lines' ? '3' : '5' }); input.value = f.t === 'lines' ? (Array.isArray(val) ? val.join('\n') : '') : (val || ''); }
    else if (f.t === 'select') { input = el('select', { id: id }); if (!f.nb) input.appendChild(el('option', { value: '', text: f.l.slice(-1) === '*' ? 'Choisir…' : '—' })); (opts(f, K) || []).forEach(function (o) { input.appendChild(el('option', { value: o[0], text: o[1] })); }); input.value = val || f.d || ''; }
    else if (f.t === 'checkbox') { input = el('input', { id: id, type: 'checkbox' }); input.checked = !!val; }
    else { input = el('input', { id: id, type: f.t === 'number' ? 'number' : f.t, step: f.t === 'number' ? 'any' : undefined, min: f.t === 'number' ? '0' : undefined }); input.value = val == null ? '' : (f.t === 'date' ? String(val).slice(0, 10) : val); } // the API sends dates as ISO timestamps: a date input only accepts YYYY-MM-DD (otherwise it showed empty and the edit then failed)
    var wrap = el('div', { class: 'bha-field' + (f.full ? ' full' : '') + (f.t === 'checkbox' ? ' check' : ''), 'data-key': f.k });
    var lab = el('label', { for: id, text: f.l });
    if (f.t === 'checkbox') { wrap.appendChild(input); wrap.appendChild(lab); } else { wrap.appendChild(lab); wrap.appendChild(input); }
    if (f.h) { var hid = id + '-hint'; wrap.appendChild(el('span', { class: 'bha-hint', id: hid, text: f.h })); input.setAttribute('aria-describedby', hid); }
    if (f.upload) wrap.appendChild(buildUploader(f.upload, input));
    if (f.preview) wrap.appendChild(buildPreview(f.preview, input));
    var eid = 'bha-e-' + f.k; wrap.appendChild(el('span', { class: 'bha-err', id: eid, 'aria-live': 'polite' })); input.setAttribute('aria-describedby', (input.getAttribute('aria-describedby') ? input.getAttribute('aria-describedby') + ' ' : '') + eid); return wrap;
  }
  function collect(K, creating) {
    var body = {};
    K.fields.forEach(function (f) {
      var n = $('bha-f-' + f.k); if (!n) return; var v;
      if (f.t === 'checkbox') v = n.checked; else if (f.t === 'lines') v = n.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
      else if (f.t === 'number') v = n.value === '' ? null : Number(n.value); else v = n.value.trim();
      if (!creating && f.t === 'select' && v === '' ) return; body[f.k] = v;
    });
    return body;
  }
  function openForm(item) {
    var K = KINDS[kind]; current = item || null; sessionUploads = []; lastSaved = null; var ov = $('bha-modal'); ov.textContent = '';
    var form = el('form', { class: 'bha-form', novalidate: 'novalidate' }); var grid = el('div', { class: 'bha-grid' });
    if (kind === 'opportunities' && item && item.legacy) form.appendChild(el('p', { class: 'bha-legacy', role: 'note' }, [el('strong', { text: 'À compléter : ' }), 'cette offre n\'a pas de lien de candidature https. Elle reste visible sans bouton « Postuler » ; ajoute le lien ci-dessous pour pouvoir la republier. L\'ancien e-mail n\'est plus jamais affiché aux étudiants.']));
    K.fields.forEach(function (f) { if (f.showIf && !f.showIf(item)) return; if (f.sec) grid.appendChild(el('h3', { class: 'bha-sec', text: f.sec })); grid.appendChild(field(f, K, item)); }); form.appendChild(grid);
    if (!item && kind === 'events') { var sv = el('select', { id: 'bha-f-status' }, [el('option', { value: 'draft', text: 'Brouillon (invisible sur le site)' }), el('option', { value: 'published', text: 'Publié (visible sur le site dès l’enregistrement)' })]); form.appendChild(el('div', { class: 'bha-field full' }, [el('label', { for: 'bha-f-status', text: 'Statut' }), sv])); }
    else if (!item) { var st = el('select', { id: 'bha-f-status' }, [el('option', { value: 'draft', text: 'Enregistrer en brouillon' }), el('option', { value: 'pending_review', text: 'Enregistrer en attente de relecture' })]); form.appendChild(el('div', { class: 'bha-field full' }, [el('label', { for: 'bha-f-status', text: 'Statut initial (la publication est une étape séparée)' }), st])); }
    var msg = el('p', { class: 'bha-msg', role: 'alert' }); var save = el('button', { type: 'submit', class: 'btn btn-primary', text: item ? 'Enregistrer' : 'Créer' }); var cancel = btn('Annuler', 'btn btn-secondary', closeForm);
    form.appendChild(msg); form.appendChild(el('div', { class: 'bha-foot' }, [cancel, save]));
    form.addEventListener('submit', async function (ev) {
      ev.preventDefault(); msg.textContent = ''; ov.querySelectorAll('.bha-err').forEach(function (n) { n.textContent = ''; }); ov.querySelectorAll('.bha-field.has-error').forEach(function (w) { w.classList.remove('has-error'); var c = w.querySelector('[aria-invalid]'); if (c) c.removeAttribute('aria-invalid'); }); save.disabled = true;
      try {
        var body = collect(K, !item); var wantPublished = false; if (!item) { wantPublished = $('bha-f-status').value === 'published'; body.status = wantPublished ? 'draft' : $('bha-f-status').value; } // an event is always created as a draft, then published in a separate, validated call
        var saved = await call(K.path + (item ? '/' + item.id : ''), item ? 'PUT' : 'POST', body); lastSaved = body;
        if (wantPublished) { try { await call(K.path + '/' + saved.data.id + '/status', 'PATCH', { status: 'published' }); } catch (pe) { toast('Créé en brouillon, mais non publié : ' + pe.message, 'error'); closeForm(); load(); return; } }
        toast(item ? 'Modifications enregistrées.' : (wantPublished ? 'Événement créé et publié.' : 'Entrée créée.'), 'success'); closeForm(); load();
      } catch (e) {
        msg.textContent = e.message; if (e.fields) Object.keys(e.fields).forEach(function (k) { var box = ov.querySelector('.bha-field[data-key="' + k + '"]'); var w = box && box.querySelector('.bha-err'); if (w) { w.textContent = e.fields[k]; box.classList.add('has-error'); var c = box.querySelector('input, select, textarea'); if (c) c.setAttribute('aria-invalid', 'true'); } });
      } finally { save.disabled = false; }
    });
    var sheet = el('div', { class: 'bha-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'bha-title' }, [el('h2', { id: 'bha-title', text: item ? (kind === 'events' ? 'Modifier l’événement' : 'Modifier l’opportunité') : (kind === 'events' ? 'Nouvel événement' : 'Nouvelle opportunité') }), form]);
    ov.appendChild(sheet); ov.classList.add('open'); var first = ov.querySelector('input, textarea, select'); if (first) first.focus();
  }
  // ---------- preview: the exact public view computed by the server (GET /admin/opportunities answers `preview`), shown as the students will see it. Nothing here is published or sent anywhere. ----------
  var ARR = [['on_site', 'Sur site'], ['hybrid', 'Hybride'], ['remote', 'À distance']];
  function previewNote(item, p) {
    if (p.state === 'closed') return 'Cette opportunité est clôturée : la page reste accessible, avec la mention « clôturée » et sans bouton de candidature.';
    if (p.state === 'expired') return 'La date limite est passée : la page affiche « expirée » et le bouton de candidature est retiré.';
    if (p.applyStatus === 'pending') return 'Aucun lien de candidature https : aucun bouton « Postuler » n\'est affiché ("lien en cours de mise à jour").';
    return item.status === 'published' ? 'Voici la page publique actuelle.' : 'Cette opportunité n\'est pas encore publiée : voici comment elle apparaîtrait.';
  }
  function openPreview(item) {
    var p = item.preview; if (!p) { toast('Aperçu indisponible.', 'error'); return; }
    var ov = $('bha-modal'); ov.textContent = '';
    var where = [label(CITY, p.city), p.remote && !p.city ? 'À distance' : '', label(ARR, p.workArrangement), p.duration].filter(Boolean).join(' · ');
    var listOf = function (title, items) { return items && items.length ? el('div', { class: 'bha-pv-sec' }, [el('h4', { text: title }), el('ul', null, items.map(function (t) { return el('li', { text: t }); }))]) : null; };
    var url = typeof p.applicationUrl === 'string' && /^https:\/\/[^\s]+$/i.test(p.applicationUrl) ? p.applicationUrl : '';
    var action = url ? el('a', { class: 'btn btn-primary btn-sm', href: url, target: '_blank', rel: 'noopener noreferrer', text: 'Tester le lien de candidature ↗' }) : el('button', { type: 'button', class: 'btn btn-secondary btn-sm', disabled: 'disabled', text: 'Pas de bouton de candidature' });
    var body = el('div', { class: 'bha-pv' }, [
      el('p', { class: 'bha-pv-org', text: p.organizationName + (p.publisherType === 'partner' ? ' · Partenaire' : '') }), el('h3', { text: p.title }), where ? el('p', { class: 'bha-pv-meta', text: where }) : null,
      p.sourceName && p.sourceName !== p.organizationName ? el('p', { class: 'bha-pv-meta', text: 'Source de l\'offre : ' + p.sourceName }) : null, p.applicationDeadline ? el('p', { class: 'bha-pv-meta', text: 'Date limite : ' + p.applicationDeadline }) : null,
      el('div', { class: 'bha-pv-desc', text: p.description || '' }), listOf('Missions', p.responsibilities), listOf('Profil recherché', (p.requirements || []).concat(p.qualifications || [])), listOf('Avantages', p.benefits),
      el('div', { class: 'bha-pv-act' }, [action, el('span', { class: 'bha-hint', text: 'Les étudiants voient « Postuler sur le site officiel ↗ » : ils candidatent chez l\'organisation, jamais sur RoastMyDorm.' })]),
    ]);
    var close = btn('Fermer', 'btn btn-secondary', closeForm);
    var sheet = el('div', { class: 'bha-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'bha-title' }, [el('h2', { id: 'bha-title', text: 'Aperçu : ce que verront les étudiants' }), el('p', { class: 'bha-prev-sum', role: 'note', text: previewNote(item, p) }), body, el('div', { class: 'bha-foot' }, [close])]);
    ov.appendChild(sheet); ov.classList.add('open'); close.focus();
  }
  function closeForm() { var keep = lastSaved ? posterNames(lastSaved) : []; lastSaved = null; cleanupUploads(keep); var ov = $('bha-modal'); ov.classList.remove('open'); ov.textContent = ''; current = null; }

  function setKind(k) {
    var page = $('beyond-page');
    var oppSubs = k === 'oppsubmissions' && !!window.AdminOpportunitySubmissions;
    if (page) page.classList.toggle('beyond-page--subs', oppSubs);
    if (oppSubs) { document.querySelectorAll('[data-bha-tab]').forEach(function (b) { var on = b.getAttribute('data-bha-tab') === 'oppsubmissions'; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); }); window.AdminOpportunitySubmissions.open(); return; }
    var subs = k === 'submissions' && !!window.AdminEventSubmissions; // 3rd tab: public event submissions (js/admin-event-submissions.js)
    if (page) page.classList.toggle('beyond-page--subs', subs);
    if (subs) { document.querySelectorAll('[data-bha-tab]').forEach(function (b) { var on = b.getAttribute('data-bha-tab') === 'submissions'; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); }); window.AdminEventSubmissions.open(); return; }
    if (k === 'submissions') k = 'events';
    kind = k; pageNo = 1; filters = EMPTY_FILTERS(); $('bha-search').value = ''; $('bha-status').value = ''; syncExtra();
    document.querySelectorAll('[data-bha-tab]').forEach(function (b) { var on = b.getAttribute('data-bha-tab') === k; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
    var h = $('bha-heading'); if (h) h.textContent = KINDS[k].heading; var sp = $('bha-sub'); if (sp) sp.textContent = KINDS[k].sub;
    var sel = $('bha-status'); sel.textContent = ''; sel.appendChild(el('option', { value: '', text: 'Tous les statuts' })); KINDS[k].statuses.forEach(function (x) { sel.appendChild(el('option', { value: x, text: STATUS[x][0] })); }); sel.value = '';
    $('bha-main-col').textContent = KINDS[k].mainCol; $('bha-date-col').textContent = KINDS[k].dateCol; $('bha-new').textContent = k === 'events' ? 'Ajouter un événement' : 'Nouvelle opportunité'; load();
  }
  // ---------- extra filters of the opportunities tab (built here: the dashboard page only has the search box and the status select): organisation, group, sort, "À compléter" ----------
  function ensureExtra() {
    if ($('bha-extra')) return; var anchor = $('bha-status'); if (!anchor || !anchor.parentNode) return;
    var company = el('input', { type: 'text', id: 'bha-company', class: 'filter-select bha-company', placeholder: 'Organisation…', 'aria-label': 'Filtrer par organisation', maxlength: '80' });
    var group = el('select', { id: 'bha-group', class: 'filter-select', 'aria-label': 'Catégorie : stages, emplois, programmes, autres' }, [el('option', { value: '', text: 'Toutes les catégories' })].concat(KINDS.opportunities.groups.map(function (g) { return el('option', { value: g[0], text: g[1] }); })));
    var sort = el('select', { id: 'bha-sort', class: 'filter-select', 'aria-label': 'Trier par' }, [['', 'Tri : dernière modification'], ['published:desc', 'Plus récemment publiées'], ['deadline:asc', 'Date limite la plus proche'], ['title:asc', 'Titre A → Z']].map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
    var legacy = el('input', { type: 'checkbox', id: 'bha-legacy' }); var legacyLab = el('label', { class: 'bha-legacy-filter', for: 'bha-legacy' }, [legacy, ' À compléter']);
    var box = el('div', { id: 'bha-extra', class: 'bha-extra', hidden: 'hidden' }, [company, group, sort, legacyLab]); anchor.parentNode.appendChild(box);
    var again = function () { pageNo = 1; load(); };
    company.addEventListener('input', function () { clearTimeout(debounce); debounce = setTimeout(function () { filters.company = company.value.trim(); again(); }, 300); });
    group.addEventListener('change', function () { filters.group = group.value; again(); }); sort.addEventListener('change', function () { filters.sort = sort.value; again(); }); legacy.addEventListener('change', function () { filters.legacy = legacy.checked; again(); });
  }
  function syncExtra() {
    var box = $('bha-extra'); if (!box) return; box.hidden = kind !== 'opportunities';
    $('bha-company').value = ''; $('bha-group').value = ''; $('bha-sort').value = ''; $('bha-legacy').checked = false;
  }
  var wired = false;
  function wire() {
    if (wired) return; wired = true; ensureExtra();
    document.querySelectorAll('[data-bha-tab]').forEach(function (b) { b.addEventListener('click', function () { setKind(b.getAttribute('data-bha-tab')); }); });
    $('bha-search').addEventListener('input', function () { clearTimeout(debounce); debounce = setTimeout(function () { filters.q = $('bha-search').value.trim(); pageNo = 1; load(); }, 300); });
    $('bha-status').addEventListener('change', function () { filters.status = $('bha-status').value; pageNo = 1; load(); });
    $('bha-new').addEventListener('click', function () { openForm(null); });
    $('bha-prev').addEventListener('click', function () { if (pageNo > 1) { pageNo -= 1; load(); } }); $('bha-next').addEventListener('click', function () { pageNo += 1; load(); });
    $('bha-modal').addEventListener('click', function (ev) { if (ev.target === $('bha-modal')) closeForm(); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && $('bha-modal').classList.contains('open')) closeForm(); });
  }
  async function blob(path, retried) { // an authenticated binary read (the private poster of a submission): refreshes the session once like call()
    var res = await fetch(API_BASE_URL + path, { headers: { Authorization: 'Bearer ' + state.accessToken } });
    if (res.status === 401 && !retried && window.apiRequest) { await window.apiRequest('/admin/dashboard'); return blob(path, true); }
    if (!res.ok) throw new Error('introuvable'); return res.blob();
  }
  window.AdminBeyond = { load: function () { wire(); setKind(kind); if (window.AdminEventSubmissions) window.AdminEventSubmissions.badge(); if (window.AdminOpportunitySubmissions) window.AdminOpportunitySubmissions.badge(); }, call: call, blob: blob };
})();
