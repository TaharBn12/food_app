import { html } from '../util.js';
import { gameCards } from '../games.js';
import { start } from '../shell.js';

start({ render: () => html`${gameCards()}` });
