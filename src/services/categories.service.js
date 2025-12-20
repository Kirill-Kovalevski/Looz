// /src/services/categories.service.js
// Firestore logic for categories + memberships + tags + user search + circle chat.
//
// Canonical schema:
// - categories.ownerUid (legacy: ownerId)
// - userCategories.userId (legacy: uid)
// - membership doc id: `${categoryId}_${userId}` (legacy: `${userId}_${categoryId}`)

import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  startAt,
  endAt,
  serverTimestamp,
  increment,
  writeBatch,
  runTransaction,
  documentId,
} from 'firebase/firestore';

import { auth, db } from '../core/firebase.js';

if (!db) console.warn('[categories.service] Firestore db is not initialised');

/* ─────────────────────────────────────────────
   Collections
───────────────────────────────────────────── */
const catsCol = () => collection(db, 'categories');
const userCatsCol = () => collection(db, 'userCategories');
const tagsCol = () => collection(db, 'categoryTags');
const usersCol = () => collection(db, 'users');
const catMessagesCol = (categoryId) => collection(db, 'categories', categoryId, 'messages');

/* ─────────────────────────────────────────────
   Utilities
───────────────────────────────────────────── */
const nowTs = () => serverTimestamp();

function requireDb() {
  if (!db) throw new Error('[categories.service] Firestore db is not initialised');
}
function requireUser() {
  const u = auth?.currentUser;
  if (!u) throw new Error('Not signed in');
  return u;
}
function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

/**
 * Robust key normalization for uniqueness + search.
 */
export function normalizeKey(input) {
  const s = String(input ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0590-\u05FF]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return s.slice(0, 64);
}

/**
 * Avoid storing/displaying leading "מעגל ..." duplication.
 */
export function stripCirclePrefix(name) {
  const s = String(name ?? '').trim();
  if (!s) return '';
  return s.replace(/^מעגל[\s:—-]+/u, '').trim();
}

function membershipDocId(categoryId, userId) {
  return `${categoryId}_${userId}`;
}
function legacyMembershipDocId(userId, categoryId) {
  return `${userId}_${categoryId}`;
}

function myDisplayName(u) {
  const dn = String(u?.displayName || '').trim();
  if (dn) return dn;
  const em = String(u?.email || '').trim();
  if (em) return em.split('@')[0] || em;
  return 'משתמש';
}

function normalizeCategoryRow(id, data) {
  const d = data || {};
  const name = stripCirclePrefix(d.name || d.categoryName || d.title || '');
  const isPublic = typeof d.isPublic === 'boolean' ? d.isPublic : !!d.isPublic;
  const isPrivate = !isPublic;

  return {
    id,
    ...d,

    // Canonicalized fields expected by UI
    name,
    nameKey: d.nameKey || d.categoryNameKey || normalizeKey(name),
    nameLower: d.nameLower || (name || '').toLowerCase(),

    ownerUid: d.ownerUid || d.ownerId || d.ownerUID || null,
    ownerId: d.ownerId || d.ownerUid || null,
    ownerName: d.ownerName || d.hostName || d.creatorName || '',

    isPublic,
    isPrivate,

    deletedAt: d.deletedAt ?? null,
  };
}

/**
 * onSnapshot wrapper with optional AbortSignal binding.
 */
function onSnap(refOrQuery, next, error, signal) {
  const unsub = onSnapshot(refOrQuery, next, error);
  if (signal) {
    if (signal.aborted) {
      try { unsub(); } catch {}
      return () => {};
    }
    const onAbort = () => {
      try { unsub(); } catch {}
    };
    signal.addEventListener('abort', onAbort, { once: true });
  }
  return unsub;
}

/* ─────────────────────────────────────────────
   Core: Category CRUD (canonical)
───────────────────────────────────────────── */

async function bumpTagCountsBatch(batch, oldTagKeys = [], newTagKeys = []) {
  // Best-effort only. If you don't use categoryTags collection, no harm.
  const oldSet = new Set((oldTagKeys || []).filter(Boolean));
  const newSet = new Set((newTagKeys || []).filter(Boolean));

  for (const t of oldSet) {
    if (newSet.has(t)) continue;
    const ref = doc(tagsCol(), t);
    batch.set(ref, { key: t, count: increment(-1), updatedAt: nowTs() }, { merge: true });
  }

  for (const t of newSet) {
    if (oldSet.has(t)) continue;
    const ref = doc(tagsCol(), t);
    batch.set(ref, { key: t, count: increment(1), updatedAt: nowTs() }, { merge: true });
  }
}

export async function createCategory({
  name,
  description = '',
  isPublic = true,
  city = '',
  tags = [],
  membersPrivate = false,
  maxMembers = null,
} = {}) {
  requireDb();
  const u = requireUser();

  const cleanName = stripCirclePrefix(name);
  if (!isNonEmptyString(cleanName)) throw new Error('NAME_REQUIRED');

  const nameKey = normalizeKey(cleanName);
  if (!nameKey) throw new Error('NAME_REQUIRED');

  const cleanCity = String(city ?? '').trim();
  if (!isNonEmptyString(cleanCity)) throw new Error('CITY_REQUIRED');

  const desc = String(description ?? '').trim();

  // Public circles must have description (matches your UI policy).
  if (isPublic && !desc) throw new Error('DESC_REQUIRED_PUBLIC');

  let mm = null;
  if (maxMembers !== null && maxMembers !== undefined && String(maxMembers).trim() !== '') {
    mm = Number(maxMembers);
    if (!Number.isFinite(mm) || mm < 2 || Math.floor(mm) !== mm) throw new Error('INVALID_MAX');
  }

  const cleanTags = Array.isArray(tags) ? tags.filter(isNonEmptyString).map((t) => t.trim()) : [];
  const tagKeys = cleanTags.map(normalizeKey).filter(Boolean).slice(0, 12);

  // Uniqueness guard per owner (rules should enforce too).
  const dupQ = query(
    catsCol(),
    where('ownerUid', '==', u.uid),
    where('nameKey', '==', nameKey),
    where('deletedAt', '==', null),
    limit(1)
  );
  const dupSnap = await getDocs(dupQ);
  if (!dupSnap.empty) throw new Error('DUPLICATE_NAME');

  const ownerName = myDisplayName(u);

  const categoryDoc = {
    name: cleanName,
    nameKey,
    nameLower: cleanName.toLowerCase(),

    description: desc,
    city: cleanCity,
    isPublic: !!isPublic,
    membersPrivate: !!membersPrivate,

    tags: cleanTags.slice(0, 12),
    tagKeys,

    maxMembers: mm,
    membersCount: 1,

    ownerUid: u.uid, // canonical
    ownerId: u.uid,  // legacy compat
    ownerName,       // UI convenience (no extra read)

    createdAt: nowTs(),
    updatedAt: nowTs(),

    deletedAt: null,
    deletedBy: null,
  };

  const categoryRef = await addDoc(catsCol(), categoryDoc);

  // Create canonical membership doc for owner
  const memRef = doc(userCatsCol(), membershipDocId(categoryRef.id, u.uid));
  await setDoc(memRef, {
    categoryId: categoryRef.id,

    userId: u.uid, // canonical
    uid: u.uid,    // legacy

    role: 'owner',
    joinedAt: nowTs(),
    updatedAt: nowTs(),
    leftAt: null,

    displayName: ownerName,

    // denormalized basics for UI speed:
    categoryName: cleanName,
    categoryNameKey: nameKey,
    categoryNameLower: cleanName.toLowerCase(),
    isPublic: !!isPublic,
    membersPrivate: !!membersPrivate,
    city: cleanCity,
    maxMembers: mm,

    ownerName,
    ownerUid: u.uid,
    ownerId: u.uid,
  });

  // Best-effort tag count update
  try {
    const b = writeBatch(db);
    await bumpTagCountsBatch(b, [], tagKeys);
    await b.commit();
  } catch (e) {
    console.warn('[categories.service] tag count bump failed (non-fatal)', e);
  }

  return normalizeCategoryRow(categoryRef.id, categoryDoc);
}

export async function createOrGetCategory(arg1, arg2 = {}) {
  requireDb();
  const u = requireUser();

  const opts = (typeof arg1 === 'string') ? { ...(arg2 || {}), name: arg1 } : (arg1 || {});
  const cleanName = stripCirclePrefix(opts.name);
  if (!isNonEmptyString(cleanName)) throw new Error('NAME_REQUIRED');

  const nameKey = normalizeKey(cleanName);
  if (!nameKey) throw new Error('NAME_REQUIRED');

  // Try existing by ownerUid + nameKey (not deleted)
  const qy = query(
    catsCol(),
    where('ownerUid', '==', u.uid),
    where('nameKey', '==', nameKey),
    where('deletedAt', '==', null),
    limit(1)
  );
  const snap = await getDocs(qy);
  if (!snap.empty) {
    const d = snap.docs[0];
    return { category: normalizeCategoryRow(d.id, d.data()), created: false };
  }

  const isPrivate = !!opts.isPrivate;
  const isPublic = !isPrivate;

  const category = await createCategory({
    name: cleanName,
    city: opts.city,
    description: opts.description || '',
    isPublic,
    membersPrivate: !!opts.membersPrivate,
    maxMembers: opts.maxMembers ?? null,
    tags: Array.isArray(opts.tags) ? opts.tags : [],
  });

  return { category, created: true };
}

export async function updateCategory(categoryId, patch = {}) {
  requireDb();
  const u = requireUser();

  if (!isNonEmptyString(categoryId)) throw new Error('categoryId required');

  const ref = doc(db, 'categories', categoryId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Category not found');

  const data = snap.data();
  const ownerUid = data?.ownerUid || data?.ownerId;
  if (ownerUid !== u.uid) throw new Error('Forbidden');

  const next = { updatedAt: nowTs() };
  const oldTagKeys = Array.isArray(data?.tagKeys) ? data.tagKeys : [];

  if (Object.prototype.hasOwnProperty.call(patch, 'name')) {
    const cleanName = stripCirclePrefix(patch.name);
    if (!isNonEmptyString(cleanName)) throw new Error('NAME_REQUIRED');
    next.name = cleanName;
    next.nameKey = normalizeKey(cleanName);
    next.nameLower = cleanName.toLowerCase();
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'description')) next.description = String(patch.description ?? '').trim();
  if (Object.prototype.hasOwnProperty.call(patch, 'city')) next.city = String(patch.city ?? '').trim();
  if (Object.prototype.hasOwnProperty.call(patch, 'isPublic')) next.isPublic = !!patch.isPublic;
  if (Object.prototype.hasOwnProperty.call(patch, 'membersPrivate')) next.membersPrivate = !!patch.membersPrivate;

  if (Object.prototype.hasOwnProperty.call(patch, 'maxMembers')) {
    let mm = null;
    if (patch.maxMembers !== null && patch.maxMembers !== undefined && String(patch.maxMembers).trim() !== '') {
      mm = Number(patch.maxMembers);
      if (!Number.isFinite(mm) || mm < 2 || Math.floor(mm) !== mm) throw new Error('INVALID_MAX');
    }
    next.maxMembers = mm;
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'tags')) {
    const cleanTags = Array.isArray(patch.tags) ? patch.tags.filter(isNonEmptyString).map((t) => t.trim()) : [];
    next.tags = cleanTags.slice(0, 12);
    next.tagKeys = next.tags.map(normalizeKey).filter(Boolean).slice(0, 12);
  }

  // Policy: public must have description
  if (Object.prototype.hasOwnProperty.call(next, 'isPublic')) {
    const isPub = next.isPublic;
    const desc = Object.prototype.hasOwnProperty.call(next, 'description')
      ? next.description
      : String(data?.description ?? '').trim();
    if (isPub && !desc) throw new Error('DESC_REQUIRED_PUBLIC');
  }

  const b = writeBatch(db);
  b.update(ref, next);

  // Best-effort tag deltas
  try {
    const newTagKeys = Object.prototype.hasOwnProperty.call(next, 'tagKeys') ? (next.tagKeys || []) : oldTagKeys;
    await bumpTagCountsBatch(b, oldTagKeys, newTagKeys);
  } catch (e) {
    console.warn('[categories.service] tag delta bump failed (non-fatal)', e);
  }

  await b.commit();
  return true;
}

export async function softDeleteCategory(categoryId) {
  requireDb();
  const u = requireUser();
  if (!isNonEmptyString(categoryId)) throw new Error('categoryId required');

  const ref = doc(db, 'categories', categoryId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Category not found');

  const data = snap.data();
  const ownerUid = data?.ownerUid || data?.ownerId;
  if (ownerUid !== u.uid) throw new Error('Forbidden');

  await updateDoc(ref, { deletedAt: nowTs(), deletedBy: u.uid, updatedAt: nowTs() });
  return true;
}

// Legacy name expected by /src/pages/categories.js
export async function deleteOwnedCategory(categoryId) {
  return softDeleteCategory(categoryId);
}

/* ─────────────────────────────────────────────
   Reads
───────────────────────────────────────────── */

export async function getCategoryById(categoryId) {
  requireDb();
  if (!isNonEmptyString(categoryId)) return null;
  const ref = doc(db, 'categories', categoryId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return normalizeCategoryRow(snap.id, snap.data());
}

async function fetchCategoriesByIds(ids) {
  requireDb();
  const unique = Array.from(new Set((ids || []).filter(Boolean)));
  if (!unique.length) return new Map();

  const out = new Map();

  // Firestore "in" supports up to 10.
  for (let i = 0; i < unique.length; i += 10) {
    const chunk = unique.slice(i, i + 10);
    const qy = query(catsCol(), where(documentId(), 'in', chunk));
    const snap = await getDocs(qy);
    snap.forEach((d) => out.set(d.id, normalizeCategoryRow(d.id, d.data())));
  }
  return out;
}

/* ─────────────────────────────────────────────
   Memberships (transaction-safe, legacy-aware)
───────────────────────────────────────────── */

export async function joinCategory(categoryId) {
  requireDb();
  const u = requireUser();
  if (!isNonEmptyString(categoryId)) throw new Error('categoryId required');

  const catRef = doc(db, 'categories', categoryId);
  const canonRef = doc(userCatsCol(), membershipDocId(categoryId, u.uid));
  const legacyRef = doc(userCatsCol(), legacyMembershipDocId(u.uid, categoryId));

  await runTransaction(db, async (tx) => {
    const catSnap = await tx.get(catRef);
    if (!catSnap.exists()) throw new Error('Category not found');

    const cat = catSnap.data();
    if (cat?.deletedAt) throw new Error('Category deleted');

    const max = cat?.maxMembers ?? null;
    const count = Number(cat?.membersCount ?? 0);
    if (max && Number(max) > 0 && count >= Number(max)) throw new Error('FULL');

    const canonSnap = await tx.get(canonRef);
    if (canonSnap.exists()) {
      tx.update(canonRef, { updatedAt: nowTs(), leftAt: null });
      return;
    }

    // Migrate legacy id if exists (no count bump)
    const legacySnap = await tx.get(legacyRef);
    if (legacySnap.exists()) {
      const legacy = legacySnap.data() || {};
      tx.set(
        canonRef,
        {
          ...legacy,
          categoryId,
          userId: u.uid,
          uid: u.uid,
          leftAt: null,
          updatedAt: nowTs(),
        },
        { merge: true }
      );
      tx.delete(legacyRef);
      return;
    }

    tx.set(canonRef, {
      categoryId,
      userId: u.uid,
      uid: u.uid,
      role: 'member',
      joinedAt: nowTs(),
      updatedAt: nowTs(),
      leftAt: null,

      displayName: myDisplayName(u),

      categoryName: String(cat?.name ?? ''),
      categoryNameKey: String(cat?.nameKey ?? ''),
      categoryNameLower: String(cat?.nameLower ?? String(cat?.name ?? '').toLowerCase()),
      isPublic: !!cat?.isPublic,
      membersPrivate: !!cat?.membersPrivate,
      city: String(cat?.city ?? ''),
      maxMembers: cat?.maxMembers ?? null,

      ownerUid: cat?.ownerUid || cat?.ownerId || null,
      ownerId: cat?.ownerId || cat?.ownerUid || null,
      ownerName: String(cat?.ownerName || ''),
    });

    tx.update(catRef, { membersCount: increment(1), updatedAt: nowTs() });
  });

  return true;
}

export async function leaveCategory(categoryId) {
  requireDb();
  const u = requireUser();
  if (!isNonEmptyString(categoryId)) throw new Error('categoryId required');

  const catRef = doc(db, 'categories', categoryId);
  const canonRef = doc(userCatsCol(), membershipDocId(categoryId, u.uid));
  const legacyRef = doc(userCatsCol(), legacyMembershipDocId(u.uid, categoryId));

  await runTransaction(db, async (tx) => {
    const catSnap = await tx.get(catRef);
    if (!catSnap.exists()) throw new Error('Category not found');

    const cat = catSnap.data();
    const ownerUid = cat?.ownerUid || cat?.ownerId;
    if (ownerUid === u.uid) throw new Error('OWNER_CANNOT_LEAVE');

    const canonSnap = await tx.get(canonRef);
    const legacySnap = await tx.get(legacyRef);

    if (canonSnap.exists()) tx.delete(canonRef);
    if (legacySnap.exists()) tx.delete(legacyRef);

    if (!canonSnap.exists() && !legacySnap.exists()) return;

    const current = Number(cat?.membersCount ?? 0);
    tx.update(catRef, { membersCount: Math.max(0, current - 1), updatedAt: nowTs() });
  });

  return true;
}

/* ─────────────────────────────────────────────
   Members list (privacy-aware)
───────────────────────────────────────────── */

export async function getCategoryMembers(categoryId, { max = 500 } = {}) {
  requireDb();
  const u = requireUser();
  if (!isNonEmptyString(categoryId)) throw new Error('categoryId required');

  const cat = await getCategoryById(categoryId);
  if (!cat) return [];

  const ownerUid = cat.ownerUid || cat.ownerId;
  const viewerIsOwner = !!ownerUid && ownerUid === u.uid;

  // If members are private and viewer isn't owner, do not reveal.
  if (cat.membersPrivate && !viewerIsOwner) return [];

  // Prefer categoryId field (most docs have it)
  const qy = query(
    userCatsCol(),
    where('categoryId', '==', categoryId),
    limit(Math.min(Math.max(1, max), 1000))
  );

  const snap = await getDocs(qy);

  const rows = snap.docs.map((d) => {
    const m = d.data() || {};
    const uid = m.userId || m.uid || null;
    const nm = m.displayName || m.memberName || m.name || '';
    return {
      id: d.id,
      uid,
      userId: uid,
      displayName: String(nm || '').trim(),
      role: m.role || 'member',
      joinedAt: m.joinedAt || null,
    };
  });

  // Stable-ish order: owner first then alpha
  rows.sort((a, b) => {
    const ao = a.role === 'owner' ? 0 : 1;
    const bo = b.role === 'owner' ? 0 : 1;
    if (ao !== bo) return ao - bo;
    return String(a.displayName || '').localeCompare(String(b.displayName || ''));
  });

  return rows;
}

/* ─────────────────────────────────────────────
   Legacy-compat exports required by create.js
   - createUserCategory
   - searchCategories
   - subscribeCategories
───────────────────────────────────────────── */

export async function createUserCategory({
  name,
  city,
  description,
  maxMembers,
  isPrivate,
  membersPrivate,
  tags = [],
} = {}) {
  const isPublic = !isPrivate;

  const category = await createCategory({
    name,
    city,
    description,
    maxMembers,
    isPublic,
    membersPrivate: !!membersPrivate,
    tags,
  });

  return { category };
}

/**
 * Index-light search:
 * - "#tag" uses array-contains on tagKeys (then filters public/deleted client-side)
 * - Name prefix uses nameKey orderBy + startAt/endAt WITHOUT extra where filters,
 *   then filters public/deleted client-side.
 */
export async function searchCategories(rawQuery, max = 20) {
  requireDb();
  const q = String(rawQuery ?? '').trim();
  if (!q) return [];

  const cap = Math.min(Math.max(1, Number(max) || 20), 50);

  // Tag search: "#something"
  const m = q.match(/#([^\s#]+)/);
  if (m && m[1]) {
    const tagKey = normalizeKey(m[1]);
    if (!tagKey) return [];

    const qy = query(
      catsCol(),
      where('tagKeys', 'array-contains', tagKey),
      limit(cap)
    );

    const snap = await getDocs(qy);
    return snap.docs
      .map((d) => normalizeCategoryRow(d.id, d.data()))
      .filter((c) => c.isPublic === true && !c.deletedAt);
  }

  // Name prefix search on nameKey only (no composite index requirements)
  const p = normalizeKey(q);
  if (!p) return [];

  const qy = query(
    catsCol(),
    orderBy('nameKey'),
    startAt(p),
    endAt(p + '\uf8ff'),
    limit(cap)
  );

  const snap = await getDocs(qy);
  return snap.docs
    .map((d) => normalizeCategoryRow(d.id, d.data()))
    .filter((c) => c.isPublic === true && !c.deletedAt);
}

/**
 * subscribeCategories((cats)=>{...})
 *
 * Must show "old circles" even if userCategories docs are legacy:
 * - doc id: `${uid}_${categoryId}`
 * - field: uid (not userId)
 *
 * IMPORTANT: no orderBy() here to avoid composite index requirements.
 */
export function subscribeCategories(onData, onError, { signal, max = 500 } = {}) {
  requireDb();
  const u = requireUser();
  if (typeof onData !== 'function') throw new Error('onData callback required');

  let alive = true;
  let enrichSeq = 0;

  const merged = new Map(); // categoryId -> row

  const emit = () => {
    const arr = Array.from(merged.values())
      .filter((x) => x && x.id)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    onData(arr);
  };

  const upsertMembershipDocs = (docs) => {
    for (const d of docs) {
      const data = d.data() || {};
      const rawCategoryId = String(data.categoryId || '').trim();

      // Legacy docs might not have categoryId; parse from doc id.
      let cid = rawCategoryId;
      if (!cid) {
        const id = String(d.id || '');
        const legacyPrefix = `${u.uid}_`;
        const canonSuffix = `_${u.uid}`;
        if (id.startsWith(legacyPrefix)) cid = id.slice(legacyPrefix.length);
        else if (id.endsWith(canonSuffix)) cid = id.slice(0, -canonSuffix.length);
      }
      if (!cid) continue;

      const row = merged.get(cid) || { id: cid };

      // Membership/denorm fields
      const denName =
        data.categoryName ||
        data.categoryTitle ||
        data.name ||
        data.title ||
        '';

      row.id = cid;
      row.name = stripCirclePrefix(String(denName || row.name || '').trim()) || row.name || '';
      row.nameLower = (row.name || '').toLowerCase();
      row.nameKey = data.categoryNameKey || data.nameKey || normalizeKey(row.name);

      row.city = data.city || row.city || '';
      row.isPublic = typeof data.isPublic === 'boolean' ? data.isPublic : row.isPublic;
      row.isPrivate = typeof row.isPublic === 'boolean' ? !row.isPublic : row.isPrivate;
      row.membersPrivate =
        typeof data.membersPrivate === 'boolean' ? data.membersPrivate : row.membersPrivate;
      row.maxMembers =
        data.maxMembers !== undefined ? data.maxMembers : row.maxMembers;

      row.role = data.role || row.role || 'member';
      row.joinedAt = data.joinedAt || row.joinedAt || null;
      row.updatedAt = data.updatedAt || row.updatedAt || null;

      // carry owner hints if present
      row.ownerUid = data.ownerUid || data.ownerId || row.ownerUid || null;
      row.ownerId = data.ownerId || data.ownerUid || row.ownerId || null;
      row.ownerName = data.ownerName || row.ownerName || '';

      merged.set(cid, row);
    }
  };

  const scheduleEnrich = async () => {
    const mySeq = ++enrichSeq;
    const ids = Array.from(merged.keys());
    if (!ids.length) return;

    try {
      const map = await fetchCategoriesByIds(ids);
      if (!alive || mySeq !== enrichSeq) return;

      map.forEach((cat, id) => {
        const row = merged.get(id) || { id };

        row.name = stripCirclePrefix(String(cat.name || row.name || '').trim());
        row.nameKey = cat.nameKey || row.nameKey || normalizeKey(row.name);
        row.nameLower = cat.nameLower || row.nameLower || (row.name || '').toLowerCase();

        row.city = cat.city ?? row.city ?? '';
        row.membersCount = cat.membersCount ?? row.membersCount ?? 0;
        row.maxMembers = cat.maxMembers ?? row.maxMembers ?? null;

        row.ownerUid = cat.ownerUid || cat.ownerId || row.ownerUid || null;
        row.ownerId = cat.ownerId || cat.ownerUid || row.ownerId || null;
        row.ownerName = cat.ownerName || row.ownerName || '';

        row.isPublic = typeof cat.isPublic === 'boolean' ? cat.isPublic : row.isPublic;
        row.isPrivate = typeof row.isPublic === 'boolean' ? !row.isPublic : row.isPrivate;
        row.membersPrivate =
          typeof cat.membersPrivate === 'boolean' ? cat.membersPrivate : row.membersPrivate;

        row.tags = Array.isArray(cat.tags) ? cat.tags : (row.tags || []);
        row.tagKeys = Array.isArray(cat.tagKeys) ? cat.tagKeys : (row.tagKeys || []);

        row.deletedAt = cat.deletedAt ?? row.deletedAt ?? null;

        merged.set(id, row);
      });

      // Filter out deleted categories from "my circles"
      for (const [id, row] of merged.entries()) {
        if (row?.deletedAt) merged.delete(id);
      }

      emit();
    } catch (e) {
      if (typeof onError === 'function') onError(e);
    }
  };

  // Query 1 (canonical): userId == uid
  const qCanon = query(
    userCatsCol(),
    where('userId', '==', u.uid),
    limit(Math.min(Math.max(1, max), 1000))
  );

  // Query 2 (legacy): uid == uid
  const qLegacy = query(
    userCatsCol(),
    where('uid', '==', u.uid),
    limit(Math.min(Math.max(1, max), 1000))
  );

  const unsub1 = onSnap(
    qCanon,
    (qs) => {
      if (!alive) return;
      upsertMembershipDocs(qs.docs);
      emit();
      scheduleEnrich();
    },
    onError,
    signal
  );

  const unsub2 = onSnap(
    qLegacy,
    (qs) => {
      if (!alive) return;
      upsertMembershipDocs(qs.docs);
      emit();
      scheduleEnrich();
    },
    onError,
    signal
  );

  return () => {
    alive = false;
    try { unsub1 && unsub1(); } catch {}
    try { unsub2 && unsub2(); } catch {}
  };
}

/* ─────────────────────────────────────────────
   Legacy-compat: addUsersToPrivateCategory
   (required by /src/pages/categories.js)
───────────────────────────────────────────── */

export async function addUsersToPrivateCategory(arg1, arg2) {
  requireDb();
  const me = requireUser();

  const categoryId =
    (typeof arg1 === 'string' ? arg1 : null) ||
    (arg1 && typeof arg1 === 'object' ? String(arg1.categoryId || '') : '');

  const usersInput =
    (Array.isArray(arg2) ? arg2 : null) ||
    (arg1 && typeof arg1 === 'object'
      ? (Array.isArray(arg1.users) ? arg1.users : Array.isArray(arg1.userIds) ? arg1.userIds : [])
      : []);

  if (!categoryId || !String(categoryId).trim()) throw new Error('categoryId required');

  const norm = [];
  for (const item of usersInput || []) {
    if (!item) continue;

    if (typeof item === 'string') {
      const uid = item.trim();
      if (uid) norm.push({ uid, name: '' });
      continue;
    }

    if (typeof item === 'object') {
      const uid = String(item.userId || item.uid || item.id || '').trim();
      if (!uid) continue;
      const name = String(item.name || item.displayName || '').trim();
      norm.push({ uid, name });
    }
  }

  const seen = new Set();
  const targets = [];
  for (const r of norm) {
    if (!r.uid) continue;
    if (r.uid === me.uid) continue;
    if (seen.has(r.uid)) continue;
    seen.add(r.uid);
    targets.push(r);
  }

  if (!targets.length) return { added: 0, skipped: 0 };

  const catRef = doc(db, 'categories', categoryId);

  const result = await runTransaction(db, async (tx) => {
    const catSnap = await tx.get(catRef);
    if (!catSnap.exists()) throw new Error('Category not found');

    const cat = catSnap.data() || {};
    if (cat.deletedAt) throw new Error('Category deleted');

    const ownerUid = cat.ownerUid || cat.ownerId;
    if (ownerUid !== me.uid) throw new Error('Forbidden');

    const max = cat.maxMembers ?? null;
    const currentCount = Number(cat.membersCount ?? 0);

    let added = 0;
    let skipped = 0;

    for (const t of targets) {
      const uid = t.uid;

      const canonRef = doc(db, 'userCategories', `${categoryId}_${uid}`);
      const legacyRef = doc(db, 'userCategories', `${uid}_${categoryId}`);

      const canonSnap = await tx.get(canonRef);
      if (canonSnap.exists()) {
        skipped += 1;
        continue;
      }

      const legacySnap = await tx.get(legacyRef);
      if (legacySnap.exists()) {
        const legacy = legacySnap.data() || {};
        tx.set(
          canonRef,
          {
            ...legacy,
            categoryId,
            userId: uid,
            uid,
            updatedAt: nowTs(),
            leftAt: null,
          },
          { merge: true }
        );
        tx.delete(legacyRef);
        skipped += 1;
        continue;
      }

      tx.set(canonRef, {
        categoryId,
        userId: uid,
        uid, // legacy
        role: 'member',
        joinedAt: nowTs(),
        updatedAt: nowTs(),
        leftAt: null,

        displayName: t.name || '',
        memberName: t.name || '',

        // denormalized for UI
        categoryName: String(cat.name || ''),
        categoryNameKey: String(cat.nameKey || ''),
        categoryNameLower: String(cat.nameLower || String(cat.name || '').toLowerCase()),
        isPublic: !!cat.isPublic,
        membersPrivate: !!cat.membersPrivate,
        city: String(cat.city || ''),
        maxMembers: cat.maxMembers ?? null,

        ownerUid: cat.ownerUid || cat.ownerId || null,
        ownerId: cat.ownerId || cat.ownerUid || null,
        ownerName: String(cat.ownerName || ''),

        // audit
        addedBy: me.uid,
        addedAt: nowTs(),
      });

      added += 1;
    }

    if (max && Number(max) > 0) {
      if (currentCount + added > Number(max)) throw new Error('FULL');
    }

    if (added > 0) {
      tx.update(catRef, {
        membersCount: increment(added),
        updatedAt: nowTs(),
      });
    }

    return { added, skipped };
  });

  return result;
}

/* ─────────────────────────────────────────────
   Tags
───────────────────────────────────────────── */

export async function getPopularTags(max = 24) {
  requireDb();
  const cap = Math.min(Math.max(1, Number(max) || 24), 50);

  // Prefer categoryTags collection if present
  try {
    const qy = query(tagsCol(), orderBy('count', 'desc'), limit(cap));
    const snap = await getDocs(qy);
    const out = [];
    snap.forEach((d) => {
      const data = d.data() || {};
      const key = String(data.key || d.id || '').trim();
      if (key) out.push(key);
    });
    if (out.length) return out.slice(0, cap);
  } catch (e) {
    // non-fatal fallback
  }

  // Fallback: derive from latest public categories (cheap-ish)
  try {
    const qy = query(catsCol(), where('isPublic', '==', true), where('deletedAt', '==', null), limit(200));
    const snap = await getDocs(qy);
    const counts = new Map();
    snap.forEach((d) => {
      const c = d.data() || {};
      const keys = Array.isArray(c.tagKeys) ? c.tagKeys : [];
      keys.forEach((k) => {
        const kk = String(k || '').trim();
        if (!kk) return;
        counts.set(kk, (counts.get(kk) || 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, cap)
      .map(([k]) => k);
  } catch {
    return [];
  }
}

/* ─────────────────────────────────────────────
   Users
───────────────────────────────────────────── */

export async function searchUsersByNamePrefix(prefix, max = 20) {
  requireDb();
  const p = String(prefix ?? '').trim().toLowerCase();
  if (!p) return [];

  // Kept as you had: relies on nameLower being present
  const qy = query(
    usersCol(),
    orderBy('nameLower'),
    startAt(p),
    endAt(p + '\uf8ff'),
    limit(Math.min(Math.max(1, Number(max) || 20), 50))
  );

  const snap = await getDocs(qy);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/* ─────────────────────────────────────────────
   Circle Chat (messages)
───────────────────────────────────────────── */

export async function sendCircleMessage(categoryId, text) {
  requireDb();
  const u = requireUser();

  if (!isNonEmptyString(categoryId)) throw new Error('categoryId required');
  const clean = String(text ?? '').trim();
  if (!clean) throw new Error('Message text required');

  const payload = {
    categoryId,
    senderUid: u.uid,
    senderName: myDisplayName(u),
    text: clean,
    createdAt: nowTs(),
  };

  const ref = await addDoc(catMessagesCol(categoryId), payload);
  return { id: ref.id, ...payload };
}

export function subscribeCircleMessages(categoryId, onData, onError, { signal, max = 60 } = {}) {
  requireDb();
  if (!isNonEmptyString(categoryId)) throw new Error('categoryId required');
  if (typeof onData !== 'function') throw new Error('onData callback required');

  const qy = query(
    catMessagesCol(categoryId),
    orderBy('createdAt', 'desc'),
    limit(Math.min(Math.max(1, max), 200))
  );

  return onSnap(
    qy,
    (qs) => {
      const items = [];
      qs.forEach((d) => items.push({ id: d.id, ...d.data() }));
      onData(items);
    },
    onError,
    signal
  );
}

/* ─────────────────────────────────────────────
   Migration helper (optional)
───────────────────────────────────────────── */

export async function migrateMyLegacyMembershipDocIds() {
  requireDb();
  const u = requireUser();

  const qy = query(userCatsCol(), where('uid', '==', u.uid), limit(1000));
  const snap = await getDocs(qy);

  const batch = writeBatch(db);
  let touched = 0;

  snap.forEach((d) => {
    const data = d.data() || {};
    const categoryId = data?.categoryId;
    if (!categoryId) return;

    const legacyId = legacyMembershipDocId(u.uid, categoryId);
    if (d.id !== legacyId) return;

    const canonicalId = membershipDocId(categoryId, u.uid);
    batch.set(
      doc(userCatsCol(), canonicalId),
      { ...data, userId: u.uid, uid: u.uid, updatedAt: nowTs() },
      { merge: true }
    );
    batch.delete(doc(userCatsCol(), legacyId));
    touched += 1;
  });

  if (touched) await batch.commit();
  return touched;
}
