// /src/core/viewRuntime.js
// One canonical view lifecycle controller to guarantee unmount + cleanup.
// Usage: showView('circle-day', mountCircleDay)

let _unmount = null;
let _viewName = '';

export function showView(viewName, mountFn) {
  // Always destroy previous view first
  try { _unmount?.(); } catch (e) { console.warn('[viewRuntime] unmount error', e); }
  _unmount = null;

  _viewName = String(viewName || '');

  // View flags for CSS + consistency
  document.body.dataset.view = _viewName;
  const isCircle = _viewName.startsWith('circle-');
  document.body.classList.toggle('is-circle-section', isCircle);

  // Mount next view and store unmount
  const u = typeof mountFn === 'function' ? mountFn() : null;
  _unmount = typeof u === 'function' ? u : null;
}

export function forceUnmount() {
  try { _unmount?.(); } catch {}
  _unmount = null;
  _viewName = '';
}
