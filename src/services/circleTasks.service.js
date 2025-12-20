// /src/services/circleTasks.service.js
// Circle Tasks service — subscriptions + mutations for mutual (circle) tasks.
//
// Contract (used by circle-day/week/month pages):
// - subscribeCircleTasksByDate(categoryId, dateKey, cb) -> returns unsubscribe()
// - subscribeCircleTasksByWeek(categoryId, startKey, endKey, cb) -> returns unsubscribe()
// - subscribeCircleTasksByMonth(categoryId, monthKey, cb) -> returns unsubscribe()
// - setCircleTaskCompleted(taskId, completed)
// - deleteCircleTask(taskId)
//
// Notes:
// - All write paths set updatedAt via serverTimestamp()
// - completedAt is set via serverTimestamp() when completing, and removed when un-completing.
// - Subscriptions return arrays with { id, ...data } and are stable to unsubscribe.

import { auth, db } from '../core/firebase.js';

import {
  collection,
  doc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  deleteField,
} from 'firebase/firestore';

const COL = 'circleTasks';

const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;

const normalizeDateKey = (dk) => String(dk || '').trim().slice(0, 10);
const normalizeMonthKey = (mk) => String(mk || '').trim().slice(0, 7);

const isValidDateKey = (dk) => /^\d{4}-\d{2}-\d{2}$/.test(normalizeDateKey(dk));
const isValidMonthKey = (mk) => /^\d{4}-\d{2}$/.test(normalizeMonthKey(mk));

const safeCb = (cb, items) => {
  try { cb(items); } catch (err) { console.warn('[circleTasks.service] cb crashed', err); }
};

const mapSnap = (snap) =>
  snap.docs.map((d) => ({
    id: d.id,
    ...d.data(),
  }));

function tasksCol() {
  return collection(db, COL);
}

/* -------------------- subscriptions -------------------- */

export function subscribeCircleTasksByDate(categoryId, dateKey, cb) {
  const cid = String(categoryId || '').trim();
  const dk = normalizeDateKey(dateKey);

  if (!cid || !isValidDateKey(dk) || typeof cb !== 'function') {
    safeCb(cb, []);
    return () => {};
  }

  // Query pattern must match indexes you’ll create in Firestore console.
  const q = query(
    tasksCol(),
    where('categoryId', '==', cid),
    where('dateKey', '==', dk),
    orderBy('time', 'asc'),
    orderBy('createdAt', 'asc')
  );

  const unsub = onSnapshot(
    q,
    (snap) => safeCb(cb, mapSnap(snap)),
    (err) => {
      console.warn('[circleTasks.service] subscribeCircleTasksByDate failed', err);
      safeCb(cb, []);
    }
  );

  return typeof unsub === 'function' ? unsub : () => {};
}

export function subscribeCircleTasksByWeek(categoryId, startKey, endKey, cb) {
  const cid = String(categoryId || '').trim();
  const a = normalizeDateKey(startKey);
  const b = normalizeDateKey(endKey);

  if (!cid || !isValidDateKey(a) || !isValidDateKey(b) || typeof cb !== 'function') {
    safeCb(cb, []);
    return () => {};
  }

  const q = query(
    tasksCol(),
    where('categoryId', '==', cid),
    where('dateKey', '>=', a),
    where('dateKey', '<=', b),
    orderBy('dateKey', 'asc'),
    orderBy('time', 'asc'),
    orderBy('createdAt', 'asc')
  );

  const unsub = onSnapshot(
    q,
    (snap) => safeCb(cb, mapSnap(snap)),
    (err) => {
      console.warn('[circleTasks.service] subscribeCircleTasksByWeek failed', err);
      safeCb(cb, []);
    }
  );

  return typeof unsub === 'function' ? unsub : () => {};
}

export function subscribeCircleTasksByMonth(categoryId, monthKey, cb) {
  const cid = String(categoryId || '').trim();
  const mk = normalizeMonthKey(monthKey);

  if (!cid || !isValidMonthKey(mk) || typeof cb !== 'function') {
    safeCb(cb, []);
    return () => {};
  }

  const q = query(
    tasksCol(),
    where('categoryId', '==', cid),
    where('monthKey', '==', mk),
    orderBy('dateKey', 'asc'),
    orderBy('time', 'asc'),
    orderBy('createdAt', 'asc')
  );

  const unsub = onSnapshot(
    q,
    (snap) => safeCb(cb, mapSnap(snap)),
    (err) => {
      console.warn('[circleTasks.service] subscribeCircleTasksByMonth failed', err);
      safeCb(cb, []);
    }
  );

  return typeof unsub === 'function' ? unsub : () => {};
}

/* -------------------- mutations -------------------- */

export async function setCircleTaskCompleted(taskId, completed) {
  const id = String(taskId || '').trim();
  if (!id) throw new Error('Missing taskId');

  const ref = doc(db, COL, id);
  const next = !!completed;

  const patch = {
    completed: next,
    updatedAt: serverTimestamp(),
  };

  if (next) patch.completedAt = serverTimestamp();
  else patch.completedAt = deleteField();

  await updateDoc(ref, patch);
}

export async function deleteCircleTask(taskId) {
  const id = String(taskId || '').trim();
  if (!id) throw new Error('Missing taskId');

  const ref = doc(db, COL, id);
  await deleteDoc(ref);
}

/* -------------------- optional helpers (safe to keep) -------------------- */
/**
 * Create a circle task (you may already have a create flow elsewhere; this is here for completeness).
 * Required fields:
 * - categoryId
 * - dateKey (YYYY-MM-DD)
 * Optional:
 * - time (HH:MM)
 * - title
 * - description
 * - allowMemberDelete (boolean)
 */
export async function createCircleTask({
  categoryId,
  dateKey,
  time = '',
  title = '',
  description = '',
  allowMemberDelete = false,
}) {
  const cid = String(categoryId || '').trim();
  const dk = normalizeDateKey(dateKey);

  if (!cid) throw new Error('Missing categoryId');
  if (!isValidDateKey(dk)) throw new Error('Invalid dateKey (YYYY-MM-DD required)');

  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');

  const mk = dk.slice(0, 7);

  const payload = {
    categoryId: cid,
    dateKey: dk,
    monthKey: mk,

    time: String(time || '').trim(),
    title: String(title || '').trim(),
    description: String(description || '').trim(),

    completed: false,
    allowMemberDelete: !!allowMemberDelete,

    ownerUid: uid,
    ownerName: (auth.currentUser?.displayName || 'משתמש').trim(),

    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  // Lightweight sanity: prevent blank garbage tasks.
  if (!isNonEmptyString(payload.title) && !isNonEmptyString(payload.description)) {
    payload.title = 'משימה';
  }

  const ref = await addDoc(tasksCol(), payload);
  return ref.id;
}

/**
 * Fetch a small recent set (debug/admin UIs).
 */
export function subscribeRecentCircleTasks(categoryId, cb, n = 20) {
  const cid = String(categoryId || '').trim();
  if (!cid || typeof cb !== 'function') {
    safeCb(cb, []);
    return () => {};
  }

  const q = query(
    tasksCol(),
    where('categoryId', '==', cid),
    orderBy('updatedAt', 'desc'),
    limit(Math.max(1, Math.min(100, Number(n) || 20)))
  );

  const unsub = onSnapshot(
    q,
    (snap) => safeCb(cb, mapSnap(snap)),
    (err) => {
      console.warn('[circleTasks.service] subscribeRecentCircleTasks failed', err);
      safeCb(cb, []);
    }
  );

  return typeof unsub === 'function' ? unsub : () => {};
}
