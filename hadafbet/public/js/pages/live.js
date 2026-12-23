import { byStatus } from '../state.js';
import { byLeague, listOr } from '../matches.js';
import { start } from '../shell.js';

start({ live: true, render: () => listOr(byStatus('live'), byLeague, 'لا توجد مباريات جارية الآن.') });
