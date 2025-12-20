// /src/services/auth.service.js
// Central auth helpers for LooZ (Firebase Auth) + profile guarantee.

import { auth, googleProvider, facebookProvider, appleProvider } from '../core/firebase.js';

import {
  signOut,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';

import { ensureUserProfile } from './users.service.js';

export function getUser() {
  return auth.currentUser;
}

export function isLoggedIn() {
  return !!auth.currentUser || !!localStorage.getItem('looz_uid');
}

export function watchAuthChanges(callback) {
  return onAuthStateChanged(auth, callback);
}

export async function signInEmail(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  const user = cred.user;
  localStorage.setItem('looz_uid', user.uid);

  await ensureUserProfile(); // critical

  return user;
}

export async function signUpEmail({ firstName, lastName, email, password }) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  const user = cred.user;

  const displayName = `${String(firstName || '').trim()} ${String(lastName || '').trim()}`.trim();

  if (displayName) {
    try {
      await updateProfile(user, { displayName });
    } catch (e) {
      console.warn('[auth] updateProfile displayName failed', e);
    }
  }

  localStorage.setItem('looz_uid', user.uid);

  await ensureUserProfile({ firstName, lastName, displayName });

  return user;
}

export async function signInWithGoogle() {
  const cred = await signInWithPopup(auth, googleProvider);
  const user = cred.user;

  localStorage.setItem('looz_uid', user.uid);

  await ensureUserProfile({ displayName: user.displayName || '' });

  return user;
}

export async function signInWithFacebook() {
  const cred = await signInWithPopup(auth, facebookProvider);
  const user = cred.user;

  localStorage.setItem('looz_uid', user.uid);

  await ensureUserProfile({ displayName: user.displayName || '' });

  return user;
}

export async function signInWithApple() {
  const cred = await signInWithPopup(auth, appleProvider);
  const user = cred.user;

  localStorage.setItem('looz_uid', user.uid);

  await ensureUserProfile({ displayName: user.displayName || '' });

  return user;
}

export async function signOutUser() {
  try {
    await signOut(auth);
  } finally {
    localStorage.removeItem('looz_uid');
    sessionStorage.removeItem('looz.postLoginRedirect');
    location.hash = '#/login';
  }
}
