// The CLI caps its static module hints at ten. Use the same build's import graph to cover
// the shell and, conditionally, the first route. Only follow static imports. No data reads.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist/enrosed/browser';
const index = join(dir, 'index.html');
const { outputs } = JSON.parse(readFileSync(join(dir, '../stats.json'), 'utf8'));
let html = readFileSync(index, 'utf8')
  .replace(/<script data-erp-preload>[\s\S]*?<\/script>/i, '')
  .replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/i, '');
const main = /<script\b[^>]*\bsrc="(main-[\w-]+\.js)"[^>]*>/.exec(html);
if (!main || !outputs[main[1]] || !html.includes('<head>')) throw new Error('ERP startup files do not match');

function dependencies(entry, seen) {
  if (!entry || seen.has(entry)) return;
  seen.add(entry);
  for (const dep of outputs[entry]?.imports ?? []) {
    if (dep.kind === 'import-statement' && /^chunk-[\w-]+\.js$/.test(dep.path)) dependencies(dep.path, seen);
  }
}
const shell = new Set();
dependencies(main[1], shell);
const links = [...shell].filter(name => name !== main[1] && !html.includes('href="' + name + '"'))
  .map(name => '<link rel="modulepreload" href="' + name + '">');
html = html.slice(0, main.index) + links.join('') + html.slice(main.index);

function chunks(...pages) {
  const all = new Set();
  for (const page of pages) {
    const name = Object.keys(outputs).find(file => outputs[file].entryPoint === 'src/app/features/' + page + '.ts');
    if (name && /^chunk-[\w-]+\.js$/.test(name)) dependencies(name, all);
  }
  return [...all].filter(name => !shell.has(name));
}
const routes = {
  dashboard: chunks('dashboard/dashboard-home'),
  mail: chunks('inbox/mail-app', 'inbox/inbox-page'),
  products: chunks('products/product-list'),
  login: chunks('login/login-page'),
};

// Decide by the URL and the saved session kind, never by a credential. Module hints cannot
// run route guards, instantiate components or load business records. The router still does all three.
function warmRoute(routes) {
  try {
    const path = location.pathname.replace(/\/$/, '');
    let names;
    if (['/login', '/mail/login', '/files/media/login', '/files/documents/login'].includes(path)) {
      names = routes.login;
    } else {
      if (!['', '/dashboard', '/products', '/mail'].includes(path) && !/^\/mail\/\d+$/.test(path)) return;
      if (localStorage.getItem('enrosed.auth.kind') !== 'session-v1') return;
      const profile = JSON.parse(localStorage.getItem('enrosed.auth.user') || 'null');
      if (!profile?.roles?.includes('admin')) return;
      names = path.startsWith('/mail') ? routes.mail : path === '/products' ? routes.products : routes.dashboard;
    }
    for (const name of names) {
      const link = document.createElement('link');
      link.rel = 'modulepreload';
      link.fetchPriority = 'low';
      link.href = name;
      document.head.appendChild(link);
    }
  } catch { /* Storage or hints unavailable: let the router fetch normally. */ }
}
const routeHint = '<script data-erp-preload>(' + warmRoute.toString() + ')(' + JSON.stringify(routes) + ')</script>';
html = html.replace('</body>', routeHint + '</body>');

// Keep the module script tag: build detection and offline reload recovery read its src.
// Authorize the exact inline startup scripts without enabling arbitrary inline JS or eval.
const hashes = [...html.matchAll(/<script(?: data-erp-preload)?>([\s\S]*?)<\/script>/gi)].map(([, script]) =>
  "'sha256-" + createHash('sha256').update(script.replace(/\r\n?/g, '\n')).digest('base64') + "'");
if (!hashes.length) throw new Error('ERP startup scripts were not found');
const policy = `script-src 'self' ${hashes.join(' ')}; worker-src 'self' blob:; base-uri 'self'; object-src 'none'`;
html = html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">');
writeFileSync(index, html);
