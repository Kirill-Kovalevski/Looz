// /src/services/categoryTasks.service.js
// Shared tasks for circles (categories)

import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';

import { db, auth } from '../core/firebase.js';

if (!db) {
  console.warn('[categoryTasks] Firestore db is not initialised');
}

const tasksCol = () => collection(db, 'categoryTasks');

function requireUser() {
  const u = auth.currentUser;
  if (!u || !u.uid) {
    const err = new Error('AUTH_REQUIRED');
    err.code = 'AUTH_REQUIRED';
    throw err;
  }
  return u;
}

// Listen to all tasks of a circle (ordered by createdAt)
export function subscribeCategoryTasks(categoryId, handler) {
  if (!db || !categoryId) {
    console.warn('[categoryTasks] subscribe called without db or categoryId');
    return () => {};
  }

  const q = query(
    tasksCol(),
    where('categoryId', '==', categoryId),
    orderBy('createdAt', 'asc')
  );

  return onSnapshot(
    q,
    (snap) => {
      const items = [];
      snap.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...docSnap.data() });
      });
      handler(items);
    },
    (err) => {
      console.warn('[categoryTasks] subscribe failed', err);
      handler([]);
    }
  );
}

// Create a new shared task in a circle
export async function addCategoryTask(categoryId, title) {
  if (!db) throw new Error('Firestore not initialised');
  const user = requireUser();
  const trimmed = String(title || '').trim();
  if (!categoryId || !trimmed) return null;

  const payload = {
    categoryId,
    title: trimmed,
    done: false,
    createdAt: serverTimestamp(),
    createdBy: user.uid,
    createdByName: user.displayName || user.email || '',
  };

  const ref = await addDoc(tasksCol(), payload);
  return { id: ref.id, ...payload };
}

// Toggle done / not done
export async function toggleCategoryTaskDone(taskId, done) {
  if (!db || !taskId) return;
  await updateDoc(doc(tasksCol(), taskId), {
    done: !!done,
    updatedAt: serverTimestamp(),
  });
}

// Delete task
export async function deleteCategoryTask(taskId) {
  if (!db || !taskId) return;
  await deleteDoc(doc(tasksCol(), taskId));
}
