/**
 * Builds the static site for GitHub Pages into dist/.
 *   BASE_PATH  path the site is served from, e.g. /food_app
 *   API_URL    address of the server; leave empty for the demo without one
 */
import { cp, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const out = new URL('dist/', root);
const base = `/${(process.env.BASE_PATH ?? '').replace(/^\/|\/$/g, '')}/`.replace('//', '/');
const given = (process.env.API_URL ?? '').trim();

let api = 'demo';
if (given) {
  const url = new URL(given);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') throw new Error('API_URL must start with https://');
  api = url.origin;
}
if (!/^[\w./-]+$/.test(base)) throw new Error(`Invalid BASE_PATH: ${base}`);

await rm(out, { recursive: true, force: true });
await cp(new URL('public/', root), out, { recursive: true });
await cp(new URL('src/providers/simulator.js', root), new URL('js/simulator.js', out));

const csp = `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'${api === 'demo' ? '' : ` ${api}`}; object-src 'none'; base-uri 'none'; form-action 'self'`;
const page = (await readFile(new URL('index.html', out), 'utf8'))
  .replace(/<!-- Filled by[^]*?-->\s*/, '')
  .replace('<meta name="api" content="">', `<meta name="api" content="${api}">\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`)
  .replace(/(href|src)="\//g, `$1="${base}`);
if (!page.includes(`content="${api}"`)) throw new Error('index.html is missing the api meta tag');
await writeFile(new URL('index.html', out), page);
await writeFile(new URL('404.html', out), page); // Pages serves this for client-side routes
await writeFile(new URL('.nojekyll', out), '');
console.log(`Built dist/ for ${base} (${api === 'demo' ? 'demo, no server' : api})`);
