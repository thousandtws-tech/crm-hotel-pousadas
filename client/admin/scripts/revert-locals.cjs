#!/usr/bin/env node
/** revert-locals.cjs — `as store.x`→`as x` e reverte `store.<local>`→`<local>` em todos os html. */
const fs = require('fs');
const path = require('path');
function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}
let n = 0;
for (const f of walk('src/app')) {
  let t = fs.readFileSync(f, 'utf8');
  const o = t;
  t = t.replace(/\bas\s+store\.(\w+)/g, 'as $1');
  const locals = new Set();
  for (const r of [/\bas\s+(\w+)\s*[};)]/g, /@for\s*\((\w+)\s+of/g, /\blet\s+(\w+)/g, /#(\w+)/g, /@let\s+(\w+)/g]) {
    let m; while ((m = r.exec(t))) locals.add(m[1]);
  }
  for (const l of locals) t = t.replace(new RegExp('store\\.' + l + '\\b', 'g'), l);
  if (t !== o) { fs.writeFileSync(f, t); n++; console.log(f); }
}
console.log(n + ' arrumados');
