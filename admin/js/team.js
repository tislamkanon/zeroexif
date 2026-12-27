// Team page (owner only) and per-role menu.
(function () {
  const HIDE = {
    owner: [], admin: ['team'],
    mod: ['team', 'users', 'pricing', 'codes'],
    support: ['team', 'posts', 'editor', 'calendar', 'alerts', 'pricing', 'codes'],
  };
  const ROLES = { admin: 'Admin', mod: 'Moderator', support: 'Support' };
  const col = () => db.collection('staff');
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const options = (sel) => Object.entries(ROLES).map(([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${v}</option>`).join('');
  const f = (label, html) => `<div class="pr-f"><label>${label}${html}</label></div>`;
  const password = () => {
    const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return [...crypto.getRandomValues(new Uint8Array(14))].map((n) => a[n % a.length]).join('');
  };

  async function load() {
    try {
      const rows = (await col().get()).docs.map((d) => ({ id: d.id, ...d.data() }));
      $('t-list').innerHTML = !rows.length ? '<p>No staff yet.</p>' : `<div class="pr-table"><table><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr>${rows.map((r) => `<tr>
        <td>${esc(r.name)}</td><td>${esc(r.email)}</td><td><select data-role="${esc(r.id)}">${options(r.role)}</select></td>
        <td>${r.mustChange ? 'Waiting for first sign-in' : 'Active'}</td>
        <td class="pr-actions"><button class="btn btn-secondary" data-reset="${esc(r.email)}">Reset password</button><button class="btn btn-secondary" data-remove="${esc(r.id)}">Remove</button></td></tr>`).join('')}</table></div>`;
    } catch (e) { console.error(e); $('t-list').textContent = 'Could not load the team.'; }
  }

  async function add() {
    const email = $('t-email').value.trim().toLowerCase(), name = $('t-name').value.trim(), role = $('t-role').value, pass = $('t-pass').value;
    if (!name || !/^\S+@\S+\.\S+$/.test(email)) return showToast('Enter a name and a valid email', 'error');
    if (pass.length < 10) return showToast('One-time password needs 10 characters or more', 'error');
    $('t-add').disabled = true;
    $('t-note').textContent = '';
    // A second app instance creates the account without signing you out
    const second = firebase.apps.find((a) => a.name === 'staff') || firebase.initializeApp(window.firebaseConfig, 'staff');
    const auth = second.auth();
    let created;
    try {
      await auth.setPersistence('none');
      let uid;
      try {
        created = (await auth.createUserWithEmailAndPassword(email, pass)).user;
        uid = created.uid;
      } catch (e) {
        if (e.code !== 'auth/email-already-in-use') throw e;
        const found = await db.collection('users').where('email', '==', email).get();
        if (found.empty) return showToast('That account exists but has no website profile. Ask them to sign in on the website once.', 'error');
        uid = found.docs[0].id;
      }
      await col().doc(uid).set({ email, name, role, mustChange: !!created, addedAt: Date.now() });
      $('t-note').textContent = created
        ? `Added. Send ${email} this one-time password now, it is not shown again: ${pass}`
        : `Added. ${email} already has an account, so they sign in with their current password or Google.`;
      $('t-email').value = $('t-name').value = $('t-pass').value = '';
      await load();
    } catch (e) {
      console.error(e);
      if (created) await created.delete().catch(console.error); // don't leave a half-made account
      showToast('Could not add this person', 'error');
    } finally {
      await auth.signOut().catch(() => {});
      $('t-add').disabled = false;
    }
  }

  function build() {
    document.querySelector('.cms-view').parentElement.insertAdjacentHTML('beforeend', `<section class="cms-view" id="team-view">
      <div class="view-header"><div class="view-header-row"><div><h2>Team</h2><p>People who can open this admin panel.</p></div></div></div>
      <div class="pr-card"><h2>Add staff</h2><div class="pr-row">
        ${f('Email', '<input id="t-email" type="email" autocomplete="off">')}
        ${f('Name', '<input id="t-name">')}
        ${f('Role', `<select id="t-role">${options('support')}</select>`)}
        ${f('One-time password', '<input id="t-pass" autocomplete="off">')}
      </div><div class="pr-actions" style="margin-bottom:12px"><button class="btn btn-secondary" id="t-gen">Generate password</button><button class="btn btn-primary" id="t-add">Add staff</button></div><p id="t-note"></p></div>
      <div class="pr-card" id="t-list">Loading...</div></section>`);
    (document.querySelector('#nav-b') || document.querySelector('.sidebar-nav')).insertAdjacentHTML('beforeend',
      `<button class="nav-item" data-view="team" onclick="switchView('team'); document.getElementById('header-title').textContent='Team'"><i class="pi" style="--i:url(https://cdn.jsdelivr.net/npm/@phosphor-icons/core@2.1.1/assets/regular/users-three.svg)"></i><span class="nav-item-text">Team</span></button>`);
    $('t-gen').onclick = () => { $('t-pass').value = password(); };
    $('t-add').onclick = add;
    $('t-list').onchange = async (e) => {
      const id = e.target.dataset.role;
      if (!id) return;
      try { await col().doc(id).update({ role: e.target.value }); showToast('Role updated', 'success'); }
      catch (err) { console.error(err); showToast('Could not update', 'error'); load(); }
    };
    $('t-list').onclick = async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      try {
        if (b.dataset.reset) { await firebase.auth().sendPasswordResetEmail(b.dataset.reset); return showToast('Reset email sent', 'success'); }
        if (b.textContent !== 'Sure?') return void (b.textContent = 'Sure?');
        await col().doc(b.dataset.remove).delete();
        await load();
      } catch (err) { console.error(err); showToast('That did not work', 'error'); }
    };
    load();
  }

  window.zxRole.then((role) => {
    window.zxRoleName = { owner: 'Owner', ...ROLES }[role] || '';
    const label = $('me-role');
    if (label) label.textContent = window.zxRoleName;
    if (role === 'owner') build();
    const hidden = HIDE[role] || HIDE.support;
    document.head.insertAdjacentHTML('beforeend', `<style>${hidden.map((v) => `[data-view="${v}"]`).join(',') || 'x-none'}{display:none!important}</style>`);
    const go = window.switchView;
    window.switchView = (v, ...rest) => go(hidden.includes(v) ? 'dashboard' : v, ...rest);
    if (hidden.includes(document.body.dataset.view)) window.switchView('dashboard');
  });
})();