import { byStatus } from '../state.js';
import { byDay, listOr } from '../matches.js';
import { start } from '../shell.js';

start({ live: true, render: () => listOr(byStatus('upcoming'), byDay, 'لا توجد مباريات قادمة حاليًا.') });
