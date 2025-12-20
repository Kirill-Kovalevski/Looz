// /src/pages/circle-week.js
// Circle Week — private-week behavior, circle data source.
// - Click a day row: expands tasks for that day.
// - Click again (while open): navigates to circle-day for that date.
// - No “no tasks” text (empty slot).
// - Deterministic cleanup (no ghost UI).

import { auth } from '../core/firebase.js';
import {
  subscribeCircleTasksByDate,
  setCircleTaskCompleted,
  deleteCircleTask,
} from '../services/circleTasks.service.js';

import { fxConfetti, fxInkDelete, bumpTaskCounter } from '../utils/effects.js';

let _unmount = null;

const HEB_DAYS = ['א׳','ב׳','ג׳','ד׳','ה׳','ו׳','ש׳'];

const pad2 = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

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

function readCircleCtx() {
  const qs = parseHashQS();

  const cid =
    (qs.get('cid') || '').trim() ||
    (sessionStorage.getItem('looz.activeCircleId') || '').trim() ||
    (sessionStorage.getItem('looz.activeCategoryId') || '').trim() ||
    (localStorage.getItem('looz.activeCategoryId') || '').trim();

  const cnRaw =
    (qs.get('cn') || '').trim() ||
    (sessionStorage.getItem('looz.activeCircleName') || '').trim();

  const cn = stripLeadingCircleWord(cnRaw);

  try {
    if (cid) sessionStorage.setItem('looz.activeCircleId', cid);
    if (cn)  sessionStorage.setItem('looz.activeCircleName', cn);
  } catch {}

  return { categoryId: cid || null, circleName: cn || 'מעגל' };
}

function startOfWeekSun(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - x.getDay());
  return x;
}

function buildWeek(anchor) {
  const a = startOfWeekSun(anchor);
  return Array.from({ length: 7 }, (_, i) =>
    new Date(a.getFullYear(), a.getMonth(), a.getDate() + i)
  );
}

function fmtDM(d) {
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}`;
}

function weekRangeLabel(days) {
  if (!days?.length) return '';
  const a = days[0];
  const b = days[6];
  return `${fmtDM(a)}–${fmtDM(b)}`;
}

function canDeleteTask(task) {
  const uid = auth.currentUser?.uid;
  if (!uid) return false;
  if (task?.ownerUid && task.ownerUid === uid) return true;
  return !!task?.allowMemberDelete;
}

function backToPrivateSameView() {
  location.hash = '#/week';
}

/* IDENTICAL header across circle-day/week/month */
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

      <div class="c-circle-titlewrap">
        <div class="c-circle-title">${safe}</div>
      </div>

      <div class="c-circle-head-spacer" aria-hidden="true"></div>
    </header>
  `;
}

function cardHTML(t) {
  const done = !!t.completed;
  const showDelete = canDeleteTask(t);

  return `
    <article class="p-datask c-taskcard${done ? ' is-done' : ''}" data-task data-id="${escapeHTML(t.id)}">
      <div class="p-time" dir="ltr">${escapeHTML(t.time || '—')}</div>
      <div class="p-body">
        <div class="p-title">${escapeHTML(t.title || 'ללא כותרת')}</div>
      </div>
      <div class="p-actions">
        <button class="p-act p-act--ok" type="button" data-act="toggle" aria-label="בוצע">✓</button>
        <button class="p-act p-act--no" type="button" data-act="delete" aria-label="מחק"
          ${showDelete ? '' : 'disabled aria-disabled="true"'}>✕</button>
      </div>

      <div class="c-creator-badge c-creator-badge--pro" title="${escapeHTML(t.ownerName || 'משתמש')}">
        <span class="c-creator-name">${escapeHTML(t.ownerName || 'משתמש')}</span>
      </div>
    </article>
  `;
}

export function mount(root) {
  try { _unmount?.(); } catch {}
  _unmount = null;

  document.body.setAttribute('data-view', 'circle-week');

  const host = root || document.getElementById('viewRoot') || document.body;
  host.innerHTML = '';

  const ac = new AbortController();
  const { signal } = ac;

  const { categoryId, circleName } = readCircleCtx();

  let cursor = new Date();
  try {
    const sel = localStorage.getItem('selectedDate');
    if (sel) cursor = new Date(`${sel}T00:00:00`);
  } catch {}

  const tasksByDate = new Map(); // dk -> list
  const unsubs = new Map();      // dk -> unsub
  const openSet = new Set();     // dk open rows

  function ensureSub(dk) {
    if (!categoryId) return;
    if (unsubs.has(dk)) return;

    const unsub = subscribeCircleTasksByDate(categoryId, dk, (items) => {
      tasksByDate.set(dk, Array.isArray(items) ? items : []);
      render();
    });

    unsubs.set(dk, unsub);
  }

  function cleanupSubs() {
    for (const [, u] of unsubs) {
      try { u?.(); } catch {}
    }
    unsubs.clear();
    tasksByDate.clear();
  }

  function renderDetailInto(row) {
    const dk = row.dataset.date;
    const slot = row.querySelector('[data-slot]');
    const items = tasksByDate.get(dk) || [];

    if (!items.length) {
      slot.innerHTML = '';
    } else {
      slot.innerHTML = `<section class="p-dayview"><div class="p-tasklist">${items.map(cardHTML).join('')}</div></section>`;
    }

    const detail = row.querySelector('.w-detail');
    const h = detail.scrollHeight;
    detail.style.maxHeight = (h ? (h + 12) : 10) + 'px';
  }

  function hookRows() {
    host.querySelectorAll('.w-dayrow').forEach((row) => {
      const head = row.querySelector('.w-rowhead');
      const detail = row.querySelector('.w-detail');
      const dk = row.dataset.date;

      const openRow = () => {
        openSet.add(dk);
        row.classList.add('is-open');
        head.setAttribute('aria-expanded', 'true');
        detail.hidden = false;
        ensureSub(dk);
        renderDetailInto(row);
      };

      const closeRow = () => {
        openSet.delete(dk);
        row.classList.remove('is-open');
        head.setAttribute('aria-expanded', 'false');
        detail.hidden = true;
        row.querySelector('[data-slot]').innerHTML = '';
        detail.style.maxHeight = '0px';
      };

      const toggleOrGoDay = () => {
        if (row.classList.contains('is-open')) {
          try { localStorage.setItem('selectedDate', dk); } catch {}
          location.hash = '#/circle-day';
        } else {
          openRow();
        }
      };

      head.addEventListener('click', toggleOrGoDay, { signal });

      head.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleOrGoDay();
        }
        if (e.key === 'Escape') {
          if (row.classList.contains('is-open')) {
            e.preventDefault();
            closeRow();
          }
        }
      }, { signal });

      row.addEventListener('click', async (e) => {
        const card = e.target.closest?.('[data-task]');
        const ok = e.target.closest?.('[data-act="toggle"]');
        const del = e.target.closest?.('[data-act="delete"]');
        if (!card || (!ok && !del)) return;

        e.preventDefault();
        e.stopPropagation();

        const id = card.getAttribute('data-id');
        if (!id) return;

        if (ok) {
          const next = !card.classList.contains('is-done');
          card.classList.toggle('is-done', next);
          const r = ok.getBoundingClientRect();
          if (next) fxConfetti(r.left + r.width / 2, r.top + r.height / 2, { count: 30, ms: 1000 });

          try {
            await setCircleTaskCompleted(id, next);
            if (next) bumpTaskCounter?.(-1);
          } catch (err) {
            card.classList.toggle('is-done', !next);
            console.warn('[circle-week] set completed failed', err);
          }
        }

        if (del) {
          if (del.disabled) return;
          try {
            await fxInkDelete(card);
            await deleteCircleTask(id);
            bumpTaskCounter?.(-1);
          } catch (err) {
            console.warn('[circle-week] delete failed', err);
          }
        }
      }, { signal });
    });
  }

  function render() {
    const days = buildWeek(cursor);
    const range = weekRangeLabel(days);

    for (const d of days) ensureSub(keyOf(d));

    host.innerHTML = `
      <section class="circle-view circle-week-view" aria-label="תצוגת שבוע למעגל">
        ${headerHTML(circleName)}

        <div class="c-circle-subbar">
          <div class="c-circle-subline">
            <span class="c-circle-subkey c-circle-subkey--range">${escapeHTML(range)}</span>
          </div>
        </div>

        <section class="p-weekwrap" aria-label="תצוגת שבוע">
          <ul class="w-list" role="list">
            ${days.map((d, idx) => {
              const dk = keyOf(d);
              const list = tasksByDate.get(dk) || [];
              const cnt = list.filter(x => !x?.completed).length;
              const isToday = keyOf(new Date()) === dk;

              return `
                <li class="w-dayrow${isToday ? ' w-dayrow--today' : ''}${openSet.has(dk) ? ' is-open' : ''}"
                    data-date="${escapeHTML(dk)}">
                  <header class="w-rowhead" role="button" tabindex="0" aria-expanded="${openSet.has(dk) ? 'true' : 'false'}">
                    <span class="w-left">${escapeHTML(HEB_DAYS[idx])}</span>
                    <span class="w-count">${cnt}</span>
                    <span class="w-right" dir="ltr">${escapeHTML(fmtDM(d))}</span>
                  </header>
                  <div class="w-detail" ${openSet.has(dk) ? '' : 'hidden'} style="max-height:${openSet.has(dk) ? '999px' : '0px'}">
                    <div class="w-detail__slot" data-slot></div>
                  </div>
                </li>
              `;
            }).join('')}
          </ul>
        </section>
      </section>
    `;

    host.querySelectorAll('.w-dayrow.is-open').forEach((row) => renderDetailInto(row));
    hookRows();
  }

  const onPeriod = (e) => {
    const dir = e.detail;
    if (dir === 'prev')  cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 7);
    if (dir === 'next')  cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 7);
    if (dir === 'today') cursor = new Date();

    openSet.clear();
    cleanupSubs();
    render();
  };

  document.addEventListener('period-nav', onPeriod, { signal });
  host.addEventListener('click', (e) => {
    const back = e.target.closest?.('[data-act="back"]');
    if (back) backToPrivateSameView();
  }, { signal });

  render();

  _unmount = () => {
    document.removeEventListener('period-nav', onPeriod);
    cleanupSubs();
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
