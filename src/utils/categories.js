// /src/utils/categories.js
// Simple categories store based on localStorage (no seed data).
// Each category: { id, name, creatorName, schedule, limit, participantsCount, createdAt }

const LS_KEY = 'looz.categories.v2';
const EVT = 'looz:categories-changed';

function readRaw() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.warn('Failed to parse categories from storage', e);
    return [];
  }
}

function writeRaw(list) {
  localStorage.setItem(LS_KEY, JSON.stringify(list));
  window.dispatchEvent(new CustomEvent(EVT));
}

/**
 * Return all categories, sorted newest first.
 */
export function getAllCategories() {
  const list = readRaw();
  return list
    .slice()
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

/**
 * Subscribe to changes.
 * Returns an unsubscribe function.
 */
export function onCategoriesChanged(handler) {
  window.addEventListener(EVT, handler);
  return () => window.removeEventListener(EVT, handler);
}

/**
 * Create a category.
 * - name must be unique (case-insensitive) across all categories.
 * - limit: null/undefined/0 → no limit.
 * Throws Error with codes:
 *  - 'EMPTY_NAME'
 *  - 'DUPLICATE_NAME'
 */
export function createCategory({ name, creatorName, schedule, limit }) {
  const all = readRaw();
  const trimmed = (name || '').trim();
  if (!trimmed) {
    throw new Error('EMPTY_NAME');
  }

  const nameKey = trimmed.toLocaleLowerCase('he-IL');
  const dup = all.some(
    c => c.name.toLocaleLowerCase('he-IL') === nameKey
  );
  if (dup) {
    throw new Error('DUPLICATE_NAME');
  }

  const now = Date.now();
  const id = `cat_${now}_${Math.random().toString(36).slice(2, 8)}`;

  const cleanLimit =
    typeof limit === 'number' && limit > 0 ? Math.floor(limit) : null;

  const cat = {
    id,
    name: trimmed,
    creatorName: (creatorName || '').trim() || 'משתמש/ת',
    schedule: (schedule || '').trim(), // free-text days & hours
    limit: cleanLimit, // null = no limit
    participantsCount: 0,
    createdAt: now
  };

  all.push(cat);
  writeRaw(all);
  return cat;
}

/**
 * Hard delete a category by id.
 * Returns true if deleted, false if not found.
 */
export function deleteCategory(id) {
  const all = readRaw();
  const idx = all.findIndex(c => c.id === id);
  if (idx === -1) return false;
  all.splice(idx, 1);
  writeRaw(all);
  return true;
}

/**
 * Update category.
 * If "name" changes – keeps uniqueness constraint.
 * Throws Error('DUPLICATE_NAME') if name already in use.
 */
export function updateCategory(id, patch) {
  const all = readRaw();
  const cat = all.find(c => c.id === id);
  if (!cat) return null;

  if (patch.name && patch.name.trim()) {
    const newName = patch.name.trim();
    const newKey = newName.toLocaleLowerCase('he-IL');
    const dup = all.some(
      c =>
        c.id !== id &&
        c.name.toLocaleLowerCase('he-IL') === newKey
    );
    if (dup) {
      throw new Error('DUPLICATE_NAME');
    }
    cat.name = newName;
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'creatorName')) {
    cat.creatorName = (patch.creatorName || '').trim() || 'משתמש/ת';
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'schedule')) {
    cat.schedule = (patch.schedule || '').trim();
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'limit')) {
    const l = patch.limit;
    cat.limit =
      typeof l === 'number' && l > 0 ? Math.floor(l) : null;
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'participantsCount')) {
    const p = patch.participantsCount;
    cat.participantsCount = Math.max(
      0,
      Number.isFinite(p) ? Math.floor(p) : 0
    );
  }

  writeRaw(all);
  return cat;
}

/**
 * Helper for other modules (sign-ups etc.) – bump participants count.
 * delta can be +1 or -1.
 */
export function incrementParticipants(id, delta) {
  const all = readRaw();
  const cat = all.find(c => c.id === id);
  if (!cat) return null;
  const next = Math.max(0, (cat.participantsCount || 0) + (delta || 0));
  cat.participantsCount = next;
  writeRaw(all);
  return cat;
}
