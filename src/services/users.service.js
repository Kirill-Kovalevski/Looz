// /src/services/users.service.js
// Canonical user profile + search tokens for invites/search.

import { auth, db } from '../core/firebase.js';
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';

function norm(s) {
  return String(s ?? '').trim();
}

function lowerHe(s) {
  return norm(s).toLocaleLowerCase('he-IL');
}

/**
 * Build prefix tokens from a name.
 * Example: "דניאלה" -> ["ד","דנ","דני","דניא","דניאל","דניאלה"]
 * Also includes joined-without-spaces version.
 */
function buildSearchTokens(input, maxTokens = 40) {
  const raw = lowerHe(input);
  if (!raw) return [];

  // keep letters/numbers/spaces only (supports Hebrew + Latin)
  const cleaned = raw.replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const parts = cleaned.split(' ').filter(Boolean);
  const joined = parts.join('');

  const tokens = new Set();

  const addPrefixes = (word) => {
    const w = lowerHe(word);
    if (!w) return;
    const maxLen = Math.min(16, w.length);
    for (let i = 1; i <= maxLen; i++) tokens.add(w.slice(0, i));
  };

  // prefixes for each part
  parts.forEach(addPrefixes);

  // prefixes for joined form (handles typing without space)
  if (joined && joined !== cleaned) addPrefixes(joined);

  // also add the full cleaned term
  tokens.add(cleaned);

  return Array.from(tokens).slice(0, maxTokens);
}

function fallbackDisplayName(user) {
  if (!user) return 'משתמש/ת';
  if (user.displayName) return norm(user.displayName);
  if (user.email) return norm(user.email.split('@')[0]);
  return 'משתמש/ת';
}

/**
 * Ensure /users/{uid} exists and contains:
 * - firstName, lastName (optional)
 * - displayName + displayNameLower
 * - nameLower (same as displayNameLower, kept for backwards compatibility)
 * - searchTokens (for array-contains user search)
 */
export async function ensureUserProfile({
  firstName = '',
  lastName = '',
  displayName = '',
} = {}) {
  if (!db) throw new Error('Firestore not initialised');
  const u = auth.currentUser;
  if (!u?.uid) throw new Error('AUTH_REQUIRED');

  const uid = u.uid;

  const safeFirst = norm(firstName);
  const safeLast = norm(lastName);

  const safeDisplay =
    norm(displayName) ||
    (safeFirst || safeLast ? `${safeFirst} ${safeLast}`.trim() : '') ||
    fallbackDisplayName(u);

  const displayNameLower = lowerHe(safeDisplay);

  const tokens = buildSearchTokens(
    [
      safeDisplay,
      safeFirst,
      safeLast,
      u.email ? u.email.split('@')[0] : '',
      u.email || '',
    ]
      .map(norm)
      .filter(Boolean)
      .join(' ')
  );

  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);

  const base = {
    uid,
    email: u.email || null,

    firstName: safeFirst || null,
    lastName: safeLast || null,

    displayName: safeDisplay,
    displayNameLower,

    // legacy-friendly:
    nameLower: displayNameLower,

    // for fast user search:
    searchTokens: tokens,

    updatedAt: serverTimestamp(),
  };

  if (!snap.exists()) {
    await setDoc(ref, {
      ...base,
      createdAt: serverTimestamp(),
      followers: 0,
      following: 0,
    });
    return { created: true };
  }

  await setDoc(ref, base, { merge: true });
  return { created: false };
}
