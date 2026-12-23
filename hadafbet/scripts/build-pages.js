/**
 * Builds the static site for GitHub Pages into dist/.
 *   BASE_PATH  path the site is served from, e.g. /food_app (only 404.html needs it)
 *   API_URL    address of the server; leave empty for the demo without one
 */
import { cp, readFile, readdir, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const out = new URL('dist/', root);
const base = `/${(process.env.BASE_PATH ?? '').replace(/^\/|\/$/g, '')}/`.replace('//', '/');
if (!/^[\w./-]+$/.test(base)) throw new Error(`Invalid BASE_PATH: ${base}`);

let api = 'demo';
const given = (process.env.API_URL ?? '').trim();
if (given) {
  const url = new URL(given);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') throw new Error('API_URL must start with https://');
  api = url.origin;
}

await rm(out, { recursive: true, force: true });
await cp(new URL('public/', root), out, { recursive: true });
await writeFile(new URL('js/site-config.js', out), `export const API = ${JSON.stringify(api)};\n`);
if (api === 'demo') {
  // The browser runs the same rules as the server.
  await cp(new URL('src/providers/simulator.js', root), new URL('js/simulator.js', out));
  await cp(new URL('src/errors.js', root), new URL('js/errors.js', out));
  await cp(new URL('src/shared/', root), new URL('js/shared/', out), { recursive: true });
}

const connect = api === 'demo' ? '' : ` ${api}`;
const csp = `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'${connect}; object-src 'none'; form-action 'self'`;
const pages = (await readdir(out)).filter((name) => name.endsWith('.html'));
for (const name of pages) {
  let page = await readFile(new URL(name, out), 'utf8');
  page = page.replace('<base href="/">', `<base href="${base}">`); // only 404.html, which is shown at any depth
  page = page.replace('<meta charset="utf-8">', (tag) => `${tag}\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`);
  await writeFile(new URL(name, out), page);
}
await writeFile(new URL('.nojekyll', out), '');
console.log(`Built ${pages.length} pages for ${base} (${api === 'demo' ? 'demo, no server' : api})`);
