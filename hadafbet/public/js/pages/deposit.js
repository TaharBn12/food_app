/**
 * The deposit page. A request is saved on the server and reaches the admin panel;
 * after the admin checks the receipt, the money is added to the player's balance in DZD.
 */
import { CURRENCIES, USD_TO_DZD, depositCredit, methodSpec } from '../shared/deposits.js';
import { DEMO, api } from '../util.js';

const $ = (selector) => document.querySelector(selector);
const dialog = $('#pay');
const form = dialog.querySelector('form');
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const money = (amount) => number.format(amount / 100);
const STATUS = { pending: 'قيد المراجعة', approved: 'مقبول', rejected: 'مرفوض' };
const MAX_RECEIPT_FILE = 5 * 1024 * 1024;
const IMAGE_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif' };
const pageFile = `${location.pathname.split('/').pop().replace(/\.html$/, '') || 'index'}.html`;
const LAST_METHOD = 'hb_deposit_method';
let method, limits, timer, receipt = '', accounts = {};
const savedMethod = () => { try { return localStorage.getItem(LAST_METHOD) || ''; } catch { return ''; } };
const rememberMethod = (name) => { try { localStorage.setItem(LAST_METHOD, name); } catch { /* storage unavailable */ } };

function toast(text) {
  const box = $('#toast');
  box.textContent = text;
  box.hidePopover?.();
  box.showPopover?.(); // above the open dialog too
  clearTimeout(timer);
  timer = setTimeout(() => box.hidePopover?.(), 2500);
}

function notice(text) {
  const box = $('#notice');
  box.textContent = text;
  box.hidden = !text;
}

function draw(list) {
  $('#requests').hidden = !list.length;
  $('#history').replaceChildren(...list.map((r) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = `${r.method} · ${money(r.amount)} ${CURRENCIES[r.currency].label}`;
    const meta = document.createElement('span');
    const date = document.createElement('bdi');
    date.textContent = new Date(r.created_at).toLocaleDateString('ar-DZ');
    const status = document.createElement('b');
    status.className = `st ${r.status}`;
    status.textContent = r.status === 'approved'
      ? `${STATUS.approved} +${number.format(r.points / 100)} د.ج${r.bonus ? ` (مكافأة +${number.format(r.bonus / 100)} د.ج)` : ''}`
      : STATUS[r.status] ?? r.status;
    meta.append(date, ' ', status);
    item.append(name, meta);
    if (r.status === 'rejected' && r.review_note) {
      const note = document.createElement('small');
      note.className = 'reject-note';
      note.textContent = `سبب الرفض: ${r.review_note}`;
      item.append(note);
    }
    return item;
  }));
}

async function load() {
  const { deposits } = await api('deposits');
  draw(deposits);
  notice('');
}

function pick(amount) {
  $('#amount').value = amount;
  for (const b of dialog.querySelectorAll('.quick button')) b.setAttribute('aria-pressed', b.dataset.amount === String(amount));
  updateCredit();
}

/** Shows the DZD amount that will be added; USD deposits are converted at 1 USD = 200 DZD. */
function updateCredit() {
  const hint = $('#credit-hint');
  if (!hint || !limits) return;
  const spec = methodSpec(method);
  const unit = Number($('#amount').value);
  if (!Number.isFinite(unit) || unit <= 0 || !spec) { hint.textContent = ''; return; }
  const credit = depositCredit(Math.round(unit * 100), spec.currency) / 100;
  hint.textContent = spec.currency === 'USD'
    ? `يُحوَّل المبلغ تلقائيًا: يُضاف ${number.format(credit)} د.ج (1$ = ${USD_TO_DZD} د.ج)`
    : `سيُضاف ${number.format(credit)} د.ج إلى رصيدك`;
  if (spec.currency === 'DZD' && credit > 0) hint.textContent += '، ومكافأة 100% على أول إيداع';
}

function open(tile) {
  method = tile.dataset.method;
  rememberMethod(method);
  limits = CURRENCIES[methodSpec(method).currency];
  form.reset();
  receipt = '';
  $('#preview').hidden = true;
  $('#preview').removeAttribute('src');
  $('.error').textContent = '';
  $('#method').textContent = method;
  $('#min').textContent = `${limits.min} ${limits.label}`;
  $('#max').textContent = `${limits.max} ${limits.label}`;
  const account = accounts[method] ?? '';
  $('#pay-account').textContent = account || '—';
  $('#copy-pay').hidden = !account;
  $('#copy-pay').dataset.copy = account;
  $('#no-account').hidden = Boolean(account);
  dialog.querySelector('.quick').replaceChildren(...limits.quick.map((amount) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.amount = amount;
    b.textContent = amount;
    return b;
  }));
  pick(limits.min);
  updateCredit();
  dialog.showModal();
  dialog.scrollTop = 0;
}

/** Reads the chosen file as a data URL without decoding or changing the picture. */
function readReceipt(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result);
      if (data.startsWith('data:image/')) return resolve(data);
      // Some browsers give no type to phone photos; use the file extension instead.
      const type = IMAGE_TYPES[file.name.split('.').pop().toLowerCase()] ?? 'image/jpeg';
      resolve(`data:${type};base64,${data.slice(data.indexOf(',') + 1)}`);
    };
    reader.onerror = () => reject(new Error('تعذر تحميل صورة الوصل'));
    reader.readAsDataURL(file);
  });
}

document.addEventListener('click', async ({ target }) => {
  const button = target.closest('button');
  if (!button) return;
  if (button.dataset.method) open(button);
  else if (button.dataset.amount) pick(button.dataset.amount);
  else if (button.classList.contains('close')) dialog.close();
  else if (button.dataset.copy) {
    try { await navigator.clipboard.writeText(button.dataset.copy); toast('تم النسخ'); } catch { toast('تعذر النسخ'); }
  } else if (button.id === 'refresh') {
    try { await load(); toast('تم التحديث'); } catch (error) { notice(error.message); }
  }
});

$('#amount').addEventListener('input', (e) => pick(e.target.value));

// The hint follows whatever is typed in the amount field.

$('#receipt').addEventListener('change', async ({ target }) => {
  const file = target.files[0];
  receipt = '';
  $('#preview').hidden = true;
  $('#preview').removeAttribute('src');
  $('.error').textContent = '';
  if (!file) return;
  const isImage = file.type.startsWith('image/') || (!file.type && /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(file.name));
  if (!isImage) {
    $('.error').textContent = 'اختر صورة للوصل';
    target.value = '';
    return;
  }
  if (file.size > MAX_RECEIPT_FILE) {
    $('.error').textContent = 'صورة الوصل أكبر من 5 ميغابايت. اختر صورة أصغر';
    target.value = '';
    return;
  }
  try {
    receipt = await readReceipt(file);
    $('#preview').src = receipt;
    $('#preview').hidden = false;
  } catch (error) {
    $('.error').textContent = error.message;
    target.value = '';
  }
});

$('#preview').addEventListener('error', ({ target }) => { target.hidden = true; });

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  // The server checks the amount, RIP, receipt and transaction id; only the account is known here.
  if (!accounts[method]) {
    $('.error').textContent = 'لم تحدد الإدارة رقم التحويل لهذه الطريقة بعد';
    return;
  }
  const button = form.querySelector('.send');
  button.disabled = true;
  $('.error').textContent = '';
  try {
    await api('deposits', {
      method, amount: Number($('#amount').value), rip: $('#rip').value.trim(), txid: $('#txid').value.trim(), receipt,
    });
    dialog.close();
    toast('أُرسل الطلب إلى الإدارة. تُضاف الأموال بعد المراجعة');
    await load();
  } catch (failure) {
    $('.error').textContent = failure.message;
  } finally {
    button.disabled = false;
  }
});

async function boot() {
  if (DEMO) return notice('الإيداع متاح عند تشغيل الخادم. هذه نسخة تجريبية بلا حساب.');
  try {
    const [{ user }, { site }] = await Promise.all([api('me'), api('site')]);
    accounts = site.depositAccounts ?? {};
    const account = String(user.id);
    $('#account').textContent = account;
    $('#copy-account').dataset.copy = account;
    const last = savedMethod();
    const lastTile = last && [...document.querySelectorAll('button.tile')].find((b) => b.dataset.method === last);
    if (lastTile) {
      lastTile.classList.add('last');
      const hint = $('#last-hint');
      hint.textContent = `آخر طريقة دفع استعملتها: ${last}`;
      hint.hidden = false;
    }
  } catch (error) {
    if (error.status === 401) return location.replace(`login.html?next=${pageFile}`);
    return notice(error.message);
  }
  await load().catch((error) => notice(error.message));
}

boot();
