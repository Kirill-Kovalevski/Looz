// /src/pages/circle-month.js
// Circle Month — identical grid logic to private month, but derives counts from circleTasks.
// Hardened:
// - Uses shared circle header (.c-circle-head) and wrapper (.circle-view)
// - Single delegated click handler (no handlers attached inside render)
// - AbortController + unmount/cleanup to prevent “ghost UI” bugs

import { subscribeCircleTasksByMonth } from '../services/circleTasks.service.js';
import { getDailyWeather, weatherCodeToKind } from '../services/weather.service.js';

const HEB_DAYS = ['א','ב','ג','ד','ה','ו','ש'];
const HEB_MONTHS = [
  'ינואר','פברואר','מרץ','אפריל','מאי','יוני',
  'יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'
];

const pad2 = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const monthKeyOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
const TODAY_KEY = keyOf(new Date());

const escapeHTML = (s) =>
  String(s || '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m]));

/* ---------- context ---------- */
function parseMaybeJSON(raw) {
  try {
    const x = JSON.parse(raw);
    return x && typeof x === 'object' ? x : null;
  } catch {
    return null;
  }
}

function stripLeadingCircleWord(name) {
  const s = String(name || '').trim();
  if (/^מעגל(\s|$)/.test(s) && s.length > 4) return s.replace(/^מעגל\s+/, '').trim() || 'מעגל';
  return s || 'מעגל';
}

function readCircleContext() {
  const fromStores = (key) =>
    sessionStorage.getItem(key) ||
    localStorage.getItem(key) ||
    null;

  const categoryId =
    fromStores('looz.activeCircleId') ||
    fromStores('circleDay.categoryId') ||
    fromStores('looz.activeCategoryId');

  let circleName =
    fromStores('looz.activeCircleName') ||
    fromStores('circleDay.categoryName') ||
    fromStores('looz.activeCategoryName');

  if (!circleName) {
    const blob =
      fromStores('looz.activeCircle') ||
      fromStores('looz.activeCategory') ||
      fromStores('circleDay.category');
    const obj = blob ? parseMaybeJSON(blob) : null;
    circleName =
      obj?.title ||
      obj?.name ||
      obj?.categoryName ||
      obj?.categoryTitle ||
      null;
  }

  circleName = stripLeadingCircleWord(circleName);
  return { categoryId: String(categoryId || '').trim() || null, circleName: circleName || 'מעגל' };
}

/* ---------- host ---------- */
function ensureHost(root) {
  let host = document.getElementById('viewRoot') || root?.querySelector?.('#viewRoot');
  if (!host) {
    host = document.createElement('section');
    host.id = 'viewRoot';
    root.appendChild(host);
  }
  return host;
}

/* ---------- shell view-switch highlight ---------- */
function markShellActive(viewKey) {
  const wanted =
    viewKey === 'circle-day' ? 'יום' :
    viewKey === 'circle-week' ? 'שבוע' :
    viewKey === 'circle-month' ? 'חודש' :
    null;

  if (!wanted) return;

  const nodes = Array.from(document.querySelectorAll('button, a'));
  const targets = nodes.filter((el) => {
    const t = (el.textContent || '').trim();
    return t === 'יום' || t === 'שבוע' || t === 'חודש';
  });

  targets.forEach((el) => {
    const t = (el.textContent || '').trim();
    el.classList.toggle('looz-view-active', t === wanted);
    if (t === wanted) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
}

/* ---------- weather pref ---------- */
function readWeatherPref() {
  return (
    localStorage.getItem('weatherEnabled') === '1' ||
    localStorage.getItem('weatherOn') === '1' ||
    localStorage.getItem('showWeather') === '1' ||
    localStorage.getItem('monthWeather') === '1'
  );
}

/* ---------- month helpers ---------- */
function monthTitle(d) {
  return `${HEB_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function buildMonthCells(base) {
  const y = base.getFullYear();
  const m = base.getMonth();
  const first = new Date(y, m, 1);
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const lead = first.getDay(); // 0=Sun

  const cells = Array(lead).fill(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(y, m, d));

  while (cells.length % 7 !== 0) cells.push(null);
  while (cells.length < 42) cells.push(null);

  return cells;
}

/* ---------- weather SVG (unchanged) ---------- */
function weatherSVG(kind) {
  const baseCloud = `
    <path
      d="M10 19h12.5c2.6 0 4.5-1.8 4.5-4.2 0-2.2-1.5-3.9-3.7-4.1-.4-3-2.8-5.2-5.9-5.2-2.7 0-5 1.7-5.7 4.1C9 9.7 7 11.3 7 13.7 7 16 8.7 19 10 19z"
      fill="#E6EDF5"
      stroke="#D3DFEB"
      stroke-width="0.8"
    />`;

  switch (kind) {
    case 'sun':
      return `
        <div class="p-weather p-weather--sun" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="4.5" fill="#FFD166" />
            <g stroke="#FFD166" stroke-width="1.2" stroke-linecap="round">
              <line x1="12" y1="2" x2="12" y2="5" />
              <line x1="12" y1="19" x2="12" y2="22" />
              <line x1="2"  y1="12" x2="5"  y2="12" />
              <line x1="19" y1="12" x2="22" y2="12" />
              <line x1="4.7" y1="4.7" x2="6.5" y2="6.5" />
              <line x1="17.5" y1="17.5" x2="19.3" y2="19.3" />
              <line x1="4.7" y1="19.3" x2="6.5" y2="17.5" />
              <line x1="17.5" y1="6.5" x2="19.3" y2="4.7" />
            </g>
          </svg>
        </div>`;
    case 'partly':
      return `
        <div class="p-weather p-weather--partly" aria-hidden="true">
          <svg viewBox="0 0 32 24">
            <circle cx="11" cy="9" r="4" fill="#FFD166" />
            ${baseCloud}
          </svg>
        </div>`;
    case 'cloud':
      return `
        <div class="p-weather p-weather--cloud" aria-hidden="true">
          <svg viewBox="0 0 32 24">
            ${baseCloud}
          </svg>
        </div>`;
    case 'rain':
      return `
        <div class="p-weather p-weather--rain" aria-hidden="true">
          <svg viewBox="0 0 32 28">
            ${baseCloud}
            <line x1="13" y1="18.5" x2="13" y2="23"   stroke="#4A93FF" stroke-width="1.3" stroke-linecap="round" />
            <line x1="18" y1="18.5" x2="18" y2="23.5" stroke="#4A93FF" stroke-width="1.3" stroke-linecap="round" />
          </svg>
        </div>`;
    case 'rain-heavy':
      return `
        <div class="p-weather p-weather--rainheavy" aria-hidden="true">
          <svg viewBox="0 0 32 30">
            ${baseCloud}
            <line x1="12" y1="18.5" x2="12" y2="24" stroke="#337BFF" stroke-width="1.3" stroke-linecap="round" />
            <line x1="16" y1="18.5" x2="16" y2="24" stroke="#337BFF" stroke-width="1.3" stroke-linecap="round" />
            <line x1="20" y1="18.5" x2="20" y2="24" stroke="#337BFF" stroke-width="1.3" stroke-linecap="round" />
          </svg>
        </div>`;
    case 'snow':
      return `
        <div class="p-weather p-weather--snow" aria-hidden="true">
          <svg viewBox="0 0 32 30">
            ${baseCloud}
            <circle cx="13" cy="21"   r="1.1" fill="#C5D9FF" />
            <circle cx="18" cy="22.5" r="1.1" fill="#C5D9FF" />
          </svg>
        </div>`;
    default:
      return '';
  }
}

/* ---------- state ---------- */
let anchor = new Date();
let weatherByDate = {};
let weatherOn = false;

let tasks = [];
let unsub = null;

let _unmount = null;

/* ---------- derive counts ---------- */
function deriveCountsFromTasks(list) {
  const m = new Map();
  for (const t of list || []) {
    const dk = String(t?.dateKey || '').slice(0, 10);
    if (!dk) continue;
    if (t.completed) continue;
    m.set(dk, (m.get(dk) || 0) + 1);
  }
  return m;
}

/* ---------- shared circle header (identical to circle-week/day) ---------- */
function headerHTML(circleName) {
  const safe = escapeHTML(stripLeadingCircleWord(circleName));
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
        <div class="c-circle-title">${safe}</div>
      </div>

      <div class="c-circle-head-spacer" aria-hidden="true"></div>
    </header>
  `;
}

function renderCell(d, counts) {
  if (!d) return `<div class="p-cell p-cell--dim" aria-hidden="true"></div>`;

  const dk = keyOf(d);
  const isToday = dk === TODAY_KEY;
  const cnt = counts.get(dk) || 0;

  const w = weatherByDate[dk];
  const kind = w ? weatherCodeToKind(w.code, w.rainProb) : null;
  const tMax = w?.tMax;

  const weatherBlock = weatherOn
    ? (kind ? weatherSVG(kind) : `<div class="p-weather p-weather--empty" aria-hidden="true"></div>`)
    : '';

  const tempBlock = weatherOn && typeof tMax === 'number'
    ? `<span class="p-temp">${Math.round(tMax)}°</span>`
    : '';

  return `
    <button class="p-cell${isToday ? ' p-cell--today' : ''}${weatherOn ? ' p-cell--weather' : ''}"
            data-date="${escapeHTML(dk)}"
            role="gridcell"
            aria-label="יום ${d.getDate()} - ${cnt} משימות">
      ${weatherBlock}
      ${tempBlock}
      <span class="p-cell__num">${d.getDate()}</span>
      <span class="p-count${cnt > 0 ? ' has' : ''}">${cnt}</span>
    </button>
  `;
}

function render(host) {
  const { circleName } = readCircleContext();
  const mk = monthKeyOf(anchor);
  const counts = deriveCountsFromTasks(tasks);
  const cells = buildMonthCells(anchor);

  host.innerHTML = `
    <section class="circle-view circle-month-view" aria-label="תצוגת חודש למעגל">
      ${headerHTML(circleName || 'מעגל')}

      <div class="c-circle-subbar">
        <div class="c-circle-subline">
          <span class="c-circle-subkey" data-role="monthTitle">${escapeHTML(monthTitle(anchor))}</span>
        </div>
      </div>

      <section class="p-monthwrap" aria-label="תצוגת חודש">
        <div class="p-monthcard" data-month="${escapeHTML(mk)}">
          <header class="p-monthhead">
            <div class="p-monthtitle">${escapeHTML(monthTitle(anchor))}</div>
          </header>

          <div class="p-weekbar" aria-hidden="true">
            ${HEB_DAYS.map((d) => `<span class="p-wday">${d}</span>`).join('')}
          </div>

          <div class="p-monthgrid" role="grid">
            ${cells.map((d) => renderCell(d, counts)).join('')}
          </div>
        </div>
        <div class="p-bottompad" aria-hidden="true"></div>
      </section>
    </section>
  `;

  markShellActive('circle-month');
}

async function fetchWeatherAndRender(host) {
  try {
    weatherByDate = (await getDailyWeather()) || {};
  } catch (err) {
    console.warn('[circle-month] weather fetch failed', err);
    weatherByDate = {};
  }
  render(host);
}

function resubscribeMonth(host) {
  const { categoryId } = readCircleContext();
  const mk = monthKeyOf(anchor);

  try { unsub?.(); } catch {}
  unsub = null;
  tasks = [];

  if (!categoryId) {
    render(host);
    return;
  }

  unsub = subscribeCircleTasksByMonth(categoryId, mk, (list) => {
    tasks = Array.isArray(list) ? list : [];
    render(host);
  });
}

function backToPrivateSameView() {
  location.hash = '#/month';
}

export function mount(root) {
  try { _unmount?.(); } catch {}
  _unmount = null;

  document.body.setAttribute('data-view', 'circle-month');
  const host = ensureHost(root);
  host.innerHTML = '';

  const ac = new AbortController();
  const { signal } = ac;

  weatherOn = readWeatherPref();

  // Single delegated click handler (NO render-time listener)
  host.addEventListener('click', (e) => {
    const back = e.target.closest?.('[data-act="back"]');
    if (back) {
      backToPrivateSameView();
      return;
    }

    const cell = e.target.closest?.('.p-cell[data-date]');
    if (!cell) return;

    const dk = cell.getAttribute('data-date');
    if (!dk) return;

    try { localStorage.setItem('selectedDate', dk); } catch {}
    location.hash = '#/circle-day';
  }, { signal });

  const onPeriod = (e) => {
    const dir = e.detail;
    const y = anchor.getFullYear();
    const m = anchor.getMonth();

    if (dir === 'prev') anchor = new Date(y, m - 1, 1);
    if (dir === 'next') anchor = new Date(y, m + 1, 1);
    if (dir === 'today') anchor = new Date();

    resubscribeMonth(host);
    render(host);
    if (weatherOn) fetchWeatherAndRender(host);
  };

  const onWeatherPref = (e) => {
    weatherOn = !!e.detail?.enabled;
    const isThisView = document.body.getAttribute('data-view') === 'circle-month';
    if (!isThisView) return;

    if (weatherOn) fetchWeatherAndRender(host);
    else {
      weatherByDate = {};
      render(host);
    }
  };

  document.addEventListener('period-nav', onPeriod, { signal });
  document.addEventListener('weather-pref-changed', onWeatherPref, { signal });

  resubscribeMonth(host);
  render(host);
  if (weatherOn) fetchWeatherAndRender(host);

  _unmount = () => {
    try { unsub?.(); } catch {}
    unsub = null;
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
