// src/components/create.js
// Create-event modal (Hebrew, RTL) + inline "Pick / Create Category" flow.
//
// IMPORTANT:
// - If we are on ANY circle view (day/week/month), we DO NOT open personal modal.
//   Instead we dispatch 'circle-open-task' and let circle pages open the circle-task modal.

import { addEvent, keyOf, hhmm } from '../utils/events.js';
import {
  createUserCategory,
  searchCategories,
  subscribeCategories,
} from '../services/categories.service.js';

let $eventModal = null;
let $categoryModal = null;
let $pickerModal = null;

// in-memory cache of "my categories" (from userCategories subscription)
let myCats = [];
let unsubMyCats = null;

// last chosen category (used by event modal)
let lastCategory = null;

function escapeHTML(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Are we currently on a mutual circle page?
function isCircleView() {
  return !!document.querySelector('.circle-day-view, .circle-week-view, .circle-month-view');
}

// Ensure we keep myCats up to date once user is authed
function ensureMyCategoriesSub() {
  if (unsubMyCats) return;
  unsubMyCats = subscribeCategories((cats = []) => {
    myCats = Array.isArray(cats) ? cats : [];
    // If chosen category got deleted, clear it
    if (lastCategory?.id && !myCats.some((c) => c.id === lastCategory.id)) {
      lastCategory = null;
      applyCategoryToPill();
    }
  });
}

/* ─────────────────────────────────────────
   EVENT MODAL
────────────────────────────────────────── */

export function openCreateModal(dateKey) {
  // If we are on a circle page, we *never* open the personal modal.
  if (isCircleView()) {
    let picked = dateKey || localStorage.getItem('selectedDate') || keyOf(new Date());
    if (picked && picked.length > 10) picked = picked.slice(0, 10);

    document.dispatchEvent(new CustomEvent('circle-open-task', { detail: { dateKey: picked } }));
    return;
  }

  ensureMyCategoriesSub();

  let picked = dateKey || localStorage.getItem('selectedDate') || keyOf(new Date());
  if (picked && picked.length > 10) picked = picked.slice(0, 10);

  if (!$eventModal) {
    $eventModal = document.createElement('div');
    $eventModal.className = 'create-modal create-modal--rtl';
    $eventModal.setAttribute('role', 'dialog');
    $eventModal.setAttribute('aria-modal', 'true');
    $eventModal.setAttribute('aria-label', 'אירוע חדש');

    $eventModal.innerHTML = `
      <div class="create-backdrop" data-close></div>

      <section class="create-card create-card--modern" dir="rtl">
        <header class="create-head">
          <h3 class="create-title">אירוע חדש</h3>
          <button class="icon-x" data-close aria-label="סגור">✕</button>
        </header>

        <form id="createForm" class="create-form create-form--modern" novalidate>
          <label class="f-field">
            <span class="f-label">שם האירוע</span>
            <input id="evtTitle" name="title" class="f-input f-input--big"
                   maxlength="80" placeholder="כותרת (חובה)" required />
          </label>

          <label class="f-field">
            <span class="f-label">תיאור</span>
            <textarea id="evtDesc" name="desc" rows="3" class="f-input"
                      maxlength="240"
                      placeholder="הוסיפו תיאור (לא חובה)"></textarea>
            <div class="f-help"><span id="evtDescCount">0</span>/240</div>
          </label>

          <div class="f-row">
            <label class="f-field">
              <span class="f-label">תאריך</span>
              <input id="evtDate" name="date" type="date" class="f-input" required />
            </label>

            <label class="f-field">
              <span class="f-label">שעה</span>
              <input id="evtTime" name="time" type="time" class="f-input" required />
            </label>
          </div>

          <div class="quick-row quick-row--date" aria-hidden="false">
            <button type="button" class="chip" data-qdate="0">היום</button>
            <button type="button" class="chip" data-qdate="1">מחר</button>
            <button type="button" class="chip" data-qdate="2">מחרתיים</button>
            <button type="button" class="chip" data-qdate="7">עוד שבוע</button>
          </div>

          <div class="quick-row quick-row--time" aria-hidden="false">
            <button type="button" class="chip" data-qtime="now">עכשיו</button>
            <button type="button" class="chip" data-qtime="15">+15 דק׳</button>
            <button type="button" class="chip" data-qtime="30">+30 דק׳</button>
            <button type="button" class="chip" data-qtime="60">+1 שעה</button>
            <button type="button" class="chip" data-qtime="120">+2 שעות</button>
          </div>

          <label class="f-field">
            <span class="f-label">מעגל</span>

            <button type="button" id="evtCategoryPill"
                    class="f-input f-input--pill"
                    data-cat-id="">
              <span class="pill-text">ללא מעגל</span>
              <span class="pill-cta">בחר</span>
            </button>

            <div class="pill-actions">
              <button type="button" class="c-btn c-btn--ghost btn-pick-cat">בחירה</button>
              <button type="button" class="c-btn c-btn--ghost btn-create-cat">+ יצירה</button>
              <button type="button" class="c-btn c-btn--ghost btn-clear-cat" title="הסר">הסר</button>
            </div>
          </label>

          <div class="create-mic-row">
            <button type="button" class="mic-btn" id="micBtn" aria-label="דברו, המיקרופון פתוח">
              <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                <path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 14 0h-2Zm-5 9a1 1 0 0 0 1-1v-2h-2v2a1 1 0 0 0 1 1Z"/>
              </svg>
            </button>
          </div>

          <div class="create-actions">
            <button type="submit" class="c-btn c-btn--primary btn-save">שמירה</button>
          </div>
        </form>
      </section>
    `;

    document.body.appendChild($eventModal);

    $eventModal.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]') || e.target === $eventModal) closeCreateModal();
    });

    document.addEventListener('keydown', onEsc);

    wireMic($eventModal);
    wireQuickPickers($eventModal);
    wireCategoryRow($eventModal);
    wireSave($eventModal);
    wireDescCounter($eventModal);
  }

  // defaults every time it opens
  const f = $eventModal.querySelector('#createForm');
  f.reset();

  const dateInput = f.querySelector('#evtDate');
  const timeInput = f.querySelector('#evtTime');
  dateInput.value = picked && picked.length > 10 ? picked.slice(0, 10) : picked;
  timeInput.value = hhmm(new Date());

  applyCategoryToPill();
  refreshDescCounter($eventModal);

  requestAnimationFrame(() => {
    $eventModal.classList.add('is-open');
    $eventModal.querySelector('#evtTitle')?.focus();
  });
}

export function openTaskModal(opts = {}) {
  const dk = opts && opts.date ? keyOf(opts.date) : undefined;
  openCreateModal(dk);
}

export function closeCreateModal() {
  if (!$eventModal) return;
  $eventModal.classList.remove('is-open');
}

function onEsc(e) {
  if (e.key !== 'Escape') return;

  if ($pickerModal && $pickerModal.classList.contains('is-open')) {
    closePickerModal();
    return;
  }
  if ($categoryModal && $categoryModal.classList.contains('is-open')) {
    closeCategoryModal();
    return;
  }
  closeCreateModal();
}

/* ─────────────────────────────────────────
   Mic wiring (fills description)
────────────────────────────────────────── */

function wireMic(root) {
  const btn = root.querySelector('#micBtn');
  if (!btn) return;

  let rec;
  let active = false;
  const TextArea = () => root.querySelector('#evtDesc');

  const start = () => {
    if (active) return;
    try {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) return;
      rec = new SR();
      rec.lang = 'he-IL';
      rec.interimResults = true;
      rec.onresult = (ev) => {
        const t = TextArea();
        if (!t) return;
        let str = '';
        for (const r of ev.results) str += r[0].transcript + ' ';
        t.value = str.trim();
        refreshDescCounter(root);
      };
      rec.onend = () => {
        active = false;
        btn.classList.remove('is-on');
      };
      active = true;
      btn.classList.add('is-on');
      rec.start();
    } catch (_) {}
  };

  const stop = () => {
    try { rec && rec.stop(); } catch (_) {}
  };

  btn.addEventListener('click', () => (active ? stop() : start()));
}

/* ─────────────────────────────────────────
   Quick date/time chips
────────────────────────────────────────── */

function wireQuickPickers(root) {
  const dateInput = root.querySelector('#evtDate');
  const timeInput = root.querySelector('#evtTime');
  if (!dateInput || !timeInput) return;

  root.querySelectorAll('[data-qdate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const offset = parseInt(btn.getAttribute('data-qdate') || '0', 10);
      const d = new Date();
      d.setDate(d.getDate() + offset);
      const k = keyOf(d);
      dateInput.value = k && k.length > 10 ? k.slice(0, 10) : k;
    });
  });

  root.querySelectorAll('[data-qtime]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = btn.getAttribute('data-qtime');
      const base = new Date();
      if (v === 'now') {
        timeInput.value = hhmm(base);
        return;
      }
      const mins = parseInt(v || '0', 10) || 0;
      base.setMinutes(base.getMinutes() + mins);
      timeInput.value = hhmm(base);
    });
  });
}

/* ─────────────────────────────────────────
   Description counter
────────────────────────────────────────── */

function wireDescCounter(root) {
  const ta = root.querySelector('#evtDesc');
  if (!ta) return;
  ta.addEventListener('input', () => refreshDescCounter(root));
}

function refreshDescCounter(root) {
  const ta = root.querySelector('#evtDesc');
  const el = root.querySelector('#evtDescCount');
  if (!ta || !el) return;
  el.textContent = String((ta.value || '').length);
}

/* ─────────────────────────────────────────
   Category row: pick / create / clear
────────────────────────────────────────── */

function wireCategoryRow(root) {
  const pill = root.querySelector('#evtCategoryPill');
  const btnPick = root.querySelector('.btn-pick-cat');
  const btnCreate = root.querySelector('.btn-create-cat');
  const btnClear = root.querySelector('.btn-clear-cat');
  if (!pill || !btnPick || !btnCreate || !btnClear) return;

  const openPick = () =>
    openPickerModal((cat) => {
      lastCategory = cat || null;
      applyCategoryToPill();
    });

  pill.addEventListener('click', openPick);
  btnPick.addEventListener('click', openPick);

  btnCreate.addEventListener('click', () => {
    openCategoryModal((cat) => {
      lastCategory = cat || null;
      applyCategoryToPill();
    });
  });

  btnClear.addEventListener('click', () => {
    lastCategory = null;
    applyCategoryToPill();
  });
}

function applyCategoryToPill() {
  if (!$eventModal) return;
  const pill = $eventModal.querySelector('#evtCategoryPill');
  const pillText = pill?.querySelector('.pill-text');
  if (!pill || !pillText) return;

  if (lastCategory?.id) {
    pill.dataset.catId = lastCategory.id;
    pillText.textContent = lastCategory.name || 'ללא שם';
  } else {
    pill.dataset.catId = '';
    pillText.textContent = 'ללא מעגל';
  }
}

/* ─────────────────────────────────────────
   Save event
────────────────────────────────────────── */

function wireSave(root) {
  const form = root.querySelector('#createForm');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;

    const data = Object.fromEntries(new FormData(form).entries());
    const dk = data.date || keyOf(new Date());
    const tm = data.time || '00:00';
    const tl = (data.title || '').trim() || 'ללא כותרת';
    const desc = (data.desc || '').trim();

    const catId = lastCategory?.id || null;
    const catName = lastCategory?.name || '';

    addEvent({
      date: dk,
      time: tm,
      title: tl,
      desc,
      done: false,
      categoryId: catId,
      categoryName: catName,
    });

    document.dispatchEvent(new Event('events-changed'));
    closeCreateModal();
  });
}

/* ─────────────────────────────────────────
   CATEGORY MODAL (Create category) — your existing logic kept
────────────────────────────────────────── */

function openCategoryModal(onCreated) {
  if (!$categoryModal) {
    $categoryModal = document.createElement('div');
    $categoryModal.className = 'create-modal cat-modal create-modal--rtl';
    $categoryModal.setAttribute('role', 'dialog');
    $categoryModal.setAttribute('aria-modal', 'true');
    $categoryModal.setAttribute('aria-label', 'יצירת מעגל');

    $categoryModal.innerHTML = `
      <div class="create-backdrop" data-close></div>

      <section class="create-card create-card--modern" dir="rtl">
        <header class="create-head">
          <h3 class="create-title">יצירת מעגל</h3>
          <button class="icon-x" data-close aria-label="סגור">✕</button>
        </header>

        <form id="catForm" class="create-form create-form--modern" novalidate>
          <label class="f-field">
            <span class="f-label">שם</span>
            <input id="catName" name="name" class="f-input f-input--big"
                   maxlength="60"
                   placeholder="למשל: פילאטיס, יוגה בוקר..." required />
          </label>

          <label class="f-field">
            <span class="f-label">עיר</span>
            <input id="catCity" name="city" class="f-input"
                   maxlength="40"
                   placeholder="למשל: אשדוד / קרית אונו" required />
          </label>

          <label class="f-field">
            <span class="f-label">תיאור</span>
            <textarea id="catDesc" name="description" rows="3" class="f-input"
                      maxlength="220"
                      placeholder="כמה מילים על המעגל..."></textarea>
            <div class="f-help"><span id="catDescCount">0</span>/220</div>
          </label>

          <div class="f-row f-row--toggles">
            <div class="f-toggleline">
              <div class="f-toggletext">
                <div class="f-toggletitle">מעגל פרטי</div>
                <div class="f-togglesub">אם פעיל — לא יופיע בחיפוש.</div>
              </div>
              <label class="switch">
                <input id="catIsPrivate" name="isPrivate" type="checkbox" />
                <span class="switch-ui"></span>
              </label>
            </div>

            <div class="f-toggleline">
              <div class="f-toggletext">
                <div class="f-toggletitle">הסתרת שמות משתתפים</div>
                <div class="f-togglesub">רק אתה תראה את הרשימה.</div>
              </div>
              <label class="switch">
                <input id="catMembersPrivate" name="membersPrivate" type="checkbox" />
                <span class="switch-ui"></span>
              </label>
            </div>
          </div>

          <label class="f-field">
            <span class="f-label">מקסימום משתתפים (לא חובה)</span>
            <input id="catMax" name="maxMembers" class="f-input"
                   type="number" min="2" step="1"
                   placeholder="ללא הגבלה" />
          </label>

          <div class="create-actions">
            <button type="button" class="c-btn c-btn--ghost" data-close>ביטול</button>
            <button type="submit" class="c-btn c-btn--primary">יצירה</button>
          </div>

          <div class="f-footnote">
            טיפ: אפשר לבחור מעגל מהרשימה ואז ליצור אירועים אליו.
          </div>
        </form>
      </section>
    `;

    document.body.appendChild($categoryModal);

    $categoryModal.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]') || e.target === $categoryModal) closeCategoryModal();
    });

    const desc = $categoryModal.querySelector('#catDesc');
    const count = $categoryModal.querySelector('#catDescCount');
    desc?.addEventListener('input', () => {
      if (count) count.textContent = String((desc.value || '').length);
    });

    const form = $categoryModal.querySelector('#catForm');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;

      const data = Object.fromEntries(new FormData(form).entries());

      const name = String(data.name || '').trim();
      const city = String(data.city || '').trim();
      const description = String(data.description || '').trim();

      const isPrivate = !!$categoryModal.querySelector('#catIsPrivate')?.checked;
      const membersPrivate = !!$categoryModal.querySelector('#catMembersPrivate')?.checked;

      if (!isPrivate && !description) {
        alert('במעגל ציבורי חייבים להוסיף תיאור קצר.');
        return;
      }

      const maxMembersRaw = String(data.maxMembers || '').trim();
      const maxMembers = maxMembersRaw ? Number(maxMembersRaw) : null;

      try {
        const { category } = await createUserCategory({
          name,
          city,
          description,
          maxMembers,
          isPrivate,
          membersPrivate,
          tags: [],
          invitedNames: [],
        });

        form.reset();
        if (count) count.textContent = '0';

        closeCategoryModal();
        if (typeof onCreated === 'function') onCreated(category);
      } catch (err) {
        console.error('[create] createUserCategory failed', err);
        const code = err?.code || err?.message || '';
        if (/NAME_REQUIRED/i.test(code)) alert('חובה שם למעגל.');
        else if (/CITY_REQUIRED/i.test(code)) alert('חובה לבחור עיר.');
        else if (/DESC_REQUIRED_PUBLIC/i.test(code)) alert('מעגל ציבורי חייב תיאור.');
        else if (/CATEGORY_LIMIT/i.test(code)) alert('הגעת למגבלת יצירת מעגלים.');
        else if (/INVALID_MAX/i.test(code)) alert('מקסימום משתתפים לא תקין (מינ׳ 2).');
        else if (/FULL/i.test(code)) alert('המעגל מלא.');
        else alert('שגיאה ביצירת המעגל.');
      }
    });
  }

  $categoryModal.classList.add('is-open');
  $categoryModal.querySelector('#catName')?.focus();
}

function closeCategoryModal() {
  if (!$categoryModal) return;
  $categoryModal.classList.remove('is-open');
}

/* ─────────────────────────────────────────
   PICKER MODAL (choose from my circles OR search public)
────────────────────────────────────────── */

function openPickerModal(onPick) {
  ensureMyCategoriesSub();

  if (!$pickerModal) {
    $pickerModal = document.createElement('div');
    $pickerModal.className = 'create-modal pick-modal create-modal--rtl';
    $pickerModal.setAttribute('role', 'dialog');
    $pickerModal.setAttribute('aria-modal', 'true');
    $pickerModal.setAttribute('aria-label', 'בחירת מעגל');

    $pickerModal.innerHTML = `
      <div class="create-backdrop" data-close></div>

      <section class="create-card create-card--modern pick-card" dir="rtl">
        <header class="create-head">
          <h3 class="create-title">בחירת מעגל</h3>
          <button class="icon-x" data-close aria-label="סגור">✕</button>
        </header>

        <div class="pick-body">
          <div class="pick-search">
            <input id="pickSearch" class="f-input"
                   placeholder="חפש לפי שם... (או #תגית)"
                   maxlength="40" />
          </div>

          <div class="pick-tabs" role="tablist">
            <button type="button" class="pick-tab is-on" data-tab="mine">שלי</button>
            <button type="button" class="pick-tab" data-tab="public">ציבורי</button>
          </div>

          <div class="pick-listwrap">
            <ul class="pick-list" id="pickList"></ul>
          </div>
        </div>
      </section>
    `;

    document.body.appendChild($pickerModal);

    $pickerModal.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]') || e.target === $pickerModal) closePickerModal();
    });

    const $search = $pickerModal.querySelector('#pickSearch');
    const $list = $pickerModal.querySelector('#pickList');

    let currentTab = 'mine';
    let lastQuery = '';
    let pendingTimer = null;

    const render = (items, { emptyText }) => {
      if (!$list) return;
      const arr = Array.isArray(items) ? items : [];
      if (!arr.length) {
        $list.innerHTML = `<li class="pick-empty">${emptyText || 'אין תוצאות'}</li>`;
        return;
      }

      $list.innerHTML = arr
        .slice(0, 40)
        .map((c) => {
          const nm = escapeHTML(c.name || 'ללא שם');
          const city = escapeHTML(c.city || '');
          const count = Number(c.membersCount || 0);
          const max = c.maxMembers ? Number(c.maxMembers) : 0;
          const cap = max ? `${count}/${max}` : `${count}`;
          const owner = escapeHTML(c.ownerName || '');
          return `
            <li class="pick-item">
              <button type="button" class="pick-btn" data-pick-id="${escapeHTML(c.id)}">
                <div class="pick-main">
                  <div class="pick-title">${nm}</div>
                  <div class="pick-sub">
                    ${city ? `<span class="pick-chip">${city}</span>` : ''}
                    ${owner ? `<span class="pick-chip pick-chip--muted">${owner}</span>` : ''}
                  </div>
                </div>
                <div class="pick-meta" dir="ltr">
                  <span class="pick-cap">${escapeHTML(String(cap))}</span>
                </div>
              </button>
            </li>
          `;
        })
        .join('');
    };

    const loadMine = () => {
      const q = ($search?.value || '').trim();
      const filtered = q
        ? myCats.filter((c) => String(c.nameLower || c.name || '').toLowerCase().includes(q.toLowerCase()))
        : myCats;

      render(filtered, { emptyText: 'אין לך מעגלים עדיין.' });
    };

    const loadPublic = async () => {
      const q = ($search?.value || '').trim();
      if (!q) {
        render([], { emptyText: 'הקלד כדי לחפש מעגלים ציבוריים.' });
        return;
      }
      try {
        const rows = await searchCategories(q, 30);
        render(rows, { emptyText: 'לא נמצאו תוצאות.' });
      } catch (err) {
        console.warn('[picker] public search failed', err);
        render([], { emptyText: 'שגיאה בחיפוש.' });
      }
    };

    const refresh = () => {
      if (currentTab === 'mine') loadMine();
      else loadPublic();
    };

    $pickerModal.querySelectorAll('.pick-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-tab') === 'public' ? 'public' : 'mine';
        currentTab = tab;
        $pickerModal.querySelectorAll('.pick-tab').forEach((b) => b.classList.toggle('is-on', b === btn));
        refresh();
      });
    });

    $search?.addEventListener('input', () => {
      const q = ($search.value || '').trim();
      if (q === lastQuery) return;
      lastQuery = q;

      if (pendingTimer) clearTimeout(pendingTimer);
      pendingTimer = setTimeout(refresh, 220);
    });

    $pickerModal.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pick-id]');
      if (!btn) return;

      const id = btn.getAttribute('data-pick-id');
      if (!id) return;

      let chosen = myCats.find((c) => c.id === id) || null;

      if (!chosen) {
        const row = btn.closest('.pick-btn');
        const title = row?.querySelector('.pick-title')?.textContent?.trim() || '';
        chosen = { id, name: title };
      }

      closePickerModal();
      if (typeof onPick === 'function') onPick(chosen);
    });

    refresh();
  }

  $pickerModal.classList.add('is-open');
  $pickerModal.querySelector('#pickSearch')?.focus();

  try {
    const tabMine = $pickerModal.querySelector('.pick-tab[data-tab="mine"]');
    if (tabMine) tabMine.click();
  } catch {}
}

function closePickerModal() {
  if (!$pickerModal) return;
  $pickerModal.classList.remove('is-open');
}
