/**
 * The deposit page. A request is saved on the server and reaches the admin panel;
 * after the admin checks the receipt, the points are added to the player's balance.
 */
import { CURRENCIES, methodSpec } from '../shared/deposits.js';
import { DEMO, api } from '../util.js';

const $ = (selector) => document.querySelector(selector);
const dialog = $('#pay');
const form = dialog.querySelector('form');
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const money = (amount) => number.format(amount / 100);
const STATUS = { pending: 'قيد المراجعة', approved: 'مقبول', rejected: 'مرفوض' };
let method, limits, timer, receipt = '', accounts = {};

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
      ? `${STATUS.approved} +${number.format(r.points / 100)} نقطة`
      : STATUS[r.status] ?? r.status;
    meta.append(date, ' ', status);
    item.append(name, meta);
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
}

function open(tile) {
  method = tile.dataset.method;
  limits = CURRENCIES[methodSpec(method).currency];
  form.reset();
  receipt = '';
  $('#preview').hidden = true;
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
  dialog.showModal();
  dialog.scrollTop = 0;
}

/** Turns the chosen picture into a small JPEG data URL the server can keep. */
function shrink(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, 900 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = [0.75, 0.6, 0.45, 0.35].map((quality) => canvas.toDataURL('image/jpeg', quality)).find((d) => d.length <= 700_000);
      if (data) resolve(data);
      else reject(new Error('صورة الوصل كبيرة جدًا. اختر صورة أصغر'));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('تعذر قراءة صورة الوصل'));
    };
    image.src = url;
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

$('#receipt').addEventListener('change', async ({ target }) => {
  const file = target.files[0];
  receipt = '';
  $('#preview').hidden = true;
  $('.error').textContent = '';
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    $('.error').textContent = 'اختر صورة للوصل';
    target.value = '';
    return;
  }
  try {
    receipt = await shrink(file);
    $('#preview').src = receipt;
    $('#preview').hidden = false;
  } catch (error) {
    $('.error').textContent = error.message;
    target.value = '';
  }
});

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
    toast('أُرسل الطلب إلى الإدارة. تُضاف النقاط بعد المراجعة');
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
  } catch (error) {
    if (error.status === 401) return location.replace('login.html?next=deposit.html');
    return notice(error.message);
  }
  await load().catch((error) => notice(error.message));
}

boot();
