// /src/components/category.js
// Converts the RIGHT slot inside the search capsule into the green Categories button.
// Keeps alignment by reusing the existing slot.

const CAT_SVG = `
<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
  <g fill="currentColor">
    <circle cx="5"  cy="5"  r="2"></circle>
    <circle cx="12" cy="5"  r="2"></circle>
    <circle cx="19" cy="5"  r="2"></circle>
    <circle cx="5"  cy="12" r="2"></circle>
    <circle cx="12" cy="12" r="2"></circle>
    <circle cx="19" cy="12" r="2"></circle>
    <circle cx="5"  cy="19" r="2"></circle>
    <circle cx="12" cy="19" r="2"></circle>
    <circle cx="19" cy="19" r="2"></circle>
  </g>
</svg>
`;

function findHost(root = document) {
  return (
    root.querySelector('#quickDock[data-role="searchbar"]') ||
    root.querySelector('.p-searchbar, .c-search, .searchbar')
  );
}

function makeButtonLike(el) {
  // Make a non-button act like a button (a11y)
  if (!el) return;
  if (el.tagName?.toLowerCase() !== 'button') {
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
  }
}

export function mountCategoryButton(root = document) {
  const host = findHost(root);
  if (!host) return;

  // Prefer the RIGHT side slot so position matches the original "…" button.
  let sideRight = host.querySelector('.c-dock__side.c-dock__right');

  // If already converted, stop.
  if (sideRight && sideRight.classList.contains('cat-btn')) return;

  // Convert slot in place (keeps spacing, shadows, etc.)
  if (sideRight) {
    sideRight.classList.add('cat-btn');
    makeButtonLike(sideRight);
    sideRight.setAttribute('aria-label', 'קטגוריות');
    sideRight.setAttribute('title', 'קטגוריות');
    sideRight.innerHTML = `<span class="cat-ic">${CAT_SVG}</span>`;
  } else {
    // Fallback: append a new button if markup changed
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'c-dock__side c-dock__right cat-btn';
    btn.setAttribute('aria-label', 'קטגוריות');
    btn.setAttribute('title', 'קטגוריות');
    btn.innerHTML = `<span class="cat-ic">${CAT_SVG}</span>`;
    host.appendChild(btn);
    sideRight = btn;
  }

  // Avoid duplicate listeners if mount runs twice
  if (sideRight.__catBound) return;
  sideRight.__catBound = true;

  const go = () => {
    if (window.location.hash !== '#/categories') {
      window.location.hash = '#/categories';
    } else {
      window.dispatchEvent(new Event('hashchange'));
    }
  };

  sideRight.addEventListener('click', go);
  sideRight.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      go();
    }
  });
}
