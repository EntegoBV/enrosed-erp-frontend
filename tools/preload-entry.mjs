// Angular limits modulepreload hints to ten. Follow only the entry's static
// imports so guarded pages and other dynamic imports stay lazy.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const dir = 'dist/enrosed/browser';
const index = join(dir, 'index.html');
const html = readFileSync(index, 'utf8');
const entry = /<script\b[^>]*\bsrc="(main-[\w-]+\.js)"[^>]*>/.exec(html);
if (entry) {
  const file = join(dir, entry[1]);
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  const links = new Set();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const name = statement.moduleSpecifier.text.replace(/^\.\//, '');
    if (/^chunk-[\w-]+\.js$/.test(name) && !html.includes('href="' + name + '"')) {
      links.add('<link rel="modulepreload" href="' + name + '">');
    }
  }
  if (links.size) {
    writeFileSync(index, html.slice(0, entry.index) + [...links].join('') + html.slice(entry.index));
  }
}
