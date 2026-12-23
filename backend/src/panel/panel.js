// Panel local de TRUE Gym. Sin dependencias. La clave de administración llega en el fragmento (#k=…),
// se guarda en sessionStorage y se envía en X-Admin-Key; nunca va en la URL de las peticiones.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtBytes = (n) => { if (n == null) return '—'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; let v = Number(n); while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; } return `${v.toFixed(i ? 1 : 0)} ${u[i]}`; };
  const fmtDate = (s) => (s ? new Date(s).toLocaleString('es-CO') : '—');
  const dl = (el, rows) => { el.innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join(''); };

  const m = /[#&]k=([^&]+)/.exec(location.hash);
  if (m) { sessionStorage.setItem('tg-admin', decodeURIComponent(m[1])); history.replaceState(null, '', '/server'); }
  let key = sessionStorage.getItem('tg-admin');

  async function api(path, opts = {}) {
    const r = await fetch(`/server/api/${path}`, { ...opts, headers: { 'X-Admin-Key': key || '', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
    const body = await r.json().catch(() => ({}));
    if (r.status === 401) { showLogin(); throw new Error('No autorizado'); }
    if (!r.ok) throw new Error(body?.error?.details?.[0]?.message || body?.error?.message || `HTTP ${r.status}`);
    return body.data;
  }
  function showLogin() { $('app').hidden = true; $('login').hidden = false; $('state').textContent = 'sin acceso'; $('state').className = 'pill bad'; }
  $('keyBtn').onclick = () => { key = $('keyInput').value.trim(); sessionStorage.setItem('tg-admin', key); $('login').hidden = true; refresh(); };

  async function refresh() {
    if (!key) return showLogin();
    try {
      const s = await api('status');
      $('app').hidden = false; $('login').hidden = true;
      $('state').textContent = 'en marcha'; $('state').className = 'pill ok';
      $('updated').textContent = `Actualizado ${new Date().toLocaleTimeString('es-CO')}`;
      dl($('srv'), [
        ['Nombre', esc(s.server.name)], ['Versión', esc(s.server.version)], ['Equipo', esc(s.server.hostname)], ['Sistema', esc(s.server.os)], ['Node', esc(s.server.node)],
        ['En marcha desde', fmtDate(s.server.startedAt)], ['PID', s.server.pid], ['Server ID', `<span class="mono">${esc(s.server.serverId.slice(0, 8))}…</span>`],
      ]);
      dl($('net'), [
        ...s.surfaces.map((x) => [x.surface === 'local' ? 'Local (este PC)' : x.surface === 'lan' ? 'Red de casa (LAN)' : 'Por internet', `${x.listening ? '<span class="ok">●</span>' : '<span class="muted">○</span>'} <span class="mono">${esc(x.url)}</span>${x.note ? `<br><span class="muted">${esc(x.note)}</span>` : ''}`]),
        ['Adaptador', esc(s.network.interfaceName || '—')], ['Perfil de red', esc(s.network.profile || '—')],
        ['Huella CA', s.tls ? `<span class="mono">${esc(s.tls.caSha256.slice(0, 23))}…</span>` : '—'], ['Certificado válido hasta', s.tls ? fmtDate(s.tls.validTo) : '—'],
        ['Acceso remoto', s.remote.enabled ? `activado ${esc(s.remote.publicUrl || '')}` : 'desactivado'],
      ]);
      dl($('db'), [
        ['Entrenamientos', `<span class="big">${s.database.workouts}</span>`], ['Series', s.database.sets], ['Repeticiones', s.database.reps], ['Rutinas', s.database.routines],
        ['Tamaño', fmtBytes(s.database.sizeBytes)], ['Esquema', `v${s.database.schemaVersion}`], ['Integridad', s.database.integrity === 'ok' ? '<span class="ok">ok</span>' : `<span class="err">${esc(s.database.integrity)}</span>`],
        ['Dispositivos activos', `${s.devices.active} / ${s.devices.total}`], ['Última sincronización', fmtDate(s.devices.lastSyncAt)],
      ]);
      const b = s.backups;
      dl($('bk'), [
        ['Última copia', b.last ? `${fmtDate(b.last.createdAt)}<br><span class="muted mono">${esc(b.last.name)}</span>` : '<span class="warn">ninguna</span>'],
        ['Verificada', b.last ? (b.last.verified ? '<span class="ok">sí</span>' : '<span class="err">no</span>') : '—'], ['Tamaño', b.last ? fmtBytes(b.last.sizeBytes) : '—'],
        ['Copias guardadas', `${b.count} (se conservan ${b.keep})`], ['Automáticas', b.intervalHours > 0 ? `cada ${b.intervalHours} h · próxima ${fmtDate(b.nextAutoAt)}` : 'desactivadas'],
      ]);
      dl($('media'), [
        ['Recursos publicados', `<span class="big">${s.media.available}</span>`], ['Animaciones / vídeos del avatar', String(s.media.animations)],
        ['Pendientes de revisión', s.media.pendingReview ? `<span class="warn">${s.media.pendingReview}</span>` : '0'], ['Faltan en disco', s.media.missing ? `<span class="warn">${s.media.missing}</span>` : '0'],
        ['Espacio usado', fmtBytes(s.media.totalBytes)], ['Espacio libre', fmtBytes(s.media.diskFreeBytes)],
        ['Cobertura de la rutina', `${s.media.coverage.withVideo} / ${s.media.coverage.exercises} ejercicios con animación del avatar`],
      ]);
      await loadPeople();
      await Promise.all([loadDevices(), loadFeedback(), loadMedia(), loadEvents()]);
    } catch (e) {
      if (String(e.message) !== 'No autorizado') { $('state').textContent = 'sin respuesta'; $('state').className = 'pill bad'; }
    }
  }

  let people = [];
  const nameOf = (id) => people.find((p) => p.id === id)?.name ?? '—';
  async function loadPeople() {
    const r = await api('people');
    people = r.items;
    $('people').innerHTML = people.length ? people.map((p) => `<tr><td><b>${esc(p.name)}</b><br><span class="muted">${p.username ? `usuario: ${esc(p.username)} · ` : ''}${p.phones} teléfono(s)</span></td><td>${p.workouts}</td><td>${p.recent.map((w) => `${esc(w.title)} <span class="muted">· ${fmtDate(w.startedAt)} · ${w.sets} series</span>`).join('<br>') || '<span class="muted">Aún no entrena con la app</span>'}</td><td>${fmtDate(p.lastSyncAt)}</td><td><button data-access="${esc(p.id)}">${p.username ? 'Cambiar contraseña' : 'Crear acceso'}</button></td></tr>`).join('') : '<tr><td colspan="5" class="muted">Vincula primero tu teléfono.</td></tr>';
    peopleMax = r.max;
    for (const b of document.querySelectorAll('[data-access]')) b.onclick = () => editAccess(people.find((p) => p.id === b.dataset.access));
    showAccessForm();
  }
  // El mismo formulario añade una persona o cambia el acceso de otra. No se vacía al refrescar el panel.
  let peopleMax = 3;
  let editing = null;
  function showAccessForm() {
    const full = people.length >= peopleMax;
    $('accessRow').hidden = $('accessTitle').hidden = !editing && (full || !people.length);
    $('accessTitle').textContent = editing ? `Acceso de «${editing.name}»` : 'Añadir persona';
    $('personName').hidden = Boolean(editing);
    $('accessBtn').textContent = editing ? 'Guardar acceso' : 'Añadir persona';
    $('accessCancel').hidden = !editing;
    if (full && !editing && !$('peopleMsg').textContent) $('peopleMsg').textContent = `Máximo de ${peopleMax} personas alcanzado.`;
  }
  function editAccess(person) {
    editing = person;
    $('personUser').value = person?.username ?? '';
    $('personPass').value = '';
    $('peopleMsg').textContent = person?.username ? 'Al cambiar la contraseña se cierra su sesión en los teléfonos donde entró con ella.' : '';
    showAccessForm();
    if (person) $('personUser').focus();
  }
  $('accessCancel').onclick = () => editAccess(null);
  $('accessBtn').onclick = async () => {
    const name = $('personName').value.trim();
    const access = { username: $('personUser').value.trim(), password: $('personPass').value };
    try {
      if (editing) await api(`people/${editing.id}/access`, { method: 'PUT', body: JSON.stringify(access) });
      else {
        if (!name) return $('personName').focus();
        await api('people', { method: 'POST', body: JSON.stringify({ name, ...access }) });
      }
      const who = editing?.name ?? name;
      $('personName').value = '';
      editAccess(null);
      $('peopleMsg').textContent = `Listo. «${who}» ya puede entrar en la app con el usuario ${access.username.toLowerCase()}.`;
      await loadPeople();
    } catch (e) { $('peopleMsg').textContent = e.message; }
  };
  async function loadFeedback() {
    const d = await api('feedback');
    $('feedback').innerHTML = d.length ? d.map((f) => `<tr><td>${fmtDate(f.sentAt)}</td><td>${esc(f.person)}</td><td>${f.category === 'problema' ? '<span class="warn">Problema</span>' : 'Idea'}</td><td style="white-space:pre-wrap">${esc(f.body)}</td></tr>`).join('') : '<tr><td colspan="4" class="muted">Todavía no hay sugerencias.</td></tr>';
  }
  async function loadDevices() {
    const d = await api('devices');
    $('devices').innerHTML = d.length ? d.map((x) => `<tr><td>${esc(x.name)}<br><span class="muted">${esc(nameOf(x.personId))} · ${esc(x.platform)} · ${x.revokedAt ? '<span class="err">revocado</span>' : 'activo'}</span></td><td>${fmtDate(x.lastPushAt || x.lastPullAt || x.lastSeenAt)}</td><td>${x.revokedAt ? '' : `<button class="danger" data-revoke="${esc(x.id)}">Revocar</button>`}</td></tr>`).join('') : '<tr><td colspan="3" class="muted">Ningún dispositivo vinculado todavía.</td></tr>';
    for (const btn of document.querySelectorAll('[data-revoke]')) btn.onclick = async () => { if (!confirm('¿Revocar este dispositivo? Tendrá que vincularse o iniciar sesión de nuevo. Si alguien más conoce la contraseña, cámbiala también.')) return; await api(`devices/${btn.dataset.revoke}/revoke`, { method: 'POST', body: '{}' }); refresh(); };
  }
  async function loadMedia() {
    const d = await api('media');
    $('mediaList').innerHTML = d.length ? d.map((x) => `<tr><td>${esc(x.title)}<br><span class="muted">${esc(x.assetType)} · ${esc(x.format || '')}${x.angle ? ` · ${esc(x.angle)}` : ''}${x.durationSeconds ? ` · ${Math.round(x.durationSeconds)} s` : ''}${x.resolution ? ` · ${esc(x.resolution)}` : ''}</span></td><td>${esc(x.exerciseName || x.movementSlug || (x.kind === 'shared' ? 'compartido' : '—'))}</td><td>${x.availability === 'available' ? '<span class="ok">disponible</span>' : `<span class="warn">${esc(x.availability)}</span>`}<br><span class="muted">${esc(x.reviewStatus)} · ${x.published ? 'publicado' : 'sin publicar'}</span></td><td>${esc(x.license || '')}<br><span class="muted">${esc(x.author || '')}</span></td><td>${fmtBytes(x.sizeBytes)}</td><td>${x.availability === 'available' && (x.assetType === 'rendered_video' || x.hasThumbnail) ? `<button class="ghost" data-view="${esc(x.id)}" data-title="${esc(x.title)}" data-video="${x.assetType === 'rendered_video' ? 1 : 0}">Ver</button> ` : ''}${x.availability !== 'available' ? '' : x.published ? `<button data-unpub="${esc(x.id)}">Retirar</button>` : `<button data-pub="${esc(x.id)}">Aprobar y publicar</button> <button class="danger" data-rej="${esc(x.id)}">Rechazar</button>`}</td></tr>`).join('') : '<tr><td colspan="6" class="muted">Biblioteca vacía: todavía no hay animaciones del avatar importadas.</td></tr>';
    const review = (id, body) => api(`media/${id}/review`, { method: 'POST', body: JSON.stringify(body) }).then(refresh).catch((e) => alert(e.message));
    for (const b of document.querySelectorAll('[data-pub]')) b.onclick = () => { if (confirm('¿Revisaste visualmente este recurso? Se publicará para la app.')) review(b.dataset.pub, { reviewStatus: 'visual_reviewed', published: true }); };
    for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => preview(b.dataset.view, b.dataset.title, b.dataset.video === '1').catch((e) => alert(e.message));
    for (const b of document.querySelectorAll('[data-unpub]')) b.onclick = () => review(b.dataset.unpub, { published: false });
    for (const b of document.querySelectorAll('[data-rej]')) b.onclick = () => { const n = prompt('Motivo del rechazo (opcional):') ?? null; review(b.dataset.rej, { reviewStatus: 'rejected', reviewNotes: n, published: false }); };
  }
  // Vista previa: se descarga con la clave (cabecera) y se reproduce desde un blob local
  let previewUrl = null;
  function closePreview() { if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = null; $('previewVideo').pause(); $('previewVideo').removeAttribute('src'); $('preview').hidden = true; }
  async function preview(id, title, isVideo) {
    closePreview();
    const r = await fetch(`/server/api/media/${encodeURIComponent(id)}/preview${isVideo ? '' : '?thumb=1'}`, { headers: { 'X-Admin-Key': key || '' } });
    if (r.status === 401) { showLogin(); throw new Error('No autorizado'); }
    if (!r.ok) throw new Error(`No se pudo cargar la vista previa (HTTP ${r.status})`);
    previewUrl = URL.createObjectURL(await r.blob());
    $('previewTitle').textContent = title;
    $('previewVideo').hidden = !isVideo; $('previewImg').hidden = isVideo;
    if (isVideo) { const v = $('previewVideo'); v.src = previewUrl; v.playbackRate = Number($('previewRate').value); v.play().catch(() => {}); }
    else $('previewImg').src = previewUrl;
    $('preview').hidden = false;
    $('preview').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  $('previewClose').onclick = closePreview;
  $('previewRate').onchange = () => { $('previewVideo').playbackRate = Number($('previewRate').value); };

  async function loadEvents() {
    const d = await api('events?level=error');
    $('events').innerHTML = d.length ? d.map((e) => `<tr><td>${fmtDate(e.at)}</td><td>${esc(e.surface)}</td><td class="mono">${esc(e.route || '')}${e.status ? ` (${e.status})` : ''}</td><td>${esc(e.message)}</td></tr>`).join('') : '<tr><td colspan="4" class="muted">Sin errores recientes.</td></tr>';
  }

  // --- Vinculación
  let pairTimer = null;
  async function startPair(method) {
    clearInterval(pairTimer);
    const r = await api('pairing', { method: 'POST', body: JSON.stringify({ method }) });
    $('qrBox').style.display = 'flex';
    $('qr').style.display = method === 'manual' ? 'none' : 'block';
    $('qr').innerHTML = r.qrSvg;
    $('code').textContent = r.code;
    $('qrUrl').textContent = r.qrPayload.urls.lan || 'LAN no disponible';
    $('pairState').innerHTML = r.lanAvailable ? '<span class="muted">Esperando al teléfono…</span>' : '<span class="warn">La superficie LAN no está activa: el teléfono no podrá conectar.</span>';
    if (method === 'remote') {
      $('qrUrl').textContent = r.qrPayload.urls.remote;
      $('pairState').textContent = 'Escanea este QR privado desde tu móvil.';
    }
    const exp = Date.parse(r.expiresAt);
    pairTimer = setInterval(async () => {
      const left = Math.max(0, Math.round((exp - Date.now()) / 1000));
      $('countdown').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      try {
        const st = await api(`pairing/${r.id}`);
        if (st.status === 'paired') { clearInterval(pairTimer); $('qr').innerHTML = ''; $('pairState').innerHTML = `<span class="ok">Vinculado: <b>${esc(st.device?.name)}</b> (${esc(st.device?.platform)}). ¿No es tu teléfono? Revócalo en «Dispositivos».</span>`; refresh(); }
        else if (st.status === 'expired' || left === 0) { clearInterval(pairTimer); $('qr').innerHTML = ''; $('pairState').innerHTML = '<span class="warn">Código caducado o invalidado.</span>'; }
      } catch { /* reintenta en el siguiente tic */ }
    }, 2000);
  }
  $('pairBtn').onclick = () => startPair('qr').catch((e) => alert(e.message));
  $('remotePairBtn').onclick = () => {
    if (confirm(`¿Autorizar durante dos minutos un teléfono tuyo por internet? Quien lo escanee verá tus datos. Mantén el QR privado.`)) {
      startPair('remote').catch((e) => alert(e.message));
    }
  };
  $('manualBtn').onclick = () => startPair('manual').catch((e) => alert(e.message));
  $('cancelPairBtn').onclick = async () => { const r = await api('pairing', { method: 'DELETE' }); clearInterval(pairTimer); $('qrBox').style.display = 'none'; alert(`Códigos invalidados: ${r.invalidated}`); };

  // --- Copias, multimedia, conectividad
  $('backupBtn').onclick = async (ev) => { ev.target.disabled = true; $('bkMsg').textContent = 'Creando copia…'; try { const r = await api('backups', { method: 'POST', body: '{}' }); $('bkMsg').innerHTML = `Copia <span class="mono">${esc(r.name)}</span> · integridad ${esc(r.integrity)} · ${fmtBytes(r.sizeBytes)}`; refresh(); } catch (e) { $('bkMsg').innerHTML = `<span class="err">${esc(e.message)}</span>`; } ev.target.disabled = false; };
  $('verifyBtn').onclick = async () => { const s = await api('backups'); if (!s.items.length) return; const r = await api(`backups/${encodeURIComponent(s.items[0].name)}/verify`, { method: 'POST', body: '{}' }); $('bkMsg').innerHTML = r.ok ? `<span class="ok">Copia verificada (integridad ${esc(r.integrity)}, esquema v${r.schemaVersion}).</span>` : `<span class="err">Problemas: ${esc(r.problems.join('; '))}</span>`; };
  $('scanBtn').onclick = async (ev) => { ev.target.disabled = true; $('scanMsg').textContent = 'Calculando SHA-256…'; try { const r = await api('media/scan', { method: 'POST', body: '{}' }); $('scanMsg').textContent = `Revisados ${r.checked}: ${r.available} disponibles, ${r.missing} faltan, ${r.updated} actualizados (${fmtBytes(r.totalBytes)}).`; refresh(); } catch (e) { $('scanMsg').textContent = e.message; } ev.target.disabled = false; };
  $('connBtn').onclick = async (ev) => {
    ev.target.disabled = true; $('conn').textContent = 'Comprobando…';
    try {
      const r = await api('connectivity', { method: 'POST', body: '{}' });
      const p = r.lanProbeFromThisPc;
      const fw = r.firewallRules.length ? r.firewallRules.map((f) => `${esc(f.name)} (${esc(f.enabled === 'True' || f.enabled === '1' ? 'activa' : 'inactiva')}, ${esc(f.profile)})`).join(', ') : '<span class="warn">sin regla TRUE Gym (ver server-tools\\Add-TrueGymFirewallRule.ps1)</span>';
      $('conn').innerHTML = `LAN desde este PC: ${p.ok ? '<span class="ok">responde</span>' : `<span class="err">${esc(p.error || p.status)}</span>`}<br>Firewall: ${fw}<br>${r.remote ? `Remoto: ${r.remote.ok ? '<span class="ok">responde</span>' : `<span class="err">${esc(r.remote.error || r.remote.status)}</span>`}<br>` : ''}<i>${esc(r.firewallNote)}</i>`;
    } catch (e) { $('conn').textContent = e.message; }
    ev.target.disabled = false;
  };

  refresh();
  setInterval(refresh, 15000);
})();
