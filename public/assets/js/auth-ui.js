/* ==========================================================================
   auth-ui.js | navbar sign in / sign up, account menu, sign-in dialog.
   Loaded on every page as <script type="module">. The Firebase SDK itself
   (public/assets/auth/auth.js) is only downloaded when it is needed:
   - the visitor clicks Sign in / Sign up (or hovers over them), or
   - the visitor was signed in on a previous visit (hint in localStorage).
   A first-time visitor who never clicks makes no Firebase request at all.
   ========================================================================== */

const AUTH_URL = "/assets/auth/auth.js";
const HINT_KEY = "zx-auth";
const root = document.documentElement;
const $ = (id) => document.getElementById(id);

// ---- tiny helpers ---------------------------------------------------------
// h("div", { class: "x", onclick: fn }, child, "text"). Text goes in as text nodes, never as HTML.
function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid);
  return n;
}
// Static SVG strings only (never user data).
const svg = (inner, cls = "") => {
  const s = document.createElement("span");
  s.style.display = "contents";
  s.innerHTML = `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  return s;
};
const X_ICON = '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>';
const googleIcon = () => {
  const s = document.createElement("span");
  s.style.display = "contents";
  s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h5.9a5.04 5.04 0 0 1-2.19 3.31v2.75h3.54c2.07-1.91 3.25-4.72 3.25-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.54-2.75c-.98.66-2.24 1.05-3.74 1.05-2.87 0-5.3-1.94-6.17-4.55H2.17v2.84A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.83 14.09a6.6 6.6 0 0 1 0-4.18V7.07H2.17a11 11 0 0 0 0 9.86l3.66-2.84z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.17 7.07l3.66 2.84C6.7 7.32 9.13 5.38 12 5.38z"/></svg>';
  return s;
};

// ---- loading the SDK bundle ----------------------------------------------
let apiPromise = null;
function loadApi() {
  apiPromise ||= import(AUTH_URL).catch((err) => { apiPromise = null; throw err; });
  return apiPromise;
}

let me = null;        // { uid, email, emailVerified, providers } or null
let watching = false;
let plan = "Free";
const isPro = (p) => p?.plan === "pro" && (!p.planUntil || p.planUntil > Date.now());

const ICON = {
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1-4 4-5.5 7.500-5.500s6.500 1.500 7.500 5.500"/>',
  plan: '<path d="M12 3l1.900 5.600L19.500 10.500l-5.600 1.900L12 18l-1.900-5.600L4.500 10.500l5.600-1.900z"/><path d="M19 16v4M17 18h4"/>',
  card: '<rect x="2.500" y="5" width="19" height="14" rx="3"/><path d="M2.500 10h19M6.500 15h4"/>',
  gear: '<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.700.7l-.2.4a2 2 0 0 0 .7 2.700l.2.1a2 2 0 0 1 1 1.700v.5a2 2 0 0 1-1 1.700l-.2.1a2 2 0 0 0-.7 2.700l.2.4a2 2 0 0 0 2.700.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.700v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.700l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.700-.7l.2-.4a2 2 0 0 0-.7-2.700l-.2-.1a2 2 0 0 1-1-1.700v-.5a2 2 0 0 1 1-1.700l.2-.1a2 2 0 0 0 .7-2.700l-.2-.4a2 2 0 0 0-2.700-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.700V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  help: '<circle cx="12" cy="12" r="9.500"/><circle cx="12" cy="12" r="4"/><path d="m5.300 5.300 3.900 3.900M14.800 14.800l3.900 3.900M14.800 9.200l3.900-3.900M5.300 18.700l3.900-3.900"/>',
  book: '<path d="M12 6.500C10 5 7 4.500 3 5v13.500c4-.5 7 0 9 1.500 2-1.500 5-2 9-1.500V5c-4-.5-7 0-9 1.500zM12 6.500V20"/>',
  up: '<circle cx="12" cy="12" r="9.500"/><path d="m8 12 4-4 4 4M12 8v8"/>',
  out: '<path d="M10 3.500H6a2.500 2.500 0 0 0-2.500 2.500v12A2.500 2.500 0 0 0 6 20.500h4M15.500 16.500 20 12l-4.500-4.500M20 12H9.500"/>',
  lock: '<path d="M12 3 5 6v5.500c0 4.500 3 8 7 9.500 4-1.500 7-5 7-9.500V6z"/><path d="m9 12 2 2 4-4"/>',
  trash: '<path d="M4 7h16M9 7V4.500h6V7M18 7l-1 12.500a1.500 1.500 0 0 1-1.500 1.500h-7A1.500 1.500 0 0 1 7 19.500L6 7M10 11v6M14 11v6"/>',
};

// Google photo when there is one, otherwise the first letter
function avatar(size) {
  const box = h("span", { class: `avatar avatar-${size}`, "aria-hidden": "true" }, (me?.name || me?.email || "?")[0].toUpperCase());
  if (me?.photo) {
    const img = h("img", { src: me.photo, alt: "", referrerpolicy: "no-referrer" });
    img.addEventListener("error", () => img.remove());
    box.append(img);
  }
  return box;
}
function paintButton() {
  const b = document.getElementById("auth-profile");
  if (!b || !me) return;
  b.replaceChildren(avatar("sm"));
  try { localStorage.setItem("zx-me", JSON.stringify({ name: me.name, email: me.email, photo: me.photo })); } catch { /* storage blocked */ }
}

async function getApi() {
  const api = await loadApi();
  if (!watching) { watching = true; api.watch(applyUser); }
  return api;
}

function setHint(on) {
  try { on ? localStorage.setItem(HINT_KEY, "1") : localStorage.removeItem(HINT_KEY); } catch { /* storage blocked */ }
}

function applyUser(user) {
  me = user;
  if (user) { root.dataset.auth = "1"; setHint(true); }
  else { delete root.dataset.auth; setHint(false); closeMenu(); try { localStorage.removeItem("zx-me"); } catch { /* storage blocked */ } }
  menu?.el.remove();
  menu = null; // rebuilt on next open
  paintButton();
  dispatchEvent(new Event("zx-user")); // the usage meter refreshes on this
  if (!user) { localStorage.removeItem("zx-plan"); localStorage.removeItem("zx-quota"); }
  if (user) getApi().then((a) => a.getProfile(user.uid)).then((p) => { localStorage.setItem("zx-plan", JSON.stringify({ until: isPro(p) ? p.planUntil : 0 })); plan = isPro(p) ? "Pro" : "Free"; if (menu) menu.badge.textContent = plan; }).catch(() => {});
}

// ---- friendly errors ------------------------------------------------------
const QUIET = new Set(["auth/popup-closed-by-user", "auth/cancelled-popup-request"]);
function friendly(err) {
  switch (err?.code) {
    case "auth/invalid-email": return "That email address doesn't look right.";
    case "auth/email-already-in-use": return "An account with this email already exists. Try signing in instead.";
    case "auth/weak-password": return "Choose a password with at least 8 characters.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found": return "Email or password is incorrect.";
    case "auth/too-many-requests": return "Too many attempts. Wait a few minutes and try again.";
    case "auth/network-request-failed": return "Network problem. Check your connection and try again.";
    case "auth/popup-blocked": return "Your browser blocked the Google window. Allow pop-ups for this site and try again.";
    case "auth/account-exists-with-different-credential": return "This email is already registered with a different sign-in method.";
    case "auth/user-disabled": return "This account has been disabled.";
    case "auth/requires-recent-login": return "Please sign in again, then retry.";
    default: return "Something went wrong. Please try again.";
  }
}

function setMsg(el, text, isError = false) {
  clearTimeout(el._t);
  if (text && !isError) el._t = setTimeout(() => { el.textContent = ""; }, 3500);
  el.textContent = text;
  el.classList.toggle("is-error", isError);
}

// Runs an async action with the button disabled and errors shown in msgEl.
async function run(btn, msgEl, fn) {
  btn.disabled = true;
  setMsg(msgEl, "");
  try { await fn(); }
  catch (err) {
    if (!QUIET.has(err?.code)) {
      if (!err?.code) console.error(err);
      setMsg(msgEl, err?.code ? friendly(err) : /is not a function/.test(err?.message) ? "Sign-in code is out of date. Rebuild auth.js." : "Could not load sign-in. Check your connection and try again.", true);
    }
  } finally { btn.disabled = false; }
}

// ---- dialog ---------------------------------------------------------------
let dlg = null;
function showDialog(title, ...body) {
  dlg?.style.removeProperty("height");
  if (!dlg) {
    dlg = h("dialog", { class: "dialog", "aria-labelledby": "zx-dlg-title" });
    document.body.append(dlg);
  }
  dlg.replaceChildren(
    h("button", { type: "button", class: "btn btn-ghost btn-icon dialog-x", "aria-label": "Close", onclick: () => dlg.close() }, svg(X_ICON)),
    h("div", { class: "dialog-head" }, h("h2", { id: "zx-dlg-title", class: "dialog-title type-fluid type-label w-600" }, title)),
    ...body,
  );
  if (!dlg.open) dlg.showModal();
  // Settings keeps the height it opened with; fields added later scroll inside instead of growing it
  if (dlg.querySelector(".set-body")) requestAnimationFrame(() => { dlg.style.height = `${dlg.offsetHeight}px`; });
}

const field = (label, id, input) =>
  h("div", { class: "field" }, h("label", { for: id, class: "type-fluid type-inspect w-500" }, label), input);

const linkBtn = (text, fn) =>
  h("button", { type: "button", class: "btn btn-link link-inline type-fluid type-inspect", onclick: fn }, text);

const RULES = [
  ["At least 8 characters", (v) => v.length >= 8],
  ["One uppercase letter", (v) => /[A-Z]/.test(v)],
  ["One lowercase letter", (v) => /[a-z]/.test(v)],
];
const passOk = (v) => RULES.every(([, test]) => test(v));

// Checklist that appears when the password field is focused and ticks off as the person types
function ruleList(input) {
  const items = RULES.map(([label]) => h("li", { class: "pw-rule type-fluid type-inspect-note" }, svg('<circle cx="12" cy="12" r="8"/>'), label));
  const list = h("ul", { class: "pw-rules", hidden: true, "aria-label": "Password requirements" }, ...items);
  const tick = '<path d="m5 12.500 4.500 4.500L19 7.500"/>';
  const update = () => RULES.forEach(([, test], i) => {
    const ok = test(input.value);
    items[i].classList.toggle("is-met", ok);
    items[i].querySelector("svg").innerHTML = ok ? tick : '<circle cx="12" cy="12" r="8"/>';
  });
  input._rules = list;
  input.addEventListener("focus", () => { list.hidden = false; });
  // Leaving the field marks anything still missing in red
  input.addEventListener("blur", () => list.classList.add("show-unmet"));
  input.addEventListener("input", update);
  update();
  return list;
}

// With email enumeration protection off, Firebase says when no account uses the address
async function sendReset(email, msg) {
  try {
    await (await getApi()).resetPassword(email);
    setMsg(msg, "Reset link sent. Check your inbox and spam.");
  } catch (err) {
    if (err?.code === "auth/user-not-found") return setMsg(msg, "No account exists for that email.", true);
    throw err;
  }
}

function showAuth(mode = "signin") {
  loadApi().catch(() => {}); // warm up while the person types
  const isUp = mode === "signup";
  const isReset = mode === "reset";

  const email = h("input", { id: "zx-email", class: "input", type: "email", name: "email", required: true, autocomplete: "email", inputmode: "email", autocapitalize: "off", spellcheck: "false" });
  const pass = isReset ? null : h("input", { id: "zx-pass", class: "input", type: "password", name: "password", required: true, autocomplete: isUp ? "new-password" : "current-password" });
  const again = isUp ? h("input", { id: "zx-pass2", class: "input", type: "password", name: "confirm", required: true, autocomplete: "new-password" }) : null;
  const optIn = isUp ? h("input", { id: "zx-optin", type: "checkbox" }) : null;
  const ageBox = isUp ? h("input", { id: "zx-age", type: "checkbox" }) : null;
  const ageMsg = "Please confirm you are 18 or older and accept the Terms and Privacy Policy.";
  const legal = () => [h("a", { href: "/terms", target: "_blank", rel: "noopener" }, "Terms"), " and ", h("a", { href: "/privacy", target: "_blank", rel: "noopener" }, "Privacy Policy")];
  const msg = h("p", { class: "auth-msg type-fluid type-inspect", role: "status", "aria-live": "polite" });
  const submit = h("button", { type: "submit", class: "btn btn-default btn-lg type-fluid type-button" },
    isReset ? "Send reset link" : isUp ? "Create account" : "Sign in");

  const form = h("form", { class: "auth-form" },
    field("Email", "zx-email", email),
    pass && field("Password", "zx-pass", pass),
    isUp && ruleList(pass),
    isUp && field("Confirm password", "zx-pass2", again),
    isUp && h("label", { class: "check type-fluid type-inspect" }, ageBox, h("span", {}, "I am 18 or older and I agree to the ", ...legal(), ".")),
    isUp && h("label", { class: "check type-fluid type-inspect" }, optIn, h("span", {}, "Send me product news and offers (optional)")),
    submit,
    msg,
  );

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    run(submit, msg, async () => {
      const addr = email.value.trim();
      if (isReset) return sendReset(addr, msg);
      if (isUp && !passOk(pass.value)) { pass._rules.hidden = false; pass._rules.classList.add("show-unmet"); return setMsg(msg, "Your password does not meet the requirements.", true); }
      if (isUp && pass.value !== again.value) return setMsg(msg, "The passwords do not match.", true);
      if (isUp && !ageBox.checked) return setMsg(msg, ageMsg, true);
      const api = await getApi();
      if (isUp) {
        await api.signUp(addr, pass.value, optIn.checked);
        showDialog("Check your inbox",
          h("p", { class: "type-fluid type-body-sm muted" }, `We sent a verification link to ${addr}. You can keep using ZeroExif while you wait.`),
          h("div", { class: "dialog-foot" }, h("button", { type: "button", class: "btn btn-default type-fluid type-button", onclick: () => dlg.close() }, "Done")));
      } else {
        await api.signIn(addr, pass.value);
        dlg.close();
      }
    });
  });

  const gBtn = h("button", { type: "button", class: "btn btn-outline-strong btn-lg type-fluid type-button" }, googleIcon(), "Continue with Google");
  gBtn.addEventListener("click", () => run(gBtn, msg, async () => {
    if (isUp && !ageBox.checked) { ageBox.focus(); return setMsg(msg, ageMsg, true); }
    const api = await getApi();
    await api.signInGoogle();
    dlg.close();
  }));

  const links = isReset
    ? [linkBtn("Back to sign in", () => showAuth("signin"))]
    : isUp
      ? [linkBtn("Have an account? Sign in", () => showAuth("signin"))]
      : [linkBtn("Forgot password?", () => showAuth("reset")), linkBtn("No account? Sign up", () => showAuth("signup"))];

  showDialog(
    isReset ? "Reset your password" : isUp ? "Create your account" : "Sign in",
    h("div", { class: "dialog-body" },
      !isReset && gBtn,
      !isReset && h("div", { class: "auth-divider type-fluid type-inspect", role: "separator" }, "or"),
      form,
      h("div", { class: "auth-links" }, ...links),
    ),
  );
  email.focus();
}

// ---- settings and plan ----------------------------------------------------
async function openSettings() {
  let info = me;
  let profile = null;
  try {
    const api = await getApi();
    info = (await api.refreshUser()) || me;
    if (info) profile = await api.getProfile(info.uid).catch(() => null);
  } catch (err) { console.error(err); }
  if (!info) return;

  me = info;
  const viaPassword = info.providers.includes("password");
  const msg = h("p", { class: "auth-msg type-fluid type-inspect", role: "status", "aria-live": "polite" });
  const row = (k, ...v) => [h("dt", { class: "type-fluid type-inspect muted" }, k), h("dd", { class: "type-fluid type-inspect w-500" }, ...v)];
  const section = (icon, title, ...body) => h("section", { class: "set-section" }, h("h3", { class: "set-title type-fluid type-inspect w-600" }, svg(ICON[icon]), title), ...body);
  const action = (label, fn, cls = "btn-outline-strong") => {
    const b = h("button", { type: "button", class: `btn ${cls} type-fluid type-button` }, label);
    b.addEventListener("click", () => run(b, msg, async () => fn(await getApi())));
    return b;
  };

  const name = h("input", { id: "zx-name", class: "input", maxlength: "60", autocomplete: "name" });
  name.value = info.name || "";

  const optBox = h("input", { type: "checkbox" });
  optBox.checked = !!profile?.marketingOptIn;
  optBox.addEventListener("change", () => run(optBox, msg, async () => {
    await (await getApi()).setMarketingOptIn(info.uid, optBox.checked);
    setMsg(msg, "Saved.");
  }));

  showDialog("Settings",
    h("div", { class: "dialog-body set-body" },
      section("user", "Profile",
        h("div", { class: "who" }, avatar("lg"), h("span", { class: "type-fluid type-inspect muted" }, info.email || "")),
        field("Display name", "zx-name", name),
        action("Save name", async (api) => {
          await api.updateName(name.value.trim());
          me = { ...me, name: name.value.trim() };
          menu?.el.remove(); menu = null;
          paintButton();
          setMsg(msg, "Name saved.");
        }, "btn-name")),
      section("lock", "Security",
        h("dl", { class: "kv" },
          ...row("Sign-in", info.providers.includes("google.com") ? "Google" : "Email and password"),
          ...row("Email status", info.emailVerified ? "Verified" : "Not verified")),
        !info.emailVerified && viaPassword && action("Resend verification email", async (api) => { await api.resendVerification(); setMsg(msg, "Verification email sent."); }),
        viaPassword && passwordSection(info.email)),
      profile && section("gear", "Preferences",
        h("label", { class: "check type-fluid type-inspect" }, optBox, h("span", {}, "Send me product news and offers"))),
      section("trash", "Delete account",
        h("p", { class: "type-fluid type-inspect muted" }, "Removes your account and profile for good."),
        h("button", { type: "button", class: "btn btn-destructive type-fluid type-button", onclick: () => confirmDelete(viaPassword) }, "Delete my account")),
      msg),
  );
}

// Button first; the fields appear on click and close again after success
function passwordSection(email) {
  const wrap = h("div", { class: "pass-wrap" });
  const show = (done) => {
    const open = h("button", { type: "button", class: "btn btn-outline-strong type-fluid type-button", onclick: () => {
      const form = passwordForm(email, () => show(true));
      form.querySelector(".pass-actions").append(h("button", { type: "button", class: "btn btn-link link-inline type-fluid type-inspect", onclick: () => show(false) }, "Cancel"));
      wrap.replaceChildren(form);
      form.querySelector("input").focus({ preventScroll: true });
      form.scrollIntoView({ block: "end", behavior: "smooth" });
    } }, "Change password");
    wrap.replaceChildren(open, ...(done ? [h("p", { class: "pass-ok type-fluid type-inspect w-600", role: "status" }, "Password changed successfully.")] : []));
  };
  show(false);
  return wrap;
}

function passwordForm(email, onDone) {
  const msg = h("p", { class: "auth-msg type-fluid type-inspect", role: "status" });
  const input = (id, auto) => h("input", { id, class: "input", type: "password", required: true, autocomplete: auto });
  const old = input("zx-old", "current-password"), next = input("zx-next", "new-password"), again = input("zx-again", "new-password");
  const save = h("button", { type: "submit", class: "btn btn-default type-fluid type-button" }, "Change password");
  const form = h("form", { class: "auth-form pass-form" },
    field("Current password", "zx-old", old), field("New password", "zx-next", next), ruleList(next), field("Confirm new password", "zx-again", again),
    h("div", { class: "pass-actions" }, save, linkBtn("Forgot password?", () => run(save, msg, () => sendReset(email, msg)))),
    msg);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!passOk(next.value)) { next._rules.classList.add("show-unmet"); return setMsg(msg, "Your new password does not meet the requirements.", true); }
    if (next.value !== again.value) return setMsg(msg, "The new passwords do not match.", true);
    run(save, msg, async () => {
      try { await (await getApi()).changePassword(old.value, next.value); }
      catch (err) {
        if (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password") return setMsg(msg, "Your current password is incorrect.", true);
        throw err;
      }
      form.reset();
      onDone();
    });
  });
  return form;
}

function confirmSignOut() {
  const msg = h("p", { class: "auth-msg type-fluid type-inspect", role: "status" });
  const yes = h("button", { type: "button", class: "btn btn-default type-fluid type-button" }, "Sign out");
  yes.addEventListener("click", () => run(yes, msg, async () => {
    await (await getApi()).signOutUser();
    dlg.close();
  }));
  showDialog("Sign out of ZeroExif?",
    h("div", { class: "dialog-body" }, msg),
    h("div", { class: "dialog-foot" },
      h("button", { type: "button", class: "btn btn-cancel type-fluid type-button", onclick: () => dlg.close() }, "Cancel"), yes));
}

function confirmDelete(viaPassword) {
  const msg = h("p", { class: "auth-msg type-fluid type-inspect", role: "status" });
  const pass = viaPassword ? h("input", { id: "zx-del", class: "input", type: "password", autocomplete: "current-password" }) : null;
  const del = h("button", { type: "button", class: "btn btn-destructive type-fluid type-button" }, "Delete for good");
  del.addEventListener("click", () => {
    if (pass && !pass.value) return setMsg(msg, "Enter your password to confirm.", true);
    run(del, msg, async () => {
      await (await getApi()).deleteAccount(pass?.value);
      dlg.close();
    });
  });
  showDialog("Delete your account?",
    h("div", { class: "dialog-body" },
      h("p", { class: "type-fluid type-body-sm muted" }, viaPassword ? "This cannot be undone. Enter your password to confirm." : "This cannot be undone. Google will ask you to confirm it is you."),
      pass && field("Password", "zx-del", pass), msg),
    h("div", { class: "dialog-foot" },
      h("button", { type: "button", class: "btn btn-cancel type-fluid type-button", onclick: openSettings }, "Cancel"), del),
  );
}

function openBilling() {
  const row = (k, v) => [h("dt", { class: "type-fluid type-inspect muted" }, k), h("dd", { class: "type-fluid type-inspect w-500" }, v)];
  showDialog("Billing",
    h("div", { class: "dialog-body" },
      h("dl", { class: "kv" }, ...row("Plan", plan), ...row("Payment method", "None"), ...row("Invoices", "None")),
      h("p", { class: "type-fluid type-inspect muted" }, "For billing questions or to cancel, contact us from the Contact page.")),
  );
}

async function openPlan() {
  let profile = null, use = null;
  try {
    const api = await getApi();
    if (me) {
      profile = await api.getProfile(me.uid).catch(() => null);
      try { use = await api.getUsage(); } catch (err) { console.error("Usage could not be read:", err); }
    }
  } catch (err) { console.error(err); }

  const line = (k, v) => [h("dt", { class: "type-fluid type-inspect muted" }, k), h("dd", { class: "type-fluid type-inspect w-500" }, v)];
  const mins = use?.resetAt ? Math.max(1, Math.ceil((use.resetAt - Date.now()) / 60000)) : 0;
  const reset = mins ? `in ${mins < 60 ? "" : `${Math.floor(mins / 60)}h `}${mins % 60}m` : "24h after your first file";
  const pro = profile?.plan === "pro" && (!profile.planUntil || profile.planUntil > Date.now());
  const until = pro && profile.planUntil ? new Date(profile.planUntil).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : null;

  showDialog("Your plan",
    h("div", { class: "dialog-body" },
      h("dl", { class: "kv" },
        ...line("Current plan", pro ? "Pro" : "Free"),
        ...(pro ? line("Usage", "Unlimited") : use && !use.paid ? [...line("Used", `${use.used} of ${use.limit} files`), ...line("Resets", reset)] : line("Usage", "Could not load"))),
      until && h("p", { class: "type-fluid type-inspect muted" }, `Active until ${until}.`),
    ),
    h("div", { class: "dialog-foot" },
      h("button", { type: "button", class: "btn btn-cancel type-fluid type-button", onclick: () => dlg.close() }, "Close"),
      !pro && h("a", { href: "/pricing", class: "btn btn-default type-fluid type-button" }, "See plans")),
  );
}

// ---- account menu ---------------------------------------------------------
let menu = null; // { el, badge }
const profileBtn = $("auth-profile");
const authIn = profileBtn?.parentElement;

function closeMenu() {
  if (!menu || menu.el.hidden) return;
  menu.el.hidden = true;
  profileBtn?.setAttribute("aria-expanded", "false");
}

function buildMenu() {
  const cls = "menu-item type-fluid type-inspect w-500";
  const inner = (icon, label, extra) => [svg(ICON[icon]), h("span", { class: "menu-label" }, label), extra];
  const item = (icon, label, fn, extra, more = "") => h("button", { type: "button", role: "menuitem", class: `${cls} ${more}`, onclick: () => { closeMenu(); fn(); } }, ...inner(icon, label, extra));
  const link = (icon, label, href) => h("a", { href, role: "menuitem", class: cls }, ...inner(icon, label));
  const line = () => h("hr", { class: "menu-line" });
  const badge = h("span", { class: "badge type-fluid type-inspect-badge" }, plan);
  const el = h("div", { class: "menu", id: "auth-menu", role: "menu", hidden: true },
    h("div", { class: "who menu-who" }, avatar("md"),
      h("div", { class: "who-text" },
        me?.name && h("p", { class: "type-fluid type-inspect w-600" }, me.name),
        h("p", { class: "type-fluid type-inspect muted" }, me?.email || "Signed in"))),
    line(),
    item("plan", "Plan", openPlan, badge),
    item("card", "Billing", openBilling),
    item("gear", "Settings", openSettings),
    line(),
    link("book", "How it works", "/how-it-works"),
    link("help", "Help and support", "/contact"),
    item("help", "My tickets", () => import("./tickets.js").then((m) => m.openTickets()), null, "tickets-item"),
    link("up", "Upgrade", "/pricing"),
    line(),
    item("out", "Sign out", confirmSignOut, null, "menu-danger"),
  );
  authIn.append(el);
  menu = { el, badge };
}

profileBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  if (!menu) buildMenu();
  const open = menu.el.hidden;
  menu.el.hidden = !open;
  profileBtn.setAttribute("aria-expanded", String(open));
  if (open) getApi().catch(() => {}); // make sure the session is being tracked
});
document.addEventListener("click", (e) => { if (menu && !authIn.contains(e.target)) closeMenu(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });

// ---- wiring ---------------------------------------------------------------
const signinBtn = $("auth-signin");
const signupBtn = $("auth-signup");
signinBtn?.addEventListener("click", () => showAuth("signin"));
signupBtn?.addEventListener("click", () => showAuth("signup"));
// Start downloading the SDK as soon as the person shows intent.
for (const b of [signinBtn, signupBtn]) {
  for (const ev of ["pointerenter", "focus"]) b?.addEventListener(ev, () => loadApi().catch(() => {}), { once: true });
}

// Show the saved picture or initial straight away, before Firebase has loaded
if (root.dataset.auth === "1") {
  try { me = JSON.parse(localStorage.getItem("zx-me")); } catch { /* ignore */ }
  paintButton();
}

// Returning visitor: restore the session quietly after the page is idle.
if (root.dataset.auth === "1") {
  const go = () => getApi().catch((err) => console.error(err));
  "requestIdleCallback" in window ? requestIdleCallback(go, { timeout: 2000 }) : setTimeout(go, 500);
}
import("./tickets.js").then((m) => m.watchTickets()).catch(console.error);