#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
function* walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts')) yield p;
  }
}
let found = 0;
for (const f of walk('src/app')) {
  const t = fs.readFileSync(f, 'utf8');
  const lines = t.split('\n');
  let inComp = false, depth = 0, start = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/\bcomputed\s*\(|\beffect\s*\(/.test(l)) { inComp = true; start = i; depth = 0; }
    if (inComp) {
      for (const ch of l) { if (ch === '(') depth++; if (ch === ')') depth--; }
      if (/\binject\s*\(/.test(l)) {
        console.log(`${f}:${i + 1} → ${l.trim().slice(0, 90)}`);
        found++;
      }
      if (depth <= 0 && i > start) inComp = false;
    }
  }
}
console.log(found, 'suspeitas');
