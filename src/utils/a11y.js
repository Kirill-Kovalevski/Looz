// /src/utils/a11y.js
export function setInertHidden(el, hidden) {
  if (!el) return;

  const willHide = !!hidden;

  // If something inside is focused, move focus away BEFORE hiding
  if (willHide) {
    const ae = document.activeElement;
    if (ae && el.contains(ae)) {
      try { ae.blur?.(); } catch {}
      try { document.body.focus?.(); } catch {}
    }
  }

  // inert prevents focus and interaction (supported in modern Chromium)
  if (willHide) el.setAttribute('inert', '');
  else el.removeAttribute('inert');

  // aria-hidden for assistive tech
  el.setAttribute('aria-hidden', willHide ? 'true' : 'false');
}
