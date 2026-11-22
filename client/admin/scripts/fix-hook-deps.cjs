// Injeta deps usados em onInit/onDestroy mas ausentes da assinatura do hook.
const fs = require('fs');
const files = process.argv.slice(2);
for (const file of files) {
  let t = fs.readFileSync(file, 'utf8');
  // Mapa nome->inject da factory do withMethods
  const map = new Map();
  for (const m of t.matchAll(/(\w+)\s*=\s*inject\((\w+)\)/g)) map.set(m[1], m[2]);
  const orig = t;
  t = t.replace(/\b(onInit|onDestroy)\s*\(([^)]*)\)\s*\{/g, (w, kind, params) => {
    // corpo do hook até o próximo método/fechamento de nível
    const start = t.indexOf(w) + w.length;
    let depth = 1, i = start;
    while (i < t.length && depth > 0) { if (t[i] === '{') depth++; else if (t[i] === '}') depth--; i++; }
    const body = t.slice(start, i);
    const have = new Set(params.split(',').map(s => s.trim().split(/[=:]/)[0].trim()).filter(Boolean));
    const missing = [];
    for (const [name, type] of map) {
      if (!have.has(name) && body.includes(`${name}.`)) missing.push(`${name} = inject(${type})`);
    }
    if (!missing.length) return w;
    const p = params.trim() ? params.trim() + ',\n        ' + missing.join(',\n        ') : missing.join(', ');
    return `${kind}(${p}) {`;
  });
  // mesma coisa para hooks declarados como onInit(store) sem corpo simples — cobre arrow too
  if (t !== orig) fs.writeFileSync(file, t);
}
console.log('done');
