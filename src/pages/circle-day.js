// /src/pages/circle-day.js
// Circle Day — matches private card structure: .p-datask → .p-time + .p-body + .p-actions + .p-desc
// Hardened:
// - mount() is synchronous (router cleanup contract)
// - Always renders into #viewRoot (ensureHost)
// - AbortController + deterministic cleanup (prevents “ghost UI”)
// - Description close waits for transition before re-applying [hidden]

import { auth } from '../core/firebase.js';
import {
  subscribeCircleTasksByDate,
  setCircleTaskCompleted,
  deleteCircleTask,
} from '../services/circleTasks.service.js';

import { fxConfetti, fxInkDelete, bumpTaskCounter } from '../utils/effects.js';

let _unmount = null;

// Full Hebrew weekday names (NOT shortened)
const HEB_DAYS_FULL = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

const pad2 = (n) => String(n).padStart(2, '0');
const keyOf = (d) => {
  const dt = d instanceof Date ? d : new Date(d);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
};

function escapeHTML(s) {
  return String(s || '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[m]));
}

function stripLeadingCircleWord(name) {
  const s = String(name || '').trim();
  if (/^מעגל(\s|$)/.test(s) && s.length > 4) return s.replace(/^מעגל\s+/, '').trim() || 'מעגל';
  return s || 'מעגל';
}

function parseHashQS() {
  const raw = String(location.hash || '');
  const q = raw.includes('?') ? raw.split('?')[1] : '';
  return new URLSearchParams(q);
}

function ensureHost(root) {
  const r = root || document.body;
  let host = document.getElementById('viewRoot') || r.querySelector?.('#viewRoot');
  if (!host) {
    host = document.createElement('section');
    host.id = 'viewRoot';
    r.appendChild(host);
  }
  return host;
}

function readCircleCtx() {
  const qs = parseHashQS();

  const cid =
    (qs.get('cid') || '').trim() ||
    (sessionStorage.getItem('looz.activeCircleId') || '').trim() ||
    (sessionStorage.getItem('looz.activeCategoryId') || '').trim() ||
    (localStorage.getItem('looz.activeCategoryId') || '').trim() ||
    (localStorage.getItem('circleDay.categoryId') || '').trim();

  const cnRaw =
    (qs.get('cn') || '').trim() ||
    (sessionStorage.getItem('looz.activeCircleName') || '').trim() ||
    (localStorage.getItem('circleDay.categoryName') || '').trim();

  const cn = stripLeadingCircleWord(cnRaw);

  const dk =
    (qs.get('dk') || '').trim().slice(0, 10) ||
    (localStorage.getItem('selectedDate') || '').trim().slice(0, 10) ||
    keyOf(new Date());

  try {
    if (cid) sessionStorage.setItem('looz.activeCircleId', cid);
    if (cn)  sessionStorage.setItem('looz.activeCircleName', cn);
  } catch {}

  return { categoryId: cid || null, circleName: cn || 'מעגל', dateKey: dk };
}

function isValidDateKey(dk) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(dk || '').trim());
}

function addDays(dk, delta) {
  const base = isValidDateKey(dk) ? new Date(`${dk}T00:00:00`) : new Date();
  base.setDate(base.getDate() + delta);
  return keyOf(base);
}

function hebDowFromDateKey(dk) {
  const d = isValidDateKey(dk) ? new Date(`${dk}T00:00:00`) : new Date();
  return HEB_DAYS_FULL[d.getDay()] || '—';
}

function canDeleteTask(task) {
  const uid = auth.currentUser?.uid;
  if (!uid) return false;
  if (task?.ownerUid && task.ownerUid === uid) return true;
  return !!task?.allowMemberDelete;
}

function backToPrivateSameView() {
  location.hash = '#/day';
}

function headerHTML(title) {
  const safe = escapeHTML(stripLeadingCircleWord(title));
  return `
    <header class="c-circle-head">
      <button class="c-back-private" type="button" aria-label="חזרה לתצוגה פרטית" data-act="back">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M10.2 11.2c1.9 0 3.4-1.5 3.4-3.4S12.1 4.4 10.2 4.4 6.8 5.9 6.8 7.8s1.5 3.4 3.4 3.4Z" fill="none" stroke="currentColor" stroke-width="1.8"/>
          <path d="M4.8 19.3c.6-3.1 3-5.1 5.4-5.1s4.8 2 5.4 5.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
          <path d="M20 12h-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
          <path d="M17.2 9.2 20 12l-2.8 2.8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>

      <div class="c-circle-titlewrap" aria-live="polite">
        <div class="c-circle-title" title="${safe}">${safe}</div>
      </div>

      <div class="c-circle-head-spacer" aria-hidden="true"></div>
    </header>
  `;
}

function dayPillHTML(dk) {
  const dow = escapeHTML(hebDowFromDateKey(dk));
  return `
    <div class="p-day-head">
      <div class="p-day-when p-day-when--circle" aria-label="יום בשבוע">
        <span class="p-when__dow">${dow}</span>
      </div>
    </div>
  `;
}

function taskCardHTML(t) {
  const time = escapeHTML(t.time || '—');
  const title = escapeHTML(t.title || 'ללא כותרת');

  const descRaw = String(t.description || '').trim();
  const desc = escapeHTML(descRaw);
  const hasDesc = !!descRaw;

  const owner = escapeHTML(t.ownerName || 'משתמש');
  const done = !!t.completed;
  const showDelete = canDeleteTask(t);

  return `
    <article class="p-datask c-taskcard${done ? ' is-done' : ''}"
             data-id="${escapeHTML(t.id)}"
             data-has-desc="${hasDesc ? '1' : '0'}"
             role="listitem">
      <div class="p-time" dir="ltr">${time}</div>

      <div class="p-body">
        <div class="p-title">${title}</div>
      </div>

      <div class="p-actions">
        <button class="p-act p-act--ok" type="button" data-act="toggle" aria-label="בוצע">✓</button>
        <button class="p-act p-act--no" type="button" data-act="delete" aria-label="מחק"
          ${showDelete ? '' : 'disabled aria-disabled="true"'}>✕</button>
      </div>

      <div class="p-desc" hidden>${hasDesc ? desc : ''}</div>

      <div class="c-creator-badge c-creator-badge--pro" title="${owner}">
        <span class="c-creator-name">${owner}</span>
      </div>
    </article>
  `;
}

export function mount(root) {
  try { _unmount?.(); } catch {}
  _unmount = null;

  document.body.setAttribute('data-view', 'circle-day');

  const host = ensureHost(root);
  host.innerHTML = '';

  const ac = new AbortController();
  const { signal } = ac;

  let { categoryId, circleName, dateKey } = readCircleCtx();
  if (!isValidDateKey(dateKey)) dateKey = keyOf(new Date());

  try { localStorage.setItem('selectedDate', dateKey); } catch {}

  const shell = document.createElement('section');
  shell.className = 'circle-view circle-day-view';
  shell.innerHTML = `
    ${headerHTML(circleName)}
    ${dayPillHTML(dateKey)}

    <div class="circle-list" role="list" aria-label="משימות">
      <div class="c-empty" data-role="empty" hidden>אין משימות ליום זה</div>
      <div class="circle-items" data-role="items"></div>
    </div>
  `;
  host.appendChild(shell);

  const emptyEl = shell.querySelector('[data-role="empty"]');
  const itemsEl = shell.querySelector('[data-role="items"]');

  let disposed = false;
  let unsub = () => {};
  const openSet = new Set(); // taskIds whose description is open

  // close-animation: only apply [hidden] after transition completes
  function setDescOpen(card, isOpen) {
    const hasDesc = card.getAttribute('data-has-desc') === '1';
    if (!hasDesc) return;

    const desc = card.querySelector('.p-desc');
    if (!desc) return;

    card.classList.toggle('is-open', isOpen);

    if (isOpen) {
      desc.removeAttribute('hidden');
      return;
    }

    const myId = card.getAttribute('data-id') || '';
    window.setTimeout(() => {
      if (!myId) return;
      const stillHere = itemsEl.querySelector(`.c-taskcard[data-id="${CSS.escape(myId)}"]`);
      if (!stillHere) return;
      if (stillHere.classList.contains('is-open')) return; // reopened
      const d = stillHere.querySelector('.p-desc');
      if (d) d.setAttribute('hidden', '');
    }, 190);
  }

  function applyOpenState() {
    itemsEl.querySelectorAll('.c-taskcard').forEach((card) => {
      const id = card.getAttribute('data-id');
      if (!id) return;
      setDescOpen(card, openSet.has(id));
    });
  }

  function render(list) {
    if (disposed) return;

    const arr = Array.isArray(list) ? list : [];
    if (!arr.length) {
      itemsEl.innerHTML = '';
      emptyEl.hidden = false;
      return;
    }

    emptyEl.hidden = true;
    itemsEl.innerHTML = arr.map(taskCardHTML).join('');
    applyOpenState();
  }

  function resubscribe() {
    try { unsub?.(); } catch {}

    if (!categoryId || !isValidDateKey(dateKey)) {
      render([]);
      return;
    }

    unsub = subscribeCircleTasksByDate(categoryId, dateKey, (items) => {
      if (disposed) return;
      render(items);
    });
  }

  // one delegated click handler for everything inside the view
  shell.addEventListener('click', async (e) => {
    const back = e.target?.closest?.('[data-act="back"]');
    if (back) {
      backToPrivateSameView();
      return;
    }

    const btn = e.target?.closest?.('[data-act]');
    const card = e.target?.closest?.('.c-taskcard');
    if (!card) return;

    const id = card.getAttribute('data-id');
    if (!id) return;

    // Card click (not a button): toggle description
    if (!btn) {
      const hasDesc = card.getAttribute('data-has-desc') === '1';
      if (!hasDesc) return;

      if (openSet.has(id)) {
        openSet.delete(id);
        setDescOpen(card, false);
      } else {
        openSet.add(id);
        setDescOpen(card, true);
      }
      return;
    }

    const act = btn.getAttribute('data-act');

    if (act === 'toggle') {
      e.preventDefault();
      e.stopPropagation();

      const next = !card.classList.contains('is-done');
      card.classList.toggle('is-done', next);

      if (next) {
        const r = btn.getBoundingClientRect();
        fxConfetti(r.left + r.width / 2, r.top + r.height / 2, { count: 32, ms: 1100 });
        bumpTaskCounter?.(-1);
      }

      try {
        await setCircleTaskCompleted(id, next);
      } catch (err) {
        card.classList.toggle('is-done', !next);
        console.warn('[circle-day] set completed failed', err);
      }
      return;
    }

    if (act === 'delete') {
      e.preventDefault();
      e.stopPropagation();
      if (btn.disabled) return;

      try {
        await fxInkDelete(card);
        await deleteCircleTask(id);
        bumpTaskCounter?.(-1);
      } catch (err) {
        console.warn('[circle-day] delete failed', err);
      }
    }
  }, { signal });

  // Period nav (prev/next/today)
  const onPeriodNav = (ev) => {
    const dir = ev?.detail;
    if (dir !== 'prev' && dir !== 'next' && dir !== 'today') return;

    if (dir === 'today') dateKey = keyOf(new Date());
    else dateKey = addDays(dateKey, dir === 'next' ? 1 : -1);

    try { localStorage.setItem('selectedDate', dateKey); } catch {}

    const pill = shell.querySelector('.p-day-when--circle .p-when__dow');
    if (pill) pill.textContent = hebDowFromDateKey(dateKey);

    resubscribe();
  };
  document.addEventListener('period-nav', onPeriodNav, { signal });

  resubscribe();

  _unmount = () => {
    disposed = true;
    try { unsub?.(); } catch {}
    ac.abort();
    host.innerHTML = '';
  };

  return _unmount;
}

export function unmount() {
  try { _unmount?.(); } catch {}
  _unmount = null;
}

export default { mount, unmount };
