/**
 * Événements étudiants (/evenements-etudiants) - the two parts that js/beyond-housing.js does not provide.
 * Reads ONE public, read-only call: GET /api/events?limit=24 (the same API the list uses). Nothing is written, no personal data is involved.
 *  1. "Clubs et associations à la une": built from the ORGANIZERS of the published events (name, type, cities, number of upcoming events, next date).
 *     There is no clubs database, so no logo, university or presentation is ever shown: only what the events themselves say.
 *  2. Structured data: one schema.org Event per published event, using only fields that exist (no invented venue, offer, performer or status).
 * Every value from the API is inserted with textContent / setAttribute, never innerHTML.
 */
(function () {
  'use strict';
  var API = ['localhost', '127.0.0.1', ''].indexOf(location.hostname) !== -1 ? 'http://localhost:5000/api' : 'https://www.roastmydorm.com/api';
  var CITY = { casablanca: 'Casablanca', rabat: 'Rabat', marrakech: 'Marrakech', settat: 'Settat', other: 'Autre ville' };
  var ORG_TYPE = { association: 'Association', university: 'Université / établissement', agency: 'Agence événementielle', student_organization: 'Organisation étudiante', other: 'Organisateur' };
  var SITE = 'https://www.roastmydorm.com';
  var CAT = { gala: ['Galas étudiants', 'fa-champagne-glasses'], party: ['Soirées & fêtes', 'fa-music'], excursion: ['Excursions', 'fa-person-hiking'], activity: ['Activités', 'fa-palette'], volunteering: ['Bénévolat & volontariat', 'fa-hand-holding-heart'] };

  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'text') n.textContent = props[k]; else if (k === 'class') n.className = props[k]; else if (props[k] !== undefined && props[k] !== null && props[k] !== false) n.setAttribute(k, props[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function icon(cls) { return el('i', { class: 'fa-solid ' + cls, 'aria-hidden': 'true' }); }
  function initials(name) { return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?'; }
  function isDay(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z')); }
  function fmtDay(s) { return isDay(s) ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(s + 'T00:00:00Z')) : ''; }
  function safeImg(u) { return typeof u === 'string' && /^https:\/\/[^\s]+$/i.test(u) ? u : (typeof u === 'string' && /^\/(images|uploads)\/[A-Za-z0-9_./%-]+$/.test(u) && u.indexOf('..') === -1 ? SITE + u : ''); }

  // ---------- clubs ----------
  function groupOrganizers(items) {
    var map = {}; var order = [];
    items.forEach(function (e) {
      var name = String(e.organizerName || '').replace(/\s+/g, ' ').trim(); if (!name) return;
      var key = name.toLowerCase();
      if (!map[key]) { map[key] = { name: name, type: e.organizerType, cities: [], cats: [], count: 0, next: '' }; order.push(key); }
      var g = map[key]; g.count += 1;
      if (e.city && CITY[e.city] && g.cities.indexOf(e.city) === -1) g.cities.push(e.city);
      if (CAT[e.category] && g.cats.indexOf(e.category) === -1) g.cats.push(e.category);
      if (isDay(e.startDate) && (!g.next || e.startDate < g.next)) g.next = e.startDate;
    });
    return order.map(function (k) { return map[k]; }).sort(function (a, b) { return b.count - a.count || (a.next < b.next ? -1 : a.next > b.next ? 1 : 0) || (a.name < b.name ? -1 : 1); });
  }
  function filterByOrganizer(name) {
    var input = document.getElementById('bhSearch'); var form = document.getElementById('bhSearchForm'); if (!input || !form) return;
    input.value = name.slice(0, 80);
    if (typeof form.requestSubmit === 'function') form.requestSubmit(); else form.dispatchEvent(new Event('submit', { cancelable: true }));
    var target = document.getElementById('liste_evenements'); if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    input.focus({ preventScroll: true });
  }
  function clubCard(g) {
    var logo = el('span', { class: 'bh-logo', 'aria-hidden': 'true', text: initials(g.name) });
    var cats = g.cats.length ? el('div', { class: 'ev-club-cats', 'aria-label': "Types d'événements organisés" }, g.cats.map(function (c) { return el('span', { class: 'ev-cat-pill bh-cat-' + c }, [icon(CAT[c][1]), CAT[c][0]]); })) : null;
    var meta = el('ul', { class: 'ev-club-meta' }, [
      el('li', null, [icon('fa-calendar-days'), el('span', { text: g.count + (g.count > 1 ? ' événements à venir' : ' événement à venir') })]),
      g.next ? el('li', null, [icon('fa-clock'), el('span', { text: 'Prochain : ' + fmtDay(g.next) })]) : null,
      g.cities.length ? el('li', null, [icon('fa-location-dot'), el('span', { text: g.cities.map(function (c) { return CITY[c]; }).join(', ') })]) : null,
    ]);
    var btn = el('a', { class: 'bh-btn bh-btn--ghost', href: '?q=' + encodeURIComponent(g.name), 'aria-label': 'Voir les événements de ' + g.name, text: 'Voir ses événements' });
    btn.addEventListener('click', function (ev) { ev.preventDefault(); filterByOrganizer(g.name); });
    return el('li', null, [el('article', { class: 'ev-club' }, [el('div', { class: 'ev-club-top' }, [logo, el('div', null, [el('h3', { text: g.name }), el('div', { class: 'ev-club-type', text: ORG_TYPE[g.type] || '' })])]), cats, meta, btn])]);
  }
  function renderClubs(items) {
    var section = document.getElementById('clubs_associations'); var grid = document.getElementById('evClubGrid'); if (!section || !grid) return;
    var groups = groupOrganizers(items).slice(0, 6);
    if (!groups.length) return; // nothing real to show: the section stays hidden rather than promising organizers that are not there
    grid.textContent = ''; groups.forEach(function (g) { grid.appendChild(clubCard(g)); }); section.hidden = false;
  }

  // ---------- structured data (only real fields) ----------
  function eventLd(e) {
    if (!e || !e.title || !isDay(e.startDate)) return null;
    var t = function (day, time) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(time || '') ? day + 'T' + time : day; };
    var ld = { '@type': 'Event', name: e.title, startDate: t(e.startDate, e.startTime), url: SITE + '/evenements-etudiants' }; // one listing page: events have no address of their own
    if (isDay(e.endDate)) ld.endDate = t(e.endDate, e.endTime); else if (/^([01]\d|2[0-3]):[0-5]\d$/.test(e.endTime || '') && e.startTime) ld.endDate = t(e.startDate, e.endTime);
    var city = e.city && e.city !== 'other' ? CITY[e.city] : ''; // "other" is not a place: nothing is derived from it
    if (e.venue || city) {
      ld.location = { '@type': 'Place' };
      if (e.venue) ld.location.name = e.venue;
      if (city) ld.location.address = { '@type': 'PostalAddress', addressLocality: city, addressCountry: 'MA' }; // the listed cities are all in Morocco
    }
    if (e.organizerName) ld.organizer = { '@type': 'Organization', name: e.organizerName };
    if (e.summary) ld.description = e.summary;
    var img = safeImg(e.coverImage); if (img) ld.image = img;
    if (e.expired) return null;
    return ld;
  }
  function renderLd(items) {
    var list = items.map(eventLd).filter(Boolean); if (!list.length) return;
    var s = document.createElement('script'); s.type = 'application/ld+json'; s.id = 'evEventsLd';
    s.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': list }).replace(/</g, '\\u003c');
    document.head.appendChild(s);
  }

  function start() {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    fetch(API + '/events?limit=24', { headers: { Accept: 'application/json' }, signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (b) { var items = b && Array.isArray(b.data) ? b.data : []; renderClubs(items); renderLd(items); })
      .catch(function () { /* the list reports its own error; the clubs section simply stays hidden */ });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
