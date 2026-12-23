import { html, points, shortDate } from './util.js';
import { icon } from './icons.js';

export const STATUS = { open: 'قيد الانتظار', won: 'رابح', lost: 'خاسر', void: 'مُلغى' };
export const title = (b) => (b.selections.length > 1 ? `تراكمي (${b.selections.length})` : 'توقع فردي');
export const head = (b) => html`<span class="disc bet-icon ${b.status}">${icon(b.selections.length > 1 ? 'stack' : 'ticket')}</span>
  <span><small><bdi dir="ltr">${shortDate(b.created_at)}</bdi> · رقم ${b.id}</small><strong>${title(b)}</strong></span>`;
export const figures = (b) => html`<dl><dt>السعر</dt><dd>${b.odds.toFixed(2)}</dd><dt>المبلغ</dt><dd>${points(b.stake)}</dd>
  <dt>${b.status === 'open' ? 'العائد المحتمل' : 'العائد'}</dt><dd>${points(b.status === 'open' ? Math.floor(b.stake * b.odds + 1e-6) : b.payout)}</dd>
  <dt>الحالة</dt><dd class="st-${b.status}">${STATUS[b.status]}</dd></dl>`;
