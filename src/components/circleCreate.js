// /src/components/circleCreate.js
// Circle create-task modal (opened by orb in circle views OR via "circle-open-task").
// Fixes:
// - Listen to 'circle-open-task' dispatched by create.js when user is on circle views
// - Close modal on hashchange to avoid “stuck modal” when navigating
// - Keep wiring idempotent

import * as circleSvc from '../services/circleTasks.service.js';

const MODAL_ID = 'circleCreateModal';
let orbWired = false;

const escapeHTML = (s) =>
  String(s || '').replace(/[&<>"']/g, (m) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])
  );

function resolveCreateFn() {
  const fn =
    circleSvc.createCircleTask ||
    circleSvc.addCircleTask ||
    circleSvc.createTask ||
    circleSvc.addTask ||
    circleSvc.createCircleDayTask ||
    circleSvc.addCircleDayTask;

  return typeof fn === 'function' ? fn : null;
}

function ensureToast() {
  let toast = document.querySelector('.circle-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'circle-toast';
    document.body.appendChild(toast);
  }
  return toast;
}

function toast(msg) {
  const t = ensureToast();
  t.textContent = msg;
  t.classList.add('is-visible');
  setTimeout(() => t.classList.remove('is-visible'), 2200);
}

function removeModal() {
  const el = document.getElementById(MODAL_ID);
  if (el) el.remove();
}

function normalizeTime(v) {
  const raw = String(v || '').trim();
  if (!raw) return '';
  const m = raw.match(/^(\d{1,2})\s*:\s*(\d{1,2})$/);
  if (!m) return raw.slice(0, 5);
  const hh = String(Math.min(23, Math.max(0, Number(m[1])))).padStart(2, '0');
  const mm = String(Math.min(59, Math.max(0, Number(m[2])))).padStart(2, '0');
  return `${hh}:${mm}`;
}

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function normalizeDateKey(raw) {
  const s = String(raw || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function inferCircleContext() {
  const categoryId =
    sessionStorage.getItem('looz.activeCircleId') ||
    sessionStorage.getItem('circleDay.categoryId') ||
    localStorage.getItem('circleDay.categoryId') ||
    sessionStorage.getItem('looz.activeCategoryId') ||
    localStorage.getItem('looz.activeCategoryId') ||
    null;

  let dateKey = null;
  try {
    dateKey = localStorage.getItem('selectedDate') || null;
  } catch {}

  dateKey = normalizeDateKey(dateKey) || null;

  return { categoryId, dateKey };
}

function composeDescription({ description, checklist }) {
  const base = String(description || '').trim();
  const list = String(checklist || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);

  if (!list.length) return base;

  const out = [];
  if (base) out.push(base, '');
  out.push(...list);
  return out.join('\n').trim();
}

export function openCircleTaskModal({ categoryId, dateKey } = {}) {
  removeModal();

  const createFn = resolveCreateFn();
  if (!createFn) {
    toast('חסר createCircleTask ב־circleTasks.service.js');
    return;
  }

  const inferred = inferCircleContext();
  const cid = String(categoryId || inferred.categoryId || '').trim();
  const dk = normalizeDateKey(dateKey || inferred.dateKey) || todayKey();

  if (!cid) {
    toast('לא נמצא מעגל פעיל');
    return;
  }
  if (!dk) {
    toast('לא נמצא תאריך נבחר');
    return;
  }

  const modal = document.createElement('section');
  modal.id = MODAL_ID;
  modal.className = 'circle-create-modal';
  modal.innerHTML = `
    <div class="circle-create-backdrop" data-close></div>

    <div class="circle-create-card" role="dialog" aria-modal="true" aria-label="משימה למעגל">
      <header class="circle-create-head">
        <button class="circle-create-x" type="button" aria-label="סגור" data-close>×</button>
        <div class="circle-create-title">משימה למעגל</div>
        <div class="circle-create-sub">המשימה נשמרת במעגל הפעיל</div>
      </header>

      <form class="circle-create-form" autocomplete="off" novalidate>
        <label class="circle-field">
          <span class="circle-label">כותרת</span>
          <input name="title" type="text" placeholder="כותרת…" maxlength="70" required />
          <div class="circle-hint"><span data-count-title>0</span>/70</div>
        </label>

        <div class="circle-row2">
          <label class="circle-field circle-field--date">
            <span class="circle-label">תאריך</span>
            <input name="date" type="text" value="${escapeHTML(dk)}" readonly />
          </label>

          <label class="circle-field circle-field--time">
            <span class="circle-label">שעה</span>
            <input name="time" type="text" inputmode="numeric" placeholder="למשל 09:30" maxlength="5" />
          </label>
        </div>

        <label class="circle-field">
          <span class="circle-label">תיאור (אופציונלי)</span>
          <textarea name="description" rows="2" placeholder="תיאור קצר…" maxlength="240"></textarea>
          <div class="circle-hint"><span data-count-desc>0</span>/240</div>
        </label>

        <label class="circle-field">
          <span class="circle-label">תתי-משימות (כל שורה פריט)</span>
          <textarea name="checklist" rows="3" placeholder="לדוגמה:
לקנות חלב
לקנות ביצים
להתקשר לדניאלה" maxlength="360"></textarea>
          <div class="circle-hint"><span data-count-list>0</span>/360</div>
        </label>

        <label class="circle-perm">
          <input type="checkbox" name="allowMemberDelete" />
          <span class="circle-perm__text">לאפשר לחברי המעגל למחוק את המשימה הזו</span>
        </label>

        <div class="circle-create-actions">
          <button class="circle-create-btn" type="submit">צור</button>
        </div>

        <div class="circle-create-error" hidden></div>
      </form>
    </div>
  `;

  document.body.appendChild(modal);

  const form = modal.querySelector('form');
  const errBox = modal.querySelector('.circle-create-error');

  const titleInp = modal.querySelector('input[name="title"]');
  const descInp = modal.querySelector('textarea[name="description"]');
  const listInp = modal.querySelector('textarea[name="checklist"]');
  const timeInp = modal.querySelector('input[name="time"]');

  const cTitle = modal.querySelector('[data-count-title]');
  const cDesc = modal.querySelector('[data-count-desc]');
  const cList = modal.querySelector('[data-count-list]');

  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    try { document.removeEventListener('keydown', onEsc); } catch {}
    try { window.removeEventListener('hashchange', onHash); } catch {}
    removeModal();
  };

  modal.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
  });

  const onEsc = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onEsc);

  const onHash = () => close();
  window.addEventListener('hashchange', onHash);

  const syncCounts = () => {
    if (cTitle) cTitle.textContent = String((titleInp?.value || '').length);
    if (cDesc) cDesc.textContent = String((descInp?.value || '').length);
    if (cList) cList.textContent = String((listInp?.value || '').length);
  };

  titleInp?.addEventListener('input', syncCounts);
  descInp?.addEventListener('input', syncCounts);
  listInp?.addEventListener('input', syncCounts);
  syncCounts();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    errBox.hidden = true;
    errBox.textContent = '';

    const fd = new FormData(form);
    const title = String(fd.get('title') || '').trim();
    const time = normalizeTime(fd.get('time'));
    const date = normalizeDateKey(fd.get('date')) || dk;

    const description = composeDescription({
      description: String(fd.get('description') || ''),
      checklist: String(fd.get('checklist') || ''),
    });

    const allowMemberDelete = fd.get('allowMemberDelete') === 'on';

    if (!title) {
      errBox.hidden = false;
      errBox.textContent = 'חובה להזין כותרת';
      return;
    }

    const payload = {
      categoryId: cid,
      dateKey: date,
      title,
      time,
      description,
      allowMemberDelete,
    };

    try {
      await createFn(payload);
      try { localStorage.setItem('selectedDate', payload.dateKey); } catch {}
      toast('נוצרה משימה למעגל');
      close();
    } catch (err) {
      console.warn('[circleCreate] create failed', err);
      errBox.hidden = false;
      errBox.textContent = 'לא ניתן ליצור משימה כרגע';
    }
  });

  setTimeout(() => titleInp?.focus(), 0);

  timeInp?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      form.requestSubmit?.();
    }
  });
}

export function wireCircleOrbCreate() {
  if (orbWired) return;
  orbWired = true;

  // Orb button behavior
  document.addEventListener('click', (e) => {
    const orbBtn =
      e.target.closest('.btn-create-orb') ||
      e.target.closest('[data-orb-create]');

    if (!orbBtn) return;

    const view = document.body.getAttribute('data-view') || '';
    if (!view.startsWith('circle-')) return;

    const { categoryId, dateKey } = inferCircleContext();
    openCircleTaskModal({ categoryId, dateKey });
  });

  // Create.js integration: open circle task modal from personal "create" flow while in circle views
  document.addEventListener('circle-open-task', (e) => {
    const view = document.body.getAttribute('data-view') || '';
    if (!view.startsWith('circle-')) return;

    const wantedDate = e?.detail?.dateKey;
    const { categoryId } = inferCircleContext();
    openCircleTaskModal({ categoryId, dateKey: wantedDate });
  });
}
