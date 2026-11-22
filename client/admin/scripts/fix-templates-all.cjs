#!/usr/bin/env node
/**
 * fix-templates-all.cjs — prefixa `store.` em TODOS os bindings de templates
 * cujos componentes injetam uma SignalStore (`protected readonly store = inject(XStore)`).
 * Membros = keys do withState + todo identificador `store.X` usado dentro do .store.ts.
 * Excluídos: locais de template, membros do componente (input/output/viewChild/etc).
 * Uso: node scripts/fix-templates-all.cjs [--apply]
 */
const fs = require('fs');
const path = require('path');
const apply = process.argv.includes('--apply');

function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.component\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

const applyNames = (s, re) => s
  .replace(new RegExp(`(?<![\\w.$'|@-])(${re})(?![\\w]*\\()`, 'g'), 'store.$1')
  .replace(new RegExp(`(?<![\\w.$'|@-])(${re})(?=\\()`, 'g'), 'store.$1');

let total = 0;
for (const comp of walk('src/app')) {
  const cs = fs.readFileSync(comp, 'utf8');
  const sm = cs.match(/inject\((\w+Store)\)/);
  if (!sm) continue;
  const dir = path.dirname(comp);
  // nome da store injetada → arquivo kebab-case
  const kebab = sm[1].replace(/Store$/, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/^([A-Z])/, (c) => c.toLowerCase()).toLowerCase();
  const storeFile = fs.readdirSync(dir).find((f) => f === kebab + '.store.ts') ||
    fs.readdirSync(dir).find((f) => f.endsWith('.store.ts'));
  if (!storeFile) continue;
  const ss = fs.readFileSync(path.join(dir, storeFile), 'utf8');

  // membros: keys do withState + todo `store.X` interno
  const members = new Set();
  const stm = ss.match(/withState(?:<[^>]*>)?\(\{([\s\S]*?)\n  \}\)/);
  if (stm) for (const m of stm[1].matchAll(/^\s{4}(\w+):/gm)) members.add(m[1]);
  for (const m of ss.matchAll(/\bstore\.(\w+)/g)) members.add(m[1]);
  // chaves de computeds/methods no nível do objeto retornado (2-6 espaços + nome:)
  for (const m of ss.matchAll(/^\s{4,8}(\w+)\s*:\s*computed/gm)) members.add(m[1]);
  for (const m of ss.matchAll(/^\s{8}(\w+)\s*\([^)]*\)\s*:\s*[\w<]/gm)) members.add(m[1]);

  // membros do componente — NÃO prefixar
  const compMembers = new Set();
  for (const m of cs.matchAll(/\b(\w+)\s*=\s*(?:input|output|model|viewChild|viewChildren|inject|signal|computed|linkedSignal|contentChild|new\s+Form)/g)) compMembers.add(m[1]);
  for (const m of cs.matchAll(/@(?:Input|Output|ViewChild)\b[^;\n]*?\b(\w+)\s*[;:={]/g)) compMembers.add(m[1]);
  compMembers.add('store');

  const tm = cs.match(/templateUrl:\s*'([^']+)'/);
  if (!tm) continue;
  const tplPath = path.join(dir, tm[1]);
  if (!fs.existsSync(tplPath)) continue;
  let tpl = fs.readFileSync(tplPath, 'utf8');

  const locals = new Set();
  for (const r of [/\bas\s+(\w+)\s*[};]/g, /@for\s*\((\w+)\s+of/g, /\blet\s+(\w+)/g, /#(\w+)/g, /@let\s+(\w+)/g]) {
    let m; while ((m = r.exec(tpl))) locals.add(m[1]);
  }
  const names = [...members]
    .filter((n) => !locals.has(n) && !compMembers.has(n) && n !== 'refs' && n !== 'patchState')
    .sort((a, b) => b.length - a.length);
  if (!names.length) continue;
  const re = names.map((n) => n.replace(/[$]/g, '\\$')).join('|');

  const antes = tpl;
  tpl = tpl.replace(
    /(\[[\w.-]+\]|\[\([^\]]+\)\]|\([\w.:-]+\)|\*[\w:-]+)="([^"]*)"|(\{\{[\s\S]*?\}\})|@(if|for|switch|case|else\s+if)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)|@let\s+\w+\s*=\s*([^;]+);/g,
    (whole) => {
      const qi = whole.indexOf('"');
      if (qi !== -1 && /[\[(]/.test(whole[0])) return whole.slice(0, qi) + applyNames(whole.slice(qi), re);
      return applyNames(whole, re);
    }
  );
  if (tpl !== antes) {
    if (apply) fs.writeFileSync(tplPath, tpl);
    console.log(`${apply ? 'fix' : 'dry'} ${tplPath} (${names.length} membros)`);
    total++;
  }
}
console.log(`== ${total} templates`);
