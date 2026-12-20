import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const at = path => new URL(path, root);
const read = path => readFileSync(at(path), 'utf8');

mkdirSync(at('dist/src/'), { recursive: true });
for (const file of ['index.html', 'style.css', 'app.js']) copyFileSync(at('web/' + file), at('dist/' + file));
for (const file of ['checker.mjs', 'claims.mjs', 'policy-rules.mjs']) copyFileSync(at('src/' + file), at('dist/src/' + file));
const examples = Object.fromEntries(['supported', 'unsupported', 'mixed'].map(name => [name, read('examples/' + name + '.txt').trim()]));
const facts = JSON.parse(read('examples/required-facts.json'));
writeFileSync(at('dist/examples.mjs'), [
  'export const policy = ' + JSON.stringify(read('examples/reference.txt').trim()) + ';',
  'export const examples = ' + JSON.stringify(examples) + ';',
  'export const facts = ' + JSON.stringify(facts) + ';',
].join('\n') + '\n');
console.log('Built static demo in dist/');
