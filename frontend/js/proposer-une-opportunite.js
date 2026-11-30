(function () {
  'use strict';
  var API = (location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? 'http://localhost:5000/api' : '/api';
  var form = document.getElementById('opForm'); var msg = document.getElementById('opMessage'); var token = '';
  function show(text, type) { msg.hidden = false; msg.textContent = text; msg.className = 'op-message ' + (type || ''); }
  function fields() { var o = {}; new FormData(form).forEach(function (v, k) { if (k !== 'consent') o[k] = v; }); o.remote = form.elements.remote.checked; return o; }
  function fill(o) { Object.keys(o || {}).forEach(function (k) { if (form.elements[k]) form.elements[k].type === 'checkbox' ? (form.elements[k].checked = !!o[k]) : (form.elements[k].value = o[k] == null ? '' : o[k]); }); form.elements.contactEmail.readOnly = true; form.elements.consent.checked = true; }
  async function call(path, options) { var r = await fetch(API + path, Object.assign({ headers: { 'Content-Type': 'application/json', Accept: 'application/json' } }, options || {})); var b = await r.json(); if (!r.ok) { var e = new Error(b.message || 'Erreur'); e.fields = b.errors || {}; throw e; } return b; }
  async function loadHash() {
    var h = new URLSearchParams(location.hash.slice(1)); if (h.has('verify')) { try { var r = await call('/opportunity-submissions/verify', { method: 'POST', body: JSON.stringify({ token: h.get('verify') }) }); history.replaceState(null, '', location.pathname); show('Adresse confirmée. Votre proposition est maintenant en attente d’examen.', 'success'); return r; } catch (e) { show(e.message, 'error'); } }
    if (h.has('edit')) { token = h.get('edit'); try { var r2 = await call('/opportunity-submissions/edit/access', { method: 'POST', body: JSON.stringify({ token: token }) }); fill(r2.data); show('Votre proposition peut être modifiée.', 'success'); } catch (e2) { show(e2.message, 'error'); } }
  }
  form.addEventListener('submit', async function (ev) { ev.preventDefault(); if (!form.reportValidity()) return; var body = fields(); if (token) body.token = token; try { var r = await call(token ? '/opportunity-submissions/edit' : '/opportunity-submissions', { method: token ? 'PUT' : 'POST', body: JSON.stringify(body) }); show(token ? 'Proposition mise à jour et renvoyée en attente.' : 'Proposition reçue. Consultez votre e-mail pour confirmer votre adresse.', 'success'); if (!token) form.reset(); } catch (e) { show(e.message, 'error'); } });
  loadHash();
}());
