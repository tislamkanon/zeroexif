// Pricing editor. Saves to Firestore doc site_config/pricing.
(function () {
  const price = (label, value, unit) => ({ label, price: value, unit, sale: 0, offer: '', start: '', end: '', url: '', font: '', size: 14, color: '' });
  const NO_CARD = 'No payment method required';
  // Same names and drawings as public/assets/js/pricing.js
  // Line icons drawn on a 24px grid. "report" is the PDF icon (Phosphor, MIT).
  const LINES = {
    files: "M14 3H6v18h12V7zM14 3v4h4",
    stack: "M12 3 3 8l9 5 9-5zM3 13l9 5 9-5",
    size: "M4 7c0-5 16-5 16 0s-16 5-16 0v10c0 5 16 5 16 0V7",
    eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
    check: "M4 12l5 5L20 6",
    cross: "M6 6l12 12M18 6 6 18",
    device: "M4 5h16v11H4zM2 20h20",
    lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
    noads: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M6 6l12 12",
    star: "M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6L12 16.700 6.700 19.600l1.100-6L3.400 9.400l6-.8z",
    cancel: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9 9l6 6M15 9l-6 6",
    table: "M3 5h18v14H3zM3 10h18M9 5v14",
    bolt: "M13 2 4 14h7l-1 8 9-12h-7z",
    nocard: "M3 5h18v14H3zM3 10h18M7 15h3M4 3l16 18",
  };
  const PDF = '<path d="M224,152a8,8,0,0,1-8,8H192v16h16a8,8,0,0,1,0,16H192v16a8,8,0,0,1-16,0V152a8,8,0,0,1,8-8h32A8,8,0,0,1,224,152ZM92,172a28,28,0,0,1-28,28H56v8a8,8,0,0,1-16,0V152a8,8,0,0,1,8-8H64A28,28,0,0,1,92,172Zm-16,0a12,12,0,0,0-12-12H56v24h8A12,12,0,0,0,76,172Zm88,8a36,36,0,0,1-36,36H112a8,8,0,0,1-8-8V152a8,8,0,0,1,8-8h16A36,36,0,0,1,164,180Zm-16,0a20,20,0,0,0-20-20h-8v40h8A20,20,0,0,0,148,180ZM40,112V40A16,16,0,0,1,56,24h96a8,8,0,0,1,5.66,2.34l56,56A8,8,0,0,1,216,88v24a8,8,0,0,1-16,0V96H152a8,8,0,0,1-8-8V40H56v72a8,8,0,0,1-16,0ZM160,80h28.69L160,51.31Z"/>';
  const ICON_NAMES = [...Object.keys(LINES), "report"];
  const svg = (n) => !ICON_NAMES.includes(n) ? '<span>Auto</span>'
    : n === 'report' ? `<svg class="is-fill" viewBox="0 0 256 256" aria-hidden="true">${PDF}</svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${LINES[n]}"/></svg>`;
  const featRow = (text, icon) => `<div class="pr-feat" data-icon="${esc(icon)}"><details class="pr-pick"><summary title="Choose icon">${svg(icon)}</summary><div>${['', ...ICON_NAMES].map((n) => `<button type="button" data-pick="${n}" title="${n || 'Automatic'}">${svg(n)}</button>`).join('')}</div></details><input value="${esc(text)}" aria-label="Feature"><button type="button" data-act="up" title="Move up">&uarr;</button><button type="button" data-act="remove" title="Remove">&times;</button></div>`;
  const paid = ['Unlimited files','Up to 50 files per batch','100 MB per file, 500 MB per batch','Everything in Zero','No ads', 'Downloadable cleaning report (PDF)', 'Exclusive tools as they launch'];
  const DEFAULTS = [
    { id: 'zero', name: 'Zero', tagline: 'For everyday cleaning', features: ['10 files every 24 hours','Up to 10 files per batch','100 MB per file, 500 MB per batch','See hidden details before cleaning','Before and after check','Files stay on your device', NO_CARD], icons: ['', '', '', '', '', '', 'nocard'], prices: [price('Free', 0, 'free')] },
    { id: 'dash', name: 'Dash', tagline: 'For a one-off pile of files', features: paid, prices: [price('48 hours', 2.99, 'for 48 hours')] },
    { id: 'pro', name: 'Pro', tagline: 'For regular use', features: paid, prices: [price('Monthly', 5.99, 'per month'), price('Yearly', 49, 'per year')] },
  ];
  const ref = () => db.collection('site_config').doc('pricing');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const field = (label, key, value, type = 'text') =>
    `<div class="pr-f"><label>${label}<input data-k="${key}" type="${type}" ${type === 'number' ? 'min="0" step="0.01"' : ''} value="${esc(value)}"></label></div>`;
  const select = (label, key, value, options) =>
    `<div class="pr-f"><label>${label}<select data-k="${key}">${options.map(([v, t]) => `<option value="${v}" ${v === (value || '') ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>`;
  const section = (title, hint, body) => `<div class="pr-sec"><header><h3>${title}</h3><p>${hint}</p></header><div>${body}</div></div>`;

  document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="/css/pricing-admin.css">');
  document.querySelector('.cms-view').parentElement.insertAdjacentHTML('beforeend',
    `<section class="cms-view" id="pricing-view"><div class="view-header"><div class="view-header-row"><div><h2>Pricing</h2><p>Plans, prices and offers on the pricing page.</p></div>
    <div class="pr-actions"><button class="btn btn-secondary" id="pricing-reset">Fill defaults</button><button class="btn btn-primary" id="pricing-save" disabled>Save pricing</button></div></div></div><div id="pricing-form">Loading...</div></section>`);
  (document.querySelector('#nav-b') || document.querySelector('.sidebar-nav')).insertAdjacentHTML('beforeend',
    '<button class="nav-item" data-view="pricing" onclick="switchView(\'pricing\'); Pricing.load(); document.getElementById(\'header-title\').textContent=\'Pricing\'"><i class="pi" style="--i:url(https://cdn.jsdelivr.net/npm/@phosphor-icons/core@2.1.1/assets/regular/tag.svg)"></i><span class="nav-item-text">Pricing</span></button>');
  const form = document.getElementById('pricing-form');
  const saveBtn = document.getElementById('pricing-save');
  let loaded = false, current = 'zero';
  saveBtn.onclick = () => save();
  document.getElementById('pricing-reset').onclick = () => render(DEFAULTS);

  function render(plans) {
    saveBtn.disabled = false;
    form.innerHTML = plans.map((p) => `<div class="pr-card" data-plan="${esc(p.id)}"><h2>${esc(p.name)}</h2>
      ${section('Basics', 'Name, short line and features.', `<div class="pr-row">${field('Name', 'name', p.name)}${field('Short line', 'tagline', p.tagline)}</div>
        <div class="pr-f"><span class="pr-label">Features</span><div class="pr-feats">${p.features.map((f, i) => featRow(f, p.icons?.[i] || '')).join('')}</div><button type="button" class="btn btn-secondary" data-act="add">Add feature</button></div>`)}
      ${p.prices.map((x) => `<div data-price="${esc(x.label)}">${p.id === 'zero'
        ? section('Price', 'Always free.', field('Text after price', 'unit', x.unit))
        : section(`Price: ${esc(x.label)}`, 'Shown on the pricing page.', `<div class="pr-row">${field('Price (USD)', 'price', x.price, 'number')}${field('Text after price', 'unit', x.unit)}</div>${field('Checkout link (https)', 'url', x.url, 'url')}`)
          + section('Offer', 'Price 0 means no offer.', `<div class="pr-row">${field('Offer price', 'sale', x.sale, 'number')}${field('Offer text', 'offer', x.offer)}</div><div class="pr-row">${field('Starts', 'start', x.start, 'date')}${field('Ends', 'end', x.end, 'date')}</div><div class="pr-row">${select('Offer font', 'font', x.font, [['', 'Site font'], ['serif', 'Serif'], ['mono', 'Typewriter'], ['rounded', 'Rounded'], ['bold', 'Heavy']])}${field('Text size (12 to 32 px)', 'size', x.size || 14, 'number')}</div><div class="pr-row">${select('Color', 'colorMode', x.color ? 'custom' : '', [['', 'Theme color'], ['custom', 'Custom']])}${field('Custom color', 'color', x.color || '#2f7df6', 'color')}</div>`)}</div>`).join('')}
    </div>`).join('');
    form.insertAdjacentHTML('afterbegin', `<div class="pr-tabs">${plans.map((p) => `<button type="button" data-tab="${esc(p.id)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${({ zero: 'M14 3H6v18h12V7zM14 3v4h4', dash: 'M13 2 4 14h7l-1 8 9-12h-7z', pro: 'M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6L12 16.7 6.7 19.6l1.1-6L3.4 9.4l6-.8z' })[p.id]}"/></svg>${esc(p.name)}</button>`).join('')}</div>`);
    const show = (id) => {
      form.querySelectorAll('[data-plan]').forEach((c) => { c.hidden = c.dataset.plan !== id; });
      form.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === (current = id)));
    };
    form.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => show(b.dataset.tab); });
    show(current);
  }

  // Feature rows: choose icon, move, remove, add
  form.addEventListener('click', (e) => {
    const b = e.target.closest('button'), row = e.target.closest('.pr-feat');
    if (b?.dataset.pick !== undefined && row) {
      row.dataset.icon = b.dataset.pick;
      row.querySelector('summary').innerHTML = svg(b.dataset.pick);
      row.querySelector('details').open = false;
    } else if (b?.dataset.act === 'remove') row.remove();
    else if (b?.dataset.act === 'up') row.previousElementSibling?.before(row);
    else if (b?.dataset.act === 'add') b.previousElementSibling.insertAdjacentHTML('beforeend', featRow('', ''));
  });

  function read() {
    return [...form.querySelectorAll('[data-plan]')].map((box) => {
      const get = (root, k) => root.querySelector(`[data-k="${k}"]`)?.value.trim() ?? '';
      const base = DEFAULTS.find((d) => d.id === box.dataset.plan);
      const rows = [...box.querySelectorAll('.pr-feat')].map((r) => [r.querySelector('input').value.trim(), r.dataset.icon]).filter(([t]) => t);
      return {
        id: base.id, name: get(box, 'name'), tagline: get(box, 'tagline'),
        features: rows.map(([t]) => t), icons: rows.map(([, i]) => i),
        prices: [...box.querySelectorAll('[data-price]')].map((row) => ({
          label: row.dataset.price, price: Number(get(row, 'price')), sale: Number(get(row, 'sale')), unit: get(row, 'unit'),
          offer: get(row, 'offer'), start: get(row, 'start'), end: get(row, 'end'), url: get(row, 'url'),
          font: get(row, 'font'), size: Number(get(row, 'size')) || 14, color: get(row, 'colorMode') === 'custom' ? get(row, 'color') : '',
        })),
      };
    });
  }

  function problem(plans) {
    for (const p of plans) {
      if (!p.name) return 'Every plan needs a name';
      for (const x of p.prices) {
        if (p.id !== 'zero' && !(x.price > 0)) return `${p.name}: price must be above 0`;
        if (x.sale < 0 || (x.sale && x.sale >= x.price)) return `${p.name}: offer price must be below the price`;
        if (x.start && x.end && x.end < x.start) return `${p.name}: offer ends before it starts`;
        if (x.url && !x.url.startsWith('https://')) return `${p.name}: checkout link must start with https://`;
      }
    }
  }

  async function save() {
    const plans = read(), error = problem(plans);
    if (error) return showToast(error, 'error');
    try { await ref().set({ plans, updatedAt: Date.now(), version: 2 }); showToast('Pricing saved', 'success'); }
    catch (e) { console.error(e); showToast('Could not save', 'error'); }
  }

  async function load() {
    if (loaded) return; // keep unsaved typing when switching views
    try {
      const data = (await ref().get()).data();
      const plans = data?.plans || DEFAULTS;
      // Adds the new line once to pricing saved before it existed. It goes live when you press Save.
      const zero = data?.plans && data.version !== 2 && plans.find((p) => p.id === 'zero');
      if (zero && !zero.features.includes(NO_CARD)) {
        zero.icons = zero.features.map((_, i) => zero.icons?.[i] || '').concat('nocard');
        zero.features = [...zero.features, NO_CARD];
        showToast('Added "No payment method required". Press Save pricing to publish', 'warning');
      }
      render(plans);
      loaded = true;
    }
    catch (e) { console.error(e); form.textContent = 'Could not load pricing. Open this page again to retry.'; }
  }

  window.Pricing = { load };
  if (sessionStorage.getItem('zx-view') === 'pricing') load();
})();