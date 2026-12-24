/**
 * The deposit page as a clickable demo. Nothing is sent anywhere and no points are
 * added: a "request" is only written to this browser's storage.
 */
const KEY = 'hb_deposit_demo';
const $ = (selector) => document.querySelector(selector);
const dialog = $('#pay');
const form = dialog.querySelector('form');
let method, limits, timer;

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; } };
const write = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } };

function toast(text) {
  const box = $('#toast');
  box.textContent = text;
  box.hidePopover?.();
  box.showPopover?.(); // above the open dialog too
  clearTimeout(timer);
  timer = setTimeout(() => box.hidePopover?.(), 2500);
}

function draw() {
  const list = read();
  $('#requests').hidden = !list.length;
  $('#history').replaceChildren(...list.map((r) => {
    const item = document.createElement('li');
    for (const text of [r.method, `${r.amount} ${r.unit}`, new Date(r.at).toLocaleString('ar-DZ'), 'محفوظ محليًا']) {
      const part = document.createElement('bdi');
      part.textContent = text;
      item.append(part);
    }
    return item;
  }));
}

function pick(amount) {
  $('#amount').value = amount;
  for (const b of dialog.querySelectorAll('.quick button')) b.setAttribute('aria-pressed', b.dataset.amount === String(amount));
}

function open(tile) {
  method = tile.dataset.method;
  limits = 'usd' in tile.dataset ? { min: 5, max: 200, unit: '$', quick: [10, 20, 30, 50, 100] } : { min: 500, max: 30000, unit: 'د.ج', quick: [800, 900, 1000, 2000, 5000] };
  form.reset();
  $('#preview').hidden = true;
  $('.error').textContent = '';
  $('#method').textContent = method;
  $('#min').textContent = `${limits.min} ${limits.unit}`;
  $('#max').textContent = `${limits.max} ${limits.unit}`;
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

document.addEventListener('click', async ({ target }) => {
  const button = target.closest('button');
  if (!button) return;
  if (button.dataset.method) open(button);
  else if (button.dataset.amount) pick(button.dataset.amount);
  else if (button.classList.contains('close')) dialog.close();
  else if (button.dataset.copy) {
    try { await navigator.clipboard.writeText(button.dataset.copy); toast('تم النسخ'); } catch { toast('تعذر النسخ'); }
  } else if ('demo' in button.dataset) toast('هذا زر تجريبي، لا توجد جهة اتصال.');
  else if (button.id === 'refresh') { draw(); toast('تم التحديث'); }
  else if (button.id === 'clear') { write([]); draw(); }
});

$('#amount').addEventListener('input', (e) => pick(e.target.value));
$('#receipt').addEventListener('change', ({ target }) => {
  const file = target.files[0];
  $('#preview').hidden = true;
  if (!file?.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = () => { $('#preview').src = reader.result; $('#preview').hidden = false; };
  reader.readAsDataURL(file);
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const amount = Number($('#amount').value);
  const error = !(amount >= limits.min && amount <= limits.max) ? `المبلغ بين ${limits.min} و${limits.max} ${limits.unit}`
    : !/^\d{20}$/.test($('#rip').value) ? 'رقم RIP يتكون من 20 رقمًا'
    : !$('#receipt').files.length ? 'أضف صورة الوصل'
    : !/^\d{12}$/.test($('#txid').value) ? 'معرّف المعاملة يتكون من 12 رقمًا' : '';
  $('.error').textContent = error;
  if (error) return;
  // The account numbers and the picture are checked above and then forgotten.
  const saved = write([{ method, amount, unit: limits.unit, at: Date.now() }, ...read()].slice(0, 10));
  dialog.close();
  draw();
  toast(saved ? 'حُفظ الطلب في هذا الجهاز فقط. لم يُرسل شيء.' : 'التخزين غير متاح في هذا المتصفح.');
});

draw();
