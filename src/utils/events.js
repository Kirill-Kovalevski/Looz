// /src/utils/events.js
// One source of truth for Active events + two archives (Done/Removed).
// Views listen to EVENTS_CHANGED (and optional STATS_CHANGED) for re-rendering.

import { auth, authReady } from '../core/firebase.js';
import {
  subscribeUserEvents,
  addUserEvent,
  updateUserEvent,
  deleteUserEvent,
} from '../services/events.service.js';

export const STORE_ACTIVE = 'events';
export const STORE_DONE = 'events.done';
export const STORE_REMOVED = 'events.rem';
export const EVENTS_CHANGED = 'events-changed';
export const STATS_CHANGED = 'stats-changed';

// ---------- helpers ----------
const pad2 = (n) => String(n).padStart(2, '0');

export const keyOf = (d) => {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) {
    const t = new Date();
    return `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`;
  }
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
};

export const hhmm = (d) => {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return '00:00';
  return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
};

const readJSON = (k, def = []) => {
  try { return JSON.parse(localStorage.getItem(k) || JSON.stringify(def)); }
  catch { return def; }
};
const writeJSON = (k, v) => { localStorage.setItem(k, JSON.stringify(v)); };
const emit = (type) => document.dispatchEvent(new Event(type));

const makeId = () =>
  crypto?.randomUUID?.() ||
  `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

let _active = readJSON(STORE_ACTIVE);
let _done = readJSON(STORE_DONE);
let _removed = readJSON(STORE_REMOVED);
let _unsubscribe = null;

function persistAll() {
  writeJSON(STORE_ACTIVE, _active);
  writeJSON(STORE_DONE, _done);
  writeJSON(STORE_REMOVED, _removed);
}

function sorter(a, b) {
  return (`${a.date || ''} ${a.time || ''}`).localeCompare(`${b.date || ''} ${b.time || ''}`);
}

function applyRemoteEvents(items) {
  const nextActive = [];
  const nextDone = [];
  const nextRemoved = [];

  for (const raw of items || []) {
    const it = {
      ...raw,
      desc:
        typeof raw?.desc === 'string'
          ? raw.desc
          : typeof raw?.description === 'string'
          ? raw.description
          : '',
    };

    if (it.removed) nextRemoved.push(it);
    else if (it.done) nextDone.push(it);
    else nextActive.push(it);
  }

  nextActive.sort(sorter);
  nextDone.sort(sorter);
  nextRemoved.sort(sorter);

  _active = nextActive;
  _done = nextDone;
  _removed = nextRemoved;

  persistAll();
  emit(EVENTS_CHANGED);
  emit(STATS_CHANGED);
}

export async function resubscribeEventsForUid() {
  await authReady;
  const user = auth.currentUser;

  if (_unsubscribe) {
    _unsubscribe();
    _unsubscribe = null;
  }

  if (!user) {
    _active = readJSON(STORE_ACTIVE);
    _done = readJSON(STORE_DONE);
    _removed = readJSON(STORE_REMOVED);
    emit(EVENTS_CHANGED);
    return;
  }

  _unsubscribe = subscribeUserEvents(user.uid, (items) => {
    applyRemoteEvents(items);
  });
}

// kick once
(async () => { await resubscribeEventsForUid(); })();

/* ===========================================================
   PUBLIC API
   =========================================================== */

export function getAllEvents() {
  return _active.slice().sort(sorter);
}
export function getEventsByDate(dateKey) {
  return getAllEvents().filter((e) => e.date === dateKey);
}

export async function addEvent({
  id,
  date,
  time = '00:00',
  title = '',
  desc = '',
  done = false,
  categoryId = null,
  categoryName = '',
}) {
  await authReady;
  const user = auth.currentUser;

  const dk = typeof date === 'string' ? normalizeKey(date) : keyOf(date);

  const safeTitle = String(title ?? '');
  const safeDesc = String(desc ?? '');
  const safeCatId = categoryId ? String(categoryId) : null;
  const safeCatNm = categoryName ? String(categoryName) : '';

  const baseEvent = { id, date: dk, time, title: safeTitle, done };
  if (safeDesc) baseEvent.desc = safeDesc;
  if (safeCatId || safeCatNm) {
    baseEvent.categoryId = safeCatId;
    baseEvent.categoryName = safeCatNm;
  }

  if (user) {
    const newId = await addUserEvent(user.uid, baseEvent);
    return newId;
  }

  const list = readJSON(STORE_ACTIVE);
  const item = { id: id || makeId(), ...baseEvent };
  list.push(item);
  list.sort(sorter);
  writeJSON(STORE_ACTIVE, list);
  _active = list;
  emit(EVENTS_CHANGED);
  return item.id;
}

export async function updateEvent(id, patch) {
  await authReady;
  const user = auth.currentUser;

  if (user) {
    await updateUserEvent(user.uid, id, patch);
    return true;
  }

  const list = readJSON(STORE_ACTIVE);
  const ix = list.findIndex((e) => e.id === id);
  if (ix === -1) return false;
  list[ix] = { ...list[ix], ...patch };
  list.sort(sorter);
  writeJSON(STORE_ACTIVE, list);
  _active = list;
  emit(EVENTS_CHANGED);
  return true;
}

export async function toggleDone(id) {
  await authReady;
  const user = auth.currentUser;

  if (user) {
    const item = _active.find((e) => e.id === id);
    if (!item) return false;
    const next = !item.done;
    await updateUserEvent(user.uid, id, { done: next, completedAt: next ? Date.now() : null });
    return true;
  }

  const list = readJSON(STORE_ACTIVE);
  const ix = list.findIndex((e) => e.id === id);
  if (ix === -1) return false;
  list[ix].done = !list[ix].done;
  writeJSON(STORE_ACTIVE, list);
  _active = list;
  emit(EVENTS_CHANGED);
  return true;
}

export async function removeEvent(id) {
  await authReady;
  const user = auth.currentUser;

  if (user) {
    await updateUserEvent(user.uid, id, { removed: true, removedAt: Date.now() });
    return true;
  }

  const next = readJSON(STORE_ACTIVE).filter((e) => e.id !== id);
  writeJSON(STORE_ACTIVE, next);
  _active = next;
  emit(EVENTS_CHANGED);
  return true;
}

export const _getAllActive = () => _active.slice();
export const _getAllDone = () => _done.slice();
export const _getAllRemoved = () => _removed.slice();

export async function completeEvent(id) {
  await authReady;
  const user = auth.currentUser;

  if (user) {
    await updateUserEvent(user.uid, id, { done: true, completedAt: Date.now() });
    return true;
  }

  const list = readJSON(STORE_ACTIVE);
  const ix = list.findIndex((e) => e.id === id);
  if (ix === -1) return false;

  const [item] = list.splice(ix, 1);
  writeJSON(STORE_ACTIVE, list);

  const done = readJSON(STORE_DONE);
  done.push({ ...item, done: true, completedAt: new Date().toISOString() });
  done.sort(sorter);
  writeJSON(STORE_DONE, done);

  _active = list;
  _done = done;

  emit(EVENTS_CHANGED);
  emit(STATS_CHANGED);
  return true;
}

export async function trashEvent(id) {
  await authReady;
  const user = auth.currentUser;

  if (user) {
    await updateUserEvent(user.uid, id, { removed: true, removedAt: Date.now() });
    return true;
  }

  const list = readJSON(STORE_ACTIVE);
  const ix = list.findIndex((e) => e.id === id);
  if (ix === -1) return false;

  const [item] = list.splice(ix, 1);
  writeJSON(STORE_ACTIVE, list);

  const rem = readJSON(STORE_REMOVED);
  rem.push({ ...item, removed: true, removedAt: new Date().toISOString() });
  rem.sort(sorter);
  writeJSON(STORE_REMOVED, rem);

  _active = list;
  _removed = rem;

  emit(EVENTS_CHANGED);
  emit(STATS_CHANGED);
  return true;
}

export async function permaDelete(id, which /* 'done' | 'removed' */) {
  await authReady;
  const user = auth.currentUser;
  const K = which === 'done' ? STORE_DONE : STORE_REMOVED;

  if (user) {
    await deleteUserEvent(user.uid, id);
    return true;
  }

  const next = readJSON(K).filter((t) => String(t.id) !== String(id));
  writeJSON(K, next);

  if (which === 'done') _done = next;
  else _removed = next;

  emit(EVENTS_CHANGED);
  emit(STATS_CHANGED);
  return true;
}

export function queryArchive(which, { from, to } = {}) {
  const K = which === 'done' ? STORE_DONE : STORE_REMOVED;
  const list = readJSON(K);
  if (!from && !to) return list.slice();

  const fromT = from ? new Date(from + 'T00:00:00').getTime() : -Infinity;
  const toT = to ? new Date(to + 'T23:59:59').getTime() : Infinity;

  return list.filter((t) => {
    const ts = new Date(t.completedAt || t.removedAt || t.date).getTime();
    return ts >= fromT && ts <= toT;
  });
}

function normalizeKey(s) {
  const x = String(s || '').trim();
  return x.length > 10 ? x.slice(0, 10) : x;
}

export default {
  STORE_ACTIVE,
  STORE_DONE,
  STORE_REMOVED,
  EVENTS_CHANGED,
  STATS_CHANGED,
  keyOf,
  hhmm,
  getAllEvents,
  getEventsByDate,
  addEvent,
  updateEvent,
  toggleDone,
  removeEvent,
  _getAllActive,
  _getAllDone,
  _getAllRemoved,
  completeEvent,
  trashEvent,
  permaDelete,
  queryArchive,
  resubscribeEventsForUid,
};
