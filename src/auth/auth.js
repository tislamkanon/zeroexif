// Thin wrapper around the Firebase SDK. Bundled by scripts/build-auth.mjs into
// public/assets/auth/auth.js and loaded lazily by public/assets/js/auth-ui.js.
// The web config below is public by design (it is not a secret).
import { initializeApp } from "firebase/app";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signInWithPopup, GoogleAuthProvider, sendEmailVerification, sendPasswordResetEmail,
  signOut, updateProfile, deleteUser, updatePassword, reauthenticateWithPopup, reauthenticateWithCredential, EmailAuthProvider,
} from "firebase/auth";
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } from "firebase/firestore";

const app = initializeApp({
  apiKey: "AIzaSyBq8V5DMdrc9R16MxiFozintTUN7W4I9Qo",
  authDomain: "zeroexif.firebaseapp.com",
  projectId: "zeroexif",
  storageBucket: "zeroexif.firebasestorage.app",
  messagingSenderId: "232406430141",
  appId: "",
});
const auth = getAuth(app);
const db = getFirestore(app);

let pendingOptIn = false; // set by signUp(), read once by ensureProfile()

const info = (u) => u && {
  uid: u.uid,
  email: u.email,
  name: u.displayName,
  photo: u.photoURL || u.providerData.find((p) => p.photoURL)?.photoURL || null,
  emailVerified: u.emailVerified,
  providers: u.providerData.map((p) => p.providerId),
};

// Creates users/{uid} on first sign-in. Plan is always "free" here; only the server/admin can change it.
async function ensureProfile(user) {
  const optIn = pendingOptIn;
  pendingOptIn = false;
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return;
  await setDoc(ref, {
    email: user.email,
    createdAt: serverTimestamp(),
    plan: "free",
    status: "active",
    marketingOptIn: optIn,
  });
}

export function watch(cb) {
  return onAuthStateChanged(auth, async (user) => {
    if (user) {
      try { await ensureProfile(user); } catch (err) { console.error("Profile setup failed:", err); }
    }
    cb(info(user));
  });
}

export async function signUp(email, password, optIn) {
  pendingOptIn = !!optIn;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    try { await sendEmailVerification(cred.user); } catch (err) { console.error(err); }
  } catch (err) {
    pendingOptIn = false;
    throw err;
  }
}

export const signIn = (email, password) => signInWithEmailAndPassword(auth, email, password);
export const signInGoogle = () => signInWithPopup(auth, new GoogleAuthProvider());
export const resetPassword = (email) => sendPasswordResetEmail(auth, email);
export const signOutUser = () => signOut(auth);
export const resendVerification = () => sendEmailVerification(auth.currentUser);

export async function refreshUser() {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  return info(auth.currentUser);
}

export async function getProfile(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  if (!snap.exists()) return null;
  const d = snap.data();
  return {
    plan: d.plan || "free",
    planType: d.planType || null,
    planUntil: d.planUntil?.toMillis ? d.planUntil.toMillis() : d.planUntil || null,
    marketingOptIn: !!d.marketingOptIn,
  };
}

export const setMarketingOptIn = (uid, value) => updateDoc(doc(db, "users", uid), { marketingOptIn: !!value });

export const updateName = (name) => updateProfile(auth.currentUser, { displayName: name });

// Confirms identity first, so a stale session cannot leave a half-deleted account
export async function deleteAccount(password) {
  const user = auth.currentUser;
  if (password) await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  else await reauthenticateWithPopup(user, new GoogleAuthProvider());
  await deleteDoc(doc(db, "users", user.uid));
  await deleteUser(user);
}

export async function changePassword(current, next) {
  const user = auth.currentUser;
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
  await updatePassword(user, next);
}
// Paste at the END of src/auth/auth.js, then run: node scripts/build-auth.mjs
import { runTransaction as zxRun, doc as zxDoc } from "firebase/firestore";

export function redeem(uid, email, code) {
  const codeRef = zxDoc(db, "codes", code);
  const usedRef = zxDoc(db, "codes", code, "redemptions", uid);
  const userRef = zxDoc(db, "users", uid);
  const fail = (message) => { throw Object.assign(new Error(message), { friendly: true }); };
  // A transaction stops two people taking the last use at the same time
  return zxRun(db, async (tx) => {
    const [c, mine, user] = [await tx.get(codeRef), await tx.get(usedRef), await tx.get(userRef)];
    if (!c.exists()) fail("That code doesn't exist.");
    const d = c.data(), u = user.data() || {}, now = Date.now();
    if (!d.active) fail("That code is turned off.");
    if (d.expires && now > new Date(`${d.expires}T23:59:59`).getTime()) fail("That code has expired.");
    if (d.used >= d.maxUses) fail("That code has been fully used.");
    if (mine.exists()) fail("You've already used this code.");
    if (!user.exists()) fail("Your account isn't ready. Sign out and in again.");
    const running = u.plan === "pro" && u.planUntil > now;
    if (u.plan === "pro" && !u.planUntil) fail("Your account already has unlimited access.");
    // Time is added on top of any plan that is still running
    const until = (running ? u.planUntil : now) + d.days * 864e5;
    tx.update(userRef, { plan: "pro", planType: running ? u.planType : d.planType, planUntil: until, lastCode: code });
    tx.update(codeRef, { used: d.used + 1 });
    tx.set(usedRef, { email: email || "", at: now, until });
    return until;
  });
}
export const idToken = () => auth.currentUser?.getIdToken();
// ---- free plan limit (enforced by firestore.rules) ---------------------
import { getDocFromServer, runTransaction } from "firebase/firestore";

const FREE_LIMIT = 10, DAY = 864e5;

// Call before cleaning n files. Returns { guest }, { verify }, or { ok, left, resetAt }
export async function claimFiles(n) {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return { guest: true };

  const p = (await getDocFromServer(doc(db, "users", user.uid))).data() || {};
  const until = p.planUntil?.toMillis ? p.planUntil.toMillis() : p.planUntil;
  if (p.plan === "pro" && (!until || until > Date.now())) return { ok: true };

  if (!user.emailVerified) await user.reload();
  if (!user.emailVerified) return { verify: true };
  await user.getIdToken(!(await user.getIdTokenResult()).claims.email_verified); // rules read the token

  const ref = doc(db, "usage", user.uid);
  return runTransaction(db, async (tx) => {
    const d = (await tx.get(ref)).data();
    const open = d && Date.now() < d.start.toMillis() + DAY;
    const used = open ? d.count : 0;
    const resetAt = (open ? d.start.toMillis() : Date.now()) + DAY;
    if (used + n > FREE_LIMIT) return { ok: false, left: FREE_LIMIT - used, resetAt };
    tx.set(ref, { start: open ? d.start : serverTimestamp(), count: used + n });
    return { ok: true, left: FREE_LIMIT - used - n, resetAt };
  });
}

// Read-only view of the free counter, for the usage bar and the plan window. null = not signed in
export async function getUsage() {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return null;
  const p = (await getDocFromServer(doc(db, "users", user.uid))).data() || {};
  const until = p.planUntil?.toMillis ? p.planUntil.toMillis() : p.planUntil;
  if (p.plan === "pro" && (!until || until > Date.now())) return { paid: true };
  const d = (await getDocFromServer(doc(db, "usage", user.uid))).data();
  const resetAt = d ? d.start.toMillis() + DAY : 0;
  const open = resetAt > Date.now();
  return { used: open ? d.count : 0, limit: FREE_LIMIT, resetAt: open ? resetAt : 0 };
}