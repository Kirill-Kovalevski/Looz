// /src/pages/home.js
// Home shell ONLY: header + dock + greeting + view buttons + period nav + viewRoot + orb.
// Router mounts views into #viewRoot. RTL-first. Hash is source-of-truth.
// Fixes: aria-hidden focus warnings via inert + blur; view switching never "jumps" into circle from non-circle routes.

import logoLight from '../icons/main-logo.png';
import logoDark from '../icons/dark-logo.png';
import lemonIcon from '../icons/lemon-icon.png';

import { initTaskFX } from '../utils/effects.js';
import { auth, db } from '../core/firebase.js';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';

import { searchUsersByPrefix } from '../services/userSearch.service.js';
import { openTaskModal } from '../components/create.js';
import { openCircleTaskModal } from '../components/circleCreate.js';

const APP_BG = '#F5F5F5';
const DEFAULT_VIEW_KEY = 'defaultView'; // private default view key

/* ─────────────────────────────────────────
   One-time FX init (safe)
────────────────────────────────────────── */
if (!window.__taskFxInit) {
  window.__taskFxInit = true;
  const boot = () => initTaskFX(document);
  if (document.readyState !== 'loading') boot();
  else document.addEventListener('DOMContentLoaded', boot, { once: true });
}

/* ─────────────────────────────────────────
   Utils
────────────────────────────────────────── */
function debounce(fn, delay = 200) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), delay);
  };
}

function escapeHTML(s) {
  return String(s ?? '').replace(/[&<>"']/g, (m) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[m] || m;
  });
}

function parseHashRaw(h = location.hash) {
  // "#/circle-day?x=1" => { path: "circle-day", query: "x=1" }
  const raw = String(h || '').replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  return { path: (path || '').trim(), query };
}

function hashRouteKey() {
  const { path } = parseHashRaw();
  return path;
}

function isCircleRouteNow() {
  const key = hashRouteKey();
  return key.startsWith('circle-');
}

function hashViewKey() {
  // returns day|week|month|null from current hash (private or circle)
  const key = hashRouteKey();
  const v = key.startsWith('circle-') ? key.slice('circle-'.length) : key;
  if (v === 'day' || v === 'week' || v === 'month') return v;
  return null;
}

function readDefaultPrivateView() {
  try {
    const v = localStorage.getItem(DEFAULT_VIEW_KEY);
    if (v === 'day' || v === 'week' || v === 'month') return v;
  } catch {}
  return 'week';
}

function navToPrivateView(view) {
  location.hash = `#/${view}`;
}

function navToCircleView(view) {
  location.hash = `#/circle-${view}`;
}

function getActiveCircleContext() {
  const categoryId =
    sessionStorage.getItem('looz.activeCircleId') ||
    sessionStorage.getItem('circleDay.categoryId') ||
    sessionStorage.getItem('looz.activeCategoryId') ||
    localStorage.getItem('circleDay.categoryId') ||
    localStorage.getItem('looz.activeCategoryId') ||
    '';

  const circleName =
    sessionStorage.getItem('looz.activeCircleName') ||
    sessionStorage.getItem('circleDay.categoryName') ||
    localStorage.getItem('circleDay.categoryName') ||
    '';

  return {
    categoryId: String(categoryId || '').trim(),
    circleName: String(circleName || '').trim(),
  };
}

/* ─────────────────────────────────────────
   Greeting name (compatible with authWatcher)
────────────────────────────────────────── */
const LS_PREFIX = 'looz';
const curUid = () => auth.currentUser?.uid || 'guest';
const scopedKey = (k) => `${LS_PREFIX}:${curUid()}:${k}`;

let cachedName = null;

function setCachedName(name) {
  cachedName = name || '';
  try {
    localStorage.setItem(scopedKey('greetName'), cachedName);
  } catch {}
}

function getCachedName() {
  if (cachedName != null) return cachedName;
  try {
    const v = localStorage.getItem(scopedKey('greetName'));
    if (v) {
      cachedName = v;
      return cachedName;
    }
  } catch {}
  cachedName = '';
  return cachedName;
}

function bestNameFromUser(user) {
  if (!user) return 'אורח';
  const dn = (user.displayName || '').trim();
  if (dn) return dn;

  const email = (user.email || '').trim();
  if (email && email.includes('@')) return email.split('@')[0] || 'אורח';

  return 'אורח';
}

function applyGreetingName(name) {
  const el = document.querySelector('.c-greet-name');
  if (!el) return;

  const final = (name || '').trim() || 'אורח';
  el.textContent = final;

  try {
    document.body.dataset.userName = final;
    document.body.style.setProperty('--greet-name', `"${final}"`);
  } catch {}

  el.classList.remove('is-boom');
  void el.offsetWidth;
  el.classList.add('is-boom');
}

async function hydrateNameFromFirestore() {
  const u = auth.currentUser;
  if (!u?.uid || !db) return;

  try {
    const ref = doc(db, 'users', u.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;

    const data = snap.data() || {};
    const first = (data.firstName || '').trim();
    const last = (data.lastName || '').trim();

    let composed = '';
    if (first && last) composed = `${first} ${last.charAt(0)}.`;
    else if (first) composed = first;
    else if (data.displayName) composed = String(data.displayName).trim();

    if (composed) {
      setCachedName(composed);
      applyGreetingName(composed);
    }
  } catch (err) {
    console.warn('[home] hydrateNameFromFirestore failed', err);
  }
}

/* ─────────────────────────────────────────
   Date header
────────────────────────────────────────── */
let headerCursor = new Date();
let _todayTickerT = null;

const pad2 = (n) => String(n).padStart(2, '0');

function insertGershayim(letters) {
  const clean = String(letters).replace(/[\u05F3\u05F4]/g, '');
  const arr = [...clean];
  if (arr.length === 0) return clean;
  if (arr.length === 1) return arr[0] + '\u05F3';
  arr.splice(arr.length - 1, 0, '\u05F4');
  return arr.join('');
}

function toHebrewNumerals(num) {
  const table = [
    '',
    'א','ב','ג','ד','ה','ו','ז','ח','ט','י',
    'יא','יב','יג','יד','טו','טז','יז','יח','יט','כ',
    'כא','כב','כג','כד','כה','כו','כז','כח','כט','ל','לא',
  ];
  const raw = table[num] || String(num);
  return insertGershayim(raw);
}

function toHebrewYear(yearNumber) {
  let result = '';
  let y = Number(yearNumber) || 0;

  if (y >= 5000) {
    result += 'ה';
    y = y % 1000;
  }

  const hundreds = { 400: 'ת', 300: 'ש', 200: 'ר', 100: 'ק' };
  for (const h of [400, 300, 200, 100]) {
    while (y >= h) { result += hundreds[h]; y -= h; }
  }

  if (y === 15) return insertGershayim(result + 'טו');
  if (y === 16) return insertGershayim(result + 'טז');

  const tens = { 90: 'צ', 80: 'פ', 70: 'ע', 60: 'ס', 50: 'נ', 40: 'מ', 30: 'ל', 20: 'כ', 10: 'י' };
  const ones = { 9: 'ט', 8: 'ח', 7: 'ז', 6: 'ו', 5: 'ה', 4: 'ד', 3: 'ג', 2: 'ב', 1: 'א' };

  for (const t of [90, 80, 70, 60, 50, 40, 30, 20, 10]) {
    while (y >= t) { result += tens[t]; y -= t; }
  }
  for (const o of [9, 8, 7, 6, 5, 4, 3, 2, 1]) {
    if (y === o) { result += ones[o]; y = 0; break; }
  }

  return insertGershayim(result);
}

function setHeaderDate(d) {
  headerCursor = new Date(d);

  const gregLine = new Intl.DateTimeFormat('he-IL', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
  }).format(headerCursor);

  const heCal = new Intl.DateTimeFormat('he-IL-u-ca-hebrew', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).formatToParts(headerCursor);

  const dayPart = heCal.find((p) => p.type === 'day');
  const monthPart = heCal.find((p) => p.type === 'month');
  const yearPart = heCal.find((p) => p.type === 'year');

  const dayNum = parseInt(dayPart?.value ?? '1', 10);
  const yearNum = parseInt(yearPart?.value ?? '5780', 10);

  const el = document.querySelector('.c-date');
  if (!el) return;

  el.innerHTML = `
    <div class="c-datewrap" dir="rtl" aria-live="polite">
      <div class="c-date__primary">${escapeHTML(gregLine)}</div>
      <div class="c-date__hebrew">${escapeHTML(toHebrewNumerals(dayNum))} ב${escapeHTML(monthPart?.value || '')} ${escapeHTML(toHebrewYear(yearNum))}</div>
    </div>
  `;
}

function startTodayTicker() {
  if (_todayTickerT) clearTimeout(_todayTickerT);

  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2);
  const ms = next.getTime() - now.getTime();

  _todayTickerT = setTimeout(() => {
    setHeaderDate(new Date());
    startTodayTicker();
  }, ms);
}

/* ─────────────────────────────────────────
   Shell HTML
────────────────────────────────────────── */
function shellHTML() {
  return `
    <main class="o-page">
      <section class="o-phone o-inner">

        <header class="o-header">
          <button class="c-topbtn c-topbtn--accent c-topbtn--settings" aria-label="הגדרות" title="הגדרות">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M12 8a4 4 0 1 1-4 4 4 4 0 0 1 4-4Zm9 4a1 1 0 0 0-.76-1l-2.06-.57a6.93 6.93 0 0 0-.57-1.38l1.2-1.86a1 1 0 0 0-.12-1.26l-1.42-1.42a1 1 0 0 0-1.26-.12l-1.86 1.2a6.93 6.93 0 0 0-1.38-.57L13 3.76A1 1 0 0 0 12 3h-2a1 1 0 0 0-1 .76l-.57 2.06a6.93 6.93 0 0 0-1.38.57l-1.86-1.2a1 1 0 0 0-1.26.12L2.53 7.53a1 1 0 0 0-.12 1.26l1.2 1.86a6.93 6.93 0 0 0-.57 1.38L1 13a1 1 0 0 0-1 1v2a1 1 0 0 0 .76 1l2.06.57a6.93 6.93 0 0 0 .57 1.38l-1.2 1.86a1 1 0 0 0 .12 1.26l1.42 1.42a1 1 0 0 0 1.26.12l1.86-1.2a6.93 6.93 0 0 0 1.38.57L9 23a1 1 0 0 0 1 1h2a1 1 0 0 0 1-.76l.57-2.06a6.93 6.93 0 0 0 1.38-.57l1.86 1.2a1 1 0 0 0 1.26-.12l1.42-1.42a1 1 0 0 0 .12-1.26l-1.2-1.86a6.93 6.93 0 0 0 .57-1.38L23 15a1 1 0 0 0 1-1v-2Z" fill="currentColor"/>
            </svg>
          </button>

          <div class="o-header-center">
            <a class="looz-logo" aria-label="LooZ">
              <img class="brand-logo brand-logo--light" src="${logoLight}" alt="LooZ">
              <img class="brand-logo brand-logo--dark"  src="${logoDark}"  alt="LooZ">
            </a>
          </div>

          <button class="c-topbtn c-topbtn--accent c-topbtn--profile" aria-label="פרופיל" title="פרופיל">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M12 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5Zm0 2c-4.418 0-8 2.239-8 5v1h16v-1c0-2.761-3.582-5-8-5Z" fill="currentColor"/>
            </svg>
          </button>

          <div id="quickDock" class="c-dock" data-role="searchbar" hidden aria-hidden="true" inert>
            <button class="c-dock__side c-dock__left" aria-label="קטגוריות" title="קטגוריות">
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z" fill="currentColor"/>
              </svg>
            </button>

            <label class="c-dock__search" for="lemonSearch">
              <input
                id="lemonSearch"
                type="search"
                inputmode="search"
                placeholder="חפש פעילויות… או משתמשים…"
                autocomplete="off"
              />
            </label>

            <button class="c-dock__side c-dock__right" aria-label="חבר׳ה" title="חבר׳ה">
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 12a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm0 2c-3.31 0-6 1.79-6 4v1h12v-1c0-2.21-2.69-4-6-4Zm7-2a2.5 2.5 0 1 0-2.5-2.5A2.5 2.5 0 0 0 19 12Zm0 2c-1.61 0-3.05.48-4.12 1.28A4.34 4.34 0 0 1 16 18v1h6v-1c0-2.21-2.02-4-3-4ZM5 12a2.5 2.5 0 1 0-2.5-2.5A2.5 2.5 0 0 0 5 12Zm0 2c.98 0 3 1.79 3 4v1H2v-1c0-2.21 1.39-4 3-4Z" fill="currentColor"/>
              </svg>
            </button>
          </div>
        </header>

        <div class="c-lemon-area">
          <button
            id="lemonToggle"
            class="c-lemonbtn c-lemonbtn--wink"
            type="button"
            aria-label="סרגל מהיר"
            aria-expanded="false"
          >
            <span class="c-lemonbtn__mask">
              <span class="c-lemonbtn__inner">
                <img src="${lemonIcon}" alt="" class="c-lemonbtn__img" />
              </span>
            </span>
          </button>
        </div>

        <div class="c-meta-block" style="font-family:'Rubik','Segoe UI',system-ui,sans-serif;text-align:center;">
          <div class="c-date"></div>
          <p class="c-greet">
            <span class="greet-label">ברוכים השבים,</span>
            <span class="c-greet-name"></span>
          </p>
          <p class="c-subgreet">לו״ז מושלם מחכה לך</p>
        </div>

        <nav class="c-view-switch" aria-label="תצוגה">
          <button class="c-headbtn" data-viewbtn="day"   aria-pressed="false">יום</button>
          <button class="c-headbtn" data-viewbtn="week"  aria-pressed="false">שבוע</button>
          <button class="c-headbtn" data-viewbtn="month" aria-pressed="false">חודש</button>
        </nav>

        <div class="c-period-mini">
          <button class="c-pillnav" data-prev  aria-label="קודם">‹</button>
          <button class="c-pillnav c-pillnav--today" data-today aria-label="היום">היום</button>
          <button class="c-pillnav" data-next  aria-label="הבא">›</button>
        </div>

        <section id="viewRoot" class="o-viewroot" aria-live="polite"></section>

        <div id="orb-sentinel" class="c-orb-spacer" aria-hidden="true"></div>

        <div class="c-bottom-cta">
          <button class="c-cta c-cta--bang btn-create-orb" aria-label="צור אירוע"></button>
        </div>
      </section>
    </main>
  `;
}

/* ─────────────────────────────────────────
   Dock results UI
────────────────────────────────────────── */
function createResultsBox(dockEl) {
  let box = dockEl.querySelector('.c-dock__results');
  if (!box) {
    box = document.createElement('div');
    box.className = 'c-dock__results';
    box.hidden = true;
    dockEl.appendChild(box);
  }
  return box;
}

function renderUserResults(container, users) {
  if (!container) return;

  const items = (users || [])
    .map((u) => {
      const uid = u.uid || u.id || u.userId || u.userID || u.docId || u.refId;
      if (!uid) return '';

      const displayName = u.displayName || u.name || uid;
      const username = u.username || u.handle || '';
      const initial = String(displayName).trim().charAt(0).toUpperCase();

      return `
        <button class="c-dock__result" type="button" data-user-id="${escapeHTML(uid)}">
          <span class="c-dock__avatar">
            ${
              u.photoURL
                ? `<img src="${escapeHTML(u.photoURL)}" alt="" />`
                : `<span class="c-dock__avatar-fallback">${escapeHTML(initial)}</span>`
            }
          </span>
          <span class="c-dock__meta">
            <span class="c-dock__name">${escapeHTML(displayName)}</span>
            ${username ? `<span class="c-dock__username">@${escapeHTML(username)}</span>` : ''}
          </span>
        </button>
      `;
    })
    .filter(Boolean)
    .join('');

  if (!items) {
    container.innerHTML = `<div class="c-dock__empty">לא נמצאו משתמשים</div>`;
    container.hidden = false;
    return;
  }

  container.innerHTML = items;
  container.hidden = false;
}

function hideUserResults(container) {
  if (!container) return;
  container.hidden = true;
}

/* ─────────────────────────────────────────
   View buttons state
────────────────────────────────────────── */
function syncViewButtons(rootEl) {
  const v = hashViewKey();

  const setPressed = (btn, on) => {
    if (!btn) return;
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('is-active', !!on);
  };

  setPressed(rootEl.querySelector('[data-viewbtn="day"]'), v === 'day');
  setPressed(rootEl.querySelector('[data-viewbtn="week"]'), v === 'week');
  setPressed(rootEl.querySelector('[data-viewbtn="month"]'), v === 'month');
}

/* ─────────────────────────────────────────
   Period nav dispatch
────────────────────────────────────────── */
function navPeriod(dir) {
  const key = hashRouteKey();
  if (key === 'categories' || key === 'social' || key === 'profile' || key === 'settings') return;

  document.dispatchEvent(new CustomEvent('period-nav', { detail: dir }));

  // keep headerCursor UX aligned with day only
  if (hashViewKey() !== 'day') return;

  if (dir === 'today') {
    setHeaderDate(new Date());
    return;
  }

  const d = new Date(headerCursor);
  d.setDate(d.getDate() + (dir === 'next' ? 1 : -1));
  setHeaderDate(d);
}

/* ─────────────────────────────────────────
   Public mount/unmount
────────────────────────────────────────── */
let _cleanup = null;

export function mountShell(root) {
  root.innerHTML = shellHTML();

  // Inline style injection (keeps “same bg behind logo” rule)
  const styleId = 'home-inline-style-v5';
  if (!document.getElementById(styleId)) {
    const st = document.createElement('style');
    st.id = styleId;
    st.textContent = `
      :root,
      body,
      .o-page,
      .o-phone,
      .o-inner,
      .o-header,
      .c-lemon-area,
      .looz-logo {
        background-color: ${APP_BG};
      }

      .brand-logo { height: 26px; display: block; }
      .brand-logo--dark { display: none; }
      body[data-theme="dark"] .brand-logo--light { display: none; }
      body[data-theme="dark"] .brand-logo--dark  { display: block; }

      .o-header {
        position: relative;
        display: grid;
        grid-template-columns: auto 1fr auto;
        align-items: center;
        padding-inline: 0.6rem;
        padding-top: 0.55rem;
        padding-bottom: 0.4rem;
        column-gap: 0.55rem;
      }

      .o-header .c-dock {
        position: absolute;
        inset-block-start: 0.25rem;
        inset-inline: 0;
        margin-inline: auto;
        inline-size: 100%;
        max-inline-size: 100%;
        z-index: 40;
        transform: translateY(-4px) scale(.97);
        opacity: 0;
        pointer-events: none;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.14);
        backdrop-filter: blur(18px);
        box-shadow:
          0 16px 42px rgba(15, 23, 42, 0.18),
          0 0 0 1px rgba(255, 255, 255, 0.70);
      }
      .o-header .c-dock.is-open {
        opacity: 1;
        transform: translateY(0) scale(1);
        pointer-events: auto;
      }
      body[data-theme="dark"] .o-header .c-dock {
        background-color: rgba(18,18,18,0.58);
        box-shadow: 0 12px 28px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.18);
      }

      .o-header.has-search-open > *:not(#quickDock) {
        pointer-events: none;
        filter: opacity(0.92);
      }

      .c-lemon-area {
        margin-top: 0.25rem;
        display: flex;
        justify-content: center;
        transition: margin-top 0.22s ease;
      }

      @media (prefers-reduced-motion: reduce) {
        * { scroll-behavior: auto !important; }
      }
    `;
    document.head.appendChild(st);
  }

  const ac = new AbortController();
  const { signal } = ac;

  const rootEl = root;

  const lemonBtn = rootEl.querySelector('#lemonToggle');
  const dock = rootEl.querySelector('#quickDock');
  const search = rootEl.querySelector('#lemonSearch');
  const headerEl = rootEl.querySelector('.o-header');
  const leftBtn = rootEl.querySelector('.c-dock__left');
  const rightBtn = rootEl.querySelector('.c-dock__right');

  const dayBtn = rootEl.querySelector('[data-viewbtn="day"]');
  const weekBtn = rootEl.querySelector('[data-viewbtn="week"]');
  const monthBtn = rootEl.querySelector('[data-viewbtn="month"]');

  const prevBtn = rootEl.querySelector('[data-prev]');
  const nextBtn = rootEl.querySelector('[data-next]');
  const todayBtn = rootEl.querySelector('[data-today]');

  const profBtn = rootEl.querySelector('.c-topbtn--profile');
  const setBtn = rootEl.querySelector('.c-topbtn--settings');

  let resultsBox = null;
  let io = null;

  const ensureBlurIfInsideDock = () => {
    try {
      const active = document.activeElement;
      if (active && dock && dock.contains(active)) active.blur();
    } catch {}
  };

  const closeDock = () => {
    if (!lemonBtn || !dock) return;

    ensureBlurIfInsideDock();

    lemonBtn.setAttribute('aria-expanded', 'false');
    headerEl?.classList.remove('has-search-open');
    document.body.classList.remove('has-search-open');

    dock.classList.remove('is-open');
    dock.setAttribute('aria-hidden', 'true');
    dock.setAttribute('inert', '');
    dock.hidden = true;

    if (resultsBox) hideUserResults(resultsBox);
  };

  const openDock = () => {
    if (!lemonBtn || !dock) return;

    lemonBtn.setAttribute('aria-expanded', 'true');
    headerEl?.classList.add('has-search-open');
    document.body.classList.add('has-search-open');

    dock.hidden = false;
    dock.removeAttribute('inert');

    requestAnimationFrame(() => {
      dock.classList.add('is-open');
      dock.setAttribute('aria-hidden', 'false');
      search?.focus({ preventScroll: true });
    });
  };

  const onSwitchView = (view) => {
    // Only go circle-* if CURRENT route is circle-*
    if (isCircleRouteNow()) {
      navToCircleView(view);
      return;
    }
    try { localStorage.setItem(DEFAULT_VIEW_KEY, view); } catch {}
    navToPrivateView(view);
  };

  const onDay = () => onSwitchView('day');
  const onWeek = () => onSwitchView('week');
  const onMonth = () => onSwitchView('month');

  const onPrev = () => navPeriod('prev');
  const onNext = () => navPeriod('next');
  const onToday = () => navPeriod('today');

  const onProfile = () => { location.hash = '#/profile'; };
  const onSettings = () => { location.hash = '#/settings'; };

  const onOpenCategories = (e) => { e?.stopPropagation?.(); closeDock(); location.hash = '#/categories'; };
  const onOpenSocial = (e) => { e?.stopPropagation?.(); closeDock(); location.hash = '#/social'; };

  const onLemonClick = (e) => {
    e.stopPropagation();
    const open = lemonBtn?.getAttribute('aria-expanded') === 'true';
    open ? closeDock() : openDock();
  };

  const onDocKey = (e) => {
    if (e.key === 'Escape' && lemonBtn?.getAttribute('aria-expanded') === 'true') closeDock();
  };

  const onDocClick = (e) => {
    if (!dock || dock.hidden) return;
    if (!dock.contains(e.target) && !lemonBtn.contains(e.target)) closeDock();
  };

  const onRoutePing = () => {
    closeDock();
    syncViewButtons(rootEl);
  };

  // Wire static buttons
  dayBtn?.addEventListener('click', onDay, { signal });
  weekBtn?.addEventListener('click', onWeek, { signal });
  monthBtn?.addEventListener('click', onMonth, { signal });

  prevBtn?.addEventListener('click', onPrev, { signal });
  nextBtn?.addEventListener('click', onNext, { signal });
  todayBtn?.addEventListener('click', onToday, { signal });

  profBtn?.addEventListener('click', onProfile, { signal });
  setBtn?.addEventListener('click', onSettings, { signal });

  // Dock wiring
  if (dock && search && lemonBtn) {
    resultsBox = createResultsBox(dock);

    const runSearch = debounce(async (value) => {
      const term = String(value || '').trim();
      if (!term) {
        hideUserResults(resultsBox);
        return;
      }
      try {
        const users = await searchUsersByPrefix(term);
        renderUserResults(resultsBox, users);
      } catch (e) {
        console.warn('[dock search] failed', e);
        renderUserResults(resultsBox, []);
      }
    }, 220);

    search.addEventListener('input', (e) => runSearch(e.target.value), { signal });
    search.addEventListener('blur', () => setTimeout(() => hideUserResults(resultsBox), 180), { signal });

    dock.addEventListener('click', (e) => {
      const btn = e.target.closest('.c-dock__result');
      if (!btn) return;

      const rawUid = btn.getAttribute('data-user-id');
      const uid = rawUid && rawUid !== 'undefined' && rawUid !== 'null' ? rawUid : null;
      if (!uid) return;

      e.stopPropagation();
      closeDock();
      location.hash = `#/profile?uid=${encodeURIComponent(uid)}`;
    }, { signal });

    lemonBtn.addEventListener('click', onLemonClick, { signal });
    leftBtn?.addEventListener('click', onOpenCategories, { signal });
    rightBtn?.addEventListener('click', onOpenSocial, { signal });

    document.addEventListener('keydown', onDocKey, { signal });
    document.addEventListener('click', onDocClick, { signal });
    document.addEventListener('looz:route', onRoutePing, { signal });

    // Orb (create task): PRIVATE vs CIRCLE based on HASH only
    rootEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.btn-create-orb');
      if (!btn) return;

      const key = hashRouteKey();
      if (key === 'social') return;

      const inCircle = isCircleRouteNow();

      if (inCircle) {
        const dateKey = localStorage.getItem('selectedDate') || null;
        const { categoryId } = getActiveCircleContext();

        if (!categoryId) {
          location.hash = '#/categories';
          return;
        }

        openCircleTaskModal({ categoryId, dateKey });
        return;
      }

      const dk = localStorage.getItem('selectedDate') || '';
      let baseDate = null;
      if (/^\d{4}-\d{2}-\d{2}$/.test(dk)) {
        const [y, m, d] = dk.split('-').map(Number);
        baseDate = new Date(y, m - 1, d);
      }

      openTaskModal(baseDate ? { date: baseDate } : {});
    }, { signal });

    // Greeting boot
    const cached = getCachedName();
    applyGreetingName(cached || bestNameFromUser(auth.currentUser));

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      const nm = bestNameFromUser(user);
      setCachedName(nm);
      applyGreetingName(nm);
      await hydrateNameFromFirestore();
    });

    // Header date
    setHeaderDate(new Date());
    startTodayTicker();

    // Orb visibility via sentinel
    const orbWrap = document.querySelector('.c-bottom-cta');
    const sentinel = document.getElementById('orb-sentinel');

    if (orbWrap && sentinel && 'IntersectionObserver' in window) {
      io = new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting) orbWrap.classList.add('is-visible');
        else orbWrap.classList.remove('is-visible');
      }, { threshold: 0.01 });
      io.observe(sentinel);
    } else {
      orbWrap?.classList.add('is-visible');
    }

    // Initial sync
    syncViewButtons(rootEl);

    // Cleanup
    _cleanup?.();
    _cleanup = () => {
      try { unsubAuth?.(); } catch {}
      if (_todayTickerT) clearTimeout(_todayTickerT);
      _todayTickerT = null;
      try { io?.disconnect?.(); } catch {}
      io = null;
      closeDock();
      ac.abort();
    };
  } else {
    // still keep view-state sane
    syncViewButtons(rootEl);
    _cleanup?.();
    _cleanup = () => { ac.abort(); };
  }
}

export function unmountShell() {
  try { _cleanup?.(); } catch {}
  _cleanup = null;
}
