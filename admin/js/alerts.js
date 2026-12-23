// Alert Bar manager. Every alert stays saved, so it can be switched on again any time.
(function () {
  // Page markup lives here so index.html only needs the menu button and two file links
  if (!document.getElementById('alerts-view')) {
    document.getElementById('dashboard-view').insertAdjacentHTML('beforebegin', `<section id="alerts-view" class="cms-view">
          <div class="view-header"><div class="view-header-row">
            <div><h1>Alert Bar</h1><p>Messages shown above the website navigation</p></div>
            <button class="btn btn-primary" onclick="Alerts.open()"><i class="fas fa-plus"></i> New alert</button>
          </div></div>
          <div class="al-filters"><button class="active" onclick="Alerts.filter('all',this)">All</button><button onclick="Alerts.filter('live',this)">Live</button><button onclick="Alerts.filter('other',this)">Not live</button></div>
          <div class="al-batch" id="al-batch" hidden><span id="al-count"></span><button onclick="Alerts.batch('copy')"><i class="fas fa-copy"></i> Duplicate</button><button onclick="Alerts.batch('delete')"><i class="fas fa-trash"></i> Delete</button></div><div class="posts-table-container"><table class="posts-table"><thead><tr><th><label class="table-checkbox"><input type="checkbox" id="al-all" onchange="Alerts.all(this.checked)" aria-label="Select all"><span class="checkbox-custom"></span></label></th><th>Alert</th><th>Type</th><th>Status</th><th>Starts</th><th>Ends</th><th>Actions</th></tr></thead><tbody id="alerts-body"></tbody></table></div>
        </section>`);
    document.body.insertAdjacentHTML('beforeend', `<div class="modal" id="alert-modal"><div class="modal-content"><div class="modal-header"><h2 id="al-title">New alert</h2><button class="modal-close" onclick="closeModal('alert-modal')"><i class="fas fa-times"></i></button></div><div class="al-stage"><div id="al-preview"></div></div><div class="modal-body" oninput="Alerts.preview()" onchange="Alerts.preview()">
<section class="al-sec"><header><h3>Basics</h3><p>Only you see the name.</p></header><div><div class="al-row"><div class="al-f"><label for="al-name">Name</label><input id="al-name" maxlength="60"></div><div class="al-f"><label for="al-type">Type</label><select id="al-type" onchange="Alerts.type()"><option value="promo">Promotions &amp; Growth</option><option value="update">Product &amp; Event Updates</option><option value="status">Operational &amp; Status</option></select></div></div></div></section>
<section class="al-sec"><header><h3>Message</h3><p>Select words, then style them.</p></header><div><div class="al-f"><label for="al-title2">Headline (optional)</label><input id="al-title2" maxlength="50" placeholder="Don't miss out!"></div><div class="al-editor"><div class="al-tools"><button type="button" title="Bold" onmousedown="event.preventDefault()" onclick="Alerts.wrap('**')"><b>B</b></button><button type="button" title="Italic" onmousedown="event.preventDefault()" onclick="Alerts.wrap('*')"><i>I</i></button><button type="button" title="Underline" onmousedown="event.preventDefault()" onclick="Alerts.wrap('__')"><u>U</u></button></div><input id="al-message" maxlength="140" placeholder="Write your message"></div><div class="al-row"><div class="al-f"><label for="al-font">Font</label><select id="al-font"><option value="site">Site font</option><option value="serif">Serif</option><option value="mono">Mono</option><option value="rounded">Rounded</option><option value="condensed">Condensed</option></select></div><div class="al-f"><label for="al-size">Font size (px)</label><input type="number" id="al-size" min="11" max="22"></div></div></div></section>
<section class="al-sec"><header><h3>Appearance</h3><p>Colours and background.</p></header><div><div class="al-row"><div class="al-f"><label for="al_bg">Background</label><div class="al-color"><input type="color" id="al-bgpick" oninput="al_bg.value=this.value"><input id="al_bg" maxlength="7"></div></div><div class="al-f"><label for="al_fg">Text colour</label><div class="al-color"><input type="color" id="al-fgpick" oninput="al_fg.value=this.value"><input id="al_fg" maxlength="7"></div></div></div><div class="al-f"><label for="al-fill">Background style</label><select id="al-fill"><option value="gradient">Gradient</option><option value="solid">Solid</option><option value="soft">Soft tint</option></select></div></div></section>
<section class="al-sec"><header><h3>Icon</h3><p>Shown before the message.</p></header><div><div id="al-icons"></div></div></section>
<section class="al-sec"><header><h3>Button</h3><p>Leave both empty for no button.</p></header><div><div class="al-row"><div class="al-f"><label for="al-label">Text</label><input id="al-label" maxlength="24" placeholder="Check now"></div><div class="al-f"><label for="al-url">Link</label><input id="al-url" placeholder="/blog or https://"></div></div><div class="al-row"><div class="al-f"><label for="al_btnColor">Button colour</label><div class="al-color"><input type="color" id="al-btnColorpick" oninput="al_btnColor.value=this.value"><input id="al_btnColor" maxlength="7" placeholder="Auto"></div></div><div class="al-f"><label for="al_btnInk">Button text colour</label><div class="al-color"><input type="color" id="al-btnInkpick" oninput="al_btnInk.value=this.value"><input id="al_btnInk" maxlength="7" placeholder="Auto"></div></div></div><div class="al-row"><div class="al-f"><label for="al-btnSide">Position</label><select id="al-btnSide"><option value="right">Right of message</option><option value="left">Left of message</option></select></div><div class="al-f"><label for="al-btnStyle">Look</label><select id="al-btnStyle"><option value="solid">Solid pill</option><option value="outline">Outline pill</option><option value="glass">Glass</option><option value="square">Square outline</option><option value="link">Underlined link</option></select></div></div></div></section>
<section class="al-sec"><header><h3>Publishing</h3><p>Schedule and visibility.</p></header><div><div class="al-row"><div class="al-f"><label for="al-start">Start (optional)</label><input type="datetime-local" id="al-start"></div><div class="al-f"><label for="al-end">End (optional)</label><input type="datetime-local" id="al-end"></div></div><label class="al-check"><span><b>Countdown timer</b><small>Uses the End time unless you set a separate countdown time below.</small></span><input type="checkbox" id="al-countdown"></label><div class="al-row"><div class="al-f"><label for="al-until">Countdown ends (optional)</label><input type="datetime-local" id="al-until"></div><div class="al-f"><label for="al-tPos">Timer placement</label><select id="al-tPos"><option value="right">Right of the text</option><option value="left">Left of the text</option><option value="middle">Between headline and message</option><option value="below">Below the message</option><option value="inline">Inside the message, at {timer}</option></select></div></div><div class="al-row"><div class="al-f"><label for="al-tBox">Box size (px)</label><input type="number" id="al-tBox" min="20" max="48"></div><div class="al-f"><label for="al-tFont">Number font size (px)</label><input type="number" id="al-tFont" min="11" max="30"></div></div><div class="al-f"><label for="al-tFamily">Timer font</label><select id="al-tFamily"><option value="site">Site font</option><option value="serif">Serif</option><option value="mono">Mono</option><option value="rounded">Rounded</option><option value="condensed">Condensed</option></select></div><div class="al-f"><label for="al_digit">Timer digit colour</label><div class="al-color"><input type="color" id="al-digitpick" oninput="al_digit.value=this.value"><input id="al_digit" maxlength="7"></div></div><label class="al-check"><span><b>Close button</b><small>Visitors can dismiss the bar</small></span><input type="checkbox" id="al-close"></label><label class="al-check"><span><b>Affiliate or paid link</b><small>Adds an "Ad" label</small></span><input type="checkbox" id="al-affiliate"></label><label class="al-check"><span><b>Show on the website</b><small>Turn the bar live</small></span><input type="checkbox" id="al-on"></label></div></section>
</div><div class="modal-footer"><button class="btn btn-secondary" onclick="closeModal('alert-modal')">Cancel</button><button class="btn btn-primary" onclick="Alerts.submit()">Save alert</button></div></div></div>`);
  }
  const TYPES = { promo: ['Promotions & Growth', '#6d28d9', '#ffffff', 'gradient', 'gift'], update: ['Product & Event Updates', '#0b63c4', '#ffffff', 'soft', 'sparkle'], status: ['Operational & Status', '#fbbf24', '#111111', 'solid', 'warning'] };
  const OLD = { violet: '#6d28d9', blue: '#0b63c4', teal: '#0f766e', green: '#15803d', amber: '#fbbf24', red: '#b91c1c', black: '#171717' };
  const ICONS = 'gift sparkle rocket-launch crown-simple confetti megaphone-simple tag percent lightning fire star seal-check calendar-star ticket bell-ringing broadcast newspaper trophy heart shield-check lock-key handshake wallet diamond globe-hemisphere-west check-circle info clock warning warning-octagon wrench cloud-warning'.split(' ');
  const src = (n) => `https://cdn.jsdelivr.net/npm/@phosphor-icons/core@2.1.1/assets/duotone/${n}-duotone.svg`;
  let picked = 'gift', shown = [];
  const chosen = new Set();
  let items = [], filter = 'all', editing = null, loaded = false;
  const $ = (id) => document.getElementById(id);
  const ref = () => db.collection('site_config').doc('alerts');
  const e = (s) => String(s || '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const state = (a) => !a.on ? 'Off' : a.end && a.end <= Date.now() ? 'Ended' : a.start > Date.now() ? 'Scheduled' : 'Live';
  const day = (t) => t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const local = (t) => t ? new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';

  async function load() {
    // Show the last known list at once, then refresh it from Firestore
    try { items = JSON.parse(localStorage.getItem('zx-admin-alerts')) || items; } catch { /* no cache */ }
    if (items.length) render(); else $('alerts-body').innerHTML = '<tr><td colspan="5">Loading alerts…</td></tr>';
    try { items = (await ref().get()).data()?.items || []; loaded = true; keep(); render(); }
    catch (err) { console.error(err); showToast('Could not load alerts', 'error'); }
  }
  const keep = () => { try { localStorage.setItem('zx-admin-alerts', JSON.stringify(items)); } catch { /* storage blocked */ } };
  // Saving only after a successful load, so a failed read can never wipe the history
  async function save(next, message) {
    if (!loaded) return showToast('Alerts have not loaded yet', 'error');
    try { await ref().set({ items: next }); items = next; keep(); render(); showToast(message, 'success'); return true; }
    catch (err) { console.error(err); showToast('Could not save', 'error'); }
  }
  function render() {
    const list = items.filter((a) => filter === 'all' || (filter === 'live') === (state(a) === 'Live'));
    shown = list.map((a) => a.id);
    $('al-batch').hidden = !chosen.size;
    $('al-count').textContent = `${chosen.size} selected`;
    $('al-all').checked = !!list.length && list.every((a) => chosen.has(a.id));
    $('alerts-body').innerHTML = list.map((a) => `<tr>
      <td><label class="table-checkbox"><input type="checkbox" ${chosen.has(a.id) ? 'checked' : ''} onchange="Alerts.select('${a.id}', this.checked)" aria-label="Select"><span class="checkbox-custom"></span></label></td>
      <td><div class="post-title-cell" title="${e(a.message.replace(/\*|__/g, ''))}"><span class="al-dot" style="background:${a.bg || OLD[a.color]};color:${a.fg || '#fff'}"><i class="al-ico" style="--i:url(${src(ICONS.includes(a.icon) ? a.icon : TYPES[a.type][4])})"></i></span><span class="post-title-link" onclick="Alerts.open('${a.id}')">${e(a.name)}</span></div></td>
      <td class="post-date">${TYPES[a.type][0]}</td>
      <td><span class="post-status ${{ Live: 'published', Scheduled: 'pending' }[state(a)] || 'draft'}"><i class="fas fa-${{ Live: 'check-circle', Scheduled: 'clock' }[state(a)] || 'file-alt'}"></i> ${state(a)}</span></td>
      <td class="post-date">${day(a.start) || 'Right away'}</td>
      <td class="post-date">${day(a.end) || 'No end'}</td>
      <td><div class="action-btns al-actions">
        <button class="al-switch${a.on && state(a) !== 'Ended' ? ' on' : ''}" title="Turn on or off" onclick="Alerts.toggle('${a.id}')"></button>
        <button class="action-btn" title="Edit" onclick="Alerts.open('${a.id}')"><i class="fas fa-pen"></i></button>
        <button class="action-btn" title="Duplicate" onclick="Alerts.copy('${a.id}')"><i class="fas fa-copy"></i></button>
        <button class="action-btn delete" title="Delete" onclick="Alerts.remove('${a.id}')"><i class="fas fa-trash"></i></button></div></td></tr>`).join('') || '<tr><td colspan="7">No alerts here yet. Click New alert.</td></tr>';
  }
  // Accepts "blog", "/blog", "example.com" or a full address
  const fix = (u) => !u || u.startsWith('/') ? u : /^https?:\/\//i.test(u) ? u.replace(/^http:/i, 'https:') : /^[\w-]+(\.[a-z]{2,})+(\/|$)/i.test(u) && !/\.html/.test(u) ? 'https://' + u : '/' + u;
  const hex = (v, d) => /^#[0-9a-f]{6}$/i.test(v) ? v : d;
  const clamp = (id, min, max, d) => Math.min(max, Math.max(min, Number($(id).value) || d));
  const FAM = { serif: 'Georgia,serif', mono: 'monospace', rounded: 'ui-rounded,system-ui', condensed: "'Arial Narrow',sans-serif" };
  const form = () => ({
    name: $('al-name').value.trim(), title: $('al-title2').value.trim(), countdown: $('al-countdown').checked, digit: hex($('al_digit').value, '#d4ff4f'), btnColor: hex($('al_btnColor').value, ''), btnInk: hex($('al_btnInk').value, ''), until: Date.parse($('al-until').value) || 0, tPos: $('al-tPos').value, tBox: clamp('al-tBox', 20, 48, 30), tFont: clamp('al-tFont', 11, 30, 18), tFamily: $('al-tFamily').value, type: $('al-type').value, message: $('al-message').value.trim(),
    label: $('al-label').value.trim(), url: fix($('al-url').value.trim()), bg: hex($('al_bg').value, '#0b63c4'), fg: hex($('al_fg').value, '#ffffff'),
    fill: $('al-fill').value, font: $('al-font').value, btnSide: $('al-btnSide').value, btnStyle: $('al-btnStyle').value, icon: picked, size: Math.min(22, Math.max(11, Number($('al-size').value) || 14)),
    start: Date.parse($('al-start').value) || 0, end: Date.parse($('al-end').value) || 0,
    close: $('al-close').checked, affiliate: $('al-affiliate').checked, on: $('al-on').checked,
  });
  const rich = (t) => e(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/__(.+?)__/g, '<u>$1</u>').replace(/\*(.+?)\*/g, '<i>$1</i>');
  function preview() {
    const a = form(), p = $('al-preview');
    for (const k of ['bg', 'fg', 'digit', 'btnColor', 'btnInk']) if (hex($('al_' + k).value)) $(`al-${k}pick`).value = a[k];
    p.className = `al-p al-p-${a.fill}`;
    p.style.cssText = `font-size:${a.size}px;--c:${a.bg};--t:${a.fg};font-family:${{ serif: 'Georgia,serif', mono: 'monospace', rounded: 'ui-rounded,system-ui', condensed: "'Arial Narrow',sans-serif" }[a.font] || 'inherit'}`;
    const btn = a.label ? `<em class="al-b-${a.btnStyle}" style="${a.btnColor ? `background:${a.btnColor};border-color:${a.btnColor};` : ''}${a.btnInk ? `color:${a.btnInk}` : ''}">${e(a.label)}</em>` : '';
    const time = a.countdown ? `<span class="al-time" style="color:${a.digit};font-family:${FAM[a.tFamily] || 'inherit'};--bh:${a.tBox}px;--fs:${a.tFont}px">${boxes(a.until || a.end)}</span>` : '';
    const at = (k) => (a.tPos === k ? time : '');
    const msg = rich(a.message || 'Your message').replace('{timer}', at('inline'));
    const title = a.title ? `<strong>${e(a.title)}</strong>` : '';
    p.innerHTML = `${a.btnSide === 'left' ? btn : ''}<i class="al-ico" style="--i:url(${src(picked)})"></i>${at('left')}<span class="al-text">${title}${at('middle')}<span>${msg}</span>${at('below')}</span>${at('right')}${a.btnSide === 'right' ? btn : ''}${a.close ? '<span>×</span>' : ''}`;
  }
  const boxes = (end) => {
    const t = Math.max(0, Math.floor(((end || 0) - Date.now()) / 1000));
    const parts = [Math.floor(t / 3600) % 24, Math.floor(t / 60) % 60, t % 60];
    if (t >= 86400) parts.unshift(Math.floor(t / 86400));
    return parts.map((v) => [...String(v).padStart(2, '0')].map((n) => `<b>${n}</b>`).join('')).join(':');
  };
  function pick(n) {
    picked = n;
    $('al-icons').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.title === n));
    preview();
  }
  function fill(a) {
    for (const k of ['name', 'type', 'message', 'label', 'url', 'font', 'fill', 'btnSide', 'btnStyle', 'size']) $('al-' + k).value = a[k];
    $('al-title2').value = a.title || ''; $('al_digit').value = a.digit || '#d4ff4f';
    $('al_btnColor').value = a.btnColor || ''; $('al_btnInk').value = a.btnInk || '';
    $('al_bg').value = a.bg; $('al_fg').value = a.fg;
  }
  function open(id) {
    editing = id || null;
    const a = items.find((x) => x.id === id) || { type: 'promo' }, t = TYPES[a.type];
    fill({ name: '', message: '', label: '', url: '', font: 'site', btnSide: 'right', btnStyle: 'solid', size: 14, bg: OLD[a.color] || t[1], fg: t[2], fill: t[3], ...a });
    $('al-start').value = local(a.start); $('al-end').value = local(a.end);
    $('al-countdown').checked = !!a.countdown; $('al-until').value = local(a.until);
    for (const [k, d] of [['tPos', 'right'], ['tBox', 30], ['tFont', 18], ['tFamily', 'site']]) $('al-' + k).value = a[k] || d; $('al-close').checked = a.close ?? a.type !== 'status'; $('al-affiliate').checked = !!a.affiliate; $('al-on').checked = !!a.on;
    $('al-title').textContent = id ? 'Edit alert' : 'New alert';
    if (!$('al-icons').innerHTML) $('al-icons').innerHTML = ICONS.map((n) => `<button type="button" title="${n}" onclick="Alerts.pick('${n}')"><i class="al-ico" style="--i:url(${src(n)})"></i></button>`).join('');
    pick(ICONS.includes(a.icon) ? a.icon : t[4]); openModal('alert-modal');
  }
  async function submit() {
    const a = form();
    if (!a.name || !a.message) return showToast('Add a name and a message', 'error');
    if (!!a.label !== !!a.url) return showToast('Add both button text and link, or neither', 'error');
    if (a.url && !/^(https:\/\/|\/(?!\/))/i.test(a.url)) return showToast('Link must start with / or https://', 'error');
    if (a.countdown && !((a.until || a.end) > Date.now())) return showToast('Set an End or countdown time in the future', 'error');
    if (a.countdown && a.tPos === 'inline' && !a.message.includes('{timer}')) return showToast('Type {timer} in the message where the timer should go', 'error');
    if (a.start && a.end && a.end <= a.start) return showToast('End must be after start', 'error');
    // The icon is saved inside the alert, so the website never calls another server
    let svg;
    try { const r = await fetch(src(picked)); if (!r.ok) throw r.status; svg = await r.text(); }
    catch { return showToast('Could not download the icon, try again', 'error'); }
    // A new rev shows the bar again to people who closed the older version
    const item = { ...a, svg, id: editing || Date.now().toString(36), rev: Date.now() };
    const next = editing ? items.map((x) => (x.id === editing ? item : x)) : [item, ...items];
    if (await save(next, 'Alert saved')) closeModal('alert-modal');
  }
  function toggle(id) {
    save(items.map((a) => {
      if (a.id !== id) return a;
      const on = !a.on || state(a) === 'Ended';
      return { ...a, on, rev: on ? Date.now() : a.rev, end: on && a.end <= Date.now() ? 0 : a.end };
    }), 'Alert updated');
  }
  // Press once to style the selection, press again to remove the style
  function wrap(mark) {
    const i = $('al-message'), v = i.value, n = mark.length;
    let a = i.selectionStart, b = i.selectionEnd;
    while (a < b && v[a] === ' ') a++;
    while (b > a && v[b - 1] === ' ') b--;
    const find = { '**': /\*\*(.+?)\*\*/g, '__': /__(.+?)__/g, '*': /(?<!\*)\*(?!\*)([^*]+?)\*(?!\*)/g }[mark];
    const hit = [...v.matchAll(find)].find((m) => a >= m.index && b <= m.index + m[0].length);
    if (hit) {
      i.value = v.slice(0, hit.index) + hit[1] + v.slice(hit.index + hit[0].length);
      i.setSelectionRange(hit.index, hit.index + hit[1].length);
    } else {
      const word = v.slice(a, b) || 'text';
      i.value = v.slice(0, a) + mark + word + mark + v.slice(b);
      i.setSelectionRange(a + n, a + n + word.length);
    }
    i.focus(); preview();
  }
  async function batch(action) {
    const list = items.filter((a) => chosen.has(a.id));
    if (action === 'delete' && !confirm(`Delete ${list.length} alerts for good?`)) return;
    const copies = list.map((a, n) => ({ ...a, id: Date.now().toString(36) + n, name: `${a.name} (copy)`, on: false }));
    const next = action === 'delete' ? items.filter((a) => !chosen.has(a.id)) : [...copies, ...items];
    const picks = [...chosen];
    chosen.clear();
    if (!(await save(next, action === 'delete' ? 'Deleted' : 'Duplicated'))) { picks.forEach((id) => chosen.add(id)); render(); }
  }
  window.Alerts = {
    batch,
    select: (id, yes) => { yes ? chosen.add(id) : chosen.delete(id); render(); },
    all: (yes) => { shown.forEach((id) => (yes ? chosen.add(id) : chosen.delete(id))); render(); },
    load, open, submit, toggle, preview, pick,
    wrap,
    copy: (id) => { const a = items.find((x) => x.id === id); save([{ ...a, id: Date.now().toString(36), name: a.name + ' (copy)', on: false }, ...items], 'Copied'); },
    remove: (id) => { if (confirm('Delete this alert for good?')) save(items.filter((a) => a.id !== id), 'Deleted'); },
    filter: (f, btn) => { filter = f; chosen.clear(); btn.parentNode.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn)); render(); },
    // Picking a type sets its usual look
    type: () => { const t = TYPES[$('al-type').value]; $('al_bg').value = t[1]; $('al_fg').value = t[2]; $('al-fill').value = t[3]; $('al-close').checked = $('al-type').value !== 'status'; pick(t[4]); },
  };
  document.addEventListener('DOMContentLoaded', () => { load(); if (location.hash === '#alerts') switchView('alerts'); });
})();