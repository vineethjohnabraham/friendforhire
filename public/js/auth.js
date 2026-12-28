import { $, api, chrome, toast, showFieldError } from './app.js';

await chrome();
const params = new URLSearchParams(location.search);

const login = $('#login-form');
if (login) {
  if (params.get('verify') === 'expired') $('#login-msg').textContent = 'That confirmation link has expired. Log in and we\'ll send a new one.';
  if (params.get('reset') === '1') $('#login-msg').textContent = 'Password changed. Log in with your new one.';
  login.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#login-err').textContent = '';
    try {
      const r = await api('/api/login', { method: 'POST', body: Object.fromEntries(new FormData(login)) });
      location.href = params.get('next')?.startsWith('/') ? params.get('next') : r.next;
    } catch (err) { $('#login-err').textContent = err.message; }
  });
}

const forgot = $('#forgot-form');
forgot?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/forgot', { method: 'POST', body: Object.fromEntries(new FormData(forgot)) });
    forgot.innerHTML = '<p style="font-size:18px">📬 If that email has an account, a reset link is on its way. Check spam too!</p>';
  } catch (err) { toast(err.message, true); }
});

const reset = $('#reset-form');
reset?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/reset', { method: 'POST', body: { t: params.get('t'), password: reset.password.value } });
    location.href = '/login?reset=1';
  } catch (err) { $('#reset-err').textContent = err.message; }
});
