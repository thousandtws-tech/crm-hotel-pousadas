#!/usr/bin/env node
/**
 * migrate-comp.cjs — após migrate-store.cjs:
 *  1) component: `class X extends XStore` → inject + providers:[XStore]
 *  2) template: prefixa bindings com `store.`
 * Uso: node scripts/migrate-comp.cjs <arquivo.component.ts> [--apply]
 */
const fs = require('fs');
const path = require('path');
const file = process.argv[2];
const apply = process.argv.includes('--apply');
const warn = (m) => console.error(`  ! ${m}`);

let src = fs.readFileSync(file, 'utf8');
const ex = src.match(/extends\s+(\w+Store)/);
if (!ex) { console.error(`sem extends em ${file}`); process.exit(1); }
const storeName = ex[1];
const mf = `/tmp/${storeName}.members.json`;
if (!fs.existsSync(mf)) { console.error(`members json não achado: ${mf} — rode migrate-store.cjs --apply antes`); process.exit(1); }
const { members, compMembers } = JSON.parse(fs.readFileSync(mf, 'utf8'));

// ---- 1) component TS --------------------------------------------------------
src = src.replace(new RegExp(`extends\\s+${storeName}`), '');
// providers no decorador
if (!/providers\s*:/.test(src)) {
  src = src.replace(/(imports:\s*\[[^\]]*\])/, `$1,\n  providers: [${storeName}]`);
} else {
  src = src.replace(/providers:\s*\[/, `providers: [${storeName}, `);
}
// membro store no corpo da classe — logo após `export class X {`
src = src.replace(/(export\s+class\s+\w+)\s*\{/, `$1 {\n  protected readonly store = inject(${storeName});`);
// import inject no @angular/core
if (!/\binject\b/.test(src.match(/import\s*\{[^}]*\}\s*from\s*'@angular\/core'/)?.[0] || '')) {
  src = src.replace(/import\s*\{([^}]*)\}\s*from\s*'@angular\/core'/, (w, n) => `import { ${n.trim()}, inject } from '@angular/core'`);
}
fs.writeFileSync(file + '.new', src);

// ---- 2) template ------------------------------------------------------------
const tm = src.match(/templateUrl:\s*'([^']+)'/);
if (tm) {
  const tplPath = path.join(path.dirname(file), tm[1]);
  let tpl = fs.readFileSync(tplPath, 'utf8');
  // locais do template — não prefixar
  const locals = new Set();
  for (const r of [/\bas\s+(\w+)\s*[};]/g, /@for\s*\((\w+)\s+of/g, /\blet\s+(\w+)/g, /#(\w+)/g, /@let\s+(\w+)/g]) {
    let m; while ((m = r.exec(tpl))) locals.add(m[1]);
  }
  const names = [...new Set(members)]
    .filter(n => !locals.has(n) && n.length > 1)
    .sort((a, b) => b.length - a.length);
  const namesRe = names.map(n => n.replace(/[$]/g, '\\$')).join('|');
  // regiões editáveis: [attr]="", (evt)="", [(twoway)]="", interp {{}}, blocos @if/@for/@switch/@let, *attr=""
  const applyNames = (s) => s
    .replace(new RegExp(`(?<![\\w.$'|])(${namesRe})(?![\\w]*\\()`, 'g'), 'store.$1')
    .replace(new RegExp(`(?<![\\w.$'|])(${namesRe})(?=\\()`, 'g'), 'store.$1');
  tpl = tpl.replace(/(\[[\w.-]+\]|\[\([^\]]+\)\]|\([\w.:-]+\)|\*[\w:-]+)="([^"]*)"|(\{\{[\s\S]*?\}\})|@(if|for|switch|let|else\s+if)\s*\(([^)]*(?:\([^)]*\))?[^)]*)\)/g,
    (whole) => {
      const qi = whole.indexOf('"');
      if (qi !== -1 && /[\[(]/.test(whole[0])) return whole.slice(0, qi) + applyNames(whole.slice(qi));
      return applyNames(whole);
    });
  if (apply) { fs.writeFileSync(tplPath, tpl); fs.writeFileSync(file, src); }
  else { console.log('=== COMPONENT ===\n' + src + '\n=== TEMPLATE ===\n' + tpl); }
  // bindings manuais: .set/.update no template
  const sets = tpl.match(/\b\w+\.(set|update|next)\(/g);
  if (sets) warn('template com mutação direta: ' + [...new Set(sets)].join(', '));
} else {
  if (apply) fs.writeFileSync(file, src);
  else console.log(src);
  warn('templateUrl não achado (inline?) — revisar');
}
console.error(`OK comp ${storeName}: ${members.length} membros no template`);
