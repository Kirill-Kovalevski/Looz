// /src/pages/categories.js
// מעגלים – circles page (chips + modern create + tags dropdown + private members mask)
// Hardened for app architecture:
// - No global document click leak (bind to hostEl, remove on unmount)
// - Debounced search
// - Escape attributes for data-*
// - Keeps circle navigation keys consistent with router + circle task modal

import { auth } from '../core/firebase.js';
import {
  subscribeCategories,
  createOrGetCategory,
  joinCategory,
  leaveCategory,
  deleteOwnedCategory,
  getCategoryMembers,
  getCategoryById,
  searchCategories,
  searchUsersByNamePrefix,
  addUsersToPrivateCategory,
  getPopularTags,
  subscribeCircleMessages,
  sendCircleMessage,
} from '../services/categories.service.js';

const BODY_CAT_CLASS = 'is-categories-page';

// IMPORTANT: do NOT rely on ellipsis. We’ll wrap.
// Keep input-length cap for data sanity (not for UI ellipsis).
const TITLE_MAX_CHARS = 24;
const MAX_TAGS = 10;

// Fake names for privacy mask
const FAKE_THEMES = [
  {
    title: 'כינויים מומצאים (ברור שמומצאים)',
    list: [
      'קפטן פלאפל',
      'נסיכת בורקס',
      'אביר השניצל',
      'פרופ׳ חומוס',
      'סבתא ספינג׳',
      'הנביא של הפיצוחים',
      'מכשף הטחינה',
      'מלכת הסביח',
      'קוסם הפיתה',
      'דוקטור שקשוקה',
      'מלך הקפה שחור',
      'הג׳ינג׳י מהשוק',
      'האיש עם הסומסום',
      'גברת זעתר',
      'סוכן הלימון',
      'רב-חובל סודה',
    ],
  },
  {
    title: 'כינויים מומצאים בסגנון “רחוב ישראלי”',
    list: [
      'הבחור מהפיצוציה',
      'האגדה מהקיוסק',
      'שומר החנייה',
      'הטוסטוס של העיר',
      'המתופף מהטיילת',
      'המשורר מהתחנה',
      'אלוף הסבבה',
      'מפקד הוואטסאפ',
      'הנינג׳ה של המכולת',
      'רוקסטאר הרמזור',
      'הטכנאי של השכונה',
      'מלכת הבמבה',
      'האחראי על הקרח',
      'מאסטר הגזוז',
      'הקוסם מהאוטובוס',
    ],
  },
];

function pickFakeNames(n = 8) {
  const theme = FAKE_THEMES[Math.floor(Math.random() * FAKE_THEMES.length)];
  const pool = [...theme.list];
  const out = [];
  while (out.length < n && pool.length) {
    const i = Math.floor(Math.random() * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  return { themeTitle: theme.title, names: out };
}

function ensureHost(root) {
  let outer =
    root?.querySelector?.('#viewRoot') || document.getElementById('viewRoot');
  if (!outer) {
    outer = document.createElement('div');
    outer.id = 'viewRoot';
    root.appendChild(outer);
  }
  return outer;
}

let hostEl = null;
let unsubCats = null;

let myCategories = [];
let searchResults = [];

let activeCategory = null;
let activeMembers = [];

let inviteCandidates = [];
let inviteSelected = [];

let activeChatUnsub = null;
let activeChatMsgs = [];

let tagFilter = null;

// Bound handlers for clean unmount
let _onHostClick = null;
let _onSearchInput = null;
let _onSearchClear = null;

function escapeHTML(s) {
  return String(s ?? '').replace(/[&<>"']/g, (m) => {
    const map = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return map[m] || m;
  });
}

// Attribute-safe escaping (same transform is fine for data-* values)
const escAttr = escapeHTML;

function norm(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function clampName(s) {
  return String(s || '').trim().slice(0, TITLE_MAX_CHARS);
}

function isOwnerOf(cat) {
  const u = auth.currentUser;
  return !!u && cat?.ownerId === u.uid;
}

function membershipFor(catId) {
  return myCategories.find((c) => c.id === catId) || null;
}

// deterministic accent class from id
function accentClassFor(id) {
  const s = String(id || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const k = (h % 6) + 1; // 1..6
  return `chip--a${k}`;
}

function formatCount(cat, viewerIsOwner) {
  if (cat.membersPrivate && !viewerIsOwner) return 'פרטי';
  const count = Number(cat.membersCount || 0);
  const max = Number(cat.maxMembers || 0);
  if (max > 0) return `${count}/${max} משתתפים`;
  return `${count} משתתפים`;
}

/* ─────────────────────────────
   Base render
   ───────────────────────────── */

function renderBase() {
  if (!hostEl) return;

  hostEl.innerHTML = `
    <div class="p-categories">
      <header class="cat-head">
        <h1>מעגלים</h1>
        <div class="sub">מצא / צור מעגלים ופעילויות שמתאימות לך</div>
      </header>

      <div class="cat-search-row">
        <div class="cat-search-shell">
          <span class="cat-search-ic">🔎</span>
          <input type="search" dir="rtl" class="cat-search-input"
            placeholder="חיפוש לפי שם… או #תגית"
            data-role="search-input" />
          <button type="button" class="cat-search-clear" data-role="search-clear" aria-label="ניקוי">✕</button>
        </div>
      </div>

      <div class="cat-toolbar">
        <button type="button" class="cat-toolbar-btn cat-toolbar-btn--primary" data-role="open-create">
          + יצירת מעגל
        </button>
        <button type="button" class="cat-toolbar-btn cat-toolbar-btn--ghost" data-role="open-tag-filter">
          פילטר תגיות
        </button>
      </div>

      <section class="cat-section cat-section--search" data-role="search-section" data-has-search="false">
        <div class="cat-section-title">תוצאות חיפוש</div>
        <div class="cat-search-results">
          <div class="chip-grid" data-role="search-list"></div>
        </div>
      </section>

      <section class="cat-section cat-section--owned" data-role="owned-section">
        <div class="cat-section-title">מעגלים שיצרתי</div>
        <div class="chip-grid" data-role="owned-grid"></div>
        <div class="cat-empty" data-role="owned-empty" style="display:none">עדיין לא יצרת מעגלים.</div>
      </section>

      <section class="cat-section cat-section--member" data-role="member-section">
        <div class="cat-section-title">מעגלים שאני משתתף בהם</div>
        <div class="chip-grid" data-role="member-grid"></div>
        <div class="cat-empty" data-role="member-empty" style="display:none">עדיין לא הצטרפת למעגלים.</div>
      </section>
    </div>
  `;
}

function ensureBaseDOM() {
  if (!hostEl) return false;
  const ok =
    hostEl.querySelector('[data-role="owned-grid"]') &&
    hostEl.querySelector('[data-role="member-grid"]') &&
    hostEl.querySelector('[data-role="search-list"]') &&
    hostEl.querySelector('[data-role="search-input"]');
  if (ok) return true;

  renderBase();
  attachEvents();
  return true;
}

/* ─────────────────────────────
   Chips render
   ───────────────────────────── */

function chipInner(cat, viewerIsOwner) {
  const safeName = escapeHTML(clampName(cat.name || ''));
  const ownerLine = escapeHTML(cat.ownerName || 'מארח/ת');
  const cityLine = escapeHTML(cat.city || '');
  const countLine = escapeHTML(formatCount(cat, viewerIsOwner));

  return `
    <div class="chip-main">
      <div class="chip-title">${safeName}</div>
      <div class="chip-sub">
        <div class="chip-sub__creator">${ownerLine}</div>
        <div class="chip-sub__city">${cityLine}</div>
        <div class="chip-sub__count">${countLine}</div>
      </div>
    </div>
  `;
}

function renderChipHTML(cat) {
  const viewerIsOwner = cat.role === 'owner';
  const roleClass = viewerIsOwner ? 'chip--owner' : 'chip--member';
  const accent = accentClassFor(cat.id);

  return `
    <button type="button"
      class="chip ${roleClass} ${accent}"
      data-role="open-category"
      data-id="${escAttr(cat.id)}">
      ${chipInner(cat, viewerIsOwner)}
    </button>
  `;
}

function renderMyCategories() {
  if (!hostEl) return;
  ensureBaseDOM();

  const ownedGrid = hostEl.querySelector('[data-role="owned-grid"]');
  const memberGrid = hostEl.querySelector('[data-role="member-grid"]');
  const ownedEmpty = hostEl.querySelector('[data-role="owned-empty"]');
  const memberEmpty = hostEl.querySelector('[data-role="member-empty"]');

  if (!ownedGrid || !memberGrid || !ownedEmpty || !memberEmpty) return;

  const owned = myCategories.filter((c) => c.role === 'owner');
  const member = myCategories.filter((c) => c.role !== 'owner');

  ownedEmpty.style.display = owned.length ? 'none' : '';
  memberEmpty.style.display = member.length ? 'none' : '';

  ownedGrid.innerHTML = owned.map(renderChipHTML).join('');
  memberGrid.innerHTML = member.map(renderChipHTML).join('');
}

function renderMyCategoriesWithFilter() {
  if (!tagFilter) return renderMyCategories();
  if (!hostEl) return;
  ensureBaseDOM();

  const ownedGrid = hostEl.querySelector('[data-role="owned-grid"]');
  const memberGrid = hostEl.querySelector('[data-role="member-grid"]');
  const ownedEmpty = hostEl.querySelector('[data-role="owned-empty"]');
  const memberEmpty = hostEl.querySelector('[data-role="member-empty"]');

  if (!ownedGrid || !memberGrid || !ownedEmpty || !memberEmpty) return;

  const owned = myCategories.filter(
    (c) => c.role === 'owner' && (c.tags || []).includes(tagFilter)
  );
  const member = myCategories.filter(
    (c) => c.role !== 'owner' && (c.tags || []).includes(tagFilter)
  );

  ownedEmpty.style.display = owned.length ? 'none' : '';
  memberEmpty.style.display = member.length ? 'none' : '';

  ownedGrid.innerHTML = owned.map(renderChipHTML).join('');
  memberGrid.innerHTML = member.map(renderChipHTML).join('');
}

/* ─────────────────────────────
   Search results — chip style + ONLY JOIN BUTTON
   ───────────────────────────── */

function renderSearchResults() {
  if (!hostEl) return;
  ensureBaseDOM();

  const section = hostEl.querySelector('[data-role="search-section"]');
  const list = hostEl.querySelector('[data-role="search-list"]');
  if (!section || !list) return;

  const has = searchResults.length > 0;
  section.dataset.hasSearch = has ? 'true' : 'false';
  if (!has) {
    list.innerHTML = '';
    return;
  }

  list.innerHTML = searchResults
    .map((c) => {
      const mem = membershipFor(c.id);
      const viewerIsOwner = isOwnerOf(c);
      const accent = accentClassFor(c.id);

      if (mem) {
        const merged = { ...c, role: mem.role };
        const roleClass = mem.role === 'owner' ? 'chip--owner' : 'chip--member';
        return `
          <button type="button"
            class="chip ${roleClass} ${accent}"
            data-role="open-category"
            data-id="${escAttr(c.id)}">
            ${chipInner(merged, mem.role === 'owner')}
          </button>
        `;
      }

      return `
        <div class="chip chip--search ${accent}" data-role="open-category" data-id="${escAttr(c.id)}">
          ${chipInner(c, viewerIsOwner)}
          <button type="button" class="chip-join-btn" data-role="join-category" data-id="${escAttr(c.id)}">
            הצטרפות
          </button>
        </div>
      `;
    })
    .join('');
}

/* ─────────────────────────────
   Details modal + chat
   ───────────────────────────── */

function closeDetailsModal({ keepState = false } = {}) {
  const existing = document.querySelector('.cat-details-modal');
  if (existing) existing.remove();

  if (!keepState) {
    activeCategory = null;
    activeMembers = [];
  }
}

function closeChatModal() {
  const existing = document.querySelector('.cat-chat-modal');
  if (existing) existing.remove();
  if (activeChatUnsub) {
    activeChatUnsub();
    activeChatUnsub = null;
  }
  activeChatMsgs = [];
}

function renderChatModal(cat) {
  closeChatModal();

  const modal = document.createElement('div');
  modal.className = 'cat-chat-modal';
  modal.innerHTML = `
    <div class="cat-chat-backdrop" data-role="close-chat"></div>
    <article class="cat-chat-card">
      <header class="cat-chat-head">
        <button class="cat-chat-x" type="button" data-role="close-chat">✕</button>
        <div class="cat-chat-title">צ׳אט · ${escapeHTML(clampName(cat.name || ''))}</div>
        <span></span>
      </header>

      <div class="cat-chat-list" data-role="chat-list"></div>

      <form class="cat-chat-compose" data-role="chat-form">
        <input class="cat-chat-input" dir="rtl" maxlength="420"
          placeholder="כתוב הודעה…"
          data-role="chat-input" />
        <button class="cat-chat-send" type="submit" aria-label="שליחה">➤</button>
      </form>
    </article>
  `;

  const listEl = modal.querySelector('[data-role="chat-list"]');

  function paint() {
    const me = auth.currentUser?.uid;
    listEl.innerHTML = (activeChatMsgs || [])
      .map((m) => {
        const mine = m.senderUid === me;
        return `
          <div class="chat-bubble ${mine ? 'is-mine' : ''}">
            <div class="chat-meta">${escapeHTML(m.senderName || 'משתמש')}</div>
            <div class="chat-text">${escapeHTML(m.text || '')}</div>
          </div>
        `;
      })
      .join('');
    listEl.scrollTop = listEl.scrollHeight;
  }

  activeChatUnsub = subscribeCircleMessages(cat.id, (rows) => {
    activeChatMsgs = rows || [];
    paint();
  });

  modal.addEventListener('click', (ev) => {
    const t = ev.target;
    if (t.matches('[data-role="close-chat"],.cat-chat-backdrop')) closeChatModal();
  });

  modal
    .querySelector('[data-role="chat-form"]')
    .addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const input = modal.querySelector('[data-role="chat-input"]');
      const text = input.value.trim();
      if (!text) return;

      try {
        await sendCircleMessage(cat.id, text);
        input.value = '';
      } catch (e) {
        console.warn('[chat] send failed', e);
        alert('לא ניתן לשלוח הודעה כרגע.');
      }
    });

  document.body.appendChild(modal);
}

function renderDetailsModal() {
  if (!activeCategory) return;

  const cat = activeCategory;
  const mem = membershipFor(cat.id);
  const viewerIsOwner = isOwnerOf(cat);
  const viewerIsMember = !!mem;

  const countLine = formatCount(cat, viewerIsOwner);

  const tags = Array.isArray(cat.tags) ? cat.tags : [];
  const tagsHTML = tags.length
    ? `<div class="cat-details-tags">${tags
        .map((t) => `<span class="cat-details-tag">#${escapeHTML(t)}</span>`)
        .join('')}</div>`
    : '';

  let membersHTML = '';
  let membersTitle = 'משתתפים';

  if (cat.membersPrivate && !viewerIsOwner) {
    membersTitle = 'משתתפים (מוסתר)';
    const count = Math.max(3, Math.min(10, Number(cat.membersCount || 0) || 6));
    const fake = pickFakeNames(count);
    membersHTML = `
      <div class="cat-private-note">
        <strong>שימו לב:</strong> השמות כאן הם <strong>כינויים מומצאים</strong> כדי לשמור על פרטיות המשתתפים.
        (${escapeHTML(fake.themeTitle)})
      </div>
      <ul class="cat-details-members">
        ${fake.names
          .map((nm) => `
            <li class="cat-details-member">
              <span class="cat-details-member-name">${escapeHTML(nm)}</span>
              <span class="cat-details-member-role">כינוי</span>
            </li>`)
          .join('')}
      </ul>
    `;
  } else {
    const rows = (activeMembers || []).filter((m) => m.role !== 'owner');
    membersHTML = `
      <ul class="cat-details-members">
        ${
          rows.length
            ? rows
                .map((m) => `
          <li class="cat-details-member">
            <span class="cat-details-member-name">${escapeHTML(m.displayName || 'משתתף/ת')}</span>
            <span class="cat-details-member-role">משתתף/ת</span>
          </li>`)
                .join('')
            : `<li class="cat-details-member"><span>אין משתתפים נוספים כרגע.</span></li>`
        }
      </ul>
    `;
  }

  const modal = document.createElement('div');
  modal.className = 'cat-details-modal';
  modal.innerHTML = `
    <div class="cat-details-backdrop" data-role="close"></div>
    <article class="cat-details-card ${accentClassFor(cat.id)}">
      <header class="cat-details-head">
        <button class="cat-details-x" type="button" data-role="close">✕</button>
        <h2 class="cat-details-title">${escapeHTML(clampName(cat.name || ''))}</h2>

        <button class="cat-details-chat" type="button" data-role="open-chat" aria-label="צ׳אט מעגל">
          <span class="cat-details-chat-ico" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" focusable="false" aria-hidden="true">
              <path d="M20 4H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h3v3l4-3h9a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"
                fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
              <path d="M7 9h10M7 12h7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            </svg>
          </span>
        </button>
      </header>

      <div class="cat-details-sub">
        מנוהל על ידי <span class="cat-details-owner-name">${escapeHTML(cat.ownerName || 'מארח/ת')}</span>
      </div>

      <div class="cat-details-sub">
        עיר: <span class="cat-details-city">${escapeHTML(cat.city || '')}</span>
      </div>

      <div class="cat-details-count">
        <span class="cat-details-count-number">${escapeHTML(countLine)}</span>
        ${cat.isPrivate ? ' · מעגל פרטי' : ''}
        ${cat.membersPrivate ? ' · משתתפים מוסתרים' : ''}
      </div>

      ${tagsHTML}

      ${cat.description ? `<p class="cat-details-desc">${escapeHTML(cat.description)}</p>` : ''}

      <h3 class="cat-details-sec-title">${membersTitle}</h3>
      ${membersHTML}

      <div class="cat-details-actions">
        ${
          viewerIsMember
            ? `<button type="button" class="c-btn c-btn--primary" data-role="open-circle-day">משימות מעגל</button>`
            : `<button type="button" class="c-btn c-btn--primary" data-role="join-current">הצטרפות למעגל</button>`
        }

        ${
          viewerIsOwner
            ? `<button type="button" class="c-btn c-btn--ghost" data-role="delete-current">מחיקת המעגל</button>`
            : viewerIsMember
            ? `<button type="button" class="c-btn c-btn--ghost" data-role="leave-current">עזיבת המעגל</button>`
            : `<button type="button" class="c-btn c-btn--ghost" data-role="close">סגירה</button>`
        }
      </div>

      ${
        viewerIsOwner
          ? `<div class="cat-details-warning">
              יוצר/ת המעגל לא יכול/ה “לעזוב”. למחיקה — השתמש/י בכפתור מחיקה.
            </div>`
          : ''
      }
    </article>
  `;

  closeDetailsModal({ keepState: true });
  document.body.appendChild(modal);

  modal.addEventListener('click', async (ev) => {
    const t = ev.target;

    if (t.matches('.cat-details-backdrop,[data-role="close"],.cat-details-x')) {
      closeDetailsModal();
      return;
    }

    if (t.closest('[data-role="open-chat"]')) {
      if (!viewerIsMember) {
        alert('כדי לפתוח צ׳אט, צריך להצטרף למעגל.');
        return;
      }
      renderChatModal(cat);
      return;
    }

    if (t.closest('[data-role="open-circle-day"]')) {
      // Bullet-proof: set BOTH category + circle keys (views + create modal rely on these)
      try {
        sessionStorage.setItem('circleDay.categoryId', cat.id);
        sessionStorage.setItem('circleDay.categoryName', cat.name || '');

        sessionStorage.setItem('looz.activeCategoryId', cat.id);
        sessionStorage.setItem('looz.activeCategoryName', cat.name || '');

        sessionStorage.setItem('looz.activeCircleId', cat.id);
        sessionStorage.setItem('looz.activeCircleName', cat.name || '');

        sessionStorage.setItem(
          'looz.activeCircle',
          JSON.stringify({ id: cat.id, name: cat.name || '', title: cat.name || '' })
        );
      } catch {}

      closeDetailsModal();
      location.hash = '#/circle-day';
      return;
    }

    if (t.closest('[data-role="join-current"]')) {
      try {
        await joinCategory(cat.id);
        await openCategoryById(cat.id);
      } catch (e) {
        console.warn('[join-current] failed', e);
        alert(e.code === 'FULL' ? 'המעגל מלא.' : 'לא ניתן להצטרף כרגע.');
      }
      return;
    }

    if (t.closest('[data-role="leave-current"]')) {
      if (!confirm('לעזוב את המעגל?')) return;
      try {
        await leaveCategory(cat.id);
        closeDetailsModal();
      } catch (e) {
        console.warn('[leave] failed', e);
        alert(
          e.code === 'OWNER_CANNOT_LEAVE'
            ? 'יוצר/ת לא יכול/ה לעזוב.'
            : 'לא ניתן לעזוב כרגע.'
        );
      }
      return;
    }

    if (t.closest('[data-role="delete-current"]')) {
      if (!confirm('למחוק את המעגל? פעולה זו בלתי הפיכה.')) return;
      try {
        await deleteOwnedCategory(cat.id);
        closeDetailsModal();
      } catch (e) {
        console.warn('[delete] failed', e);
        alert('לא ניתן למחוק כרגע.');
      }
      return;
    }
  });
}

/* ─────────────────────────────
   Open category
   ───────────────────────────── */

async function openCategoryById(id) {
  if (!id) return;

  let cat =
    myCategories.find((c) => c.id === id) ||
    searchResults.find((c) => c.id === id) ||
    null;

  try {
    const fresh = await getCategoryById(id);
    if (fresh) cat = { ...(cat || {}), ...fresh };
  } catch (e) {
    console.warn('[getCategoryById] failed', e);
  }
  if (!cat) return;

  activeCategory = { ...cat };

  try {
    activeMembers = await getCategoryMembers(id);
  } catch (e) {
    console.warn('[getCategoryMembers] failed', e);
    activeMembers = [];
  }

  renderDetailsModal();

  setTimeout(async () => {
    try {
      const fresh = await getCategoryById(id);
      if (!fresh) return;
      activeCategory = { ...activeCategory, ...fresh };
      renderDetailsModal();
    } catch {}
  }, 650);
}

/* ─────────────────────────────
   Tag filter modal
   ───────────────────────────── */

function closeTagFilterModal() {
  const m = document.querySelector('.cat-tagfilter-modal');
  if (m) m.remove();
}

async function openTagFilterModal() {
  closeTagFilterModal();

  let tags = [];
  try {
    tags = await getPopularTags(24);
  } catch {
    tags = [];
  }

  const modal = document.createElement('div');
  modal.className = 'cat-tagfilter-modal';
  modal.innerHTML = `
    <div class="cat-tagfilter-backdrop" data-role="close-tagfilter"></div>
    <article class="cat-tagfilter-card">
      <header class="cat-tagfilter-head">
        <button class="cat-tagfilter-x" type="button" data-role="close-tagfilter">✕</button>
        <div class="cat-tagfilter-title">סינון לפי תגית</div>
        <button class="cat-tagfilter-clear" type="button" data-role="clear-tagfilter">נקה</button>
      </header>

      <div class="cat-tagfilter-body">
        <div class="cat-tagfilter-hint">בחר/י תגית — נסנן גם את “המעגלים שלי” וגם חיפוש.</div>
        <div class="cat-tagfilter-chips" data-role="tagfilter-chips">
          ${
            tags.length
              ? tags
                  .map((t) =>
                    `<button type="button" class="chip-tagpick" data-tag="${escAttr(t)}">#${escapeHTML(t)}</button>`
                  )
                  .join('')
              : `<div class="cat-empty">אין עדיין תגיות פופולריות.</div>`
          }
        </div>
      </div>
    </article>
  `;

  modal.addEventListener('click', (ev) => {
    const t = ev.target;

    if (t.matches('[data-role="close-tagfilter"],.cat-tagfilter-backdrop')) {
      closeTagFilterModal();
      return;
    }

    if (t.matches('[data-role="clear-tagfilter"]')) {
      tagFilter = null;
      renderMyCategoriesWithFilter();
      renderSearchResults();
      closeTagFilterModal();
      return;
    }

    const btn = t.closest('.chip-tagpick');
    if (btn) {
      tagFilter = btn.getAttribute('data-tag');
      renderMyCategoriesWithFilter();
      renderSearchResults();
      closeTagFilterModal();
    }
  });

  document.body.appendChild(modal);
}

/* ─────────────────────────────
   Create modal — UX stack + tag dropdown + invite search
   ───────────────────────────── */

function openCreateModal() {
  inviteCandidates = [];
  inviteSelected = [];

  const modal = document.createElement('div');
  modal.className = 'cat-create-modal';
  modal.innerHTML = `
    <div class="cat-create-backdrop" data-role="close-create"></div>
    <article class="cat-create-card">
      <header class="cat-create-head">
        <h2 class="cat-create-title">יצירת מעגל</h2>
        <button class="cat-create-x" type="button" data-role="close-create">✕</button>
      </header>

      <form class="cat-create-form" data-role="create-form">

        <div class="f-row">
          <div class="f-field">
            <label class="f-label">שם המעגל <span class="req">*</span></label>
            <input class="f-input" dir="rtl" maxlength="${TITLE_MAX_CHARS}" data-role="field-name" />
            <div class="cat-create-hint">עד ${TITLE_MAX_CHARS} תווים.</div>
          </div>

          <div class="f-field">
            <label class="f-label">עיר <span class="req">*</span></label>
            <input class="f-input" dir="rtl" data-role="field-city" placeholder="למשל: אשדוד / קרית אונו" />
            <div class="cat-create-hint">עיר עוזרת למצא מעגלים לידך.</div>
          </div>
        </div>

        <div class="f-card">
          <div class="f-field f-field--inline">
            <span class="f-label">מעגל פרטי (הצטרפות בהזמנה בלבד)</span>
            <button type="button" class="c-toggle" data-role="field-isPrivate" aria-label="private toggle"></button>
          </div>

          <div class="f-field f-field--inline">
            <span class="f-label">הסתרת שמות המשתתפים (לא־בעלים)</span>
            <button type="button" class="c-toggle" data-role="field-membersPrivate" aria-label="members private toggle"></button>
          </div>

          <div class="cat-create-hint">במעגל פרטי — התיאור לא חובה.</div>
        </div>

        <div class="f-field">
          <label class="f-label">תיאור (חובה במעגל ציבורי)</label>
          <textarea class="f-textarea" dir="rtl" maxlength="220" data-role="field-desc"
            placeholder="כמה מילים מה עושים כאן, למי זה מתאים, שעות/ימים אם יש…"></textarea>
          <div class="f-charrow">
            <span>מקס׳ 220 תווים</span>
            <span class="f-charrow-count" data-role="desc-count">0/220</span>
          </div>
        </div>

        <div class="f-field">
          <label class="f-label">תגיות</label>

          <div class="tagselect" data-role="tagselect">
            <button type="button" class="tagselect-btn" data-role="open-tag-dd">
              הוסף תגיות
              <span class="tagselect-caret">▾</span>
            </button>

            <div class="tagselect-chips" data-role="tag-chips"></div>

            <div class="tagselect-dd" data-role="tag-dd" aria-hidden="true">
              <div class="tagselect-dd-head">
                <input class="tagselect-input" dir="rtl" data-role="tag-input" placeholder="חיפוש/הוספת תגית…" />
                <button type="button" class="tagselect-close" data-role="close-tag-dd">✕</button>
              </div>
              <div class="tagselect-dd-body" data-role="tag-suggestions"></div>
              <div class="tagselect-dd-foot">
                <div class="tagselect-hint">Enter להוספה · עד ${MAX_TAGS} תגיות</div>
              </div>
            </div>
          </div>
        </div>

        <div class="f-field">
          <label class="f-label">מקסימום משתתפים (לא חובה)</label>
          <input class="f-input" dir="rtl" inputmode="numeric" data-role="field-max" />
          <div class="cat-create-hint">השאר ריק אם אין גבול.</div>
        </div>

        <div class="f-field">
          <label class="f-label">הזמנת משתתפים לפי שם (אופציונלי)</label>
          <input class="f-input" dir="rtl" data-role="invite-search" placeholder="התחל להקליד…" />
          <div class="cat-invite-list" data-role="invite-selected"></div>
          <div class="cat-invite-results" data-role="invite-results"></div>
        </div>

        <div class="cat-error" data-role="error" style="display:none"></div>

        <div class="cat-create-actions">
          <button type="submit" class="c-btn c-btn--primary">שמירה</button>
        </div>
      </form>
    </article>
  `;

  const dd = modal.querySelector('[data-role="tag-dd"]');
  const openDdBtn = modal.querySelector('[data-role="open-tag-dd"]');
  const closeDdBtn = modal.querySelector('[data-role="close-tag-dd"]');
  const tagInput = modal.querySelector('[data-role="tag-input"]');
  const sugEl = modal.querySelector('[data-role="tag-suggestions"]');
  const chipEl = modal.querySelector('[data-role="tag-chips"]');

  const errBox = modal.querySelector('[data-role="error"]');
  const descEl = modal.querySelector('[data-role="field-desc"]');
  const descCount = modal.querySelector('[data-role="desc-count"]');
  const isPrivateToggle = modal.querySelector('[data-role="field-isPrivate"]');

  let tags = [];
  let popular = [];

  (async () => {
    try {
      popular = await getPopularTags(24);
    } catch {
      popular = [];
    }
    paintSuggestions('');
  })();

  function paintChips() {
    chipEl.innerHTML = tags
      .map((t) => `
        <button type="button" class="tagchip" data-tag="${escAttr(t)}">
          <span>#${escapeHTML(t)}</span><span class="tagchip-x">✕</span>
        </button>
      `)
      .join('');
  }

  function addTag(raw) {
    const cleaned = norm(
      String(raw || '')
        .replace(/^#/, '')
        .replace(/[^\p{L}\p{N}_-]+/gu, '')
        .slice(0, 24)
    );
    if (!cleaned) return;
    if (tags.includes(cleaned)) return;
    if (tags.length >= MAX_TAGS) return;
    tags.push(cleaned);
    paintChips();
    paintSuggestions(tagInput.value.trim());
  }

  function removeTag(t) {
    tags = tags.filter((x) => x !== t);
    paintChips();
    paintSuggestions(tagInput.value.trim());
  }

  function paintSuggestions(q) {
    const qn = norm(q).replace(/^#/, '');
    const list = (popular || [])
      .map((x) => String(x || '').trim())
      .filter(Boolean)
      .filter((x) => !tags.includes(norm(x)))
      .filter((x) => (qn ? norm(x).includes(qn) : true))
      .slice(0, 18);

    const extra = qn && !tags.includes(qn) ? [qn] : [];
    const merged = [...new Set([...extra, ...list])].slice(0, 18);

    sugEl.innerHTML = merged.length
      ? merged
          .map((t) => `
            <button type="button" class="tagpick" data-role="pick-tag" data-tag="${escAttr(norm(t))}">
              #${escapeHTML(norm(t))}
            </button>
          `)
          .join('')
      : `<div class="tagempty">אין הצעות כרגע.</div>`;
  }

  function positionDD() {
    const r = openDdBtn.getBoundingClientRect();
    const width = Math.max(260, Math.min(r.width, 420));
    const gap = 10;
    let left = r.left;
    let top = r.bottom + gap;

    left = Math.max(12, Math.min(left, window.innerWidth - width - 12));

    const estHeight = 320;
    if (top + estHeight > window.innerHeight - 12) {
      top = Math.max(12, r.top - gap - estHeight);
    }

    dd.style.width = `${width}px`;
    dd.style.left = `${left}px`;
    dd.style.top = `${top}px`;
  }

  function openDD() {
    positionDD();
    dd.setAttribute('aria-hidden', 'false');
    dd.classList.add('is-open');
    setTimeout(() => tagInput.focus(), 0);
  }

  function closeDD() {
    dd.setAttribute('aria-hidden', 'true');
    dd.classList.remove('is-open');
  }

  const onReflow = () => {
    if (dd.classList.contains('is-open')) positionDD();
  };
  window.addEventListener('resize', onReflow);
  window.addEventListener('scroll', onReflow, true);

  const close = () => {
    try {
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    } catch {}
    modal.remove();
  };

  openDdBtn.addEventListener('click', openDD);
  closeDdBtn.addEventListener('click', closeDD);

  chipEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.tagchip');
    if (!btn) return;
    const t = btn.getAttribute('data-tag');
    if (t) removeTag(t);
  });

  sugEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-role="pick-tag"]');
    if (!btn) return;
    const t = btn.getAttribute('data-tag');
    if (t) addTag(t);
  });

  tagInput.addEventListener('input', () => paintSuggestions(tagInput.value));
  tagInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTag(tagInput.value);
      tagInput.value = '';
      paintSuggestions('');
    }
    if (e.key === 'Escape') closeDD();
    if (e.key === 'Backspace' && !tagInput.value && tags.length) {
      tags.pop();
      paintChips();
      paintSuggestions('');
    }
  });

  descEl.addEventListener('input', () => {
    descCount.textContent = `${descEl.value.length}/220`;
  });

  const inviteInput = modal.querySelector('[data-role="invite-search"]');
  inviteInput.addEventListener('input', async (ev) => {
    const term = ev.target.value.trim();
    if (!term) {
      inviteCandidates = [];
      renderInviteUI(modal);
      return;
    }
    try {
      const results = await searchUsersByNamePrefix(term, 10);
      inviteCandidates = Array.isArray(results) ? results : [];
    } catch (e) {
      console.warn('[invite-search] failed', e);
      inviteCandidates = [];
    }
    renderInviteUI(modal);
  });

  modal.addEventListener('click', (ev) => {
    const t = ev.target;

    if (t.matches('[data-role="close-create"],.cat-create-backdrop')) {
      close();
      return;
    }

    if (t.matches('[data-role="field-isPrivate"],[data-role="field-membersPrivate"]')) {
      t.classList.toggle('is-on');
      return;
    }

    const inviteBtn = t.closest('[data-role="invite-item"]');
    if (inviteBtn) {
      const uid = inviteBtn.getAttribute('data-uid');
      if (!uid) return;
      const userObj = inviteCandidates.find((u) => (u.uid || u.id || u.userId) === uid);
      if (!userObj) return;
      if (!inviteSelected.some((u) => (u.uid || u.id || u.userId) === uid)) {
        inviteSelected.push(userObj);
        renderInviteUI(modal);
      }
      return;
    }

    if (!t.closest('[data-role="tagselect"]') && dd.classList.contains('is-open')) {
      closeDD();
    }
  });

  modal
    .querySelector('[data-role="create-form"]')
    .addEventListener('submit', async (ev) => {
      ev.preventDefault();
      errBox.style.display = 'none';
      errBox.textContent = '';

      const nameRaw = modal.querySelector('[data-role="field-name"]').value.trim();
      const name = clampName(nameRaw);
      const city = modal.querySelector('[data-role="field-city"]').value.trim();
      const description = modal.querySelector('[data-role="field-desc"]').value.trim();
      const maxRaw = modal.querySelector('[data-role="field-max"]').value.trim();
      const isPrivate = isPrivateToggle.classList.contains('is-on');
      const membersPrivate = modal.querySelector('[data-role="field-membersPrivate"]').classList.contains('is-on');

      if (!name) {
        errBox.style.display = '';
        errBox.textContent = 'חובה לתת שם למעגל.';
        return;
      }
      if (!city) {
        errBox.style.display = '';
        errBox.textContent = 'חובה למלא עיר.';
        return;
      }
      if (!isPrivate && !description) {
        errBox.style.display = '';
        errBox.textContent = 'במעגל ציבורי חובה למלא תיאור קצר.';
        return;
      }

      let maxMembers = null;
      if (maxRaw) {
        const n = Number(maxRaw);
        if (!Number.isFinite(n) || n <= 0) {
          errBox.style.display = '';
          errBox.textContent = 'מקסימום משתתפים חייב להיות מספר חיובי.';
          return;
        }
        maxMembers = Math.round(n);
      }

      try {
        const { category } = await createOrGetCategory({
          name,
          city,
          description: description || null,
          isPrivate,
          membersPrivate,
          maxMembers,
          tags,
        });

        const userIds = inviteSelected
          .map((u) => u.uid || u.id || u.userId)
          .filter(Boolean);

        if (category?.id && userIds.length) {
          try {
            await addUsersToPrivateCategory(category.id, userIds);
          } catch (e) {
            console.warn('[addUsersToPrivateCategory] failed', e);
          }
        }

        close();
      } catch (e) {
        console.warn('[create] failed', e);
        errBox.style.display = '';
        errBox.textContent =
          e.code === 'CITY_REQUIRED'
            ? 'חובה למלא עיר.'
            : e.code === 'DESC_REQUIRED_PUBLIC'
            ? 'במעגל ציבורי חובה תיאור.'
            : e.code === 'CATEGORY_LIMIT'
            ? 'הגעת למגבלת יצירת מעגלים.'
            : 'לא ניתן ליצור כרגע. נסה שוב.';
      }
    });

  document.body.appendChild(modal);
  paintChips();
  renderInviteUI(modal);
}

function renderInviteUI(modal) {
  const selectedEl = modal.querySelector('[data-role="invite-selected"]');
  const resultsEl = modal.querySelector('[data-role="invite-results"]');

  selectedEl.innerHTML = inviteSelected
    .map((u) => {
      const uid = u.uid || u.id || u.userId;
      const name = u.displayName || u.email || uid || '';
      return `<button type="button" class="cat-invite-chip" data-uid="${escAttr(uid)}">${escapeHTML(name)} ✕</button>`;
    })
    .join('');

  selectedEl.onclick = (e) => {
    const b = e.target.closest('.cat-invite-chip');
    if (!b) return;
    const uid = b.getAttribute('data-uid');
    inviteSelected = inviteSelected.filter((x) => (x.uid || x.id || x.userId) !== uid);
    renderInviteUI(modal);
  };

  if (!inviteCandidates.length) {
    resultsEl.innerHTML = '';
    return;
  }

  resultsEl.innerHTML = inviteCandidates
    .map((u) => {
      const uid = u.uid || u.id || u.userId;
      const name = u.displayName || u.email || uid || '';
      const already = inviteSelected.some((sel) => (sel.uid || sel.id || sel.userId) === uid);
      return `
        <button type="button" class="cat-invite-result" data-role="invite-item" data-uid="${escAttr(uid)}"
          ${already ? 'disabled' : ''}>
          ${escapeHTML(name)}
        </button>
      `;
    })
    .join('');
}

/* ─────────────────────────────
   Events (scoped to hostEl — no global leaks)
   ───────────────────────────── */

function debounce(fn, delay = 220) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), delay);
  };
}

function attachEvents() {
  if (!hostEl) return;

  // Remove old handlers if base was re-rendered
  detachEvents();

  const searchInput = hostEl.querySelector('[data-role="search-input"]');
  const searchClear = hostEl.querySelector('[data-role="search-clear"]');

  const runSearch = debounce(async (term) => {
    const q = String(term || '').trim();
    if (!q) {
      searchResults = [];
      renderSearchResults();
      return;
    }
    try {
      searchResults = await searchCategories(q, 20);
    } catch (e) {
      console.warn('[search] failed', e);
      searchResults = [];
    }
    renderSearchResults();
  }, 220);

  _onSearchInput = (ev) => runSearch(ev.target.value);
  _onSearchClear = () => {
    if (searchInput) searchInput.value = '';
    searchResults = [];
    renderSearchResults();
  };

  searchInput?.addEventListener('input', _onSearchInput);
  searchClear?.addEventListener('click', _onSearchClear);

  _onHostClick = async (ev) => {
    const t = ev.target;
    const inCats = t.closest('.p-categories');
    if (!inCats) return;

    if (t.closest('[data-role="open-create"]')) {
      openCreateModal();
      return;
    }

    if (t.closest('[data-role="open-tag-filter"]')) {
      openTagFilterModal();
      return;
    }

    const joinBtn = t.closest('[data-role="join-category"]');
    if (joinBtn) {
      ev.stopPropagation();
      const id = joinBtn.getAttribute('data-id');
      if (!id) return;
      try {
        await joinCategory(id);
        await openCategoryById(id);
      } catch (e) {
        console.warn('[join] failed', e);
        alert(e.code === 'FULL' ? 'המעגל מלא.' : 'לא ניתן להצטרף כרגע.');
      }
      return;
    }

    const openBtn = t.closest('[data-role="open-category"]');
    if (openBtn) {
      const id = openBtn.getAttribute('data-id');
      if (id) await openCategoryById(id);
    }
  };

  hostEl.addEventListener('click', _onHostClick);
}

function detachEvents() {
  if (!hostEl) return;

  const searchInput = hostEl.querySelector('[data-role="search-input"]');
  const searchClear = hostEl.querySelector('[data-role="search-clear"]');

  if (_onSearchInput && searchInput) searchInput.removeEventListener('input', _onSearchInput);
  if (_onSearchClear && searchClear) searchClear.removeEventListener('click', _onSearchClear);
  if (_onHostClick) hostEl.removeEventListener('click', _onHostClick);

  _onSearchInput = null;
  _onSearchClear = null;
  _onHostClick = null;
}

/* ─────────────────────────────
   Public lifecycle
   ───────────────────────────── */

export async function mount(root) {
  hostEl = ensureHost(root);
  document.body.classList.add(BODY_CAT_CLASS);

  renderBase();
  attachEvents();

  if (unsubCats) unsubCats();
  unsubCats = subscribeCategories((list) => {
    myCategories = list || [];
    renderMyCategoriesWithFilter();
    renderSearchResults();
  });
}

export function unmount() {
  detachEvents();

  if (unsubCats) {
    unsubCats();
    unsubCats = null;
  }

  closeDetailsModal();
  closeChatModal();
  closeTagFilterModal();

  myCategories = [];
  searchResults = [];
  tagFilter = null;

  if (hostEl) {
    hostEl.innerHTML = '';
    hostEl = null;
  }

  document.body.classList.remove(BODY_CAT_CLASS);
}
