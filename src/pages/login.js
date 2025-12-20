// /src/pages/login.js
// Auth screen with flip (login/register), RTL Hebrew, iPhone 12 Pro layout.

import loginLogo from '../icons/login-logo.png';

import {
  signInEmail,
  signUpEmail,
  signInWithGoogle,
  signInWithFacebook,
  signInWithApple,
} from '../services/auth.service.js';

const $ = (s, r = document) => r.querySelector(s);

function screenHTML() {
  return `
  <main class="auth-screen" dir="rtl" data-mode="login" aria-live="polite">
    <header class="auth-header">
      <button class="brandmark" aria-label="LooZ">
        <img src="${loginLogo}" alt="LooZ" />
      </button>
    </header>

    <div class="auth-card">
      <section class="face face--login" aria-label="התחברות">
        <div class="face-head">
          <h1 class="face-title">התחברות</h1>
        </div>

        <form id="loginForm" class="auth-form" autocomplete="on" novalidate>
          <div class="f-block">
            <label class="f-label"><span>דוא״ל</span></label>
            <input class="f-input" type="email" inputmode="email" name="email"
              placeholder="name@email.com" required />
          </div>

          <div class="f-block">
            <label class="f-label">
              <span>סיסמה</span>
              <button class="forgot-link" type="button" aria-label="שכחתי סיסמה">שכחתי סיסמה</button>
            </label>
            <input class="f-input" type="password" name="password" placeholder="••••••••" required />
          </div>

          <div class="btn-stack">
            <button class="btn btn--main" type="submit">כניסה</button>
            <button id="btnToRegister" class="btn btn--alt" type="button">יצירת חשבון חדש</button>
          </div>

          <div class="social-row" aria-label="התחברות עם ספק חיצוני">
            <button class="social-btn social-btn--google" type="button" aria-label="Google" title="Google"></button>
            <button class="social-btn social-btn--apple" type="button" aria-label="Apple" title="Apple"></button>
            <button class="social-btn social-btn--facebook" type="button" aria-label="Facebook" title="Facebook"></button>
          </div>
        </form>
      </section>

      <section class="face face--register" aria-label="יצירת חשבון">
        <div class="face-head">
          <h1 class="face-title">יצירת חשבון</h1>
        </div>

        <form id="registerForm" class="auth-form" autocomplete="on" novalidate>
          <div class="row-2col">
            <div class="f-block">
              <label class="f-label"><span>שם פרטי</span></label>
              <input class="f-input" type="text" name="fname" required />
            </div>
            <div class="f-block">
              <label class="f-label"><span>שם משפחה</span></label>
              <input class="f-input" type="text" name="lname" required />
            </div>
          </div>

          <div class="f-block">
            <label class="f-label"><span>דוא״ל</span></label>
            <input class="f-input" type="email" inputmode="email" name="email"
              placeholder="name@email.com" required />
          </div>

          <div class="f-block">
            <label class="f-label">
              <span>סיסמה</span>
              <span class="hint">מינ׳ 6 תווים</span>
            </label>
            <input class="f-input" type="password" name="password" placeholder="מינ׳ 6 תווים" minlength="6" required />
          </div>

          <div class="f-block">
            <label class="f-label"><span>אימות סיסמה</span></label>
            <input class="f-input" type="password" name="confirm" placeholder="אימות סיסמה" minlength="6" required />
          </div>

          <div class="btn-stack">
            <button class="btn btn--main" type="submit">יצירת חשבון</button>
            <button id="btnToLogin" class="btn btn--alt" type="button">כבר יש לי חשבון</button>
          </div>

          <div class="social-row" aria-label="הרשמה עם ספק חיצוני">
            <button class="social-btn social-btn--facebook" type="button" aria-label="Facebook" title="Facebook"></button>
            <button class="social-btn social-btn--apple" type="button" aria-label="Apple" title="Apple"></button>
            <button class="social-btn social-btn--google" type="button" aria-label="Google" title="Google"></button>
          </div>
        </form>
      </section>
    </div>
  </main>
  `;
}

function wire(root) {
  const screen = root.querySelector('.auth-screen');
  const loginForm = root.querySelector('#loginForm');
  const registerForm = root.querySelector('#registerForm');

  const onToRegister = () => screen?.setAttribute('data-mode', 'register');
  const onToLogin = () => screen?.setAttribute('data-mode', 'login');

  root.querySelector('#btnToRegister')?.addEventListener('click', onToRegister);
  root.querySelector('#btnToLogin')?.addEventListener('click', onToLogin);

  const brand = root.querySelector('.brandmark');
  const onBrand = () => {
    brand.classList.add('is-tilt');
    setTimeout(() => brand.classList.remove('is-tilt'), 280);
  };
  brand?.addEventListener('pointerdown', onBrand);

  const onForgot = () => alert('נשלח לינק לאיפוס סיסמה (דמו).');
  root.querySelector('.forgot-link')?.addEventListener('click', onForgot);

  const onGoogle = async () => {
    try { await signInWithGoogle(); }
    catch (e) { console.error(e); alert('לא הצלחנו להתחבר עם Google'); }
  };
  const onFacebook = async () => {
    try { await signInWithFacebook(); }
    catch (e) { console.error(e); alert('לא הצלחנו להתחבר עם Facebook'); }
  };
  const onApple = async () => {
    try { await signInWithApple(); }
    catch (e) { console.error(e); alert('לא הצלחנו להתחבר עם Apple'); }
  };

  root.querySelectorAll('.social-btn--google').forEach((btn) => btn.addEventListener('click', onGoogle));
  root.querySelectorAll('.social-btn--facebook').forEach((btn) => btn.addEventListener('click', onFacebook));
  root.querySelectorAll('.social-btn--apple').forEach((btn) => btn.addEventListener('click', onApple));

  const onLoginSubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(loginForm);
    const email = String(data.get('email') || '').trim();
    const pw = String(data.get('password') || '').trim();
    if (!email || !pw) return;

    try { await signInEmail(email, pw); }
    catch (err) { console.error(err); alert('שגיאה בהתחברות.'); }
  };
  loginForm?.addEventListener('submit', onLoginSubmit);

  const onRegisterSubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(registerForm);

    const firstName = String(data.get('fname') || '').trim();
    const lastName = String(data.get('lname') || '').trim();
    const email = String(data.get('email') || '').trim();
    const pw = String(data.get('password') || '').trim();
    const confirm = String(data.get('confirm') || '').trim();

    if (!firstName || !lastName || !email || !pw || !confirm) return;
    if (pw !== confirm) { alert('הסיסמאות לא תואמות'); return; }

    try { await signUpEmail({ firstName, lastName, email, password: pw }); }
    catch (err) { console.error(err); alert('לא הצלחנו ליצור חשבון.'); }
  };
  registerForm?.addEventListener('submit', onRegisterSubmit);

  // return cleanup
  return () => {
    root.querySelector('#btnToRegister')?.removeEventListener('click', onToRegister);
    root.querySelector('#btnToLogin')?.removeEventListener('click', onToLogin);
    brand?.removeEventListener('pointerdown', onBrand);
    root.querySelector('.forgot-link')?.removeEventListener('click', onForgot);

    root.querySelectorAll('.social-btn--google').forEach((btn) => btn.removeEventListener('click', onGoogle));
    root.querySelectorAll('.social-btn--facebook').forEach((btn) => btn.removeEventListener('click', onFacebook));
    root.querySelectorAll('.social-btn--apple').forEach((btn) => btn.removeEventListener('click', onApple));

    loginForm?.removeEventListener('submit', onLoginSubmit);
    registerForm?.removeEventListener('submit', onRegisterSubmit);
  };
}

export function mount(root) {
  document.body.setAttribute('data-view', 'login');
  root.innerHTML = screenHTML();
  return wire(root);
}

export default { mount };
