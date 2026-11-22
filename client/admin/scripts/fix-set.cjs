#!/usr/bin/env node
/**
 * fix-set.cjs — converte `store.N.set(EXPR)`/`N.set(EXPR)` de template em
 * métodos nomeados do SignalStore (definir<N> / alternar<N>).
 * Uso: node scripts/fix-set.cjs <arquivo.store.ts>
 */
const fs = require('fs');
const path = require('path');
const apply = process.argv.includes('--apply');
const warn = (m) => console.error(`  ! ${m}`);
const storePath = process.argv[2];
let store = fs.readFileSync(storePath, 'utf8');
const warnOnly = [];

// nomes de estado (da interface) — só estado exige patchState
const iface = store.match(/interface\s+\w+State\s*\{([\s\S]*?)\n\}/);
if (!iface) { console.error('sem interface state'); process.exit(0); }
const stateTypes = {};
for (const m of iface[1].matchAll(/^\s*(\w+)[?!]?:\s*([^;]+);/gm)) stateTypes[m[1]] = m[2].trim();
const stateNames = new Set(Object.keys(stateTypes));
const storeClass = (store.match(/export const (\w+) = signalStore/) || [])[1];

// acha htmls irmãos do componente
const dir = path.dirname(storePath);
const base = path.basename(storePath, '.store.ts');
const htmlPath = path.join(dir, `${base}.component.html`);
const files = fs.existsSync(htmlPath) ? [htmlPath] : [];

// coleta callsites N.set(...) / N.update(...)
const calls = new Map(); // name -> Set of {expr, full, op}
const callRe = /(?:store\.)?(\w+)\.(set|update)\(/g;
for (const f of files) {
  const tpl = fs.readFileSync(f, 'utf8');
  let m;
  while ((m = callRe.exec(tpl))) {
    const [, name, op] = m;
    if (!stateNames.has(name)) continue;
    // extrai arg até o `)` de fechamento
    const open = m.index + m[0].length - 1;
    let d = 1, i = open + 1, str = null;
    for (; i < tpl.length; i++) {
      const c = tpl[i];
      if (str) { if (c === str) str = null; else if (c === '\\') i++; continue; }
      if (c === "'" || c === '"' || c === '`') str = c;
      else if (c === '(') d++;
      else if (c === ')') { d--; if (d === 0) break; }
    }
    const expr = tpl.slice(open + 1, i).trim();
    if (!calls.has(name)) calls.set(name, []);
    calls.get(name).push({ expr, op, full: tpl.slice(m.index, i + 1), file: f });
  }
}
if (!calls.size) { console.error(`OK ${storeClass}: 0 callsites`); process.exit(0); }

const pascal = (s) => s[0].toUpperCase() + s.slice(1);
const methods = [];
const rewrites = []; // {full, repl, file}

for (const [name, list] of calls) {
  const type = stateTypes[name];
  for (const c of list) {
    const self = new RegExp(`^!\\s*(?:store\\.)?${name}\\(\\)$`).test(c.expr);
    const isUpdate = c.op === 'update';
    if (self || isUpdate) {
      const mname = `alternar${pascal(name)}`;
      methods.push(`${mname}(): void {
        patchState(store, { ${name}: ${self ? `!store.${name}()` : `(${c.expr})(store.${name}())`} });
      }`);
      rewrites.push({ full: c.full, repl: `store.${mname}(${isUpdate ? '' : ''})`, file: c.file });
    } else {
      const mname = `definir${pascal(name)}`;
      if (!methods.some(x => x.startsWith(mname))) {
        methods.push(`${mname}(v: ${type}): void {
        patchState(store, { ${name}: v });
      }`);
      }
      rewrites.push({ full: c.full, repl: `store.${mname}(${c.expr})`, file: c.file });
    }
  }
}

// injeta métodos no return { do withMethods
const anchor = '      return {';
const idx = store.indexOf(anchor);
if (idx === -1) { warn('anchor return { não achado — store sem métodos?'); }
else {
  store = store.slice(0, idx + anchor.length) + '\n' +
    methods.map(m => '        ' + m.replace(/\n/g, '\n        ') + ',').join('\n') + '\n' +
    store.slice(idx + anchor.length);
}
for (const r of rewrites) {
  let tpl = fs.readFileSync(r.file, 'utf8');
  tpl = tpl.split(r.full).join(r.repl);
  fs.writeFileSync(r.file, tpl);
}
if (apply) fs.writeFileSync(storePath, store);
console.error(`OK ${storeClass}: ${rewrites.length} callsites → ${methods.length} métodos`);
