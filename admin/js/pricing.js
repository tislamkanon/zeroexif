// Pricing editor. Saves to Firestore doc site_config/pricing.
(function () {
  const price = (label, value, unit) => ({ label, price: value, unit, sale: 0, offer: '', start: '', end: '', url: '', font: '', size: 14, color: '' });
  const paid = ['Unlimited files','Up to 50 files per batch','100 MB per file, 500 MB per batch','Everything in Zero','No ads', 'Downloadable cleaning report (PDF)', 'Exclusive tools as they launch'];
  const DEFAULTS = [
    { id: 'zero', name: 'Zero', tagline: 'For everyday cleaning', features: ['10 files every 24 hours','Up to 10 files per batch','100 MB per file, 500 MB per batch','See hidden details before cleaning','Before and after check','Files stay on your device'], prices: [price('Free', 0, 'free')] },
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
        <div class="pr-f"><label>Features, one per line<textarea data-k="features" rows="8">${esc(p.features.join('\n'))}</textarea></label></div>`)}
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

  function read() {
    return [...form.querySelectorAll('[data-plan]')].map((box) => {
      const get = (root, k) => root.querySelector(`[data-k="${k}"]`)?.value.trim() ?? '';
      const base = DEFAULTS.find((d) => d.id === box.dataset.plan);
      return {
        id: base.id, name: get(box, 'name'), tagline: get(box, 'tagline'),
        features: get(box, 'features').split('\n').map((s) => s.trim()).filter(Boolean),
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
    try { await ref().set({ plans, updatedAt: Date.now() }); showToast('Pricing saved', 'success'); }
    catch (e) { console.error(e); showToast('Could not save', 'error'); }
  }

  async function load() {
    if (loaded) return; // keep unsaved typing when switching views
    try { render((await ref().get()).data()?.plans || DEFAULTS); loaded = true; }
    catch (e) { console.error(e); form.textContent = 'Could not load pricing. Open this page again to retry.'; }
  }

  window.Pricing = { load };
  if (sessionStorage.getItem('zx-view') === 'pricing') load();
})();