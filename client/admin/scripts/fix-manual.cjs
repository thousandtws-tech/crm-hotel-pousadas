#!/usr/bin/env node
const fs = require('fs');
const jobs = {
  'src/app/shared/components/foto-capture/foto-capture.component.html': ['estado', 'modo', 'preview', 'erroMsg'],
  'src/app/features/financeiro/dre.component.html': ['fmt'],
  'src/app/features/integracoes/integracoes.component.html': ['rotuloAmbiente', 'rotuloProvedor', 'estadoDe', 'resumoDe', 'descricaoPadrao', 'sessaoConectada'],
  'src/app/features/compras/compras.component.html': ['pctPedido'],
  'src/app/features/cms/cms.component.html': ['onSeta', 'onEsc'],
  'src/app/features/reservas/reserva-detail.component.html': ['statusTone'],
  'src/app/shared/components/tape-chart/tape-chart.component.html': ['statusQuarto'],
  'src/app/features/inteligencia/inteligencia.component.html': ['pct'],
  'src/app/features/recepcao/recepcao.component.html': ['ocupacao'],
  'src/app/features/dashboard/dashboard.component.html': ['ocupacao'],
  'src/app/features/estoque/insumos.component.html': ['lerArquivo'],
  'src/app/features/estabelecimento/estabelecimento.component.html': ['dadosOk'],
};
const applyNames = (s, re) => s
  .replace(new RegExp(`(?<![\\w.$'|@-])(${re})(?![\\w]*\\()`, 'g'), 'store.$1')
  .replace(new RegExp(`(?<![\\w.$'|@-])(${re})(?=\\()`, 'g'), 'store.$1');
for (const [f, names] of Object.entries(jobs)) {
  let t = fs.readFileSync(f, 'utf8');
  const o = t;
  const re = names.sort((a, b) => b.length - a.length).join('|');
  t = t.replace(
    /(\[[\w.-]+\]|\[\([^\]]+\)\]|\([\w.:-]+\)|\*[\w:-]+)="([^"]*)"|(\{\{[\s\S]*?\}\})|@(if|for|switch|case|else\s+if)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)|@let\s+\w+\s*=\s*([^;]+);/g,
    (w) => {
      const qi = w.indexOf('"');
      if (qi !== -1 && /[\[(]/.test(w[0])) return w.slice(0, qi) + applyNames(w.slice(qi), re);
      return applyNames(w, re);
    }
  );
  if (t !== o) { fs.writeFileSync(f, t); console.log('fix', f); } else console.log('==', f, 'sem mudança');
}
