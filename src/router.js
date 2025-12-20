// /src/router.js
// Single source of truth for route -> mount/unmount.
// Fixes:
// - Accepts mount() OR default export as mount
// - Uses returned cleanup function from mount() as primary unmount
// - Guards against async race ("ghost screens") via navigation token

import { auth } from './core/firebase.js';
import { onAuthStateChanged } from 'firebase/auth';

import { mountShell, unmountShell } from './pages/home.js';

const APP_EL_ID = 'app';
const DEFAULT_VIEW_KEY = 'defaultView';

const $app = () => document.getElementById(APP_EL_ID) || document.body;

const ROUTES = new Set([
  'login',
  'day', 'week', 'month',
  'categories', 'social',
  'circle-day', 'circle-week', 'circle-month',
  'profile', 'settings',
]);

const IN_SHELL = new Set([
  'day', 'week', 'month',
  'categories', 'social',
  'circle-day', 'circle-week', 'circle-month',
]);

const PROTECTED = new Set([
  'day', 'week', 'month',
  'categories', 'social',
  'circle-day', 'circle-week', 'circle-month',
  'profile', 'settings',
]);

let _shellMounted = false;
let _current = { key: null, unmount: null };
let _started = false;
let _authed = null;

// navigation token for race-proofing
let _navToken = 0;

function parseHash(h = location.hash) {
  const raw = String(h || '').replace(/^#/, '');
  const clean = raw.startsWith('/') ? raw.slice(1) : raw;
  const [path, queryString = ''] = clean.split('?');
  const key = path || '';
  const params = new URLSearchParams(queryString);
  return { key, params };
}

function normalizeKey(key) {
  const k = String(key || '').trim();
  return k && ROUTES.has(k) ? k : '';
}

function readDefaultPrivateView() {
  try {
    const v = localStorage.getItem(DEFAULT_VIEW_KEY);
    if (v === 'day' || v === 'week' || v === 'month') return v;
  } catch {}
  return 'week';
}

function setBodyRouteState(key) {
  document.body.setAttribute('data-view', key || '');

  if (String(key).startsWith('circle-')) {
    document.body.setAttribute('data-mode', 'circle');
    document.body.classList.add('is-circle-section');
  } else if (IN_SHELL.has(key)) {
    document.body.setAttribute('data-mode', 'private');
    document.body.classList.remove('is-circle-section');
  } else {
    document.body.removeAttribute('data-mode');
    document.body.classList.remove('is-circle-section');
  }
}

function emitRouteEvent() {
  document.dispatchEvent(new CustomEvent('looz:route', { detail: { hash: location.hash } }));
}

function circleHasActiveCategory() {
  const id =
    sessionStorage.getItem('looz.activeCircleId') ||
    sessionStorage.getItem('circleDay.categoryId') ||
    sessionStorage.getItem('looz.activeCategoryId') ||
    localStorage.getItem('circleDay.categoryId') ||
    localStorage.getItem('looz.activeCategoryId') ||
    null;
  return !!String(id || '').trim();
}

async function loadPageModule(key) {
  switch (key) {
    case 'login':        return await import('./pages/login.js');
    case 'settings':     return await import('./pages/settings.js');
    case 'profile':      return await import('./pages/profile.js');

    case 'day':          return await import('./pages/day.js');
    case 'week':         return await import('./pages/week.js');
    case 'month':        return await import('./pages/month.js');

    case 'categories':   return await import('./pages/categories.js');
    case 'social':       return await import('./pages/social.js');

    case 'circle-day':   return await import('./pages/circle-day.js');
    case 'circle-week':  return await import('./pages/circle-week.js');
    case 'circle-month': return await import('./pages/circle-month.js');

    default:             return null;
  }
}

function getShellHost() {
  return document.getElementById('viewRoot') || $app();
}

function isLoggedIn() {
  return !!auth.currentUser;
}

async function hardUnmountCurrent() {
  try { _current.unmount?.(); } catch (e) { console.warn('[router] unmount failed', e); }
  _current = { key: null, unmount: null };
}

function ensureShell() {
  if (_shellMounted) return;
  mountShell($app());
  _shellMounted = true;
}

function teardownShell() {
  if (!_shellMounted) return;
  try { unmountShell(); } catch (e) { console.warn('[router] unmountShell failed', e); }
  $app().innerHTML = '';
  _shellMounted = false;
}

// Resolve mount function from module:
// - prefer named export mount
// - fallback to default export if it's a function
function resolveMount(mod) {
  if (!mod) return null;
  if (typeof mod.mount === 'function') return mod.mount;
  if (typeof mod.default === 'function') return mod.default;
  return null;
}

// Compose unmount:
// - prefer cleanup returned by mount()
// - fallback to named export unmount
function composeUnmount(returnedCleanup, mod) {
  const a = typeof returnedCleanup === 'function' ? returnedCleanup : null;
  const b = typeof mod?.unmount === 'function' ? mod.unmount : null;

  if (a && b && a !== b) {
    return () => {
      try { a(); } catch (e) { console.warn('[router] cleanup(unmount-return) failed', e); }
      try { b(); } catch (e) { console.warn('[router] cleanup(unmount-export) failed', e); }
    };
  }
  return a || b || null;
}

/**
 * apply(hash)
 * - mounts correct view for hash
 * - auth gate
 * - circle guard
 * - race-proof: only latest navigation is allowed to commit DOM
 */
export async function apply(hash = location.hash) {
  const myToken = ++_navToken;

  const { key: rawKey } = parseHash(hash);
  let key = normalizeKey(rawKey);

  // Default route: private week
  if (!key) {
    const def = readDefaultPrivateView();
    location.hash = `#/${def}`;
    return;
  }

  // Auth gate
  if (PROTECTED.has(key) && !isLoggedIn()) {
    if (key !== 'login') {
      try { sessionStorage.setItem('looz.postLoginRedirect', `#/${key}`); } catch {}
    }
    location.hash = '#/login';
    return;
  }

  // Circle guard
  if (String(key).startsWith('circle-') && !circleHasActiveCategory()) {
    location.hash = '#/categories';
    return;
  }

  // Same route: just re-assert body state
  if (_current.key === key) {
    setBodyRouteState(key);
    emitRouteEvent();
    return;
  }

  await hardUnmountCurrent();
  if (myToken !== _navToken) return;

  // shell vs standalone
  if (IN_SHELL.has(key)) ensureShell();
  else teardownShell();

  if (myToken !== _navToken) return;

  setBodyRouteState(key);

  const mod = await loadPageModule(key);
  if (myToken !== _navToken) return;

  const mountFn = resolveMount(mod);
  if (!mountFn) {
    console.warn('[router] missing mount (or default export) for route:', key, mod);
    location.hash = '#/week';
    return;
  }

  const host = IN_SHELL.has(key) ? getShellHost() : $app();

  let returnedCleanup = null;
  try {
    // Allow mount to return a cleanup function (preferred)
    returnedCleanup = await mountFn(host);
  } catch (e) {
    console.error('[router] mount failed for', key, e);
    location.hash = '#/week';
    return;
  }

  if (myToken !== _navToken) {
    // route changed while mounting; immediately cleanup what we just mounted
    try { (typeof returnedCleanup === 'function' ? returnedCleanup : null)?.(); } catch {}
    return;
  }

  _current.key = key;
  _current.unmount = composeUnmount(returnedCleanup, mod);

  emitRouteEvent();
}

export function startRouter() {
  if (_started) return;
  _started = true;

  onAuthStateChanged(auth, (u) => { _authed = !!u; });

  window.addEventListener('hashchange', () => apply(location.hash));

  apply(location.hash);
}
