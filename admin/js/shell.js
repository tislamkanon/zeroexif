// New admin shell: sidebar, top bar, dashboard, tasks and settings. Sits on top of cms.js without removing its markup.
(function () {
  // Clearing the # path must not make cms.js jump back to the dashboard. Registered first, so it runs first.
  window.addEventListener('hashchange', (e) => { if (!location.hash) e.stopImmediatePropagation(); });
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const ico = (n) => `<i class="pi" style="--i:url(https://cdn.jsdelivr.net/npm/@phosphor-icons/core@2.1.1/assets/regular/${n}.svg)"></i>`;
  const startHash = location.hash.slice(1) || sessionStorage.getItem('zx-view');
  const profile = () => { try { return { name: 'Kanon', title: '', email: '', ...JSON.parse(localStorage.getItem('zx-admin-profile')) }; } catch { return { name: 'Kanon', title: '', email: '' }; } };
  const face = (p) => (/^data:image\/jpeg;base64,[\w+\/=]+$/.test(p.photo || '') ? `<img class="avatar" src="${p.photo}" alt="">` : `<b class="avatar">${esc(p.name[0])}</b>`);
  const ms = (v) => v?.toMillis ? v.toMillis() : Number(new Date(v || 0));
  const iso = (d = new Date()) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  let tasks = [], tasksLoaded = false, posts = [], users = [], tickets = [], staff = [];
  const f = { view: 'all', level: '', due: '', q: '' };
  const day = (n) => iso(new Date(Date.now() + n * 864e5));
  const nice = (d) => new Date(d + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const csv = (name, rows) => { const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`; const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' })), download: `${name}-${iso()}.csv` }); a.click(); URL.revokeObjectURL(a.href); };
  const taskDoc = () => db.collection('admin_data').doc('tasks');

  // Sidebar
  const nav = $('.sidebar-nav');
  const item = (v, label, icon) => `<button class="nav-item" data-view="${v}" onclick="switchView('${v}')">${ico(icon)}<span class="nav-item-text">${label}</span></button>`;
  const blog = $('.nav-item[data-view="posts"]'), alerts = $('.nav-item[data-view="alerts"]');
  [...nav.children].forEach((c) => (c.style.display = 'none'));
  nav.insertAdjacentHTML('beforeend', `<div id="nav-a">${item('dashboard', 'Dashboard', 'house')}${item('tasks', 'Tasks', 'briefcase')}${item('activity', 'Activity', 'trend-up')}${item('users', 'Users', 'users', 'users')}</div><div class="nav-group">Management</div><div id="nav-b">${item('support', 'Support', 'headset', 'support')}</div>`);
  for (const [btn, label, icon] of [[alerts, 'Alert Bar', 'megaphone'], [blog, 'Blog', 'article']]) {
    if (!btn) continue;
    $('i', btn).outerHTML = ico(icon);
    $('.nav-item-text', btn).textContent = label;
    $('#nav-b').append(btn);
  }
  const foot = $('.sidebar-footer');
  [...foot.children].forEach((c) => (c.style.display = 'none'));
  const userRow = () => {
    const p = profile();
    $('#me')?.remove();
    foot.insertAdjacentHTML('beforeend', `<div id="me">${face(p)}<span class="nav-item-text">${esc(p.name)}<small id="me-role" style="display:block;opacity:.65;font-size:11px">${esc(window.zxRoleName || '')}</small></span><button title="Settings" onclick="switchView('settings')">${ico('gear')}</button><button title="Log out" onclick="logoutNow()">${ico('sign-out')}</button></div>`);
  };

  // Top bar
  const right = $('.header-right');
  [...right.children].forEach((c) => (c.style.display = 'none'));
  right.insertAdjacentHTML('beforeend', `<button class="top-btn only-dashboard" onclick="Shell.export()">${ico('download-simple')} Export</button><button class="top-btn only-dashboard" title="Settings" onclick="switchView('settings')">${ico('gear')}</button><button class="top-btn primary only-tasks" onclick="document.getElementById('t-title').focus()">${ico('plus')} New task</button><details class="menu only-tasks"><summary class="top-btn" aria-label="More">${ico('dots-three')}</summary><div><button onclick="Shell.csvTasks()">Download as CSV</button><button onclick="Shell.clearDone()">Clear completed</button></div></details><details class="menu only-dashboard" id="notes"><summary class="top-btn" aria-label="Notifications">${ico('bell')}<i id="dot" hidden></i></summary><div id="note-list"></div></details><button class="top-btn" title="Theme" onclick="toggleTheme()"><span class="sun">${ico('sun')}</span><span class="moon">${ico('moon')}</span></button>`);

  // Pages
  const content = $('.cms-content'), dash = $('#dashboard-view');
  [...dash.children].forEach((c) => (c.style.display = 'none'));
  dash.insertAdjacentHTML('beforeend', '<div id="dash"></div>');
  const hero = (small, title, sub = '') => `<div class="hero"><small>${small}</small><h1>${title}</h1>${sub}</div>`;
  const soon = (v, t, text) => `<section id="${v}-view" class="cms-view">${hero('ZeroExif', t)}<p class="muted">${text}</p></section>`;
  content.insertAdjacentHTML('beforeend', `<section id="tasks-view" class="cms-view"></section><section id="activity-view" class="cms-view"></section><section id="settings-view" class="cms-view"></section>${soon('users', 'Users', 'User management is not built yet.')}${soon('support', 'Support', 'The support inbox is not built yet.')}`);

  const stat = (label, value, icon) => `<div class="stat">${icon ? ico(icon) : ''}<span>${label}</span><b>${value}</b></div>`;
  const counts = () => {
    const today = iso(), week = Date.now() - 7 * 864e5, open = tasks.filter((t) => !t.done);
    return { today: open.filter((t) => t.due === today).length, over: open.filter((t) => t.due && t.due < today).length, done: tasks.filter((t) => t.done && t.doneAt > week).length, open: open.length };
  };
  const num = (v) => `<b data-n="${v}">${v}</b>`;
  // Numbers count up once when a page is opened
  let fresh = true;
  const animate = () => fresh && (fresh = false, document.querySelectorAll('[data-view-root] [data-n], #dash [data-n], #tasks-view [data-n]').forEach((el) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = +el.dataset.n, t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / 700); el.textContent = Math.round(to * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }));
  const row = (t) => `<div class="task tk-row${t.done ? ' done' : ''}"><input type="checkbox" aria-label="Done" ${t.done ? 'checked' : ''} onchange="Shell.tick('${t.id}')"><span class="tk-title">${esc(t.title)}</span><em class="tag lv-${t.level}">${ico('flag')} ${t.level}</em><em class="tag ${!t.done && t.due && t.due < iso() ? 'late' : ''}">${ico('calendar-blank')} ${t.due ? nice(t.due) : 'No date'}</em><span class="tk-who"><b class="avatar">${esc((t.who || '?')[0])}</b><small>${esc(t.who || 'Nobody')}</small></span><button aria-label="Delete" onclick="Shell.del('${t.id}')">${ico('trash')}</button></div>`;
  const byDue = (a, b) => (a.due || '9').localeCompare(b.due || '9');

  function signupChart() {
    const days = [...Array(30)].map((_, i) => day(i - 29));
    const v = days.map((d) => users.filter((u) => u.createdAt && iso(new Date(ms(u.createdAt))) === d).length);
    const max = Math.max(4, ...v), pts = v.map((n, i) => `${(i / 29) * 600},${190 - (n / max) * 170}`).join(' L');
    return `<section class="panel chart"><h3>User signups</h3><p><b>${v.reduce((a, b) => a + b, 0)}</b> in the last 30 days</p><svg viewBox="0 0 600 192" preserveAspectRatio="none" role="img" aria-label="Signups per day"><path class="grid" d="M0 20H600M0 77H600M0 133H600M0 190H600"/><path class="area" d="M0,190 L${pts} L600,190Z"/><path class="line" pathLength="1" d="M${pts}"/></svg><div class="axis">${[0, 10, 19, 29].map((i) => `<span>${nice(days[i])}</span>`).join('')}</div></section>`;
  }
  function viewsChart() {
    const top = posts.filter((p) => p.published).sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5), max = Math.max(1, ...top.map((p) => p.views || 0));
    return `<section class="panel"><h3>Blog post views</h3>${top.map((p) => `<div class="hbar"><span>${esc(p.title || 'Untitled')}</span><b>${p.views || 0}</b><i><u style="width:${((p.views || 0) / max) * 100}%"></u></i></div>`).join('') || '<p class="muted">Publish a post to see its views here.</p>'}</section>`;
  }

  function dashboard() {
    const now = new Date(), h = now.getHours(), c = counts();
    const big = (l, v, i, to) => `<button class="stat" onclick="switchView('${to}')">${ico(i)}<span>${l}</span>${num(v)}</button>`;
    const pending = tasks.filter((t) => !t.done).sort(byDue).slice(0, 6);
    $('#dash').innerHTML = `<div class="hero"><div><small>${now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</small><h1>Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, ${esc(profile().name.split(' ')[0])}</h1><p class="mini"><span>${c.today} due today</span><span>${c.over} overdue</span><span>${c.done} completed this week</span></p></div>
      <div class="stats">${big('Users signed up', users.length, 'users', 'users')}${big('Pro users', users.filter((u) => u.plan === 'pro').length, 'crown', 'users')}${big('Open requests', tickets.filter((t) => forMe(t) && !['closed', 'fixed'].includes(t.status)).length, 'headset', 'support')}${big('Blogs published', posts.filter((p) => p.published).length, 'article', 'posts')}${big('Blog views', posts.reduce((n, p) => n + (p.views || 0), 0), 'eye', 'posts')}</div></div>
      <div class="duo">${signupChart()}${viewsChart()}</div><section class="panel"><h3>Pending tasks</h3>${pending.map(row).join('') || '<p class="muted">Nothing pending.</p>'}</section>`;
    notes(); animate();
  }

  const ago = (t) => { const m = Math.floor((Date.now() - t) / 60000); const [n, u] = m < 60 ? [m, 'min'] : m < 1440 ? [Math.floor(m / 60), 'hour'] : [Math.floor(m / 1440), 'day']; return m < 1 ? 'Just now' : `${n} ${u}${n > 1 && u !== 'min' ? 's' : ''} ago`; };
  function badge() {
    const item = document.querySelector('.nav-item[data-view="support"]');
    if (!item) return;
    let el = item.querySelector('.zx-count');
    if (!el) {
      el = item.appendChild(document.createElement('span'));
      el.className = 'zx-count';
      el.style.cssText = 'margin-left:auto;min-width:20px;padding:1px 6px;border-radius:99px;background:#e5484d;color:#fff;font-size:11px;font-weight:700;text-align:center';
    }
    const n = tickets.filter((t) => forMe(t) && !['closed', 'fixed'].includes(t.status)).length;
    el.textContent = n > 99 ? '99+' : n;
    el.hidden = !n;
  }

  // Notification sound. Browsers only allow it after one click or key press on the page.
  const chime = new Audio('/sounds/notification.mp3');
  let heard = null, unlocked = false;
  function ring() {
    chime.currentTime = 0;
    chime.play().catch(() => showToast('Click anywhere once to turn on notification sounds', 'warning'));
  }
  const unlock = () => {
    if (unlocked) return;
    unlocked = true;
    chime.muted = true;
    chime.play().then(() => { chime.pause(); chime.currentTime = 0; }).catch(() => { unlocked = false; }).finally(() => { chime.muted = false; });
  };
  addEventListener('pointerdown', unlock);
  addEventListener('keydown', unlock);

  // Tab title and icon show what arrived while you were on another tab
  let missed = 0;
  const title = document.title, icon = document.querySelector('link[rel="icon"]'), plain = icon?.href;
  function markTab(count) {
    if (!document.hidden) return;
    missed += count;
    document.title = `(${missed}) New notification · ${title}`;
    if (!icon) return;
    const img = new Image();
    img.onload = () => {
      if (!missed) return;
      const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), g = c.getContext('2d');
      g.drawImage(img, 0, 0, 64, 64);
      g.fillStyle = '#e5390f';
      g.beginPath(); g.arc(46, 18, 17, 0, 7); g.fill();
      g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke();
      icon.type = 'image/png';
      icon.href = c.toDataURL();
    };
    img.src = plain;
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !missed) return;
    missed = 0;
    document.title = title;
    if (icon) { icon.type = 'image/svg+xml'; icon.href = plain; }
  });

  // Support staff only hear about tickets assigned to them
  const myId = () => firebase.auth().currentUser?.uid;
  const forMe = (t) => window.zxRoleName !== 'Support' || t.assigneeId === myId();
  const forAdmin = () => ['Owner', 'Admin'].includes(window.zxRoleName);
  let escalations = [];
  const escText = (e) => `Needs admin: ${tickets.find((t) => t.id === e.id)?.subject || 'ticket'} (${e.by})`;

  function notes() {
    let seen = 0, cleared = 0; try { seen = +localStorage.getItem('zx-seen') || 0; cleared = +localStorage.getItem('zx-cleared') || 0; } catch { /* storage blocked */ }
    const now = Date.now();
    const list = [
      ...alertsList.flatMap((a) => [a.on && [a.start || a.rev, `Alert bar live: ${a.name}`], a.on && a.end && [a.end, `Alert bar ended: ${a.name}`]]),
      ...tickets.filter(forMe).map((t) => [ms(t.createdAt), `New ticket: ${t.subject || t.email || 'no subject'}`]),
      ...tickets.filter((t) => t.assigneeId === myId() && t.assignedAt).map((t) => [t.assignedAt, `Assigned to you: ${t.subject || 'ticket'}`]),
      ...(forAdmin() ? escalations.map((e) => [e.at, escText(e)]) : []),
      ...tickets.filter(forMe).flatMap((t) => (t.messages || []).filter((m) => m.type === 'customer').map((m) => [m.at, `New reply on ticket: ${t.subject || 'no subject'}`])),
      ...users.map((u) => [ms(u.createdAt), `${u.plan === 'pro' ? 'Pro user' : 'New signup'}: ${u.email || 'user'}`]),
      ...tasks.filter((t) => !t.done && t.due && t.due < iso()).map((t) => [new Date(t.due + 'T23:59').getTime(), `Task overdue: ${t.title}`]),
    ].filter((n) => n && n[0] > cleared && n[0] <= now + (/^(New|Pro user|Needs admin|Assigned)/.test(n[1]) ? 864e5 : 0)).sort((a, b) => b[0] - a[0]);
    // Ring for anything new. Goes by id, not time, because a sender's clock can be wrong.
    if (ready) {
      const keys = [...(window.zxRoleName === 'Support' ? [] : tickets.map((t) => `t${t.id}`)),
        ...tickets.filter((t) => t.assigneeId === myId() && t.assignedAt).map((t) => `a${t.id}${t.assignedAt}`),
        ...(forAdmin() ? escalations.map((e) => `e${e.id}${e.at}`) : []),
        ...tickets.filter(forMe).flatMap((t) => (t.messages || []).filter((m) => m.type === 'customer').map((m) => `m${t.id}${m.at}`)),
        ...users.map((u) => `u${u.id}`),
        ...list.filter((n) => /^(Alert bar|Task overdue)/.test(n[1])).map((n) => n.join('|'))];
      const fresh = heard ? keys.filter((k) => !heard.has(k)).length : 0;
      if (fresh) { ring(); markTab(fresh); }
      heard = new Set([...(heard || []), ...keys]);
    }
    list.length = Math.min(list.length, 12);
    const unread = list.filter((n) => n[0] > seen).length;
    $('#dot').hidden = !unread;
    $('#note-list').innerHTML = `<header><b>Notifications</b><button onclick="event.stopPropagation();Shell.read()">Mark all as read</button><button onclick="event.stopPropagation();Shell.clearNotes()">Clear</button></header>` + (list.map(([t, text]) => `<p class="${t > seen ? 'new' : ''}">${ico(/ticket/i.test(text) ? 'headset' : /task/i.test(text) ? 'clock' : /alert/i.test(text) ? 'megaphone' : 'user-plus')}<span>${esc(text)}<small>${ago(t)}</small></span></p>`).join('') || '<p>No notifications yet.</p>');
  }

  function matching() {
    const today = iso(), week = Date.now() - 7 * 864e5;
    return tasks.filter((t) => {
      if (f.q && !`${t.title} ${t.who}`.toLowerCase().includes(f.q)) return false;
      if (f.level && t.level !== f.level) return false;
      if (f.view === 'mine' && t.who !== profile().name) return false;
      if (f.due === 'done') return t.done && t.doneAt > week;
      if (f.due && t.done) return false;
      if (f.due === 'over') return t.due && t.due < today;
      if (f.due === 'today') return t.due === today;
      if (f.due === 'week') return t.due > today && t.due <= day(7);
      return true;
    });
  }
  function taskList() {
    const list = matching(), open = list.filter((t) => !t.done).sort(byDue), done = list.filter((t) => t.done).sort((a, b) => b.doneAt - a.doneAt);
    $('#t-list').innerHTML = (open.map(row).join('') || '<p class="muted">No open tasks match.</p>') + (done.length ? `<h3 class="done-head">Done ${done.length}</h3>${done.map(row).join('')}` : '');
  }

  function tasksPage() {
    const c = counts(), today = iso(), open = tasks.filter((t) => !t.done);
    const late = open.filter((t) => t.due && t.due < today).sort(byDue), soon = open.filter((t) => t.due > today && t.due <= day(7)).length;
    const high = open.filter((t) => t.due === today && t.level === 'High').length;
    const count = (k, l, v, sub, i) => `<button class="stat${f.due === k ? ' on' : ''}" onclick="Shell.due('${k}')">${ico(i)}<span>${l}</span>${num(v)}<small>${sub}</small></button>`;
    const oldest = late[0] ? `Oldest ${Math.round((new Date(today) - new Date(late[0].due)) / 864e5)} days late` : 'Nothing late';
    const sel = (k, opts) => `<select class="pill" aria-label="${k} filter" onchange="Shell.set('${k}', this.value)">${opts.map(([v, l]) => `<option value="${v}"${f[k] === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    const tab = (k, l) => `<button class="pill${f.view === k ? ' active' : ''}" onclick="Shell.set('view', '${k}')">${l}</button>`;
    $('#tasks-view').innerHTML = `<div class="hero"><label class="search">${ico('magnifying-glass')}<input placeholder="Search tasks, events" value="${esc(f.q)}" oninput="Shell.search(this.value)"></label><div class="split"><div><small>${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</small><h1>Tasks</h1><p class="mini"><span>${c.over} overdue</span><span>${c.open} open</span></p></div>
      <div class="stats">${count('over', 'Overdue', c.over, oldest, 'flag')}${count('today', 'Due today', c.today, high ? `${high} high priority` : 'None high priority', 'clock')}${count('week', 'Next 7 days', soon, `Through ${nice(day(7))}`, 'calendar-blank')}${count('done', 'Completed task', c.done, `${Math.round((c.done / Math.max(1, c.done + c.open)) * 100)}% of ${c.done + c.open}`, 'check')}</div></div></div>
      <div class="pills">${tab('all', 'All')}${tab('mine', 'Mine')}${sel('level', [['', 'Any priority'], ['High', 'High'], ['Medium', 'Medium'], ['Low', 'Low']])}${sel('due', [['', 'Any due date'], ['over', 'Overdue'], ['today', 'Today'], ['week', 'Next 7 days'], ['done', 'Completed task']])}</div>
      <div class="panel add"><input id="t-title" placeholder="Add a task" onkeydown="if(event.key==='Enter')Shell.add()"><input id="t-due" type="date" value="${today}" aria-label="Due date"><select id="t-level" aria-label="Level"><option>Low</option><option selected>Medium</option><option>High</option></select><select id="t-who" aria-label="Assign to">${[...new Set([profile().name, ...staff])].map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select><button class="top-btn primary" onclick="Shell.add()">Add task</button></div>
      <div class="panel" id="t-list"></div>`;
    taskList(); animate();
  }

  async function saveTasks(next) {
    if (!tasksLoaded) return showToast('Tasks have not loaded yet', 'error');
    try { await taskDoc().set({ items: next }); tasks = next; draw[document.body.dataset.view]?.(); }
    catch (e) { console.error(e); showToast('Could not save the task', 'error'); tasksPage(); }
  }

  function activity() {
    const rows = [...posts.map((p) => [ms(p.last_edited), 'article', `Post edited: ${p.title || 'Untitled'}`]), ...tasks.filter((t) => t.done).map((t) => [t.doneAt, 'check', `Task done: ${t.title}`]), ...users.map((u) => [ms(u.createdAt), 'users', `New signup: ${u.email || 'user'}`])].filter((r) => r[0]).sort((a, b) => b[0] - a[0]).slice(0, 25);
    $('#activity-view').innerHTML = hero('ZeroExif', 'Activity') + `<div class="panel">${rows.map(([t, i, text]) => `<div class="task">${ico(i)}<span>${esc(text)}</span><em>${new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</em></div>`).join('') || '<p class="muted">Nothing yet.</p>'}</div>`;
  }

  function settings(tab = 'profile') {
    const p = profile(), dark = document.documentElement.getAttribute('data-theme') !== 'light';
    const t = (k, l, s, i) => `<button class="${tab === k ? 'active' : ''}" onclick="Shell.settings('${k}')">${ico(i)}<span><b>${l}</b><small>${s}</small></span></button>`;
    const field = (k, l) => `<label>${l}<input id="s-${k}" value="${esc(p[k])}"></label>`;
    $('#settings-view').innerHTML = hero('ZeroExif · settings', 'Settings', '<p>Your profile and how the admin looks.</p>')
      + `<div class="settings"><div class="panel tabs">${t('profile', 'Profile', 'Name, title, email', 'user')}${t('look', 'Appearance', 'Theme', 'moon')}</div><div class="panel">${tab === 'profile'
        ? `<div class="pf-head"><div class="photo">${face(p)}</div><div class="pf-who"><h3>${esc(p.name)}</h3><p class="muted">${esc(p.email)}</p></div><label class="top-btn">${ico('camera')} Upload photo<input type="file" accept="image/png,image/jpeg,image/webp" hidden onchange="Shell.photo(this.files[0])"></label></div>
          <div class="pf-sec"><h4>Personal details</h4><p class="muted">Used for your greeting and task assignments. Saved on this device.</p><div class="fields">${field('name', 'Full name')}${field('title', 'Job title')}${field('email', 'Work email')}</div><button class="top-btn primary" onclick="Shell.saveProfile()">Save changes</button></div>
          <div class="pf-sec pf-row"><div><h4>Password</h4><p class="muted">We email you a link to set a new one.</p></div><button class="top-btn" onclick="Shell.resetPassword()">${ico('key')} Email me a reset link</button></div>`
        : `<h3>Appearance</h3><p class="muted">Currently ${dark ? 'dark' : 'light'}.</p><button class="top-btn" onclick="toggleTheme();Shell.settings('look')">Switch theme</button>`}</div></div>`;
  }

  let ready = false;
  const draw = { dashboard, tasks: tasksPage, activity, settings };
  const original = window.switchView;
  window.switchView = (v) => { original(v); history.replaceState(null, '', location.pathname); try { sessionStorage.setItem('zx-view', v); } catch { /* storage blocked */ } if (document.body.dataset.view === v) return; document.body.dataset.view = v; fresh = true; if (ready) draw[v]?.(); };

  // Every select gets the same pill dropdown as the Blog status filter. The real select stays underneath.
  const ddIcon = (el) => { const k = `${el.id} ${el.getAttribute('aria-label') || ''}`.toLowerCase(); return /level|priority/.test(k) ? 'flag' : /due/.test(k) ? 'calendar-blank' : /plan|assignee/.test(k) ? 'user' : /filter|status/.test(k) ? 'funnel' : /font/.test(k) ? 'text-aa' : 'list'; };
  function enhance(sel) {
    if (sel.dataset.dd) return;
    sel.dataset.dd = 1;
    const box = document.createElement('span');
    box.className = 'dd';
    sel.before(box);
    box.append(sel);
    box.insertAdjacentHTML('beforeend', `<button type="button" class="dd-btn">${ico(ddIcon(sel))}<span></span>${ico('caret-down')}</button><span class="dd-menu" hidden></span>`);
    const [btn, menu] = [box.children[1], box.children[2]], label = btn.children[1];
    const paint = () => (label.textContent = sel.selectedOptions[0]?.textContent || '');
    const native = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    Object.defineProperty(sel, 'value', { get: () => native.get.call(sel), set: (v) => { native.set.call(sel, v); paint(); } });
    sel.addEventListener('change', paint);
    btn.onclick = (e) => {
      e.preventDefault();
      const open = menu.hidden;
      document.querySelectorAll('.dd-menu').forEach((m) => (m.hidden = true));
      menu.hidden = !open;
      if (!open) return;
      menu.replaceChildren(...[...sel.options].map((o) => Object.assign(document.createElement('button'), { type: 'button', textContent: o.textContent, className: o.selected ? 'active' : '', onclick: () => { menu.hidden = true; sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); } })));
    };
    paint();
  }
  const enhanceAll = () => document.querySelectorAll('select:not([data-dd])').forEach(enhance);
  new MutationObserver(enhanceAll).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', (e) => { if (!e.target.closest('.dd')) document.querySelectorAll('.dd-menu').forEach((m) => (m.hidden = true)); });
  enhanceAll();
  // Blog status filter: same icon set as the sidebar
  for (const [from, to] of [['filter', 'funnel'], ['chevron-down', 'caret-down'], ['layer-group', 'stack'], ['check-circle', 'check-circle'], ['file-alt', 'file'], ['clock', 'clock']]) document.querySelectorAll(`#status-filter-dropdown i.fa-${from}`).forEach((i) => (i.outerHTML = ico(to).replace('class="pi"', `class="pi ${i.classList.contains('filter-arrow') ? 'filter-arrow' : ''}"`)));

  window.ZX = { draw, esc, ico, num, csv, nice, iso, ms, profile, animate, get tasks() { return tasks; }, get users() { return users; }, get tickets() { return tickets; }, get posts() { return posts; } };
  window.Shell = {
    clearNotes: () => { try { localStorage.setItem('zx-cleared', Date.now()); } catch { /* storage blocked */ } notes(); },
    read: () => { try { localStorage.setItem('zx-seen', Date.now()); } catch { /* storage blocked */ } notes(); },
    photo: (file) => { if (!file) return; const img = new Image(); img.onload = () => { const c = Object.assign(document.createElement('canvas'), { width: 160, height: 160 }), m = Math.min(img.width, img.height); c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, 160, 160); URL.revokeObjectURL(img.src); try { localStorage.setItem('zx-admin-profile', JSON.stringify({ ...profile(), photo: c.toDataURL('image/jpeg', 0.85) })); } catch { return showToast('Could not save the photo', 'error'); } userRow(); settings(); }; img.onerror = () => showToast('That file is not an image', 'error'); img.src = URL.createObjectURL(file); },
    settings,
    resetPassword: () => firebase.auth().sendPasswordResetEmail(firebase.auth().currentUser.email)
      .then(() => showToast('Reset link sent to your email', 'success'))
      .catch((e) => { console.error(e); showToast('Could not send the reset email', 'error'); }),
    set: (k, v) => { f[k] = v; tasksPage(); },
    due: (k) => { f.due = f.due === k ? '' : k; tasksPage(); },
    search: (q) => { f.q = q.trim().toLowerCase(); taskList(); },
    csvTasks: () => csv('tasks', [['Task', 'Due', 'Priority', 'Assigned to', 'Status'], ...tasks.map((t) => [t.title, t.due, t.level, t.who, t.done ? 'Done' : 'Open'])]),
    clearDone: () => { if (tasks.some((t) => t.done) && confirm('Remove all completed tasks?')) saveTasks(tasks.filter((t) => !t.done)); },
    add: () => { const title = $('#t-title').value.trim(); if (title) saveTasks([{ id: Date.now().toString(36), title, due: $('#t-due').value, level: $('#t-level').value, who: $('#t-who').value, done: false, doneAt: 0 }, ...tasks]); },
    tick: (id) => saveTasks(tasks.map((t) => (t.id === id ? { ...t, done: !t.done, doneAt: t.done ? 0 : Date.now() } : t))),
    del: (id) => { if (confirm('Delete this task?')) saveTasks(tasks.filter((t) => t.id !== id)); },
    saveProfile: () => { const p = { name: $('#s-name').value.trim() || 'Kanon', title: $('#s-title').value.trim(), email: $('#s-email').value.trim(), photo: profile().photo }; try { localStorage.setItem('zx-admin-profile', JSON.stringify(p)); } catch { return showToast('Could not save', 'error'); } userRow(); showToast('Profile saved', 'success'); },
    export: () => {
      // Quotes are doubled, and a leading = + - @ is defused so spreadsheets do not run it
      const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
      const rows = [['Title', 'Status', 'Views'], ...posts.map((p) => [p.title, p.published ? 'Published' : 'Draft', p.views || 0]), [], ['Users', users.length], ['Pro users', users.filter((u) => u.plan === 'pro').length]];
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' })), download: `zeroexif-${iso()}.csv` });
      a.click(); URL.revokeObjectURL(a.href);
    },
  };

  let alertsList = [];
  document.addEventListener('click', (e) => document.querySelectorAll('.menu[open]').forEach((m) => { if (!m.contains(e.target)) m.open = false; }));
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => document.body.classList.add('zx-ready'), 5000);
    
    db.collection('site_config').doc('alerts').get().then((d) => { alertsList = d.data()?.items || []; if (document.body.dataset.view === 'dashboard') notes(); }).catch(console.error);
    userRow();
    const all = async (n) => (await db.collection(n).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
    all('staff').then((list) => { staff = list.map((m) => m.name); if (document.body.dataset.view === 'tasks') tasksPage(); }).catch(console.error);
    Promise.allSettled([taskDoc().get(), all('blog_posts'), all('users'), all('tickets'), db.collection('site_config').doc('alerts').get()]).then(([t, p, u, k, al]) => {
      if (t.value) { tasks = t.value.data()?.items || []; tasksLoaded = true; } else showToast('Could not load tasks', 'error');
      posts = p.value || []; users = u.value || []; tickets = k.value || []; alertsList = al.value?.data()?.items || [];
      ready = true;
      notes(); // what is already there stays quiet
      setInterval(notes, 60000); // overdue tasks and timed alerts
      // Live signups and blog views. Roles without access are refused by the rules.
      db.collection('users').onSnapshot((q) => {
        users.splice(0, users.length, ...q.docs.map((d) => ({ id: d.id, ...d.data() })));
        notes();
      }, () => {});
      let loadedNotes = false;
      db.collection('ticket_notes').onSnapshot((q) => {
        escalations = q.docs.filter((d) => d.data().escalation).map((d) => ({ id: d.id, ...d.data().escalation }));
        if (!loadedNotes) escalations.forEach((e) => heard?.add(`e${e.id}${e.at}`)); // old ones stay quiet
        loadedNotes = true;
        notes();
      }, () => {});
      let seenViews = '';
      db.collection('blog_posts').onSnapshot((q) => {
        posts = q.docs.map((d) => ({ id: d.id, ...d.data() }));
        const now = JSON.stringify(posts.map((p) => [p.id, p.views, p.published, p.title]));
        if (now !== seenViews && document.body.dataset.view === 'dashboard') dashboard();
        seenViews = now;
      }, () => {});
      // Live tickets: number beside Support, bell, and a toast for new ones
      let known = null;
      const sizes = {};
      db.collection('tickets').onSnapshot((q) => {
        tickets.splice(0, tickets.length, ...q.docs.map((d) => ({ id: d.id, ...d.data() })));
        badge();
        notes();
        if (known && tickets.some((t) => !known.has(t.id) && forMe(t))) showToast('New support ticket', 'info');
        for (const t of tickets) {
          const n = t.messages?.length || 0;
          if (t.id in sizes && n > sizes[t.id] && t.messages[n - 1].type === 'customer' && forMe(t)) showToast(`New reply: ${t.subject}`, 'info');
          sizes[t.id] = n;
        }
        known = new Set(tickets.map((t) => t.id));
        const typing = document.getElementById('r-text')?.value;
        if (document.body.dataset.view === 'support' && !typing) draw.support();
      }, (e) => console.error('Live tickets stopped:', e));
      setTimeout(() => document.body.classList.add('zx-ready'), 500);
      const v = startHash && document.getElementById(`${startHash}-view`) ? startHash : 'dashboard';
      setTimeout(() => { delete document.body.dataset.view; window.switchView(v); }, 400);
    });
  });
})();