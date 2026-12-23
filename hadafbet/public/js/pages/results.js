import { byStatus } from '../state.js';
import { byDay, listOr } from '../matches.js';
import { start } from '../shell.js';

start({ live: true, render: () => listOr(byStatus('finished').reverse(), byDay, 'لا توجد نتائج بعد.') });
