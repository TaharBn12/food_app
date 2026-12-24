import { html } from '../util.js';
import { state } from '../state.js';
import { start } from '../shell.js';

start({
  parent: 'menu',
  live: true,
      render: () => html`<section class="panel prose"><p dir="auto">${state.site.info || 'هدف بت موقع توقعات رياضية. الأرصدة والإيداعات بالدينار الجزائري.'}</p></section>
    <p class="note">هل صار التوقع عادة تقلقك أو تخسر فيها مالًا في مواقع أخرى؟ التحدث مع شخص تثق به أو مع مختص خطوة أولى جيدة.</p>`,
});
