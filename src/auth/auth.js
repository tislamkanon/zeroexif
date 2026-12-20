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
  appId: "1:232406430141:web:a9eac68bc91beb729462d4",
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