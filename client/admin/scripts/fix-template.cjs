#!/usr/bin/env node
/**
 * fix-template.cjs — prefixa `store.` nos bindings de um template.
 * Uso: node scripts/fix-template.cjs <arquivo.component.html> <members.json>
 */
const fs = require('fs');
const [tplPath, membersPath] = process.argv.slice(2);
const apply = process.argv.includes('--apply');
const mf = JSON.parse(fs.readFileSync(membersPath, 'utf8'));
let tpl = fs.readFileSync(tplPath, 'utf8');
const warn = (m) => console.error(`  ! ${m}`);

const locals = new Set();
for (const r of [/\bas\s+(\w+)\s*[};]/g, /@for\s*\((\w+)\s+of/g, /\blet\s+(\w+)/g, /#(\w+)/g, /@let\s+(\w+)/g]) {
  let m; while ((m = r.exec(tpl))) locals.add(m[1]);
}
// compMembers (input/output/viewChild) vivem no componente → NÃO prefixar
const names = [...new Set(mf.members)]
  .filter(n => !locals.has(n) && n.length > 1)
  .sort((a, b) => b.length - a.length);
const re = names.map(n => n.replace(/[$]/g, '\\$')).join('|');
if (!re) { console.error('sem membros'); process.exit(1); }

const applyNames = (s) => s
  .replace(new RegExp(`(?<![\\w.$'|])(${re})(?![\\w]*\\()`, 'g'), 'store.$1')
  .replace(new RegExp(`(?<![\\w.$'|])(${re})(?=\\()`, 'g'), 'store.$1');

tpl = tpl.replace(
  /(\[[\w.-]+\]|\[\([^\]]+\)\]|\([\w.:-]+\)|\*[\w:-]+)="([^"]*)"|(\{\{[\s\S]*?\}\})|@(if|for|switch|let|else\s+if)\s*\(([^)]*(?:\([^)]*\))*[^)]*)\)/g,
  (whole) => {
    const qi = whole.indexOf('"');
    if (qi !== -1 && /[\[(]/.test(whole[0])) {
      // attr/event binding: transforma só dentro das aspas
      return whole.slice(0, qi) + applyNames(whole.slice(qi));
    }
    return applyNames(whole);
  }
);

if (apply) fs.writeFileSync(tplPath, tpl); else console.log(tpl);
const left = tpl.match(new RegExp(`(?<![\\w.$'|])(${re})\\b`, 'g'));
if (left) warn('refs restantes: ' + [...new Set(left)].join(', '));
const sets = tpl.match(/\b\w+\.(set|update|next)\(/g);
if (sets) warn('mutação direta no template: ' + [...new Set(sets)].join(', '));
console.error('OK');
