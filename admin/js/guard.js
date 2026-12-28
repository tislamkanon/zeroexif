// Admin sign-in guard. This hides the panel; firestore.rules is what protects the data.
(function () {
  if (!firebase.apps.length) firebase.initializeApp(window.firebaseConfig);
  const auth = firebase.auth();
  const onLogin = location.pathname.includes('login');
  const $ = (id) => document.getElementById(id);
  if (!onLogin) document.documentElement.style.visibility = 'hidden';

  const fail = (message) => {
    $('error-text').textContent = message;
    $('error-message').classList.add('show');
    $('login-btn').classList.remove('loading');
  };

  // Owner comes from the admin claim, everyone else from the staff list
  const access = async (user) => {
    if ((await user.getIdTokenResult(true)).claims.admin === true) return { role: 'owner' };
    return (await firebase.firestore().collection('staff').doc(user.uid).get()).data();
  };
  // The admin profile is kept in this browser, so swap it when a different account signs in.
  // Returns true if it changed.
  function useProfile(user, me) {
    const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
    const who = localStorage.getItem('zx-admin-who');
    if (who === user.uid) return false;
    const current = read('zx-admin-profile');
    if (current) localStorage.setItem(`zx-admin-profile:${who || 'earlier'}`, JSON.stringify(current));
    // The owner keeps the profile made before this change
    const saved = read(`zx-admin-profile:${user.uid}`) || (me.role === 'owner' && !who ? current || read('zx-admin-profile:earlier') : null);
    const fresh = { name: me.name || user.displayName || user.email.split('@')[0], title: me.role, email: user.email, photo: user.photoURL || '' };
    localStorage.setItem('zx-admin-profile', JSON.stringify(saved || fresh));
    localStorage.setItem('zx-admin-who', user.uid);
    return true;
  }

  let ready;
  window.zxRole = new Promise((resolve) => { ready = resolve; });

  // First sign-in with a one-time password: a new one is required
  function askNewPassword(user) {
    if ($('new-pass')) return;
    document.body.insertAdjacentHTML('beforeend', `<div class="modal-overlay active" id="new-pass"><div class="modal-card">
      <div class="modal-header"><h3>Set your own password</h3></div>
      <div class="modal-body"><p>Choose a new password with at least 10 characters.</p>
        <div class="form-field"><div class="input-wrapper"><input type="password" id="np1" placeholder="New password" autocomplete="new-password"></div></div>
        <div class="form-field"><div class="input-wrapper"><input type="password" id="np2" placeholder="Repeat it" autocomplete="new-password"></div></div>
        <p id="np-msg" role="alert"></p></div>
      <div class="modal-footer"><button class="btn-secondary" id="np-out">Sign out</button><button class="btn-primary" id="np-save">Save</button></div></div></div>`);
    $('np-out').onclick = () => window.logout();
    $('np-save').onclick = async () => {
      const a = $('np1').value;
      if (a.length < 10) return void ($('np-msg').textContent = 'Use at least 10 characters.');
      if (a !== $('np2').value) return void ($('np-msg').textContent = 'The passwords do not match.');
      if (a === $('password').value) return void ($('np-msg').textContent = 'Pick one that differs from the one-time password.');
      $('np-save').disabled = true;
      try {
        await user.updatePassword(a);
        await firebase.firestore().collection('staff').doc(user.uid).update({ mustChange: false });
        location.replace('/');
      } catch (e) {
        console.error(e);
        if (e.code === 'auth/requires-recent-login') return window.logout();
        $('np-msg').textContent = 'Could not save. Try again.';
        $('np-save').disabled = false;
      }
    };
  }

  // Tells the Team page who is online, and signs out a deactivated account straight away
  let watching = false;
  function presence(user) {
    if (watching) return;
    watching = true;
    const ref = firebase.firestore().collection('staff').doc(user.uid);
    const beat = () => { if (!document.hidden) ref.update({ lastActive: Date.now(), lastLogin: Date.parse(user.metadata.lastSignInTime) }).catch(console.error); };
    beat();
    setInterval(beat, 60000);
    ref.onSnapshot((d) => { if (!d.exists || d.data().disabled) window.logout(); }, () => window.logout());
  }

  let denied = false;
  auth.onAuthStateChanged(async (user) => {
    let me = null;
    try { me = user ? await access(user) : null; } catch (e) { console.error(e); }
    if (me?.disabled) {
      denied = false;
      await auth.signOut();
      return onLogin ? fail('This staff account is deactivated.') : location.replace('/login');
    }
    if (me?.role) {
      if (me.mustChange) return onLogin ? askNewPassword(user) : location.replace('/login');
      const changed = useProfile(user, me);
      if (onLogin) return location.replace('/');
      if (changed) return location.reload(); // redraw with the right name and picture
      ready(me.role);
      if (me.role !== 'owner') presence(user);
      document.documentElement.style.visibility = '';
      return;
    }
    if (user) { denied = true; await auth.signOut(); }
    if (!onLogin) location.replace('/login');
    else if (denied) fail('This account does not have admin access.');
  });

  window.logout = async () => { await auth.signOut(); location.replace('/login'); };
  if (!onLogin) return;

  // For staff whose website account uses Google
  $('login-form').insertAdjacentHTML('beforeend', '<button type="button" class="submit-btn" id="google-btn" style="margin-top:10px">Continue with Google</button>');
  $('google-btn').onclick = async () => {
    denied = false;
    try { await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); }
    catch (e) { console.error(e); fail('Google sign-in did not finish.'); }
  };

  window.handleLogin = async (e) => {
    e.preventDefault();
    denied = false;
    $('error-message').classList.remove('show');
    $('login-btn').classList.add('loading');
    try {
      await auth.setPersistence($('remember-me').checked ? 'local' : 'session');
      await auth.signInWithEmailAndPassword($('email').value.trim(), $('password').value);
    } catch (err) {
      console.error(err);
      fail(err.code === 'auth/too-many-requests' ? 'Too many attempts. Try again later.' : 'Invalid email or password.');
    }
  };
  window.togglePassword = () => {
    const p = $('password'), show = p.type === 'password';
    p.type = show ? 'text' : 'password';
    $('password-toggle-icon').className = `fas fa-eye${show ? '-slash' : ''}`;
  };
  const modal = () => $('reset-modal').classList;
  window.handleForgotPassword = (e) => { e.preventDefault(); $('reset-email').value = $('email').value; modal().add('active'); };
  window.closeResetModal = () => modal().remove('active');
  window.sendResetEmail = async () => {
    try { await auth.sendPasswordResetEmail($('reset-email').value.trim()); } catch (err) { console.error(err); }
    window.closeResetModal();
    const t = Object.assign(document.createElement('div'), { className: 'toast info', textContent: 'If that account exists, a reset link is on its way.' });
    $('toast-container').append(t);
    setTimeout(() => t.remove(), 4000);
  };
})();