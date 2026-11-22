#!/usr/bin/env node
/**
 * fix-hooks.cjs — injeta `const dep = inject(T);` no topo de onInit/onDestroy
 * para deps referenciados no corpo do hook (hooks não herdam os params de
 * withMethods).
 * Uso: node scripts/fix-hooks.cjs <arquivo.store.ts>
 */
const fs = require('fs');
const storePath = process.argv[2];
let store = fs.readFileSync(storePath, 'utf8');

// depName → Type (dos params de withMethods)
const deps = {};
for (const m of store.matchAll(/(\w+)\s*=\s*inject\((\w+)\)/g)) deps[m[1]] = m[2];

function injectDeps(body) {
  const used = Object.keys(deps).filter(d => new RegExp(`\\b${d}\\.`).test(body) && !body.includes(`inject(${deps[d]})`));
  if (!used.length) return body;
  const decls = used.map(d => `        const ${d} = inject(${deps[d]});`).join('\n');
  return decls + '\n' + body;
}

// localiza blocos onInit/onDestroy do withHooks e injeta
store = store.replace(/(onInit|onDestroy)\(store\)\s*\{([\s\S]*?)\n    \},/g,
  (w, hook, inner) => `${hook}(store) {\n${injectDeps('      ' + inner)}    },`);

fs.writeFileSync(storePath, store);
console.error('OK', storePath);
