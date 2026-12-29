// Activity, Users and Support pages. Uses the helpers from shell.js.
(function () {
  const { draw, esc, ico, num, csv, nice, iso, ms, profile, animate } = ZX;
  const $ = (id) => document.getElementById(id);
  const when = (t) => (t ? new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never');
  const PLANS = { free: 'Free', pass: 'Dash', monthly: 'Pro monthly', annual: 'Pro yearly' };
  const plan = (u) => (u.plan === 'pro' && !(u.planUntil && ms(u.planUntil) < Date.now()) ? u.planType || 'monthly' : 'free');
  const active = (u) => Date.now() - ms(u.lastSeen) < 15 * 60e3;
  const open = (t) => !['closed', 'fixed'].includes(t.status);       
  const doc = (n) => db.collection('admin_data').doc(n);
  const s = { q: '', plan: 'all', ticket: '', status: 'open', picked: new Set(), team: [], log: [], loaded: false, notes: {}, esc: {}, staff: [] };
  const me = () => profile().name;
  const members = () => [...new Set([me(), ...s.team])];
  const myId = () => firebase.auth().currentUser?.uid;
  const isSupport = () => !['Owner', 'Admin', 'Moderator'].includes(window.zxRoleName);
  const canHandle = (t) => !isSupport() || t.assigneeId === myId(); // the rules check this too
  // People a ticket can go to: me and every active staff account
  const assignees = () => [[myId(), `${me()} (me)`], ...s.staff.filter((m) => m.id !== myId() && !m.disabled).map((m) => [m.id, m.name])];
  const stat = (l, v, i, go, on) => `<button class="stat${on ? ' on' : ''}" onclick="${go}">${ico(i)}<span>${l}</span>${num(v)}</button>`;
  const to = (page, key) => `Pages.go('${page}','${key}')`;
  const hero = (title, stats, ph) => `<div class="hero">${ph ? `<label class="search">${ico('magnifying-glass')}<input placeholder="${ph}" value="${esc(s.q)}" oninput="Pages.search(this.value)"></label>` : ''}<div class="split"><div><small>${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</small><h1>${title}</h1></div><div class="stats">${stats}</div></div></div>`;
  const options = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const empty = (t) => `<p class="muted">${t}</p>`;
  const match = (...v) => v.join(' ').toLowerCase().includes(s.q);
  async function write(fn, done) {
    try { await fn(); if (done) showToast(done, 'success'); draw[document.body.dataset.view]?.(); return true; }
    catch (e) { console.error(e); showToast('Could not save', 'error'); }
  }

  // Activity
  const feed = () => [
    ...s.log.map((l) => [l.at, `${l.who}: ${l.text}`]),
    ...ZX.users.map((u) => [ms(u.createdAt), `New signup: ${u.email || 'user'}`]),
    ...ZX.tickets.map((t) => [ms(t.createdAt), `Ticket opened: ${t.subject}`]),
    ...ZX.tasks.filter((t) => t.done).map((t) => [t.doneAt, `${t.who} finished: ${t.title}`]),
    ...ZX.posts.map((p) => [ms(p.last_edited), `Post edited: ${p.title}`]),
  ].filter((r) => r[0]).sort((a, b) => b[0] - a[0]);
  const feedRows = () => feed().filter((r) => match(r[1])).slice(0, 40).map((r) => `<div class="task"><span>${esc(r[1])}</span><em>${when(r[0])}</em></div>`).join('') || empty('No activity yet.');
  function activity() {
    const u = ZX.users, t = ZX.tickets, n = (k) => u.filter((x) => plan(x) === k).length;
    $('activity-view').innerHTML = `<div class="hero"><label class="search">${ico('magnifying-glass')}<input placeholder="Search activity" value="${esc(s.q)}" oninput="Pages.search(this.value)"></label><h1>Activity</h1><div class="stats">${stat('Active now', u.filter(active).length, 'broadcast', to('users', 'active')) + stat('Dash', n('pass'), 'clock', to('users', 'pass')) + stat('Monthly', n('monthly'), 'calendar-blank', to('users', 'monthly')) + stat('Yearly', n('annual'), 'crown', to('users', 'annual')) + stat('Open tickets', t.filter(open).length, 'headset', to('support', 'open')) + stat('Email tickets', t.filter((x) => x.source === 'email').length, 'envelope', to('support', 'email'))}</div></div>`
      + `<section class="panel"><h3>Team</h3>${members().map((m) => { const mine = ZX.tasks.filter((x) => x.who === m), done = mine.filter((x) => x.done).length, p = mine.length ? Math.round((done / mine.length) * 100) : 0; return `<div class="hbar"><span>${esc(m)}: ${t.filter((x) => open(x) && x.assignee === m).length} open tickets, ${mine.length - done} pending tasks</span><b>${p}%</b><i><u style="width:${p}%"></u></i></div>`; }).join('')}<div class="add"><input id="m-name" placeholder="Add a team member" aria-label="Team member"><button class="top-btn" onclick="Pages.member()">Add</button></div></section>
      <section class="panel"><h3>Recent activity</h3><div class="add"><input id="l-text" class="grow" placeholder="Log what you are working on" aria-label="Activity"><button class="top-btn primary" onclick="Pages.log()">Log activity</button></div><div id="list">${feedRows()}</div></section>`;
    animate();
  }

  // Users
  const shown = () => ZX.users.filter((u) => match(u.email || '', u.name || '') && (s.plan === 'all' || (s.plan === 'pro' ? plan(u) !== 'free' : s.plan === 'optin' ? u.marketingOptIn : s.plan === 'active' ? active(u) : plan(u) === s.plan)));
  const face = (name, cls = '') => `<b class="avatar ${cls}">${esc((String(name || '?')[0]).toUpperCase())}</b>`;
  const userRows = () => shown().map((u) => `<div class="task u-row"><input type="checkbox" aria-label="Select" ${s.picked.has(u.id) ? 'checked' : ''} onchange="Pages.pick('${u.id}', this.checked)">${face(u.email)}<span class="u-main">${esc(u.email || u.id)}<small>Joined ${when(ms(u.createdAt))}</small></span><em class="tag plan-${plan(u)}">${PLANS[plan(u)]}</em><em class="tag ${active(u) ? 'ok' : ''}">${active(u) ? 'Active now' : u.marketingOptIn ? 'Opted in' : 'Offline'}</em><select class="pill" aria-label="Plan" onchange="Pages.plan('${u.id}', this.value)">${options(Object.entries(PLANS), plan(u))}</select></div>`).join('') || empty('No users match.');
  // Big number is all accounts, dark ticks are the share on a paid plan
  function meter(total, paid) {
    const pct = total ? Math.round((paid / total) * 100) : 0, on = Math.round((pct / 100) * 41);
    const ticks = [...Array(41)].map((_, i) => `<line x1="14" y1="120" x2="44" y2="120" transform="rotate(${i * 4.5} 130 120)" class="${i < on ? 'on' : ''}" style="animation-delay:${i * 18}ms"/>`).join('');
    return `<button class="meter" onclick="Pages.go('users','all')"><svg viewBox="0 0 260 128" aria-hidden="true">${ticks}</svg>${num(total)}<span>Accounts, ${pct}% on a paid plan</span></button>`;
  }
  function users() {
    const u = ZX.users, n = (k) => u.filter((x) => plan(x) === k).length;
    $('users-view').innerHTML = `<div class="hero"><label class="search">${ico('magnifying-glass')}<input placeholder="Search users" value="${esc(s.q)}" oninput="Pages.search(this.value)"></label><div class="split"><div><small>${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</small><h1>Users</h1></div>${meter(u.length, u.length - n('free'))}<div class="stats">${[['Signed in now', u.filter(active).length, 'broadcast', 'active'], ['Bought a plan', u.length - n('free'), 'wallet', 'pro'], ['Free', n('free'), 'user', 'free'], ['Dash', n('pass'), 'clock', 'pass'], ['Pro monthly', n('monthly'), 'calendar-blank', 'monthly'], ['Pro yearly', n('annual'), 'crown', 'annual']].map(([l, v, i, k]) => stat(l, v, i, to('users', k), s.plan === k)).join('')}</div></div></div>`
      + `<section class="panel"><h3>Email users</h3><div class="pills"><select class="pill" aria-label="Plan filter" onchange="Pages.filter(this.value)">${options([['all', 'All users'], ['free', 'Free'], ['pro', 'All Pro'], ['pass', 'Dash'], ['monthly', 'Pro monthly'], ['annual', 'Pro yearly'], ['active', 'Signed in now'], ['optin', 'Marketing opt-in']], s.plan)}</select><button class="pill" onclick="Pages.pickAll()">Select all shown</button><button class="pill" onclick="Pages.clear()">Clear</button><b id="sel" ${s.picked.size ? '' : 'hidden'}>${s.picked.size} selected</b></div><div class="recipients" id="list">${userRows()}</div><div class="add"><select id="e-kind" aria-label="Kind"><option value="notice">Service notice</option><option value="news">Announcement (opted-in only)</option></select><input id="e-sub" class="grow" placeholder="Subject" aria-label="Subject"></div><textarea id="e-body" rows="4" placeholder="Message" aria-label="Message"></textarea><div class="add"><button class="top-btn primary" onclick="Pages.mail()">Open in mail app</button><button class="top-btn" onclick="Pages.copy()">Copy addresses</button></div></section>`;
    animate();
  }
  // Ticked users, or everyone in the current filter when none are ticked
  function recipients() {
    const news = $('e-kind').value === 'news';
    let list = s.picked.size ? ZX.users.filter((u) => s.picked.has(u.id)) : shown();
    if (!s.picked.size && list.length && !confirm(`No one is ticked. Use all ${list.length} users shown?`)) return [];
    const withEmail = list.filter((u) => u.email), ok = withEmail.filter((u) => !news || u.marketingOptIn);
    if (!ok.length) showToast(!list.length ? 'No users to email' : !withEmail.length ? 'These accounts have no email saved' : 'None of them opted in to announcements. Choose Service notice for account messages', 'error');
    return ok.map((u) => u.email);
  }

  // Support
  const inbox = () => ZX.tickets.filter((t) => (s.status === 'all' || (s.status === 'mine' ? (t.assigneeId ? t.assigneeId === myId() : t.assignee === me()) : s.status === 'open' ? open(t) : s.status === 'unassigned' ? open(t) && !t.assignee : s.status === 'high' ? open(t) && t.priority === 'High' : s.status === 'email' ? t.source === 'email' : !open(t))) && match(t.subject || '', t.email || '')).sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
  const thread = (t) => [...(t.messages || []), ...(s.notes[t.id] || [])].sort((x, y) => x.at - y.at);
  const waiting = (t) => open(t) && ([...(t.messages || [])].pop()?.type ?? 'customer') === 'customer';
  const STATUS = { open: 'Open', waiting: 'Waiting on user', fixed: 'Fixed', closed: 'Closed' };
  const ticketRows = () => inbox().map((t) => `<button class="ticket${t.id === s.ticket ? ' active' : ''}" onclick="Pages.open('${t.id}')">${face(t.name || t.email)}<span><b>${esc(t.subject)}</b><small>${esc(t.name || t.email)} · ${when(ms(t.createdAt))}</small><span class="tags"><em class="tag st-${t.status || 'open'}">${STATUS[t.status] || 'Open'}</em>${waiting(t) ? '<em class="tag late">Needs reply</em>' : ''}${t.priority === 'High' ? '<em class="tag late">High</em>' : ''}${s.esc[t.id] ? '<em class="tag late">Needs admin</em>' : ''}${t.assignee ? `<em class="tag">${esc(t.assignee)}</em>` : ''}</span></span></button>`).join('') || empty('No tickets here.');
  const bubble = (kind, who, label, text, at) => `<div class="bub ${kind}">${face(who, kind)}<div><small><b>${esc(who)}</b> ${label} · ${when(at)}</small><p>${esc(text)}</p></div></div>`;
  function detail() {
    const t = ZX.tickets.find((x) => x.id === s.ticket);
    if (!t) return empty('Choose a ticket to reply, assign or close it.');
    const sel = (k, list) => `<select class="pill" aria-label="${k}" onchange="Pages.update('${k}', this.value)">${options(list, t[k] || list[0][0])}</select>`;
    const user = t.name || t.email;
    return `<button class="top-btn back" onclick="Pages.open('')">&larr; All tickets</button><div class="t-head">${face(user)}<div><h3>${esc(t.subject)}</h3><p class="muted">${esc(user)} · ${esc(t.email)}</p></div></div>
      ${s.esc[t.id] ? `<div class="escalation">${ico('warning')}<span><b>${esc(s.esc[t.id].by)} asked for an admin</b>${esc(s.esc[t.id].reason)}</span>${['Owner', 'Admin'].includes(window.zxRoleName) ? '<button class="top-btn" onclick="Pages.resolve()">Mark handled</button>' : ''}</div>` : ''}
      <div class="pills">${canHandle(t) ? sel('status', Object.entries(STATUS)) + sel('priority', [['Medium', 'Medium'], ['High', 'High'], ['Low', 'Low']]) : `<em class="tag">${STATUS[t.status] || 'Open'}</em>`}${isSupport() ? `<em class="tag">${t.assigneeId === myId() ? 'Assigned to you' : t.assignee ? `Assigned to ${esc(t.assignee)}` : 'Unassigned'}</em>` : `<select class="pill" aria-label="assignee" onchange="Pages.assign(this.value)">${options([['', 'Unassigned'], ...assignees(), ...(t.assignee && !t.assigneeId ? [['old', `${t.assignee} (assign again)`]] : [])], t.assigneeId || (t.assignee ? 'old' : ''))}</select>`}${t.uid && canHandle(t) ? `<button class="pill" onclick="Pages.update('canReply', ${!t.canReply})">${t.canReply ? 'Stop user replies' : 'Allow user to reply'}</button>` : ''}</div>
      <div class="chat">${bubble('customer', user, 'asked', t.message, ms(t.createdAt))}${thread(t).map((m) => bubble({ note: 'note', customer: 'customer' }[m.type] || 'staff', m.type === 'customer' ? user : m.who, { note: 'internal note', customer: 'replied' }[m.type] || 'support reply', m.text, m.at)).join('')}</div>
      ${canHandle(t) ? `<select class="pill" aria-label="Quick reply" onchange="document.getElementById('r-text').value=this.value">${options([['', 'Quick reply'], ['Thanks for reaching out. We are looking into it.', 'Looking into it'], ['Could you tell us the file type and browser you used?', 'Ask for details'], ['This is now fixed. Please try again.', 'Fixed']], '')}</select><textarea id="r-text" rows="3" placeholder="Write a reply or note" aria-label="Reply"></textarea><div class="add"><button class="top-btn primary" onclick="Pages.send('update')"${t.uid ? '' : ' disabled title="Sent without an account, so use email"'}>Update user</button><button class="top-btn" onclick="Pages.send('reply')">Reply by email</button><button class="top-btn" onclick="Pages.send('note')">Save internal note</button>${isSupport() ? `<button class="top-btn warn" onclick="Pages.inform()">${ico('warning')} Inform admin</button>` : ''}</div>` : '<p class="muted locked">Only the person assigned to this ticket can reply. Ask an admin or moderator to assign it to you.</p>'}`;
  }
  function support() {
    const t = ZX.tickets;
    $('support-view').innerHTML = hero('Support', [['Open', t.filter(open).length, 'headset', 'open'], ['Unassigned', t.filter((x) => open(x) && !x.assignee).length, 'user', 'unassigned'], ['High priority', t.filter((x) => open(x) && x.priority === 'High').length, 'flag', 'high'], ['Closed', t.filter((x) => !open(x)).length, 'check', 'closed']].map(([l, v, i, k]) => stat(l, v, i, to('support', k), s.status === k)).join(''), 'Search tickets')
      + `<div class="pills">${[['open', 'Open'], ['mine', 'Mine'], ['closed', 'Closed'], ['all', 'All']].map(([k, l]) => `<button class="pill${s.status === k ? ' active' : ''}" onclick="Pages.status('${k}')">${l}</button>`).join('')}</div>
      <div class="duo support${s.ticket ? ' has-open' : ''}"><section class="panel" id="list">${ticketRows()}</section><section class="panel">${detail()}</section></div>
      <details class="panel" id="new"><summary>New ticket (for an email you received)</summary><div class="add"><input id="n-email" type="email" placeholder="User email" aria-label="User email"><input id="n-sub" class="grow" placeholder="Subject" aria-label="Subject"></div><textarea id="n-msg" rows="3" placeholder="What they said" aria-label="Message"></textarea><button class="top-btn primary" onclick="Pages.create()">Create ticket</button></details>`;
    animate();
  }

  db.collection('ticket_notes').onSnapshot((q) => {
    s.notes = Object.fromEntries(q.docs.map((d) => [d.id, d.data().items || []]));
    s.esc = Object.fromEntries(q.docs.filter((d) => d.data().escalation).map((d) => [d.id, d.data().escalation]));
    if (document.body.dataset.view === 'support' && !$('r-text')?.value) support();
  }, (e) => console.error(e));

  db.collection('staff').onSnapshot((q) => {
    s.staff = q.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (document.body.dataset.view === 'support' && !$('r-text')?.value) support();
  }, (e) => console.error(e));

  Object.assign(draw, { activity, users, support });
  const list = { activity: feedRows, users: userRows, support: ticketRows };
  const addLog = async (text) => { const next = [{ who: me(), text, at: Date.now() }, ...s.log].slice(0, 200); await doc('log').set({ items: next }); s.log = next; };
  const count = () => { $('sel').textContent = `${s.picked.size} selected`; $('sel').hidden = !s.picked.size; };
  window.Pages = {
    search: (q) => { s.q = q.trim().toLowerCase(); $('list').innerHTML = list[document.body.dataset.view](); },
    log: () => { const text = $('l-text').value.trim(); if (text && s.loaded) write(() => addLog(text), 'Logged'); },
    member: () => { const name = $('m-name').value.trim(); if (name && s.loaded) write(async () => { const next = [...s.team, name]; await doc('team').set({ members: next }); s.team = next; }, 'Added'); },
    filter: (v) => { s.plan = v; s.picked.clear(); users(); },
    pick: (id, on) => { on ? s.picked.add(id) : s.picked.delete(id); count(); },
    clear: () => { s.picked.clear(); users(); },
    go: (page, key) => { if (page === 'users') s.plan = key; else s.status = key; document.body.dataset.view === page ? draw[page]() : switchView(page); },
    pickAll: () => { shown().forEach((u) => s.picked.add(u.id)); $('list').innerHTML = userRows(); count(); },
    plan: (id, type) => { const u = ZX.users.find((x) => x.id === id); if (!confirm(`Change ${u.email} to ${PLANS[type]}?`)) return users(); const data = { plan: type === 'free' ? 'free' : 'pro', planType: type === 'free' ? '' : type, planUntil: type === 'free' ? 0 : Date.now() + { pass: 2, monthly: 30, annual: 365 }[type] * 864e5 }; write(async () => { await db.collection('users').doc(id).update(data); Object.assign(u, data); }, 'Plan updated'); },
    mail: () => { const to = recipients(); if (!to.length) return; if (to.length > 40) return showToast('Mail apps cap link length. Pick up to 40, or copy addresses', 'error'); location.href = `mailto:?bcc=${to.join(',')}&subject=${encodeURIComponent($('e-sub').value)}&body=${encodeURIComponent($('e-body').value)}`; },
    copy: () => { const to = recipients(); if (to.length) navigator.clipboard.writeText(to.join(', ')).then(() => showToast(`${to.length} addresses copied. Paste into BCC`, 'success')); },
    status: (k) => { s.status = k; support(); },
    open: (id) => { s.ticket = id; support(); },
    update: (k, v) => { const t = ZX.tickets.find((x) => x.id === s.ticket); write(async () => { await db.collection('tickets').doc(t.id).update({ [k]: v }); t[k] = v; }, 'Ticket updated'); },
    assign: (id) => {
      const t = ZX.tickets.find((x) => x.id === s.ticket);
      if (id === 'old') return;
      const data = { assigneeId: id, assignee: id ? assignees().find(([k]) => k === id)[1].replace(' (me)', '') : '', assignedAt: Date.now() };
      write(async () => { await db.collection('tickets').doc(t.id).update(data); Object.assign(t, data); }, id ? 'Ticket assigned' : 'Ticket unassigned');
    },
    inform: () => {
      const t = ZX.tickets.find((x) => x.id === s.ticket), reason = $('r-text').value.trim();
      if (!reason) return showToast('Write what you need help with, then press Inform admin', 'warning');
      const at = Date.now(), add = firebase.firestore.FieldValue.arrayUnion({ type: 'note', text: `Asked for an admin: ${reason}`, who: me(), at });
      write(async () => {
        await db.collection('ticket_notes').doc(t.id).set({ items: add, escalation: { by: me(), byId: myId(), reason, at } }, { merge: true });
        $('r-text').value = '';
      }, 'Admin informed');
    },
    resolve: () => write(() => db.collection('ticket_notes').doc(s.ticket).set({ escalation: null }, { merge: true }), 'Marked handled'),
    send: (type) => {
      const t = ZX.tickets.find((x) => x.id === s.ticket), text = $('r-text').value.trim();
      if (!text) return;
      const m = { type: type === 'note' ? 'note' : 'reply', text, who: me(), at: Date.now() };
      const add = firebase.firestore.FieldValue.arrayUnion(m); // never overwrites a message sent meanwhile
      if (type === 'reply') location.href = `mailto:${encodeURIComponent(t.email)}?subject=${encodeURIComponent('Re: ' + t.subject)}&body=${encodeURIComponent(text)}`;
      write(async () => {
        if (type === 'note') await db.collection('ticket_notes').doc(t.id).set({ items: add }, { merge: true });
        else await db.collection('tickets').doc(t.id).update({ messages: add });
        $('r-text').value = '';
      }, { note: 'Note saved', update: 'Sent to user', reply: 'Reply recorded' }[type]);
    },
    create: () => { const t = { email: $('n-email').value.trim(), subject: $('n-sub').value.trim(), message: $('n-msg').value.trim(), status: 'open', priority: 'Medium', assignee: '', source: 'email', createdAt: Date.now() }; if (!t.email || !t.subject) return showToast('Add an email and subject', 'error'); write(async () => { const r = await db.collection('tickets').add(t); ZX.tickets.unshift({ id: r.id, ...t }); s.ticket = r.id; }, 'Ticket created'); },
    export: () => { const v = document.body.dataset.view; if (v === 'users') csv('users', [['Email', 'Plan', 'Joined', 'Opted in'], ...shown().map((u) => [u.email, PLANS[plan(u)], iso(new Date(ms(u.createdAt))), u.marketingOptIn ? 'Yes' : 'No'])]); else if (v === 'support') csv('tickets', [['Subject', 'Email', 'Status', 'Assigned'], ...inbox().map((t) => [t.subject, t.email, t.status, t.assignee])]); else csv('activity', [['When', 'What'], ...feed().map((r) => [when(r[0]), r[1]])]); },
  };

  document.querySelector('.header-right').insertAdjacentHTML('afterbegin', `<button class="top-btn primary only-activity" onclick="document.getElementById('l-text').focus()">${ico('plus')} Log activity</button><button class="top-btn primary only-support" onclick="const n=document.getElementById('new');n.open=true;n.scrollIntoView()">${ico('plus')} New ticket</button><button class="top-btn only-activity only-users only-support exp" onclick="Pages.export()">${ico('download-simple')} Export</button>`);
  Promise.allSettled([doc('team').get(), doc('log').get()]).then(([a, b]) => { if (a.status === 'fulfilled' && b.status === 'fulfilled') { s.team = a.value.data()?.members || []; s.log = b.value.data()?.items || []; s.loaded = true; if (document.body.dataset.view === 'activity') activity(); } });
})();
// A conversation opens at its newest message
new MutationObserver(() => {
  const chat = document.querySelector('.chat:not([data-end])');
  if (!document.querySelector('.support .chat')) window.zxTicket = null;
  if (!chat || !chat.clientHeight) return;
  chat.dataset.end = '1';
  // Bring the whole conversation, reply box included, onto the screen (once per ticket)
  const panel = chat.closest('section'), id = panel.querySelector('.t-head')?.textContent;
  if (id !== window.zxTicket) { window.zxTicket = id; panel.scrollIntoView({ block: 'start' }); }
  chat.scrollTop = chat.scrollHeight;
}).observe(document.body, { childList: true, subtree: true });