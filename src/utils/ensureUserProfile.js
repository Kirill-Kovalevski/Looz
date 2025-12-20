// /src/utils/ensureUserProfile.js
// Ensures a canonical user profile exists in /users/{uid}.
// This MUST be called after any successful login/signup.

import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../core/firebase.js';

function norm(str) {
  return String(str || '').trim();
}

function lowerHe(str) {
  // Hebrew-safe lower (also fine for Latin)
  return norm(str).toLocaleLowerCase('he-IL');
}

/**
 * Ensures /users/{uid} contains:
 * - uid, email
 * - displayName, nameLower
 * Optional (if provided):
 * - username, usernameLower
 *
 * @param {{ displayName?: string, username?: string }} [opts]
 */
export async function ensureUserProfile(opts = {}) {
  if (!db) throw new Error('Firestore not initialised');

  const u = auth.currentUser;
  if (!u?.uid) {
    const err = new Error('AUTH_REQUIRED');
    err.code = 'AUTH_REQUIRED';
    throw err;
  }

  const ref = doc(db, 'users', u.uid);
  const snap = await getDoc(ref);
  const existing = snap.exists() ? snap.data() || {} : {};

  // Prefer explicit opts.displayName, then auth displayName, then existing, then email prefix
  const displayName =
    norm(opts.displayName) ||
    norm(u.displayName) ||
    norm(existing.displayName) ||
    (u.email ? String(u.email).split('@')[0] : 'משתמש/ת');

  const nameLower = lowerHe(displayName);

  // Optional username flow (if you later add username field in register UI)
  const username =
    norm(opts.username) || norm(existing.username) || null;
  const usernameLower = username ? lowerHe(username) : null;

  const payload = {
    uid: u.uid,
    email: u.email || existing.email || null,

    displayName,
    nameLower,

    updatedAt: serverTimestamp(),
  };

  if (!snap.exists()) {
    payload.createdAt = serverTimestamp();
  }

  // Include username fields only if we have them
  if (username) payload.username = username;
  if (usernameLower) payload.usernameLower = usernameLower;

  await setDoc(ref, payload, { merge: true });
}
