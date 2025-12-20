// src/components/sheet.js
// Hybrid adapter: try new modal; if unavailable, fall back to legacy sheet UI.
// Updated: Circle-mode routing so orb opens circle task modal reliably from circle-week/month too.

import { addEvent, keyOf, hhmm } from '../utils/events.js';

const CIRCLE_CREATE_FLAG = 'looz.circleCreateOnMount';
const CIRCLE_CREATE_DATE = 'looz.circleCreateDateKey';

// ---------- mode helpers ----------
function inCircleRoute() {
  const h = String(location.hash || '').toLowerCase();
  return h.includes('#/circle-day') || h.includes('#/circle-week') || h.includes('#/circle-month');
}

function isCircleMode() {
  // router.js sets data-mode. We also fallback to hash.
  const mode = document.body?.getAttribute('data-mode');
  return mode === 'circle' || inCircleRoute();
}

function isCircleDayViewMounted() {
  // your circle-day.js renders this wrapper
  return !!document.querySelector('.circle-day-view');
}

function queueCircleCreate(dateKey) {
  try {
    if (dateKey) localStorage.setItem('selectedDate', dateKey);
  } catch {}
  try {
    sessionStorage.setItem(CIRCLE_CREATE_FLAG, '1');
    if (dateKey) sessionStorage.setItem(CIRCLE_CREATE_DATE, dateKey);
  } catch {}
}

function dispatchCircleOpen(dateKey) {
  document.dispatchEvent(
    new CustomEvent('circle-open-task', { detail: { dateKey } })
  );
}

function circleOpenFromAnyCircleView(wantedDate) {
  // Resolve dateKey
  let dk = wantedDate || null;
  if (!dk) {
    try {
      dk = localStorage.getItem('selectedDate') || keyOf(new Date());
    } catch {
      dk = keyOf(new Date());
    }
  }
  if (dk && dk.length > 10) dk = dk.slice(0, 10);

  // If circle-day is already mounted, open immediately.
  if (isCircleDayViewMounted()) {
    dispatchCircleOpen(dk);
    return true;
  }

  // Otherwise, navigate to circle-day and open on mount.
  queueCircleCreate(dk);
  if (!String(location.hash || '').toLowerCase().includes('#/circle-day')) {
    location.hash = '#/circle-day';
  } else {
    // If we are already on the route but view not mounted yet, still keep flag.
    // circle-day mount should read the flag and open.
  }
  return true;
}

// ---- Try the new modal lazily (so missing file/exports won't crash at load) ----
async function tryOpenNewModal(date) {
  try {
    const mod = await import('./create.js' /* @vite-ignore */);

    // your create.js exports openCreateModal(dateKey)
    const openCreateModal = mod.openCreateModal || mod.default;
    if (typeof openCreateModal === 'function') {
      openCreateModal(date);
      return true;
    }
  } catch (_err) {}
  return false;
}

async function tryCloseNewModal() {
  try {
    const mod = await import('./create.js' /* @vite-ignore */);
    if (typeof mod.closeCreateModal === 'function') {
      mod.closeCreateModal();
      return true;
    }
  } catch (_err) {}
  return false;
}

// ---- Public API (keeps legacy signature) ----
export async function openCreateSheet(opts = {}) {
  const wantedDate = typeof opts === 'string' ? opts : opts?.date;

  // 0) If we are in circle mode, we NEVER open the personal modal/sheet.
  //    We route to circle-day + open the circle create modal.
  if (isCircleMode()) {
    circleOpenFromAnyCircleView(wantedDate);
    return;
  }

  // 1) Prefer the new personal modal if present
  if (await tryOpenNewModal(wantedDate)) return;

  // 2) Legacy fallback (your original implementation)
  let wrap = document.querySelector('.c-sheet');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'c-sheet u-hidden';
    wrap.setAttribute('data-legacy', '1');
    wrap.innerHTML = `
      <div class="c-sheet__backdrop" data-sheet="close"></div>

      <section class="c-sheet__panel" role="dialog" aria-modal="true" aria-label="צור אירוע">
        <header class="c-sheet__header">
          <h3 class="c-sheet__title">אירוע חדש</h3>
          <button class="c-icon-btn--ghost" data-sheet="close" aria-label="סגור">✕</button>
        </header>

        <form class="f-grid" id="newEventForm" novalidate>
          <label class="f-field f-field--elevated">
            <span class="f-label">תיאור</span>
            <input id="eventTitle" class="f-input f-input--big" name="title"
                   maxlength="80" placeholder="מה לעשות?" required>
          </label>

          <label class="f-field f-field--elevated">
            <span class="f-label">תאריך</span>
            <input id="eventDate" class="f-input" type="date" name="date" required>
          </label>

          <label class="f-field f-field--elevated">
            <span class="f-label">שעה</span>
            <input id="eventTime" class="f-input" type="time" name="time" required>
          </label>
        </form>

        <div class="c-sheet__actions">
          <button class="c-btn c-btn--ghost" data-sheet="close">ביטול</button>
          <button id="evtSave" class="c-btn c-btn--primary">שמור</button>
        </div>
      </section>
    `;
    document.body.appendChild(wrap);

    // close interactions
    wrap.addEventListener('click', (e) => {
      if (e.target.closest('[data-sheet="close"]')) closeCreateSheet();
    });

    // save handler -> addEvent(...) then close/reset
    const form = wrap.querySelector('#newEventForm');

    // defaults (use provided date if any)
    const base = wantedDate ? new Date(wantedDate) : new Date();
    form.querySelector('#eventDate').value = keyOf(base);
    form.querySelector('#eventTime').value = hhmm(new Date());

    wrap.querySelector('#evtSave')?.addEventListener('click', () => {
      if (!form.reportValidity()) return;

      const data = Object.fromEntries(new FormData(form).entries());
      const dk = data.date || keyOf(new Date());
      const tm = data.time || '00:00';
      const tl = (data.title || '').trim() || 'ללא כותרת';

      addEvent({ date: dk, time: tm, title: tl, done: false });

      // reset defaults for the next open
      form.reset();
      const again = new Date();
      form.querySelector('#eventDate').value = keyOf(again);
      form.querySelector('#eventTime').value = hhmm(again);

      closeCreateSheet();
    });
  } else {
    // update defaults on every open (so "wantedDate" works even after first build)
    const form = wrap.querySelector('#newEventForm');
    const base = wantedDate ? new Date(wantedDate) : new Date();
    form?.querySelector?.('#eventDate') && (form.querySelector('#eventDate').value = keyOf(base));
    form?.querySelector?.('#eventTime') && (form.querySelector('#eventTime').value = hhmm(new Date()));
  }

  requestAnimationFrame(() => {
    wrap.classList.remove('u-hidden');
    wrap.classList.add('is-open');
  });
}

export async function closeCreateSheet() {
  // 0) If we are in circle mode, do not attempt to close personal modals.
  //    Circle create modal is controlled by circle-day.js itself (backdrop/X), so we leave it.
  if (isCircleMode()) return;

  // 1) Try to close the new modal if it’s the one open
  if (await tryCloseNewModal()) return;

  // 2) Otherwise close the legacy sheet if present
  const wrap = document.querySelector('.c-sheet');
  if (!wrap) return;
  wrap.classList.remove('is-open');
  setTimeout(() => wrap.classList.add('u-hidden'), 280);
}
