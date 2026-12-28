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

  async function load() {
    try {
      const rows = (await col().get()).docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.createdAt - a.createdAt);
      const today = new Date().toLocaleDateString('en-CA');
      const icon = (n) => `<i class="pi" style="--i:url(https://cdn.jsdelivr.net/npm/@phosphor-icons/core@2.1.1/assets/regular/${n}.svg)"></i>`;
      $('c-list').innerHTML = !rows.length ? '<p>No codes yet.</p>' : `<div class="pr-table"><table class="zx-table"><thead><tr><th>Code</th><th>Plan</th><th>Used</th><th>Redeem before</th><th>Status</th><th>Note</th><th>Actions</th></tr></thead><tbody>${rows.map((r) => {
        const status = !r.active ? 'Disabled' : r.expires && r.expires < today ? 'Expired' : r.used >= r.maxUses ? 'Used up' : 'Active';
        const b = (act, name, title) => `<button class="action-btn" title="${title}" aria-label="${title}" data-act="${act}" data-id="${esc(r.id)}" data-on="${r.active}">${icon(name)}</button>`;
        return `<tr><td data-l="Code">${icon('ticket')} <code>${esc(r.id)}</code></td><td data-l="Plan"><span class="tag plan-${r.planType}">${esc(PLANS[r.planType]?.[0])} · ${esc(r.days)}d</span></td><td data-l="Used">${esc(r.used)}/${esc(r.maxUses)}<progress max="${esc(r.maxUses)}" value="${esc(r.used)}"></progress></td><td data-l="Redeem before">${dmy(r.expires)}</td><td data-l="Status"><span class="tag dot ${{ Active: 'ok', 'Used up': 'warn', Disabled: 'muted-tag', Expired: 'late' }[status]}">${status}</span></td><td data-l="Note">${esc(r.note) || '-'}</td>
          <td class="pr-actions">${b('copy', 'copy', 'Copy')}${b('who', 'users', 'Who used it')}${b('toggle', r.active ? 'pause' : 'play', r.active ? 'Disable' : 'Enable')}${b('delete', 'trash', 'Delete')}</td></tr>`;
      }).join('')}</tbody></table></div>`;
    } catch (e) { console.error(e); $('c-list').textContent = 'Could not load codes.'; }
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
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const { act, id } = b.dataset;
    try {
      if (act === 'copy') { await navigator.clipboard.writeText(id); return showToast('Copied', 'success'); }
      if (act === 'who') {
        const list = (await col().doc(id).collection('redemptions').get()).docs.map((d) => `${d.data().email || d.id} (${new Date(d.data().at).toLocaleDateString('en-GB')})`);
        b.closest('tr').insertAdjacentHTML('afterend', `<tr><td colspan="7">${list.map(esc).join('<br>') || 'Nobody yet'}</td></tr>`);
        return void (b.disabled = true);
      }
      if (act === 'toggle') await col().doc(id).update({ active: b.dataset.on !== 'true' });
      if (act === 'delete') {
        if (b.textContent.trim() !== 'Sure?') return void (b.textContent = 'Sure?');
        await col().doc(id).delete();
      }
      await load();
    } catch (err) { console.error(err); showToast('That did not work', 'error'); }
  };

  window.Codes = { load };
  if (sessionStorage.getItem('zx-view') === 'codes') load();
})();