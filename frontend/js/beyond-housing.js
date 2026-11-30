/**
 * Beyond Housing - discovery pages (/events and /opportunities). One script, configured by the page: BeyondHousing.init('events' | 'opportunities').
 * Reads only the public, read-only APIs (GET /api/events, GET /api/opportunities); nothing is written. Every value coming from the API is inserted with textContent / setAttribute
 * (never innerHTML) and links are only ever http(s) or mailto:, so a stored value cannot inject markup or a javascript: URL. Registration and application links are the exact
 * URLs or e-mail addresses supplied by the organizer; none is ever generated here.
 * Student-life pages (opts.studentLife, i.e. /evenements-etudiants) show a gallery of event POSTERS; a click opens a dialog built from the list data already loaded (no request per event,
 * no event URL, no #slug). Two independent actions: "S'inscrire maintenant" (the organizer's own https link) and "Contacter l'organisateur" (wa.me link built from the organizer's WhatsApp number).
 */
(function () {
  'use strict';
  var API = ['localhost', '127.0.0.1', ''].indexOf(location.hostname) !== -1 ? 'http://localhost:5000/api' : 'https://www.roastmydorm.com/api';
  var CITY = { casablanca: 'Casablanca', rabat: 'Rabat', marrakech: 'Marrakech', settat: 'Settat', other: 'Autre ville' };
  var ORG_TYPE = { association: 'Association', university: 'Université / établissement', agency: 'Agence événementielle', student_organization: 'Organisation étudiante', other: 'Organisateur' };
  var CONF = {
    events: {
      endpoint: '/events', icon: 'fa-calendar-days', plural: 'événements', singular: 'événement', emptyTitle: 'Aucun événement publié pour le moment',
      emptyText: 'Les événements apparaissent ici dès qu\'ils sont validés par l\'équipe.', mailSubject: 'Je souhaite proposer un événement',
      categories: { gala: 'Galas étudiants', party: 'Soirées & fêtes', excursion: 'Excursions', activity: 'Activités', volunteering: 'Bénévolat & volontariat' },
    },
    opportunities: {
      endpoint: '/opportunities', icon: 'fa-briefcase', plural: 'opportunités', singular: 'opportunité', emptyTitle: 'Aucune opportunité publiée pour le moment',
      emptyText: 'Les opportunités apparaissent ici dès qu\'elles sont validées par l\'équipe.', mailSubject: 'Je souhaite proposer une opportunité',
      categories: { internship: 'Stages', student_job: 'Jobs étudiants', scholarship: 'Bourses d\'études', training: 'Formations', volunteering: 'Volontariat', exchange: 'Échanges', professional: 'Opportunités professionnelles' },
      types: { internship: 'Stage', part_time: 'Temps partiel', full_time: 'Temps plein', fixed_term: 'CDD', freelance: 'Freelance', scholarship: 'Bourse', program: 'Programme', volunteer: 'Bénévolat', other: 'Autre' },
    },
  };

  // ---------- safe helpers ----------
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'text') n.textContent = props[k]; else if (k === 'class') n.className = props[k]; else if (props[k] !== undefined && props[k] !== null && props[k] !== false) n.setAttribute(k, props[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function icon(cls) { return el('i', { class: 'fa-solid ' + cls, 'aria-hidden': 'true' }); }
  function safeLink(u) { return typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u) ? u : ''; }
  function safeImg(u) { return typeof u === 'string' && (/^https:\/\/[^\s]+$/i.test(u) || /^\/(images|uploads)\/[A-Za-z0-9_./%-]+$/.test(u)) && u.indexOf('..') === -1 ? u : ''; }
  function safeMail(u) { return typeof u === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(u) ? u : ''; }
  function day(str) { var d = typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(str + 'T00:00:00Z') : null; return d && !isNaN(d) ? d : null; }
  function fmtDay(str, long) { var d = day(str); return d ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: long ? 'long' : undefined, day: 'numeric', month: long ? 'long' : 'short', year: 'numeric' }).format(d) : ''; }
  function fmtStamp(iso) { var d = iso ? new Date(iso) : null; return d && !isNaN(d) ? new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(d) : ''; }
  function initials(name) { return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?'; }
  function when(e) { var s = fmtDay(e.startDate, true); if (e.endDate && e.endDate !== e.startDate) s = fmtDay(e.startDate) + ' → ' + fmtDay(e.endDate); if (e.startTime) s += ' · ' + e.startTime + (e.endTime ? '–' + e.endTime : ''); return s; }
  function price(e) {
    var p = e.isFree ? 'Gratuit' : (e.priceAmount > 0 ? e.priceAmount + ' MAD' : ''); if (e.priceNote) p = p ? p + ' · ' + e.priceNote : e.priceNote; return p || 'Prix non précisé';
  }
  function where(e) { var c = e.city && CITY[e.city] ? CITY[e.city] : ''; return [e.venue, c].filter(Boolean).join(', '); }
  // Pictogram of each student-life category (used only when a page asks for the category styling, see opts.studentLife).
  var CAT_ICON = { gala: 'fa-champagne-glasses', party: 'fa-music', excursion: 'fa-person-hiking', activity: 'fa-palette', volunteering: 'fa-hand-holding-heart' };
  function cover(item, kindIcon, tagText, stateText, catKey) {
    var styled = catKey && CAT_ICON[catKey];
    var c = el('div', { class: 'bh-cover' + (styled ? ' bh-cat-' + catKey : '') }, [icon(styled ? CAT_ICON[catKey] : kindIcon)]);
    var src = safeImg(item.coverImage); if (src) { var im = el('img', { src: src, alt: '', loading: 'lazy' }); im.addEventListener('error', function () { im.remove(); }); c.appendChild(im); }
    if (tagText) c.appendChild(el('span', { class: 'bh-tag', text: tagText })); if (stateText) c.appendChild(el('span', { class: 'bh-state', text: stateText }));
    return c;
  }
  function metaLi(ic, text) { return text ? el('li', null, [icon(ic), el('span', { text: text })]) : null; }

  function init(kind, opts) {
    var C = CONF[kind]; if (!C) return;
    var SL = !!(opts && opts.studentLife); // optional: category colours/pictograms and a registration line on the cards (the /evenements-etudiants page); /events keeps its original look
    var OPEN_LABEL = opts && typeof opts.openLabel === 'string' && opts.openLabel.length <= 40 ? opts.openLabel : 'Voir les détails'; // optional wording of the card button; the default keeps /events and /opportunities unchanged
    var $ = function (id) { return document.getElementById(id); };
    var els = { q: $('bhSearch'), cats: $('bhCats'), city: $('bhCity'), extra: $('bhExtra'), count: $('bhCount'), grid: $('bhGrid'), more: $('bhMore'), modal: $('bhModal') };
    var st = { q: '', category: '', city: '', free: false, remote: false, type: '', page: 1, pages: 1, total: 0 };
    var ctl = null; var debounce = null; var lastFocus = null; var cache = {};
    if (SL && kind === 'events') els.grid.classList.add('ev-poster-grid'); // posters instead of text cards

    // ----- state <-> address (shareable, no personal data) -----
    (function readUrl() {
      var p = new URLSearchParams(location.search);
      st.q = (p.get('q') || '').slice(0, 80); if (C.categories[p.get('category')]) st.category = p.get('category'); if (CITY[p.get('city')]) st.city = p.get('city');
      if (kind === 'events') st.free = p.get('free') === 'true'; else { st.remote = p.get('remote') === 'true'; if (C.types[p.get('type')]) st.type = p.get('type'); }
    })();
    function writeUrl() {
      var p = new URLSearchParams(); if (st.q) p.set('q', st.q); if (st.category) p.set('category', st.category); if (st.city) p.set('city', st.city);
      if (st.free) p.set('free', 'true'); if (st.remote) p.set('remote', 'true'); if (st.type) p.set('type', st.type);
      var s = p.toString(); try { history.replaceState(null, '', location.pathname + (s ? '?' + s : '') + location.hash); } catch (e) { /* ignore */ }
    }

    // ----- controls -----
    els.q.value = st.q;
    function chip(value, label) {
      var b = el('button', { type: 'button', class: 'bh-chip' + (SL && value ? ' bh-chip--cat bh-cat-' + value : ''), 'aria-pressed': String(st.category === value), 'data-v': value, text: label });
      b.addEventListener('click', function () { st.category = value; renderChips(); reload(); }); return b;
    }
    function renderChips() { els.cats.textContent = ''; els.cats.appendChild(chip('', 'Tous')); Object.keys(C.categories).forEach(function (k) { els.cats.appendChild(chip(k, C.categories[k])); }); }
    renderChips();
    els.city.appendChild(el('option', { value: '', text: 'Toutes les villes' })); Object.keys(CITY).forEach(function (k) { els.city.appendChild(el('option', { value: k, text: CITY[k] })); }); els.city.value = st.city;
    els.city.addEventListener('change', function () { st.city = els.city.value; reload(); });
    if (kind === 'events') {
      var free = el('input', { type: 'checkbox', id: 'bhFree' }); free.checked = st.free; free.addEventListener('change', function () { st.free = free.checked; reload(); });
      els.extra.appendChild(el('label', { class: 'bh-toggle', for: 'bhFree' }, [free, 'Gratuit uniquement']));
    } else {
      var remote = el('input', { type: 'checkbox', id: 'bhRemote' }); remote.checked = st.remote; remote.addEventListener('change', function () { st.remote = remote.checked; reload(); });
      els.extra.appendChild(el('label', { class: 'bh-toggle', for: 'bhRemote' }, [remote, 'À distance']));
      var type = el('select', { class: 'bh-select', 'aria-label': 'Type d\'opportunité', id: 'bhType' }, [el('option', { value: '', text: 'Tous les types' })]);
      Object.keys(C.types).forEach(function (k) { type.appendChild(el('option', { value: k, text: C.types[k] })); }); type.value = st.type; type.addEventListener('change', function () { st.type = type.value; reload(); }); els.extra.appendChild(type);
    }
    els.q.addEventListener('input', function () { clearTimeout(debounce); debounce = setTimeout(function () { st.q = els.q.value.trim().slice(0, 80); reload(); }, 300); });
    $('bhSearchForm').addEventListener('submit', function (ev) { ev.preventDefault(); clearTimeout(debounce); st.q = els.q.value.trim().slice(0, 80); reload(); });

    // ----- list -----
    function hasFilters() { return !!(st.q || st.category || st.city || st.free || st.remote || st.type); }
    function query(page) {
      var p = new URLSearchParams(); p.set('page', String(page)); p.set('limit', '12'); if (st.q) p.set('q', st.q); if (st.category) p.set('category', st.category); if (st.city) p.set('city', st.city);
      if (st.free) p.set('free', 'true'); if (st.remote) p.set('remote', 'true'); if (st.type) p.set('type', st.type); return p.toString();
    }
    function skeleton() { els.grid.textContent = ''; for (var i = 0; i < 6; i += 1) els.grid.appendChild(el('div', { class: 'bh-skel', 'aria-hidden': 'true' })); }
    function reload() { st.page = 1; writeUrl(); load(false); }
    function load(append) {
      if (ctl) ctl.abort(); ctl = new AbortController(); var my = ctl;
      if (!append) skeleton(); els.more.textContent = '';
      fetch(API + C.endpoint + '?' + query(st.page), { signal: my.signal, headers: { Accept: 'application/json' } })
        .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
        .then(function (body) {
          if (my !== ctl) return; st.pages = body.pagination.pages; st.total = body.pagination.total; if (!append) els.grid.textContent = '';
          body.data.forEach(function (item) { cache[item.slug] = item; els.grid.appendChild(kind === 'events' ? (SL ? posterCard(item) : eventCard(item)) : oppCard(item)); });
          renderCount(); renderMore();
          if (!st.total) renderEmpty();
        })
        .catch(function (err) {
          if (err && err.name === 'AbortError') return;
          els.grid.textContent = ''; els.count.textContent = '';
          var retry = el('button', { type: 'button', class: 'bh-btn', text: 'Réessayer' }); retry.addEventListener('click', function () { load(false); });
          els.grid.appendChild(el('div', { class: 'bh-empty', role: 'alert', style: 'grid-column:1/-1' }, [el('h2', { text: 'Impossible de charger la liste' }), el('p', { text: 'Vérifiez votre connexion puis réessayez.' }), retry]));
        });
    }
    function renderCount() { els.count.textContent = st.total ? st.total + ' ' + (st.total > 1 ? C.plural : C.singular) : ''; }
    function renderMore() {
      els.more.textContent = ''; if (st.page >= st.pages) return;
      var b = el('button', { type: 'button', class: 'bh-btn bh-btn--ghost', text: 'Voir plus' }); b.addEventListener('click', function () { st.page += 1; load(true); }); els.more.appendChild(b);
    }
    function renderEmpty() {
      els.grid.textContent = ''; var box = el('div', { class: 'bh-empty', style: 'grid-column:1/-1' });
      if (hasFilters()) {
        box.appendChild(el('h2', { text: 'Aucun résultat pour ces filtres' })); var reset = el('button', { type: 'button', class: 'bh-btn bh-btn--ghost', text: 'Réinitialiser les filtres' });
        reset.addEventListener('click', function () { st.q = ''; st.category = ''; st.city = ''; st.free = false; st.remote = false; st.type = ''; location.href = location.pathname; }); box.appendChild(reset);
      } else {
        box.appendChild(el('h2', { text: C.emptyTitle })); box.appendChild(el('p', { text: C.emptyText }));
        box.appendChild(el('p', null, ['Vous proposez des ' + C.plural + ' ? ', el('a', { href: kind === 'opportunities' ? '/proposer-une-opportunite' : '/proposer-un-evenement', text: 'Proposez-les ici' }), '.']));
      }
      els.grid.appendChild(box);
    }

    // ----- cards -----
    function openBtn(item) { var b = el('button', { type: 'button', class: 'bh-btn bh-btn--ghost', 'aria-label': OPEN_LABEL + ' : ' + item.title, text: OPEN_LABEL }); b.addEventListener('click', function () { openDetail(item.slug, b); }); return b; }
    // Registration information shown on the card, from the list fields only (the contact e-mail belongs to the detail view). No link is generated here.
    function regLine(e) {
      if (e.registrationClosed) return 'Inscriptions closes';
      if (safeLink(e.registrationUrl)) return 'Inscription en ligne chez l\'organisateur';
      var info = String(e.registrationInfo || '').replace(/\s+/g, ' ').trim(); // the text typed by the administrator, shortened for the card
      if (info) return 'Inscription : ' + (info.length > 90 ? info.slice(0, 87) + '…' : info);
      return ''; // nothing was provided: the card says nothing rather than inventing something
    }
    function eventCard(e) {
      return el('article', { class: 'bh-item' }, [
        cover(e, C.icon, C.categories[e.category], e.registrationClosed ? 'Inscriptions closes' : '', SL ? e.category : ''),
        el('div', { class: 'bh-body' }, [
          el('h2', { text: e.title }), el('div', { class: 'bh-org', text: e.organizerName + ' · ' + (ORG_TYPE[e.organizerType] || '') }),
          el('ul', { class: 'bh-meta' }, [metaLi('fa-clock', when(e)), metaLi('fa-location-dot', where(e)), metaLi('fa-ticket', price(e)), e.registrationDeadline ? metaLi('fa-hourglass-half', 'Inscription jusqu\'au ' + fmtDay(e.registrationDeadline)) : null, SL ? metaLi('fa-clipboard-check', regLine(e)) : null]),
          el('p', { class: 'bh-sum', text: e.summary }), el('div', { class: 'bh-actions' }, [openBtn(e)]),
        ]),
      ]);
    }
    function oppCard(o) {
      var logo = el('span', { class: 'bh-logo' }, [initials(o.organizationName)]); var lg = safeImg(o.organizationLogo);
      if (lg) { var im = el('img', { src: lg, alt: '', loading: 'lazy' }); im.addEventListener('error', function () { im.remove(); logo.textContent = initials(o.organizationName); }); logo.textContent = ''; logo.appendChild(im); }
      var place = o.remote ? (o.city ? CITY[o.city] + ' · à distance' : 'À distance') : (CITY[o.city] || '');
      return el('article', { class: 'bh-item' }, [
        el('div', { class: 'bh-body' }, [
          el('span', { class: 'bh-badge', style: 'align-self:flex-start;font-size:.68rem', text: C.categories[o.category] || '' }),
          el('h2', { text: o.title }), el('div', { class: 'bh-org' }, [logo, el('span', { text: o.organizationName })]),
          el('ul', { class: 'bh-meta' }, [metaLi('fa-location-dot', place), metaLi('fa-file-contract', C.types[o.opportunityType] || ''), metaLi('fa-hourglass-half', o.duration), o.publishedAt ? metaLi('fa-calendar-plus', 'Publiée le ' + fmtStamp(o.publishedAt)) : null, o.applicationDeadline ? metaLi('fa-flag-checkered', 'Candidature avant le ' + fmtDay(o.applicationDeadline)) : null]),
          el('p', { class: 'bh-sum', text: o.summary }), el('div', { class: 'bh-actions' }, [openBtn(o)]),
        ]),
      ]);
    }

    // ----- poster gallery + details dialog (studentLife pages only: one page, no event URL; everything comes from the list data already loaded) -----
    var zoomEl = null; var scrollCueUpdate = null;
    window.addEventListener('resize', function () { if (scrollCueUpdate) scrollCueUpdate(); });
    function iconB(cls) { return el('i', { class: 'fa-brands ' + cls, 'aria-hidden': 'true' }); }
    function httpsLink(u) { // registration destinations: https only, no credentials in the address (same rule as the API)
      if (typeof u !== 'string' || !/^https:\/\/[^\s]+$/i.test(u)) return '';
      try { var p = new URL(u); return p.protocol === 'https:' && p.hostname && !p.username && !p.password ? u : ''; } catch (e) { return ''; }
    }
    function waDigits(v) { // the API already sends normalized international digits; checked again here, never guessed
      if (typeof v !== 'string' || !/^[1-9]\d{7,14}$/.test(v)) return '';
      if (v.indexOf('212') === 0 && !/^212[5-8]\d{8}$/.test(v)) return '';
      return v;
    }
    function waLink(e) {
      var n = waDigits(e.organizerWhatsapp); if (!n) return '';
      var msg = 'Bonjour, j\'ai découvert votre événement « ' + e.title + ' » sur RoastMyDorm et je souhaiterais avoir plus d\'informations pour participer. Est-ce qu\'il reste des places disponibles ? Merci !';
      return 'https://wa.me/' + n + '?text=' + encodeURIComponent(msg);
    }
    function fallbackPoster(e) {
      var k = CAT_ICON[e.category] ? e.category : '';
      return el('div', { class: 'ev-fallback' + (k ? ' bh-cat-' + k : '') }, [el('span', { class: 'ev-fb-badge' }, [icon(CAT_ICON[k] || 'fa-calendar-days')]), el('span', { class: 'ev-fb-cat', text: C.categories[e.category] || 'Événement' }), el('span', { class: 'ev-fb-title', text: e.title })]);
    }
    // The poster image, or a designed placeholder when there is none (or when it fails to load): never a broken image.
    function posterImage(e, lazy) {
      var src = safeImg(e.coverImage); if (!src) return fallbackPoster(e);
      var box = el('span', { class: 'ev-img' }); var im = el('img', { src: src, alt: 'Affiche de l\'événement : ' + e.title, decoding: 'async', loading: lazy ? 'lazy' : undefined });
      im.addEventListener('error', function () { box.textContent = ''; box.appendChild(fallbackPoster(e)); }); box.appendChild(im); return box;
    }
    function posterCard(e) {
      var k = CAT_ICON[e.category] ? e.category : '';
      var frame = el('span', { class: 'ev-frame' }, [posterImage(e, true), el('span', { class: 'ev-tag' + (k ? ' bh-cat-' + k : '') }, [C.categories[e.category] || '']), e.registrationClosed ? el('span', { class: 'ev-state', text: 'Inscriptions closes' }) : null]);
      var sub = [fmtDay(e.startDate), CITY[e.city] || ''].filter(Boolean).join(' · ');
      var b = el('button', { type: 'button', class: 'ev-poster', 'aria-haspopup': 'dialog', 'aria-label': 'Voir l\'affiche et les détails : ' + e.title }, [frame, el('span', { class: 'ev-pmeta' }, [el('span', { class: 'ev-ptitle', text: e.title }), sub ? el('span', { class: 'ev-pwhen', text: sub }) : null])]);
      b.addEventListener('click', function () { openPoster(e, b); });
      return el('article', { class: 'ev-card' }, [b]);
    }
    function fact(ic, label, value) { return value ? el('div', { class: 'ev-fact' }, [el('dt', null, [icon(ic), el('span', { text: label })]), el('dd', { text: value })]) : null; }
    function closeZoom() { if (!zoomEl) return; zoomEl.remove(); zoomEl = null; var z = els.modal.querySelector('.ev-zoom-btn'); if (z) z.focus(); }
    function zoomPoster(e) {
      var src = safeImg(e.coverImage); if (!src || zoomEl) return;
      var close = el('button', { type: 'button', class: 'bh-close ev-zoom-close', 'aria-label': 'Fermer l\'affiche agrandie' }, [icon('fa-xmark')]); close.addEventListener('click', function (ev) { ev.stopPropagation(); closeZoom(); });
      zoomEl = el('div', { class: 'ev-zoom', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Affiche en grand : ' + e.title }, [el('img', { src: src, alt: 'Affiche de l\'événement : ' + e.title }), close]);
      zoomEl.addEventListener('click', function (ev) { ev.stopPropagation(); closeZoom(); }); els.modal.appendChild(zoomEl); close.focus();
    }
    function posterSheet(e) {
      var k = CAT_ICON[e.category] ? e.category : '';
      var hasImg = !!safeImg(e.coverImage);
      var pBox = posterImage(e, false);
      var left;
      if (hasImg) { left = el('button', { type: 'button', class: 'ev-zoom-btn', 'aria-label': 'Agrandir l\'affiche' }, [pBox, el('span', { class: 'ev-zoom-hint' }, [icon('fa-magnifying-glass-plus'), 'Agrandir'])]); left.addEventListener('click', function () { if (pBox.querySelector('img')) zoomPoster(e); }); }
      else left = pBox;
      // facts: only what exists
      var startLine = fmtDay(e.startDate, true) + (e.startTime ? ' à ' + e.startTime : '');
      var endDay = e.endDate && e.endDate !== e.startDate ? e.endDate : '';
      var endLine = (endDay || e.endTime) ? (endDay ? fmtDay(endDay, true) : fmtDay(e.startDate, true)) + (e.endTime ? ' à ' + e.endTime : '') : '';
      var priceMain = e.isFree ? 'Gratuit' : (e.priceAmount > 0 ? e.priceAmount + ' MAD' : '');
      var facts = el('dl', { class: 'ev-facts' }, [fact('fa-calendar-day', e.endTime || endDay ? 'Début' : 'Date', startLine), fact('fa-flag-checkered', 'Fin', endLine), fact('fa-city', 'Ville', CITY[e.city] || ''), fact('fa-location-dot', 'Lieu', e.venue),
        fact('fa-ticket', 'Prix', priceMain || (e.priceNote ? e.priceNote : '')), priceMain ? fact('fa-circle-info', 'Détails du prix', e.priceNote) : null]);
      var summary = (e.summary || '').trim(); var desc = (e.description || '').trim();
      if (summary && desc && desc.indexOf(summary) === 0) summary = ''; // the list view falls back to the start of the description: do not show it twice
      var info = typeof e.registrationInfo === 'string' ? e.registrationInfo.trim() : '';
      var reg = String(e.registrationUrl || ''); var url = httpsLink(reg); var wa = waLink(e);
      var canRegister = !!url && !e.registrationClosed && !e.expired;
      var regKids = [];
      if (e.expired) regKids.push(el('div', { class: 'bh-note bh-note--warn', role: 'status', text: 'Cet événement est terminé.' }));
      else if (e.registrationClosed) regKids.push(el('div', { class: 'bh-note bh-note--warn', role: 'status', text: 'Inscriptions closes' }));
      if (info) regKids.push(el('div', { class: 'bh-desc', text: info }));
      if (e.registrationDeadline && !e.expired) regKids.push(el('p', { class: 'ev-deadline', text: (e.registrationClosed ? 'Date limite d\'inscription : ' : 'Inscriptions jusqu\'au ') + fmtDay(e.registrationDeadline, true) + (e.registrationClosed ? ' (dépassée)' : '') + '.' }));
      var actions = [];
      if (canRegister) actions.push(el('a', { class: 'bh-btn ev-btn-reg', href: url, target: '_blank', rel: 'noopener noreferrer' }, ['S\'inscrire maintenant', icon('fa-arrow-up-right-from-square')]));
      if (wa) actions.push(el('a', { class: 'bh-btn bh-btn--ghost ev-btn-wa', href: wa, target: '_blank', rel: 'noopener noreferrer' }, [iconB('fa-whatsapp'), 'Contacter l\'organisateur']));
      var scroll = el('div', { class: 'ev-sheet-scroll', tabindex: '-1' }, [el('div', { class: 'ev-sheet-grid' }, [
        el('div', { class: 'ev-sheet-poster' }, [left]),
        el('div', { class: 'ev-sheet-info' }, [
          el('span', { class: 'ev-cat-pill' + (k ? ' bh-cat-' + k : '') }, [k ? icon(CAT_ICON[k]) : null, C.categories[e.category] || '']),
          el('h2', { id: 'bhTitle', text: e.title }),
          el('div', { class: 'ev-org' }, [el('strong', { text: e.organizerName }), ORG_TYPE[e.organizerType] ? el('span', { text: ORG_TYPE[e.organizerType] }) : null]),
          facts, summary ? el('p', { class: 'ev-summary', text: summary }) : null, desc ? el('div', { class: 'bh-desc ev-desc', text: desc }) : null,
          regKids.length ? el('section', { class: 'ev-reg', 'aria-label': 'Inscription' }, [el('h3', { text: 'Inscription' })].concat(regKids)) : null,
        ]),
      ])]);
      var close = el('button', { type: 'button', class: 'bh-close', 'aria-label': 'Fermer' }, [icon('fa-xmark')]); close.addEventListener('click', closeModal);
      var bar = actions.length ? el('div', { class: 'ev-actionbar' }, actions) : null; // always visible under the scrolling content (a sibling of the scroll area: it can never cover the last section)
      var cue = el('button', { type: 'button', class: 'ev-scrollcue', 'aria-label': 'Voir la suite des détails de l\'événement' }, ['Voir les détails', icon('fa-chevron-down')]);
      var fade = el('span', { class: 'ev-fade', 'aria-hidden': 'true' }); var wrap = el('div', { class: 'ev-scroll-wrap' }, [scroll, fade, cue]);
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      function more() { var rem = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop; wrap.classList.toggle('has-more', rem > 12); wrap.classList.toggle('cue-on', rem > 12 && scroll.scrollTop < 24); } // fade while more content remains below; the scroll cue only before the first scroll
      scroll.addEventListener('scroll', more, { passive: true }); scrollCueUpdate = more; scroll.querySelectorAll('img').forEach(function (i) { i.addEventListener('load', more); }); setTimeout(more, 0); setTimeout(more, 400);
      cue.addEventListener('click', function () { scroll.scrollBy({ top: Math.round(scroll.clientHeight * 0.75), behavior: reduce ? 'auto' : 'smooth' }); scroll.focus({ preventScroll: true }); });
      return el('div', { class: 'bh-sheet ev-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'bhTitle' }, [close, wrap, bar]);
    }
    function openPoster(e, from) { if (from) lastFocus = from; els.modal.textContent = ''; zoomEl = null; els.modal.appendChild(posterSheet(e)); openModal(from); } // the poster that opened the dialog gets the focus back (a click does not focus a button in every browser)

    // ----- detail dialog -----
    function section(title, items) { if (!items || !items.length) return null; var ul = el('ul', { class: 'bh-list' }); items.forEach(function (t) { ul.appendChild(el('li', { text: t })); }); return el('div', null, [el('h3', { text: title }), ul]); }
    function ctaLinks(links) { var box = el('div', { class: 'bh-row', style: 'justify-content:flex-start' }); links.forEach(function (l) { box.appendChild(l); }); return box; }
    function extLink(url, label) { return el('a', { class: 'bh-btn', href: url, target: '_blank', rel: 'noopener noreferrer', text: label }); }
    function mailLink(addr, label) { return el('a', { class: 'bh-btn bh-btn--ghost', href: 'mailto:' + addr, text: label }); }
    function detailEvent(e) {
      var reg = [];
      var url = safeLink(e.registrationUrl); var mail = safeMail(e.contactEmail);
      var info = typeof e.registrationInfo === 'string' ? e.registrationInfo.trim() : ''; // written by the administrator: shown as plain text, with or without a link
      if (e.expired) reg.push(el('div', { class: 'bh-note bh-note--warn', text: 'Cet événement est terminé.' }));
      else if (e.registrationClosed) { reg.push(el('div', { class: 'bh-note bh-note--warn', text: 'Les inscriptions sont closes depuis le ' + fmtDay(e.registrationDeadline) + '.' })); if (info) reg.push(el('div', { class: 'bh-desc', text: info })); }
      else if (url || mail || info) {
        if (info) reg.push(el('div', { class: 'bh-desc', text: info }));
        var l = []; if (url) l.push(extLink(url, 'S\'inscrire sur le site de l\'organisateur')); if (mail) l.push(mailLink(mail, 'Contacter l\'organisateur (' + mail + ')')); if (l.length) reg.push(ctaLinks(l));
        if (e.registrationDeadline) reg.push(el('p', { class: 'bh-note', text: 'Date limite d\'inscription : ' + fmtDay(e.registrationDeadline, true) + '.' }));
      }
      else reg.push(el('div', { class: 'bh-note', text: 'L\'organisateur n\'a indiqué ni lien d\'inscription ni contact pour cet événement.' }));
      var gal = (e.gallery || []).map(safeImg).filter(Boolean); var g = gal.length ? el('div', { class: 'bh-gallery' }, gal.map(function (s) { var i = el('img', { src: s, alt: '', loading: 'lazy' }); i.addEventListener('error', function () { i.remove(); }); return i; })) : null;
      return [cover(e, C.icon, C.categories[e.category], e.expired ? 'Terminé' : '', SL ? e.category : ''), el('div', { class: 'bh-pad' }, [
        el('h2', { id: 'bhTitle', text: e.title }), el('div', { class: 'bh-org', text: 'Organisé par ' + e.organizerName + (ORG_TYPE[e.organizerType] ? ' (' + ORG_TYPE[e.organizerType] + ')' : '') }),
        el('ul', { class: 'bh-meta' }, [metaLi('fa-clock', when(e)), metaLi('fa-location-dot', where(e)), metaLi('fa-ticket', price(e))]),
        e.description ? el('div', { class: 'bh-desc', text: e.description }) : el('p', { class: 'bh-sum', text: e.summary }), g, el('h3', { text: 'Inscription' })].concat(reg))];
    }
    function detailOpp(o) {
      var url = safeLink(o.applicationUrl); var mail = safeMail(o.applicationEmail); var place = o.remote ? (o.city ? CITY[o.city] + ' · à distance' : 'À distance') : (CITY[o.city] || '');
      var how = [];
      if (o.expired) how.push(el('div', { class: 'bh-note bh-note--warn', text: 'La date limite de candidature est dépassée.' }));
      else { var l = []; if (url) l.push(extLink(url, 'Postuler sur le site de l\'organisation')); if (mail) l.push(mailLink(mail, 'Postuler par e-mail (' + mail + ')')); if (l.length) how.push(ctaLinks(l)); else how.push(el('div', { class: 'bh-note', text: 'Aucun moyen de candidature n\'est indiqué.' })); if (o.applicationDeadline) how.push(el('p', { class: 'bh-note', text: 'Candidature avant le ' + fmtDay(o.applicationDeadline, true) + '.' })); }
      var logo = el('span', { class: 'bh-logo' }, [initials(o.organizationName)]); var lg = safeImg(o.organizationLogo); if (lg) { var im = el('img', { src: lg, alt: '' }); im.addEventListener('error', function () { im.remove(); logo.textContent = initials(o.organizationName); }); logo.textContent = ''; logo.appendChild(im); }
      return [el('div', { class: 'bh-pad', style: 'padding-top:56px' }, [
        el('span', { class: 'bh-badge', style: 'align-self:flex-start', text: C.categories[o.category] || '' }), el('h2', { id: 'bhTitle', text: o.title }), el('div', { class: 'bh-org' }, [logo, el('span', { text: o.organizationName })]),
        el('ul', { class: 'bh-meta' }, [metaLi('fa-location-dot', place), metaLi('fa-file-contract', C.types[o.opportunityType] || ''), metaLi('fa-hourglass-half', o.duration ? 'Durée : ' + o.duration : ''), o.publishedAt ? metaLi('fa-calendar-plus', 'Publiée le ' + fmtStamp(o.publishedAt)) : null]),
        o.description ? el('div', { class: 'bh-desc', text: o.description }) : el('p', { class: 'bh-sum', text: o.summary }),
        section('Missions', o.responsibilities), section('Prérequis', o.requirements), section('Qualifications', o.qualifications), el('h3', { text: 'Comment postuler' })].concat(how))];
    }
    function openModal(from) {
      lastFocus = from || document.activeElement; els.modal.classList.add('open'); document.body.style.overflow = 'hidden';
      var c = els.modal.querySelector('.bh-close'); if (c) c.focus();
    }
    function closeModal() {
      els.modal.classList.remove('open'); document.body.style.overflow = ''; zoomEl = null; if (!SL) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ } }
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
    function renderSheet(item, loading) {
      els.modal.textContent = ''; var close = el('button', { type: 'button', class: 'bh-close', 'aria-label': 'Fermer' }, [icon('fa-xmark')]); close.addEventListener('click', closeModal);
      var body = loading ? [el('div', { class: 'bh-pad', style: 'padding-top:56px' }, [el('p', { text: 'Chargement…' })])] : (kind === 'events' ? detailEvent(item) : detailOpp(item));
      var sheet = el('div', { class: 'bh-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'bhTitle' }, [close].concat(body)); els.modal.appendChild(sheet);
    }
    function openDetail(slug, from) {
      if (from) lastFocus = from; var seed = cache[slug];
      renderSheet(seed || {}, !seed); openModal(); try { history.replaceState(null, '', location.pathname + location.search + '#' + slug); } catch (e) { /* ignore */ }
      fetch(API + C.endpoint + '/' + encodeURIComponent(slug), { headers: { Accept: 'application/json' } })
        .then(function (r) { if (r.status === 404) throw new Error('missing'); if (!r.ok) throw new Error('http'); return r.json(); })
        .then(function (b) { if (els.modal.classList.contains('open')) { renderSheet(b.data, false); var c = els.modal.querySelector('.bh-close'); if (c) c.focus(); } })
        .catch(function (err) {
          if (!els.modal.classList.contains('open')) return;
          if (!seed) { els.modal.textContent = ''; var close = el('button', { type: 'button', class: 'bh-close', 'aria-label': 'Fermer' }, [icon('fa-xmark')]); close.addEventListener('click', closeModal);
            els.modal.appendChild(el('div', { class: 'bh-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'bhTitle' }, [close, el('div', { class: 'bh-pad', style: 'padding-top:56px' }, [el('h2', { id: 'bhTitle', text: err.message === 'missing' ? 'Cette annonce n\'est plus disponible' : 'Impossible de charger le détail' })])])); close.focus(); }
        });
    }
    els.modal.addEventListener('click', function (ev) { if (ev.target === els.modal) closeModal(); });
    document.addEventListener('keydown', function (ev) {
      if (!els.modal.classList.contains('open')) return;
      if (ev.key === 'Escape') { ev.preventDefault(); if (zoomEl) closeZoom(); else closeModal(); return; }
      if (ev.key === 'Tab') { var f = (zoomEl || els.modal).querySelectorAll('a[href], button:not([disabled])'); if (!f.length) return; var first = f[0]; var last = f[f.length - 1];
        if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); } else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); } }
    });

    load(false);
    var h = (location.hash || '').slice(1); if (!SL && /^[a-z0-9-]{1,100}$/.test(h)) openDetail(h, null); // poster pages have no per-event address
  }
  window.BeyondHousing = { init: init };
})();
