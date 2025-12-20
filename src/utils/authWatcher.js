// /src/utils/authWatcher.js
// Watches Firebase Auth and updates UI-adjacent state.
// Router remains the single source of truth for mounting/unmounting.

import { auth } from '../core/firebase.js';
import { onAuthStateChanged } from 'firebase/auth';
import { resubscribeEventsForUid } from '../utils/events.js';
import { ensureUserProfile } from '../services/users.service.js';

let _booted = false;
let _profileEnsuredForUid = null;

function updateGreetingName(user) {
  let name = 'אורח';

  if (user) {
    if (user.displayName && user.displayName.trim()) {
      name = user.displayName.trim();
    } else if (user.email) {
      const prefix = user.email.split('@')[0];
      if (prefix) name = prefix;
    }
  }

  const greetEl = document.querySelector('.c-greet-name');
  if (greetEl) {
    greetEl.textContent = name;
    greetEl.dataset.name = name;
    greetEl.setAttribute('data-name', name);
  }

  const metaBlock = document.querySelector('.c-meta-block');
  if (metaBlock) {
    metaBlock.dataset.name = name;
    metaBlock.setAttribute('data-name', name);
  }

  try {
    document.body.dataset.userName = name;
    document.body.style.setProperty('--greet-name', `"${name}"`);
  } catch {}
}

function isLoginRoute() {
  return String(location.hash || '').includes('/login');
}

export function initAuthWatcher() {
  if (_booted) return;
  _booted = true;

  onAuthStateChanged(auth, async (user) => {
    console.log('[AuthWatcher] user =', user?.email || 'none');

    updateGreetingName(user);

    // Keep local events bound to current uid (best effort)
    resubscribeEventsForUid().catch(console.warn);

    if (user) {
      try { localStorage.setItem('looz_uid', user.uid); } catch {}

      if (_profileEnsuredForUid !== user.uid) {
        _profileEnsuredForUid = user.uid;
        try { await ensureUserProfile(); }
        catch (e) { console.warn('[AuthWatcher] ensureUserProfile failed', e); }
      }

      // If user is already on login page, restore intended route (if any)
      if (isLoginRoute()) {
        const redirect = sessionStorage.getItem('looz.postLoginRedirect');
        if (redirect) {
          sessionStorage.removeItem('looz.postLoginRedirect');
          location.hash = redirect;
        } else {
          location.hash = '#/week';
        }
      }
    } else {
      try { localStorage.removeItem('looz_uid'); } catch {}
      _profileEnsuredForUid = null;

      // Router will also gate protected routes; we keep this as a hard fallback.
      if (!isLoginRoute()) location.hash = '#/login';
    }
  });
}
