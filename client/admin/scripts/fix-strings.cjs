#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const ROOT = 'src/app';

// Words that are Portuguese text, NOT store members — revert `store.word` → `word`
// inside single-quoted template strings
const ptWords = [
  'comanda', 'capa', 'dados', 'itens', 'filtros', 'salvar',
  'integração', 'teste', 'mensagem', 'envio', 'pagamento',
  'reserva', 'quarto', 'mesa', 'pedido', 'conta', 'estoque',
];

function* walkHtml(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walkHtml(p);
    else if (e.name.endsWith('.html')) yield p;
  }
}

let fixed = 0;
for (const f of walkHtml(ROOT)) {
  let t = fs.readFileSync(f, 'utf8');
  const o = t;
  // Find single-quoted strings containing `store.word` where word is pt-BR text
  t = t.replace(/'([^']*)'/g, (m, inner) => {
    const hasPt = ptWords.some(w => inner.includes(`store.${w}`));
    if (!hasPt) return m;
    // Revert `store.X` → `X` for pt-BR words inside the string
    const cleaned = inner.replace(
      new RegExp(`store\\.(${ptWords.join('|')})\\b`, 'g'),
      '$1'
    );
    return `'${cleaned}'`;
  });
  if (t !== o) { fs.writeFileSync(f, t); fixed++; console.log(' fix', f.split(/[\\/]/).pop()); }
}
console.log(`${fixed} arquivos corrigidos`);
