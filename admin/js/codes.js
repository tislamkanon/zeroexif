// Prepaid codes: create, disable, delete and see who used them.
(function () {
  const PLANS = { pass: ['Dash', 2], monthly: ['Pro monthly', 30], annual: ['Pro yearly', 365] };
  const col = () => db.collection('codes');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const dmy = (s) => (s ? s.split('-').reverse().join('/') : 'Never');
  const random = () => { // no 0/O or 1/I, easier to type
    const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const c = [...crypto.getRandomValues(new Uint8Array(8))].map((n) => a[n % a.length]).join('');
    return `ZX-${c.slice(0, 4)}-${c.slice(4)}`;
  };
  const f = (label, html) => `<div class="pr-f"><label>${label}${html}</label></div>`;

  document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="/css/pricing-admin.css">');
  document.querySelector('.cms-view').parentElement.insertAdjacentHTML('beforeend', `<section class="cms-view" id="codes-view">
    <div class="view-header"><div class="view-header-row"><div><h2>Prepaid codes</h2><p>Codes to sell through shops or give away.</p></div></div></div>
    <div class="pr-card"><h2>New code</h2><div class="pr-row">
      ${f('Code (empty = random)', '<input id="c-code" maxlength="30">')}
      ${f('Plan', `<select id="c-plan">${Object.entries(PLANS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>`)}
      ${f('Days of access', '<input id="c-days" type="number" min="1" value="2">')}
      ${f('Total uses (one per account)', '<input id="c-max" type="number" min="1" value="1">')}
      ${f('Redeem before (empty = never)', '<input id="c-exp" type="date">')}
      ${f('How many random codes (for resellers)', '<input id="c-qty" type="number" min="1" max="500" value="1">')}
      ${f('Note (only you see this)', '<input id="c-note">')}
    </div><button class="btn btn-primary" id="c-create" style="margin-bottom:12px">Create code</button></div>
    <div class="pr-card" id="c-list">Loading...</div></section>`);
  (document.querySelector('#nav-b') || document.querySelector('.sidebar-nav')).insertAdjacentHTML('beforeend',
    '<button class="nav-item" data-view="codes" onclick="switchView(\'codes\'); Codes.load(); document.getElementById(\'header-title\').textContent=\'Prepaid codes\'"><i class="pi" style="--i:url(https://cdn.jsdelivr.net/npm/@phosphor-icons/core@2.1.1/assets/regular/ticket.svg)"></i><span class="nav-item-text">Prepaid codes</span></button>');

  const $ = (id) => document.getElementById(id);
  $('c-plan').onchange = () => { $('c-days').value = PLANS[$('c-plan').value][1]; };

  let rows = [];
  const open = new Set(), picked = new Set();
  const icon = (n) => `<i class="pi" style="--i:url(https://cdn.jsdelivr.net/npm/@phosphor-icons/core@2.1.1/assets/regular/${n}.svg)"></i>`;
  const statusOf = (r) => (!r.active ? 'Disabled' : r.expires && r.expires < new Date().toLocaleDateString('en-CA') ? 'Expired' : r.used >= r.maxUses ? 'Used up' : 'Active');
  const COLOR = { Active: 'ok', 'Used up': 'warn', Disabled: 'muted-tag', Expired: 'late' };
  const check = (attr, label, on) => `<input type="checkbox" ${attr} aria-label="${esc(label)}" ${on ? 'checked' : ''}>`;
  const groups = () => rows.reduce((m, r) => m.set(r.note || '', [...(m.get(r.note || '') || []), r]), new Map());

  function download(list, name) {
    const cell = (v) => `"${String(v).replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
    const lines = [['Code', 'Plan', 'Days', 'Used', 'Total uses', 'Redeem before', 'Status', 'Note'],
      ...list.map((r) => [r.id, PLANS[r.planType]?.[0], r.days, r.used, r.maxUses, dmy(r.expires), statusOf(r), r.note || ''])];
    const file = new Blob([lines.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: `${(name || 'codes').replace(/[^\w-]+/g, '-').slice(0, 40)}.csv` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function row(r, grouped, hidden) {
    const status = statusOf(r);
    const b = (act, name, title) => `<button class="action-btn" title="${title}" aria-label="${title}" data-act="${act}" data-id="${esc(r.id)}" data-on="${r.active}">${icon(name)}</button>`;
    return `<tr class="${grouped ? 'in-group' : ''}" ${hidden ? 'hidden' : ''}><td data-l="Code"><span class="code-cell">${check(`data-pick="${esc(r.id)}"`, `Select ${r.id}`, picked.has(r.id))}${icon('ticket')} <code>${esc(r.id)}</code></span></td><td data-l="Plan"><span class="tag plan-${r.planType}">${esc(PLANS[r.planType]?.[0])} · ${esc(r.days)}d</span></td><td data-l="Used">${esc(r.used)}/${esc(r.maxUses)}<progress max="${esc(r.maxUses)}" value="${esc(r.used)}"></progress></td><td data-l="Redeem before">${dmy(r.expires)}</td><td data-l="Status"><span class="tag dot ${COLOR[status]}">${status}</span></td><td data-l="Note">${esc(r.note) || '-'}</td>
      <td class="pr-actions">${b('copy', 'copy', 'Copy')}${b('who', 'users', 'Who used it')}${b('toggle', r.active ? 'pause' : 'play', r.active ? 'Disable' : 'Enable')}${b('delete', 'trash', 'Delete')}</td></tr>`;
  }

  function paint() {
    if (!rows.length) return void ($('c-list').innerHTML = '<p>No codes yet.</p>');
    const body = [...groups()].map(([note, list]) => {
      if (list.length < 2) return row(list[0]);
      const isOpen = open.has(note), name = note || 'No note';
      const left = list.filter((r) => statusOf(r) === 'Active').length;
      return `<tr class="group-row"><td colspan="7"><div class="group-bar">${check(`data-group="${esc(note)}"`, `Select all in ${name}`, list.every((r) => picked.has(r.id)))}
        <button type="button" class="group-toggle" data-open="${esc(note)}" aria-expanded="${isOpen}">${icon(isOpen ? 'caret-down' : 'caret-right')}<b>${esc(name)}</b></button>
        <span class="tag">${list.length} codes</span><span class="tag dot ${left ? 'ok' : 'muted-tag'}">${left} active</span>
        <button type="button" class="btn btn-secondary group-csv" data-csv="${esc(note)}">${icon('download-simple')} CSV</button></div></td></tr>${list.map((r) => row(r, true, !isOpen)).join('')}`;
    }).join('');
    const bulk = (act, name, text) => `<button type="button" class="btn btn-secondary" data-bulk="${act}" ${picked.size ? '' : 'disabled'}>${icon(name)} ${text}</button>`;
    $('c-list').innerHTML = `<div class="bulk-bar"><label>${check('data-all', 'Select all codes', picked.size === rows.length)} <span>${picked.size ? `${picked.size} selected` : 'Select all'}</span></label>
      <div>${bulk('download', 'download-simple', 'Download')}${bulk('enable', 'play', 'Enable')}${bulk('disable', 'pause', 'Disable')}${bulk('delete', 'trash', 'Delete')}</div></div>
      <div class="pr-table"><table class="zx-table"><thead><tr><th>Code</th><th>Plan</th><th>Used</th><th>Redeem before</th><th>Status</th><th>Note</th><th>Actions</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  async function load() {
    try {
      rows = (await col().get()).docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.createdAt - a.createdAt);
      const ids = new Set(rows.map((r) => r.id));
      picked.forEach((id) => { if (!ids.has(id)) picked.delete(id); });
      paint();
    } catch (e) { console.error(e); $('c-list').textContent = 'Could not load codes.'; }
  }

  $('c-list').onchange = (e) => {
    const t = e.target, set = (list) => list.forEach((r) => (t.checked ? picked.add(r.id) : picked.delete(r.id)));
    if (t.dataset.pick) set([{ id: t.dataset.pick }]);
    else if (t.dataset.group !== undefined) set(groups().get(t.dataset.group));
    else if (t.hasAttribute('data-all')) set(rows);
    else return;
    paint();
  };

  async function bulk(button) {
    const act = button.dataset.bulk, list = rows.filter((r) => picked.has(r.id));
    if (act === 'download') return download(list, 'selected-codes');
    // Deleting needs a second click
    if (act === 'delete' && !button.classList.contains('sure')) {
      button.classList.add('sure');
      button.lastChild.textContent = ` Delete ${list.length}?`;
      return;
    }
    button.disabled = true;
    try {
      for (let n = 0; n < list.length; n += 400) {
        const batch = db.batch();
        list.slice(n, n + 400).forEach((r) => (act === 'delete' ? batch.delete(col().doc(r.id)) : batch.update(col().doc(r.id), { active: act === 'enable' })));
        await batch.commit();
      }
      showToast(`${list.length} codes ${{ delete: 'deleted', enable: 'resumed', disable: 'updated' }[act]}`, 'success');
      picked.clear();
    } catch (e) { console.error(e); showToast('That did not work', 'error'); }
    await load();
  }

  $('c-create').onclick = async () => {
    const custom = $('c-code').value.trim().toUpperCase(), qty = Number($('c-qty').value);
    const days = Number($('c-days').value), maxUses = Number($('c-max').value), expires = $('c-exp').value;
    if (custom && !/^[A-Z0-9-]{4,30}$/.test(custom)) return showToast('Code: 4 to 30 letters, numbers or -', 'error');
    if (!Number.isInteger(days) || days < 1 || !Number.isInteger(maxUses) || maxUses < 1) return showToast('Days and uses must be whole numbers above 0', 'error');
    if (!Number.isInteger(qty) || qty < 1 || qty > 500) return showToast('Make 1 to 500 codes at a time', 'error');
    if (custom && qty > 1) return showToast('Leave the code empty to make several', 'error');
    if (expires && expires < new Date().toLocaleDateString('en-CA')) return showToast('That date is in the past', 'error');
    $('c-create').disabled = true;
    const data = { planType: $('c-plan').value, days, maxUses, used: 0, expires, active: true, note: $('c-note').value.trim(), createdAt: Date.now() };
    const made = [];
    try {
      if (custom && (await col().doc(custom).get()).exists) return showToast('That code already exists', 'error');
      for (let n = 0; n < qty; n++) {
        const id = custom || random();
        await col().doc(id).set(data);
        made.push(id);
      }
      $('c-code').value = $('c-note').value = '';
      $('c-qty').value = 1;
      showToast(qty > 1 ? `Created ${qty} codes` : `Created ${made[0]}`, 'success');
    } catch (e) {
      console.error(e);
      showToast(`Stopped after ${made.length} codes`, 'error');
    } finally {
      // Several codes are downloaded as a list to hand to a seller
      if (made.length > 1) {
        const rows = [['Code', 'Plan', 'Days', 'Redeem before'], ...made.map((id) => [id, PLANS[data.planType][0], days, expires ? dmy(expires) : 'Never'])];
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' })), download: `zeroexif-codes-${Date.now()}.csv` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
      $('c-create').disabled = false;
      await load();
    }
  };

  $('c-list').onclick = async (e) => {
    const other = e.target.closest('[data-open], [data-csv], [data-bulk]');
    if (other) {
      const d = other.dataset;
      if (d.bulk) return bulk(other);
      if (d.csv !== undefined) return download(groups().get(d.csv), d.csv);
      if (!open.delete(d.open)) open.add(d.open);
      return paint();
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const { act, id } = b.dataset;
    try {
      if (act === 'copy') { await navigator.clipboard.writeText(id); return showToast('Copied', 'success'); }
      if (act === 'who') {
        // Second click closes the list
        const shown = b.closest('tr').nextElementSibling;
        if (shown?.classList.contains('who-row')) { shown.remove(); b.setAttribute('aria-expanded', 'false'); return; }
        b.disabled = true; // no second list while this one loads
        const list = (await col().doc(id).collection('redemptions').get()).docs.map((d) => `${d.data().email || d.id} (${new Date(d.data().at).toLocaleDateString('en-GB')})`);
        b.closest('tr').insertAdjacentHTML('afterend', `<tr class="who-row"><td colspan="7">${list.map(esc).join('<br>') || 'Nobody yet'}</td></tr>`);
        b.disabled = false;
        return void b.setAttribute('aria-expanded', 'true');
      }
      if (act === 'toggle') await col().doc(id).update({ active: b.dataset.on !== 'true' });
      if (act === 'delete') {
        if (b.textContent.trim() !== 'Sure?') return void (b.textContent = 'Sure?');
        await col().doc(id).delete();
      }
      await load();
    } catch (err) { console.error(err); b.disabled = false; showToast('That did not work', 'error'); }
  };

  window.Codes = { load };
  if (sessionStorage.getItem('zx-view') === 'codes') load();
})();