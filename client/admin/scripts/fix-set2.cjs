#!/usr/bin/env node
/**
 * fix-set2.cjs — injeta métodos definir<N>/alternar<N> que o template chama
 * mas o store ainda não tem (pós revert do fix-set).
 * Uso: node scripts/fix-set2.cjs <arquivo.store.ts>
 */
const fs = require('fs');
const path = require('path');
const storePath = process.argv[2];
let store = fs.readFileSync(storePath, 'utf8');

const iface = store.match(/interface\s+\w+State\s*\{([\s\S]*?)\n\}/);
if (!iface) { console.error('sem interface'); process.exit(0); }
const stateTypes = {};
for (const m of iface[1].matchAll(/^\s*(\w+)[?!]?:\s*([^;]+);/gm)) stateTypes[m[1]] = m[2].trim();

const dir = path.dirname(storePath);
const base = path.basename(storePath, '.store.ts');
const html = path.join(dir, `${base}.component.html`);
if (!fs.existsSync(html)) { console.error('sem html'); process.exit(0); }
const tpl = fs.readFileSync(html, 'utf8');

const needed = new Map(); // methodName -> {field, kind}
for (const m of tpl.matchAll(/\bstore\.(definir|alternar)([A-Z]\w*)\s*\(/g)) {
  const [, kind, pascal] = m;
  const field = pascal[0].toLowerCase() + pascal.slice(1);
  if (field in stateTypes) needed.set(kind + pascal, { field, kind });
}
const missing = [...needed].filter(([mn]) => !store.includes(`${mn}(`));
if (!missing.length) { console.error(`OK ${base}: nada faltando`); process.exit(0); }

const methods = missing.map(([mn, { field, kind }]) =>
  kind === 'alternar'
    ? `${mn}(): void {
        patchState(store, { ${field}: !store.${field}() });
      }`
    : `${mn}(v: ${stateTypes[field]}): void {
        patchState(store, { ${field}: v });
      }`);

const anchor = '      return {';
const idx = store.indexOf(anchor);
if (idx === -1) { console.error('anchor não achado'); process.exit(1); }
store = store.slice(0, idx + anchor.length) + '\n' +
  methods.map(m => '        ' + m.replace(/\n/g, '\n        ') + ',').join('\n') + '\n' +
  store.slice(idx + anchor.length);
fs.writeFileSync(storePath, store);
console.error(`OK ${base}: +${methods.length} métodos (${[...needed.keys()].join(', ')})`);
