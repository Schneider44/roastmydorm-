/**
 * Proposer un événement (/proposer-un-evenement): public submission form for event organizers (no account needed).
 * Talks to the public API only:
 *   POST /api/event-submissions          multipart (fields + optional "poster" image)  -> 201 { success, data: { reference } } | 400 { message, errors:{field:msg} } | 429 | 5xx
 *   POST /api/event-submissions/verify   JSON { token }                                  -> 200 { success } | 400/410 { message }
 *   POST /api/event-submissions/edit/access  JSON { token }                              -> 200 { data: the organizer's own submission } | 400/409/410
 *   PUT  /api/event-submissions/edit     multipart (token + fields + optional poster)    -> 200 | 400 { errors } | 409/410   (edit link of the e-mail: #edit=<token>)
 * Client-side checks only help the person: the server validates everything again and decides. Every dynamic text is inserted with textContent (never innerHTML).
 * Nothing about the organizer is kept in the browser (no localStorage / cookies): the form state lives in memory only, so a recoverable error never loses what was typed.
 */
(function () {
  'use strict';
  var API = ['localhost', '127.0.0.1', ''].indexOf(location.hostname) !== -1 ? 'http://localhost:5000/api' : 'https://www.roastmydorm.com/api';
  var MAX_POSTER = 5 * 1024 * 1024; var TYPES = ['image/jpeg', 'image/png', 'image/webp']; var MIN_FILL_MS = 3200; // the server also refuses a form sent in less than a few seconds (robots)
  var $ = function (id) { return document.getElementById(id); };
  var form = $('peForm'); if (!form) return;
  var state = { file: null, previewUrl: null, busy: false, key: newKey(), startedAt: Date.now(), edit: false, token: '', orig: {} };
  var LABELS = { organizerName: 'Nom de l\'organisation', contactEmail: 'Adresse e-mail', contactPhone: 'Téléphone', instagramUrl: 'Instagram', websiteUrl: 'Site web', title: 'Titre', category: 'Catégorie', city: 'Ville', venue: 'Lieu', startDate: 'Date de début', startTime: 'Heure de début', endDate: 'Date de fin', endTime: 'Heure de fin', participation: 'Type de participation', price: 'Prix', shortDescription: 'Description courte', description: 'Description complète', poster: 'Affiche', registrationUrl: 'Lien d\'inscription', registrationContact: 'Contact pour les inscriptions', additionalInfo: 'Informations complémentaires', consent: 'Confirmation' };
  var ORDER = ['organizerName', 'contactPerson', 'contactEmail', 'contactPhone', 'instagramUrl', 'websiteUrl', 'title', 'category', 'city', 'venue', 'startDate', 'startTime', 'endDate', 'endTime', 'participation', 'price', 'shortDescription', 'description', 'poster', 'registrationUrl', 'registrationContact', 'additionalInfo', 'consent'];

  function newKey() { try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* ignore */ } return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); }
  function val(id) { var n = $(id); return n ? String(n.value || '').trim() : ''; }
  function todayMa() { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); } catch (e) { return new Date().toISOString().slice(0, 10); } }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }

  // ---------------- rules (same spirit as the server: https only, no credentials, Moroccan or international phone numbers) ----------------
  function isEmail(s) { return s.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s); }
  function httpsOk(u) { if (!u || u.length > 500 || /\s/.test(u)) return false; try { var p = new URL(u); return p.protocol === 'https:' && !!p.hostname && p.hostname.indexOf('.') > 0 && !p.username && !p.password; } catch (e) { return false; } }
  function phoneOk(s) { // 06 12 34 56 78 | +212 6 12 34 56 78 | 00212… | +33 6 12 34 56 78 ; a bare national number without its leading 0 is ambiguous and refused
    if (!s || s.length > 30 || !/^\+?[\d\s().-]+$/.test(s)) return false; var d = s.replace(/\D/g, ''); var i;
    if (s.charAt(0) === '+') i = d; else if (d.indexOf('00') === 0) i = d.slice(2); else if (d.charAt(0) === '0') i = '212' + d.slice(1); else if (d.indexOf('212') === 0) i = d; else return false;
    if (!/^[1-9]\d{7,14}$/.test(i)) return false; if (i.indexOf('212') === 0 && !/^212[5-8]\d{8}$/.test(i)) return false; return true;
  }
  function igNormalize(s) { // '@club' | 'club' | 'instagram.com/club' | full link -> canonical https link, or null when it is not an Instagram profile
    var m = /^@?([A-Za-z0-9._]{1,30})$/.exec(s); if (m) return 'https://www.instagram.com/' + m[1];
    try { var u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); if (/^(www\.)?instagram\.com$/i.test(u.hostname) && /^\/[A-Za-z0-9._]{1,30}\/?$/.test(u.pathname) && !u.username && !u.password) return 'https://www.instagram.com' + u.pathname.replace(/\/$/, ''); } catch (e) { /* ignore */ }
    return null;
  }
  function webNormalize(s) { return /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s; } // "www.club.ma" -> "https://www.club.ma"; "http://" and other schemes stay as typed and are then refused

  var RULES = {
    organizerName: function (v) { return !v ? 'Indiquez le nom de votre club, association ou organisation.' : v.length > 120 ? '120 caractères au maximum.' : ''; },
    contactPerson: function (v) { return v.length > 120 ? '120 caractères au maximum.' : ''; },
    contactEmail: function (v) { return state.edit ? '' : !v ? 'Indiquez une adresse e-mail de contact.' : !isEmail(v) ? 'Cette adresse e-mail ne semble pas valide (exemple : contact@votreclub.ma).' : ''; },
    contactPhone: function (v) { return v && !phoneOk(v) ? 'Numéro non reconnu. Exemples : 06 12 34 56 78 ou +212 6 12 34 56 78.' : ''; },
    instagramUrl: function (v) { return v && !igNormalize(v) ? 'Indiquez un profil Instagram valide (exemple : @votreclub ou https://www.instagram.com/votreclub).' : ''; },
    websiteUrl: function (v) { return v && !httpsOk(webNormalize(v)) ? 'Indiquez une adresse de site valide commençant par https:// (exemple : https://www.votreclub.ma).' : ''; },
    title: function (v) { return !v ? 'Indiquez le titre de l\'événement.' : v.length > 120 ? '120 caractères au maximum.' : ''; },
    category: function (v) { return !v ? 'Choisissez une catégorie.' : ''; },
    city: function (v) { return !v ? 'Choisissez une ville.' : ''; },
    venue: function (v) { return v.length > 160 ? '160 caractères au maximum.' : ''; },
    startDate: function (v) { return !v ? 'Indiquez la date de début.' : v < todayMa() && !(state.edit && v === state.orig.startDate) ? 'La date de début ne peut pas être passée.' : ''; }, // an unchanged date is not re-judged when editing (the team sees it)
    startTime: function (v) { return !v && !state.edit ? 'Indiquez l\'heure de début.' : ''; },
    endDate: function (v) { return v && val('startDate') && v < val('startDate') ? 'La date de fin ne peut pas précéder la date de début.' : ''; },
    endTime: function (v) { var sd = val('startDate'); var ed = val('endDate') || sd; return v && val('startTime') && sd && ed === sd && v <= val('startTime') ? 'L\'heure de fin doit être après l\'heure de début.' : ''; },
    participation: function (v) { return !v ? 'Choisissez le type de participation.' : ''; },
    price: function (v) { if (!v || $('participation').value !== 'paid') return ''; var n = Number(v); return !isFinite(n) || n < 0 || n > 100000 ? 'Indiquez un prix en dirhams entre 0 et 100 000.' : ''; },
    shortDescription: function (v) { return !v ? 'Ajoutez une description courte.' : v.length > 250 ? '250 caractères au maximum.' : ''; },
    description: function (v) { return !v ? 'Ajoutez une description complète.' : v.length < 30 ? 'Décrivez votre événement en quelques phrases (30 caractères minimum).' : v.length > 3000 ? '3 000 caractères au maximum.' : ''; },
    registrationUrl: function (v) { return v && !httpsOk(v) ? 'Le lien d\'inscription doit commencer par https:// (exemple : https://forms.gle/…).' : ''; },
    registrationContact: function (v) { return v.length > 160 ? '160 caractères au maximum.' : ''; },
    additionalInfo: function (v) { return v.length > 500 ? '500 caractères au maximum.' : ''; },
    consent: function () { return state.edit || $('consent').checked ? '' : 'Cochez cette case pour envoyer votre demande.'; },
    poster: function () { return state.posterError || ''; },
  };
  function fieldValue(name) { return name === 'poster' || name === 'consent' ? '' : val(name); }

  // ---------------- error display ----------------
  function setErr(name, msg) {
    var wrap = form.querySelector('[data-field="' + name + '"]'); var out = $(name + '-err'); var inp = $(name);
    if (out) out.textContent = msg || ''; if (wrap) wrap.classList.toggle('has-error', !!msg);
    if (inp) { if (msg) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid'); }
  }
  function check(name) { var f = RULES[name]; if (!f) return ''; var m = f(fieldValue(name)); setErr(name, m); return m; }
  function validateAll() { var errs = []; ORDER.forEach(function (n) { if (n === 'price' && $('priceWrap').hidden) return; var m = check(n); if (m) errs.push({ name: n, msg: m }); }); return errs; }
  function showSummary(errs) {
    var box = $('peSummary'); var list = $('peSummaryList'); list.textContent = '';
    $('peSummaryTitle').textContent = errs.length > 1 ? 'Veuillez corriger ces ' + errs.length + ' points avant d\'envoyer votre événement :' : 'Veuillez corriger ce point avant d\'envoyer votre événement :';
    errs.forEach(function (e) { var li = el('li'); var a = el('a', '', (LABELS[e.name] || e.name) + ' : ' + e.msg); a.href = '#' + (e.name === 'poster' ? 'peDropLabel' : e.name); a.addEventListener('click', function (ev) { ev.preventDefault(); var t = e.name === 'poster' ? $('poster') : $(e.name); if (t) { t.scrollIntoView({ block: 'center' }); t.focus({ preventScroll: true }); } }); li.appendChild(a); list.appendChild(li); });
    box.hidden = false; box.scrollIntoView({ block: 'center' }); box.focus({ preventScroll: true });
  }
  function hideSummary() { $('peSummary').hidden = true; }
  function formError(text) { var n = $('peFormErr'); n.textContent = text || ''; n.hidden = !text; if (text) n.scrollIntoView({ block: 'center' }); }

  // validate on leaving a field, and live once the field is in error
  ORDER.forEach(function (n) { var i = $(n); if (!i || n === 'poster') return; i.addEventListener('blur', function () { if (i.value !== '' || i.hasAttribute('required')) check(n); }); var ev = i.tagName === 'SELECT' || i.type === 'checkbox' || i.type === 'date' || i.type === 'time' ? 'change' : 'input'; i.addEventListener(ev, function () { var w = form.querySelector('[data-field="' + n + '"]'); if (w && w.classList.contains('has-error')) check(n); }); });
  ['startDate', 'startTime', 'endDate'].forEach(function (n) { $(n).addEventListener('change', function () { ['endDate', 'endTime'].forEach(function (m) { var w = form.querySelector('[data-field="' + m + '"]'); if (w && w.classList.contains('has-error')) check(m); }); }); });
  $('startDate').min = todayMa(); $('endDate').min = todayMa();
  $('startDate').addEventListener('change', function () { if ($('startDate').value) $('endDate').min = $('startDate').value; });
  $('websiteUrl').addEventListener('blur', function () { var v = val('websiteUrl'); if (v && !/^[a-z][a-z0-9+.-]*:/i.test(v)) $('websiteUrl').value = 'https://' + v; }); // a bare "www.club.ma" gets its https://

  // ---------------- counters, conditional fields ----------------
  document.querySelectorAll('.pe-count').forEach(function (c) {
    var inp = $(c.getAttribute('data-for')); var max = Number(c.getAttribute('data-max'));
    function upd() { var n = inp.value.length; c.textContent = n + ' / ' + max; c.className = 'pe-count' + (n >= max ? ' is-full' : n >= max * 0.9 ? ' is-near' : ''); }
    inp.addEventListener('input', upd); upd();
  });
  function syncPrice() { var paid = $('participation').value === 'paid'; $('priceWrap').hidden = !paid; if (!paid) { $('price').value = ''; setErr('price', ''); } }
  $('participation').addEventListener('change', syncPrice); syncPrice();
  function syncPhone() { var has = val('contactPhone') !== ''; var cb = $('phonePublic'); cb.disabled = !has; if (!has) cb.checked = false; }
  $('contactPhone').addEventListener('input', syncPhone); syncPhone();

  // ---------------- poster: choose, preview, replace, remove (validated by its real bytes as well as its type and size) ----------------
  function human(n) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' Ko' : (n / 1048576).toFixed(1).replace('.', ',') + ' Mo'; }
  function sniffOk(file) { // JPEG, PNG or WebP by the first bytes; resolves true when the browser cannot read the bytes (the server decides anyway)
    return new Promise(function (resolve) {
      if (!file.slice || !window.FileReader) return resolve(true);
      var r = new FileReader(); r.onerror = function () { resolve(true); };
      r.onload = function () { var b = new Uint8Array(r.result); var jpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff; var png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47; var webp = b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50; resolve(jpeg || png || webp); };
      r.readAsArrayBuffer(file.slice(0, 12));
    });
  }
  function clearPoster(keepError) {
    if (state.previewUrl) { try { URL.revokeObjectURL(state.previewUrl); } catch (e) { /* ignore */ } } state.previewUrl = null; state.file = null; $('poster').value = '';
    $('pePreview').hidden = true; $('peDrop').classList.remove('has-file'); $('pePreviewImg').removeAttribute('src'); if (!keepError) { state.posterError = ''; setErr('poster', ''); }
  }
  function takePoster(file) {
    if (!file) return; state.posterError = '';
    if (TYPES.indexOf(file.type) === -1) { clearPoster(true); state.posterError = 'Format non accepté : choisissez une image JPG, PNG ou WebP.'; return void setErr('poster', state.posterError); }
    if (file.size > MAX_POSTER) { clearPoster(true); state.posterError = 'Cette image pèse ' + human(file.size) + ' : la limite est de 5 Mo.'; return void setErr('poster', state.posterError); }
    if (file.size < 1024) { clearPoster(true); state.posterError = 'Ce fichier est vide ou trop petit pour être une affiche.'; return void setErr('poster', state.posterError); }
    sniffOk(file).then(function (ok) {
      if (!ok) { clearPoster(true); state.posterError = 'Ce fichier n\'est pas une vraie image JPG, PNG ou WebP.'; return void setErr('poster', state.posterError); }
      clearPoster(true); state.file = file; setErr('poster', '');
      state.previewUrl = URL.createObjectURL(file); var img = $('pePreviewImg'); img.onerror = function () { clearPoster(true); state.posterError = 'Impossible de lire cette image : essayez un autre fichier.'; setErr('poster', state.posterError); };
      img.onload = function () { $('pePreviewMeta').textContent = img.naturalWidth + ' × ' + img.naturalHeight + ' px · ' + human(file.size); }; img.src = state.previewUrl;
      $('pePreviewName').textContent = file.name; $('pePreviewMeta').textContent = human(file.size); $('pePreview').hidden = false; $('peDrop').classList.add('has-file');
    });
  }
  $('poster').addEventListener('change', function () { var f = $('poster').files && $('poster').files[0]; if (f) takePoster(f); else if (!state.file) clearPoster(); });
  $('peReplace').addEventListener('click', function () { $('poster').click(); });
  $('peRemove').addEventListener('click', function () { clearPoster(); $('peDropLabel').scrollIntoView({ block: 'nearest' }); $('poster').focus({ preventScroll: true }); });
  var drop = $('peDrop');
  ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('is-over'); }); });
  ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('is-over'); }); });
  drop.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) takePoster(f); });

  // ---------------- submit ----------------
  function setBusy(on) {
    state.busy = on; var b = $('peSubmit'); b.disabled = on; b.setAttribute('aria-busy', on ? 'true' : 'false');
    b.querySelector('i').className = on ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-paper-plane'; $('peSubmitText').textContent = on ? 'Envoi en cours…' : state.edit ? 'Enregistrer mes modifications' : 'Soumettre mon événement';
    $('peProgress').hidden = !on; if (on) setProgress(0, 'Envoi en cours…');
  }
  function setProgress(pct, text) { pct = Math.max(0, Math.min(100, Math.round(pct))); $('peProgressPct').textContent = pct + ' %'; $('peProgressFill').style.width = pct + '%'; $('peProgressFill').parentNode.setAttribute('aria-valuenow', String(pct)); if (text) $('peProgressText').textContent = text; }
  function buildData() {
    var fd = new FormData(); var add = function (k, v) { fd.append(k, v); };
    ['organizerName', 'contactPerson', 'contactEmail', 'contactPhone', 'title', 'category', 'city', 'venue', 'startDate', 'startTime', 'endDate', 'endTime', 'participation', 'shortDescription', 'description', 'registrationUrl', 'registrationContact', 'additionalInfo'].forEach(function (k) { add(k, val(k)); });
    var ig = val('instagramUrl'); add('instagramUrl', ig ? igNormalize(ig) || ig : ''); var web = val('websiteUrl'); add('websiteUrl', web ? webNormalize(web) : '');
    add('price', $('participation').value === 'paid' ? val('price') : ''); add('phonePublic', $('phonePublic').checked && val('contactPhone') ? 'true' : 'false'); add('consent', 'true');
    add('company_url', $('company_url').value); add('formStartedAt', String(state.startedAt)); add('submissionKey', state.key);
    if (state.file) fd.append('poster', state.file, state.file.name);
    return fd;
  }
  function buildEdit() { // only what the server accepts for an edit: never the e-mail, the consent, the robot fields or the idempotency key
    var fd = new FormData(); fd.append('token', state.token);
    ['organizerName', 'contactPerson', 'contactPhone', 'title', 'category', 'city', 'venue', 'startDate', 'startTime', 'endDate', 'endTime', 'participation', 'shortDescription', 'description', 'registrationUrl', 'registrationContact', 'additionalInfo'].forEach(function (k) { fd.append(k, val(k)); });
    var ig = val('instagramUrl'); fd.append('instagramUrl', ig ? igNormalize(ig) || ig : ''); var web = val('websiteUrl'); fd.append('websiteUrl', web ? webNormalize(web) : '');
    fd.append('price', $('participation').value === 'paid' ? val('price') : ''); fd.append('phonePublic', $('phonePublic').checked && val('contactPhone') ? 'true' : 'false');
    if (state.file) fd.append('poster', state.file, state.file.name); else if ($('removePoster').checked) fd.append('removePoster', 'true');
    return fd;
  }
  function send() {
    setBusy(true); formError('');
    var wait = state.edit ? 0 : Math.max(0, MIN_FILL_MS - (Date.now() - state.startedAt)); // a person who autofilled and clicked at once is simply held back for a moment, never refused
    setTimeout(function () {
      var xhr = new XMLHttpRequest(); xhr.open(state.edit ? 'PUT' : 'POST', API + (state.edit ? '/event-submissions/edit' : '/event-submissions')); xhr.timeout = 120000; xhr.setRequestHeader('Accept', 'application/json');
      xhr.upload.onprogress = function (e) { if (e.lengthComputable) setProgress(e.loaded / e.total * 100, e.loaded >= e.total ? 'Traitement de votre demande…' : 'Envoi en cours…'); };
      xhr.upload.onload = function () { setProgress(100, 'Traitement de votre demande…'); };
      xhr.onerror = xhr.ontimeout = function () { setBusy(false); formError('La connexion a échoué : votre saisie est conservée. Vérifiez votre connexion puis réessayez.'); };
      xhr.onload = function () {
        var body = null; try { body = JSON.parse(xhr.responseText); } catch (e) { /* ignore */ }
        if (state.edit && xhr.status === 200 && body && body.success) return editDone(body.data || {});
        if (xhr.status === 201 && body && body.success) return done(body.data || {});
        setBusy(false);
        if (state.edit && (xhr.status === 409 || xhr.status === 410 || (xhr.status === 400 && !(body && body.errors)))) return editState(false, xhr.status === 410 ? 'Ce lien de modification a expiré' : xhr.status === 409 ? 'Cette demande ne peut plus être modifiée' : 'Lien non valide', (body && body.message ? String(body.message) + ' ' : '') + 'Si besoin, utilisez le lien du dernier e-mail reçu.');
        if (xhr.status === 400 && body && body.errors) { var errs = []; Object.keys(body.errors).forEach(function (k) { if (LABELS[k] || $(k)) { setErr(k, String(body.errors[k])); errs.push({ name: k, msg: String(body.errors[k]) }); } }); if (errs.length) return showSummary(errs); }
        if (xhr.status === 429) return formError('Vous avez envoyé trop de demandes en peu de temps. Merci de réessayer dans quelques minutes.');
        if (xhr.status === 413) return formError('L\'affiche dépasse la taille autorisée (5 Mo). Choisissez une image plus légère.');
        formError((body && body.message ? String(body.message) + ' ' : '') + 'Votre saisie est conservée : vous pouvez réessayer.');
      };
      xhr.send(state.edit ? buildEdit() : buildData());
    }, wait);
  }
  // "Je n'ai pas reçu l'e-mail": asks the server for a new confirmation e-mail. The answer is always the same neutral sentence (the server never says whether an address or reference exists).
  function resendMail() {
    var b = $('peResend'); var msg = $('peResendMsg'); if (b.disabled || !state.last) return; b.disabled = true; msg.className = 'pe-small pe-resend-msg'; msg.textContent = 'Envoi en cours…';
    var xhr = new XMLHttpRequest(); xhr.open('POST', API + '/event-submissions/resend'); xhr.setRequestHeader('Content-Type', 'application/json'); xhr.timeout = 30000;
    var wait = 60; function tick() { if (wait <= 0) { b.disabled = false; b.lastChild.textContent = ' Renvoyer l\'e-mail de confirmation'; return; } b.lastChild.textContent = ' Nouvel envoi possible dans ' + wait + ' s'; wait -= 1; setTimeout(tick, 1000); }
    xhr.onload = function () {
      if (xhr.status === 202) { msg.textContent = 'Si votre demande attend encore sa confirmation, un nouvel e-mail vient d\'être envoyé à l\'adresse indiquée. Pensez à regarder vos courriers indésirables.'; tick(); }
      else if (xhr.status === 429) { msg.className += ' is-bad'; msg.textContent = 'Trop de demandes en peu de temps. Réessayez dans quelques minutes.'; wait = 120; tick(); }
      else { msg.className += ' is-bad'; msg.textContent = 'Le renvoi a échoué. Réessayez dans un instant.'; b.disabled = false; }
    };
    xhr.onerror = xhr.ontimeout = function () { msg.className += ' is-bad'; msg.textContent = 'La connexion a échoué. Réessayez dans un instant.'; b.disabled = false; };
    xhr.send(JSON.stringify({ email: state.last.email, reference: state.last.ref }));
  }
  $('peResend').addEventListener('click', resendMail);
  function done(data) {
    var email = val('contactEmail'); state.busy = false; state.last = { email: email, ref: data.reference ? String(data.reference) : '' };
    $('peResend').disabled = !state.last.ref; $('peResend').lastChild.textContent = ' Renvoyer l\'e-mail de confirmation'; $('peResendMsg').textContent = '';
    $('peSuccessEmail').textContent = email; $('peSuccessRef').textContent = data.reference ? String(data.reference) : '—';
    form.hidden = true; $('peSuccess').hidden = false; $('peSuccessTitle').focus({ preventScroll: true }); $('peSuccess').scrollIntoView({ block: 'start', behavior: 'smooth' });
    state.key = newKey(); // the next submission is a different one
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault(); if (state.busy) return;
    if (!state.edit && $('company_url').value) return; // a robot filled the hidden field: nothing is sent, nothing is shown
    var errs = validateAll(); if (errs.length) { showSummary(errs); return; } hideSummary(); send();
  });
  $('peAnother').addEventListener('click', function () {
    form.reset(); clearPoster(); ORDER.forEach(function (n) { setErr(n, ''); }); syncPrice(); syncPhone(); document.querySelectorAll('.pe-count').forEach(function (c) { $(c.getAttribute('data-for')).dispatchEvent(new Event('input')); });
    state.startedAt = Date.now(); state.key = newKey(); $('peSuccess').hidden = true; form.hidden = false; hideSummary(); formError(''); window.scrollTo({ top: 0 }); $('organizerName').focus({ preventScroll: true });
  });

  // ---------------- modification link: the e-mail opens /proposer-un-evenement#edit=<token>. The organizer sees and changes ONLY their own submission ----------------
  var STATUS_LABEL = { pending: 'En attente d\'examen', changes_requested: 'Modification demandée' };
  function editState(ok, title, text, loading) {
    form.hidden = true; $('peEditDone').hidden = true; $('peEditState').hidden = false; var ic = $('peEditStateIcon');
    ic.className = 'pe-state-icon ' + (loading ? '' : ok ? 'pe-ok' : 'pe-bad'); ic.firstChild.className = loading ? 'fa-solid fa-spinner fa-spin' : ok ? 'fa-solid fa-check' : 'fa-solid fa-triangle-exclamation';
    $('peEditStateTitle').textContent = title; $('peEditStateText').textContent = text; $('peEditStateActions').hidden = !!loading; if (!loading) $('peEditStateTitle').focus({ preventScroll: true });
  }
  function setVal(id, v) { var n = $(id); if (n) n.value = v == null ? '' : String(v); }
  function fillEdit(d) {
    state.edit = true; state.orig = { startDate: d.startDate || '' };
    ['organizerName', 'contactPerson', 'contactEmail', 'contactPhone', 'instagramUrl', 'websiteUrl', 'title', 'category', 'city', 'venue', 'startDate', 'startTime', 'endDate', 'endTime', 'participation', 'price', 'shortDescription', 'description', 'registrationUrl', 'registrationContact', 'additionalInfo'].forEach(function (k) { setVal(k, d[k]); });
    $('contactEmail').readOnly = true; $('contactEmail').setAttribute('aria-readonly', 'true'); syncPrice(); syncPhone(); $('phonePublic').checked = !!d.phonePublic && val('contactPhone') !== '';
    $('startDate').removeAttribute('min'); document.querySelectorAll('.pe-count').forEach(function (c) { $(c.getAttribute('data-for')).dispatchEvent(new Event('input')); });
    $('peEditRef').textContent = d.reference || ''; $('peEditStatus').textContent = STATUS_LABEL[d.status] || '';
    var msg = d.status === 'changes_requested' && d.adminMessage; $('peEditMsg').hidden = !msg; $('peEditMsgText').textContent = msg ? d.adminMessage : '';
    $('peEditNeedPoster').hidden = !(d.posterRequested && !d.hasPoster); $('peExisting').hidden = !d.hasPoster; $('removePoster').checked = false;
    $('peEditBar').hidden = false; document.querySelector('.pe-consent .pe-field[data-field="consent"]').hidden = true; document.querySelector('.pe-hp').hidden = true;
    $('peTitle').firstChild.textContent = 'Modifier ma demande '; document.querySelector('.pe-lead').textContent = 'Corrigez ou complétez les informations de votre événement.'; document.querySelector('.pe-sub').textContent = 'Vos modifications seront examinées par notre équipe avant toute publication.'; document.title = 'Modifier ma demande d\'événement | RoastMyDorm';
    $('peSubmitText').textContent = 'Enregistrer mes modifications'; $('peSubmit').querySelector('i').className = 'fa-solid fa-floppy-disk';
    $('peEditState').hidden = true; form.hidden = false; $('organizerName').focus({ preventScroll: true });
  }
  function editDone(d) { setBusy(false); form.hidden = true; $('peEditDoneRef').textContent = d.reference || $('peEditRef').textContent; $('peEditDone').hidden = false; $('peEditDoneTitle').focus({ preventScroll: true }); $('peEditDone').scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  function editMode(token) {
    history.replaceState(null, '', location.pathname + location.search); // the token leaves the address bar at once (it stays in memory for this page only)
    editState(false, 'Ouverture de votre demande…', 'Un instant, nous vérifions votre lien.', true);
    if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) return editState(false, 'Lien non valide', 'Ce lien de modification est incomplet ou incorrect. Ouvrez-le directement depuis l\'e-mail reçu.');
    state.token = token; var xhr = new XMLHttpRequest(); xhr.open('POST', API + '/event-submissions/edit/access'); xhr.setRequestHeader('Content-Type', 'application/json'); xhr.timeout = 30000;
    xhr.onload = function () {
      var b = null; try { b = JSON.parse(xhr.responseText); } catch (e) { /* ignore */ }
      if (xhr.status === 200 && b && b.success && b.data) return fillEdit(b.data);
      var msg = b && b.message ? String(b.message) + ' ' : '';
      if (xhr.status === 410) return editState(false, 'Ce lien de modification a expiré', msg + 'Écrivez-nous ou proposez à nouveau votre événement.');
      if (xhr.status === 409) return editState(false, 'Cette demande ne peut plus être modifiée', msg);
      editState(false, 'Lien non valide', msg + 'Ouvrez le lien directement depuis le dernier e-mail reçu.');
    };
    xhr.onerror = xhr.ontimeout = function () { editState(false, 'Ouverture impossible pour le moment', 'La connexion a échoué. Rouvrez le lien de l\'e-mail dans quelques instants.'); };
    xhr.send(JSON.stringify({ token: token }));
  }

  // ---------------- e-mail confirmation: the link of the e-mail opens /proposer-un-evenement#verify=<token> (a fragment is never sent to a server or written in access logs) ----------------
  function verifyMode(token) {
    form.hidden = true; $('peVerify').hidden = false; history.replaceState(null, '', location.pathname + location.search); // the token leaves the address bar at once
    function show(ok, title, text) { var ic = $('peVerifyIcon'); ic.className = 'pe-state-icon ' + (ok ? 'pe-ok' : 'pe-bad'); ic.firstChild.className = ok ? 'fa-solid fa-check' : 'fa-solid fa-triangle-exclamation'; $('peVerifyTitle').textContent = title; $('peVerifyText').textContent = text; $('peVerifyActions').hidden = false; $('peVerifyTitle').focus({ preventScroll: true }); }
    if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) return show(false, 'Lien non valide', 'Ce lien de confirmation est incomplet ou incorrect. Ouvrez-le directement depuis l\'e-mail reçu, ou proposez à nouveau votre événement.');
    var xhr = new XMLHttpRequest(); xhr.open('POST', API + '/event-submissions/verify'); xhr.setRequestHeader('Content-Type', 'application/json'); xhr.timeout = 30000;
    xhr.onload = function () { var b = null; try { b = JSON.parse(xhr.responseText); } catch (e) { /* ignore */ } if (xhr.status === 200 && b && b.success) show(true, 'Adresse e-mail confirmée', 'Merci ! Votre demande est maintenant transmise à l\'équipe RoastMyDorm, qui va l\'examiner. Vous recevrez un e-mail pour la suite. L\'examen ne garantit pas la publication.'); else show(false, 'Lien expiré ou déjà utilisé', (b && b.message ? String(b.message) + ' ' : '') + 'Si votre adresse est déjà confirmée, il n\'y a rien d\'autre à faire. Sinon, proposez à nouveau votre événement.'); };
    xhr.onerror = xhr.ontimeout = function () { show(false, 'Confirmation impossible pour le moment', 'La connexion a échoué. Rouvrez le lien de l\'e-mail dans quelques instants.'); };
    xhr.send(JSON.stringify({ token: token }));
  }
  var m = /^#verify=([^&]*)$/.exec(location.hash || ''); if (m) verifyMode(decodeURIComponent(m[1]));
  var me = /^#edit=([^&]*)$/.exec(location.hash || ''); if (me) editMode(decodeURIComponent(me[1]));
})();
