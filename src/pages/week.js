// /src/pages/week.js
// Week view — hardened lifecycle + restores shell padding on unmount

import {
  EVENTS_CHANGED,
  keyOf,
  getEventsByDate,
  completeEvent,
  trashEvent
} from '../utils/events.js';

import {
  fxConfetti,
  fxInkDelete,
  bumpTaskCounter
} from '../utils/effects.js';

const HEB_DAYS = ['א׳','ב׳','ג׳','ד׳','ה׳','ו׳','ש׳'];
const pad2 = n => String(n).padStart(2, '0');

// how much breathing we want under the last row
const WEEK_BOTTOM_GAP_PX = 32;

const escapeHTML = s =>
  String(s || '').replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));

function parseDateKey(dk) {
  const [y, m, d] = String(dk || '').split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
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

function ensureHost(root) {
  let host = document.getElementById('viewRoot') || root.querySelector('#viewRoot');
  if (!host) {
    host = document.createElement('section');
    host.id = 'viewRoot';
    root.appendChild(host);
  }
  return host;
}

// one task card inside the expanded day
const cardHTML = (t) => `
  <article class="p-datask${t.done ? ' is-done' : ''}" data-task data-id="${escapeHTML(t.id)}">
    <div class="p-time" dir="ltr">${escapeHTML(t.time || '—')}</div>
    <div class="p-body">
      <div class="p-title">${escapeHTML(t.title || 'ללא כותרת')}</div>
    </div>
    <div class="p-actions">
      <button class="p-act p-act--ok" type="button" aria-label="בוצע">✓</button>
      <button class="p-act p-act--no" type="button" aria-label="מחק">✕</button>
    </div>
  </article>
`;

const state = {
  cursor: new Date(),
  cleanup: null
};

let _prevShellPaddingBottom = null;
let _prevWrapMarginBottom = null;

function applyWeekBottomBreathing() {
  const shell = document.querySelector('.o-phone');
  if (shell) {
    if (_prevShellPaddingBottom == null) _prevShellPaddingBottom = shell.style.paddingBottom || '';
    const wanted = `calc(${WEEK_BOTTOM_GAP_PX}px + env(safe-area-inset-bottom, 0px))`;
    shell.style.paddingBottom = wanted;
  }

  const wrap = document.querySelector('.p-weekwrap');
  if (wrap) {
    if (_prevWrapMarginBottom == null) _prevWrapMarginBottom = wrap.style.marginBottom || '';
    wrap.style.marginBottom = `${WEEK_BOTTOM_GAP_PX}px`;
  }
}

function restoreWeekBottomBreathing() {
  const shell = document.querySelector('.o-phone');
  if (shell && _prevShellPaddingBottom != null) {
    shell.style.paddingBottom = _prevShellPaddingBottom;
  }
  const wrap = document.querySelector('.p-weekwrap');
  if (wrap && _prevWrapMarginBottom != null) {
    wrap.style.marginBottom = _prevWrapMarginBottom;
  }
  _prevShellPaddingBottom = null;
  _prevWrapMarginBottom = null;
}

function renderDetailInto(row) {
  const k     = row.dataset.date;
  const slot  = row.querySelector('[data-slot]');
  const items = getEventsByDate(k);

  slot.innerHTML = items.length
    ? `<section class="p-dayview" role="region">
         <div class="p-tasklist">
           ${items.map(cardHTML).join('')}
         </div>
       </section>`
    : `<article class="p-empty">אין משימות ליום זה.</article>`;

  const detail = row.querySelector('.w-detail');
  detail.style.maxHeight = (detail.scrollHeight + 12) + 'px';
}

function hookRow(host) {
  host.querySelectorAll('.w-dayrow').forEach((row) => {
    const head   = row.querySelector('.w-rowhead');
    const detail = row.querySelector('.w-detail');
    const slot   = row.querySelector('[data-slot]');
    const k      = row.dataset.date;

    const openRow = () => {
      row.classList.add('is-open');
      head.setAttribute('aria-expanded', 'true');
      detail.hidden = false;
      renderDetailInto(row);
    };

    const closeRow = () => {
      row.classList.remove('is-open');
      head.setAttribute('aria-expanded', 'false');
      detail.hidden = true;
      slot.innerHTML = '';
      detail.style.maxHeight = '0px';
    };

    const toggleOrGoDay = () => {
      if (row.classList.contains('is-open')) {
        try { localStorage.setItem('selectedDate', k); } catch {}
        location.hash = '#/day';
      } else {
        openRow();
      }
    };

    head.addEventListener('click', toggleOrGoDay);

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
    });

    // task actions
    row.addEventListener('click', async (e) => {
      const card = e.target.closest('[data-task]');
      const ok   = e.target.closest('.p-act--ok');
      const no   = e.target.closest('.p-act--no');
      if (!card || (!ok && !no)) return;

      e.preventDefault();
      e.stopPropagation();

      const id = card.getAttribute('data-id');
      if (!id) return;

      if (ok) {
        fxConfetti(e.clientX, e.clientY, { count: 36, ms: 1200 });
        card.classList.add('fx-done');
        bumpTaskCounter?.(-1);
        setTimeout(() => completeEvent(id), 440);
      }

      if (no) {
        await fxInkDelete(card);
        bumpTaskCounter?.(-1);
        setTimeout(() => trashEvent(id), 0);
      }
    });
  });
}

/* ---------- shell view-switch highlight ---------- */
function markShellActive(viewKey) {
  const btns = {
    day: document.querySelector('[data-viewbtn="day"]'),
    week: document.querySelector('[data-viewbtn="week"]'),
    month: document.querySelector('[data-viewbtn="month"]'),
  };

  Object.entries(btns).forEach(([k, el]) => {
    if (!el) return;
    const on = k === viewKey;
    el.classList.toggle('looz-view-active', on);
    el.classList.toggle('is-active', on);
    el.setAttribute('aria-pressed', String(on));
    if (on) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
}

function render(host) {
  const days = buildWeek(state.cursor);

  host.innerHTML = `
    <section class="p-weekwrap" aria-label="תצוגת שבוע">
      <ul class="w-list" role="list">
        ${days.map((d, idx) => {
          const k       = keyOf(d);
          const cnt     = getEventsByDate(k).length;
          const isToday = keyOf(new Date()) === k;
          return `
            <li class="w-dayrow${isToday ? ' w-dayrow--today' : ''}" data-date="${escapeHTML(k)}">
              <header class="w-rowhead" role="button" tabindex="0" aria-expanded="false">
                <span class="w-left">${escapeHTML(HEB_DAYS[idx])}</span>
                <span class="w-count">${cnt}</span>
                <span class="w-right" dir="ltr">${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}</span>
              </header>
              <div class="w-detail" hidden>
                <div class="w-detail__slot" data-slot></div>
              </div>
            </li>
          `;
        }).join('')}
        <li class="w-tailrow" aria-hidden="true" style="height:${WEEK_BOTTOM_GAP_PX}px;"></li>
      </ul>
    </section>
  `;

  hookRow(host);
  applyWeekBottomBreathing();
  markShellActive('week');
}

export function mount(root) {
  document.body.setAttribute('data-view', 'week');
  const host = ensureHost(root);

  try {
    const sel = localStorage.getItem('selectedDate');
    if (sel) state.cursor = parseDateKey(sel);
  } catch {}

  render(host);

  const onPeriod = (e) => {
    const dir = e.detail;
    if (dir === 'prev')  {
      state.cursor = new Date(state.cursor.getFullYear(), state.cursor.getMonth(), state.cursor.getDate() - 7);
    }
    if (dir === 'next')  {
      state.cursor = new Date(state.cursor.getFullYear(), state.cursor.getMonth(), state.cursor.getDate() + 7);
    }
    if (dir === 'today') {
      state.cursor = new Date();
    }
    render(host);
  };

  const onEvents = () => render(host);

  unmount();
  document.addEventListener('period-nav', onPeriod);
  document.addEventListener(EVENTS_CHANGED, onEvents);

  state.cleanup = () => {
    document.removeEventListener('period-nav', onPeriod);
    document.removeEventListener(EVENTS_CHANGED, onEvents);
    restoreWeekBottomBreathing();
  };

  return state.cleanup;
}

export function unmount() {
  try { state.cleanup?.(); } catch {}
  state.cleanup = null;
}

export default { mount, unmount };
