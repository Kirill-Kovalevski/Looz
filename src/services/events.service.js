// /src/services/events.service.js
// Firestore access for user events/tasks

import { db } from '../core/firebase.js';
import {
  collection,
  doc,
  addDoc,
  getDocs,
  deleteDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';

// helper: /users/{uid}/events
function eventsCollection(uid) {
  return collection(db, 'users', uid, 'events');
}

/**
 * Live subscribe to /users/{uid}/events
 * cb(items) -> items is array of { id, ...data }
 */
export function subscribeUserEvents(uid, cb) {
  const colRef = eventsCollection(uid);
  return onSnapshot(colRef, (snap) => {
    const items = [];
    snap.forEach((docSnap) => {
      items.push({ id: docSnap.id, ...docSnap.data() });
    });
    cb(items);
  });
}

/** one-time fetch (optional) */
export async function fetchUserEvents(uid) {
  const colRef = eventsCollection(uid);
  const snap = await getDocs(colRef);
  const items = [];
  snap.forEach((docSnap) => {
    items.push({ id: docSnap.id, ...docSnap.data() });
  });
  return items;
}

/** add event for user */
export async function addUserEvent(uid, evt) {
  const colRef = eventsCollection(uid);

  // Preserve your current stored fields
  const payload = {
    title: evt?.title || 'ללא כותרת',
    date: evt?.date || '',
    time: evt?.time || '',
    done: !!evt?.done,
    removed: !!evt?.removed,
    createdAt: serverTimestamp(),
    completedAt: evt?.completedAt || null,
    removedAt: evt?.removedAt || null,
  };

  // ✅ Preserve description (your app uses `desc`, older schema used `description`)
  const desc =
    typeof evt?.desc === 'string'
      ? evt.desc
      : typeof evt?.description === 'string'
      ? evt.description
      : '';
  if (desc) payload.desc = desc;

  // ✅ Preserve category link (your create modal + addEvent() pass these)
  if (evt?.categoryId) payload.categoryId = String(evt.categoryId);
  if (evt?.categoryName) payload.categoryName = String(evt.categoryName);

  // Optional: if you later add extra safe primitives, you can pass them through here.

  const docRef = await addDoc(colRef, payload);
  return docRef.id;
}

/** update event */
export async function updateUserEvent(uid, id, data) {
  const ref = doc(db, 'users', uid, 'events', id);

  // Small safety: if someone updates `description`, mirror to `desc` to keep one “truth”
  const patch = { ...(data || {}) };
  if (
    typeof patch.description === 'string' &&
    typeof patch.desc !== 'string'
  ) {
    patch.desc = patch.description;
  }

  await updateDoc(ref, patch);
}

/** delete event permanently */
export async function deleteUserEvent(uid, id) {
  const ref = doc(db, 'users', uid, 'events', id);
  await deleteDoc(ref);
}
