#!/usr/bin/env node
/**
 * fix-aot-errors.cjs — lê o output do `ng build` (arquivo texto),
 * resolve `Property 'X' does not exist on type 'YComponent'`:
 *  - se X é membro da store do componente → prefixa `store.X` no template
 *  - repara `as store.x` → `as x` e reverte `store.<local>` → `<local>`
 * Uso: npm run build 2> build.log | tee /dev/stderr ; node scripts/fix-aot-errors.cjs build.log [--apply]
 */
const fs = require('fs');
const path = require('path');
const log = process.argv[2];
const apply = process.argv.includes('--apply');
const out = fs.readFileSync(log, 'utf8');

// pares (componente, prop) faltando — de erros em templates
const missing = new Map(); // htmlFile -> Set<prop>
const re = /Property '(\w+)' does not exist on type '(\w+Component)'[\s\S]*?src[\/\\]app[\/\\]([\w\/\\.-]+\.component\.html):(\d+)/g;
let m;
while ((m = re.exec(out))) {
  const [, prop, , html] = m;
  const f = 'src/app/' + html.replace(/\\/g, '/');
  if (!missing.has(f)) missing.set(f, new Set());
  missing.get(f).add(prop);
}
// erros "does not exist on type '{...store...}'" — prop chamada como store.X que não existe → nada a fazer aqui
console.log(`${missing.size} templates com props faltando`);

// mapa component → store (do .component.ts)
function storeOf(html) {
  const ts = html.replace(/\.html$/, '.ts');
  if (!fs.existsSync(ts)) return null;
  const cs = fs.readFileSync(ts, 'utf8');
  const sm = cs.match(/inject\((\w+Store)\)/);
  if (!sm) return null;
  const dir = path.dirname(ts);
  const kebab = sm[1].replace(/Store$/, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/^([A-Z])/, (c) => c.toLowerCase()).toLowerCase();
  const cand = path.join(dir, kebab + '.store.ts');
  if (fs.existsSync(cand)) return cand;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.store.ts'))) {
    const p = path.join(dir, f);
    if (fs.readFileSync(p, 'utf8').includes('export const ' + sm[1])) return p;
  }
  return null;
}
function members(sf) {
  const ss = fs.readFileSync(sf, 'utf8');
  const set = new Set();
  const stm = ss.match(/withState(?:<[^>]*>)?\(\{([\s\S]*?)\n  \}\)/);
  if (stm) for (const k of stm[1].matchAll(/^\s{4}(\w+):/gm)) set.add(k[1]);
  for (const k of ss.matchAll(/\bstore\.(\w+)/g)) set.add(k[1]);
  for (const k of ss.matchAll(/^\s{4,10}(\w+)\s*:/gm)) set.add(k[1]); // chaves de props/computeds/methods
  for (const k of ss.matchAll(/^\s{4,10}(?:async\s+)?(\w+)\s*\([^)]*\)\s*:\s*[\w<]/gm)) set.add(k[1]); // métodos
  return set;
}

const applyNames = (s, re2) => s
  .replace(new RegExp(`(?<![\\w.$'|@-])(${re2})(?![\\w]*\\()`, 'g'), 'store.$1')
  .replace(new RegExp(`(?<![\\w.$'|@-])(${re2})(?=\\()`, 'g'), 'store.$1');

for (const [html, props] of missing) {
  const sf = storeOf(html);
  if (!sf) { console.log('sem store:', html); continue; }
  const mem = members(sf);
  let tpl = fs.readFileSync(html, 'utf8');
  const o = tpl;
  // 1) repara `as store.x` → `as x`
  tpl = tpl.replace(/\bas\s+store\.(\w+)/g, 'as $1');
  // 2) locals reais — reverte store.<local> → <local>
  const locals = new Set();
  for (const r of [/\bas\s+(\w+)\s*[};)]/g, /@for\s*\((\w+)\s+of/g, /\blet\s+(\w+)/g, /#(\w+)/g, /@let\s+(\w+)/g]) {
    let mm; while ((mm = r.exec(tpl))) locals.add(mm[1]);
  }
  for (const l of locals) tpl = tpl.replace(new RegExp('store\\.' + l + '\\b', 'g'), l);
  // 3) prefixa as props faltando que são membros
  const names = [...props].filter((p) => mem.has(p) && !locals.has(p));
  if (names.length) {
    const re2 = names.sort((a, b) => b.length - a.length).join('|');
    tpl = tpl.replace(
      /(\[[\w.-]+\]|\[\([^\]]+\)\]|\([\w.:-]+\)|\*[\w:-]+)="([^"]*)"|(\{\{[\s\S]*?\}\})|@(if|for|switch|case|else\s+if)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)|@let\s+\w+\s*=\s*([^;]+);/g,
      (whole) => {
        const qi = whole.indexOf('"');
        if (qi !== -1 && /[\[(]/.test(whole[0])) return whole.slice(0, qi) + applyNames(whole.slice(qi), re2);
        return applyNames(whole, re2);
      }
    );
  }
  if (tpl !== o) {
    if (apply) fs.writeFileSync(html, tpl);
    console.log(`${apply ? 'fix' : 'dry'} ${html} → ${[...props].join(',')}`);
  }
}
