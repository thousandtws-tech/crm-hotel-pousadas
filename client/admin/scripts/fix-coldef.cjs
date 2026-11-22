#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const ROOT = 'src/app';

const colDefFixes = [
  ['features/estoque/estoque.store.ts', 'colunasMov', 'MovimentoView'],
  ['features/pdv/pdv.store.ts', 'colunasComandas', 'ComandaView'],
  ['features/comunicacao/comunicacao.store.ts', 'colFila', 'ItemFila'],
  ['features/manutencao/manutencao.store.ts', 'colunasPmoc', 'PmocRegistro'],
  ['features/financeiro/caixa.store.ts', 'colTurnos', 'TurnoView'],
  ['features/financeiro/caixa.store.ts', 'colMov', 'MovimentoCaixaView'],
  ['features/financeiro/caixa.store.ts', 'colLinhas', 'ConferenciaLinha'],
  ['features/financeiro/split.store.ts', 'colApuracoes', 'TributoApuracao'],
  ['features/financeiro/split.store.ts', 'colEventos', 'SplitEventoView'],
  ['features/financeiro/fluxo-caixa.store.ts', 'colDias', 'FluxoCaixaDia'],
];

const asConstFixes = [
  ['features/reservas/reservas.store.ts', 'visoes'],
  ['features/pdv/pdv.store.ts', 'abas'],
  ['features/pdv/kds.store.ts', 'filtrosStatus'],
  ['features/comunicacao/comunicacao.store.ts', 'abas'],
];

function findArrEnd(t, arrStart) {
  let depth = 0;
  for (let i = arrStart; i < t.length; i++) {
    if (t[i] === '[') depth++;
    else if (t[i] === ']') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

function ensureImport(t, names) {
  for (const n of names) {
    if (!new RegExp(`import[\\s\\S]*\\b${n}\\b`).test(t)) {
      console.log('  WARN: missing import', n);
    }
  }
}

for (const [rel, prop, T] of colDefFixes) {
  const f = path.join(ROOT, rel);
  let t = fs.readFileSync(f, 'utf8');
  const propIdx = t.indexOf(`${prop}:`);
  if (propIdx === -1) { console.log(`  SKIP ${rel} ${prop} (not found)`); continue; }
  const colonIdx = t.indexOf(':', propIdx + prop.length);
  const arrStart = t.indexOf('[', colonIdx);
  if (arrStart === -1 || arrStart - colonIdx > 20) { console.log(`  SKIP ${rel} ${prop} (no literal array)`); continue; }
  const arrEnd = findArrEnd(t, arrStart);
  if (arrEnd === -1) continue;
  // Wrap: `prop: [` → `prop: ([`, `]` → `]) as ColDef<T>[]`
  t = t.slice(0, colonIdx + 1) + ' (' + t.slice(arrStart, arrEnd + 1) + `) as ColDef<${T}>[]` + t.slice(arrEnd + 1);
  fs.writeFileSync(f, t);
  console.log(`  ${rel} → ${prop} as ColDef<${T}>[]`);
  ensureImport(t, ['ColDef', T]);
}

for (const [rel, prop] of asConstFixes) {
  const f = path.join(ROOT, rel);
  let t = fs.readFileSync(f, 'utf8');
  const propIdx = t.indexOf(`${prop}:`);
  if (propIdx === -1) { console.log(`  SKIP ${rel} ${prop}`); continue; }
  const colonIdx = t.indexOf(':', propIdx + prop.length);
  const arrStart = t.indexOf('[', colonIdx);
  if (arrStart === -1 || arrStart - colonIdx > 20) continue;
  const arrEnd = findArrEnd(t, arrStart);
  if (arrEnd === -1) continue;
  const after = t.slice(arrEnd + 1);
  if (after.startsWith(' as const')) { console.log(`  OK ${rel} ${prop}`); continue; }
  t = t.slice(0, arrEnd + 1) + ' as const' + after;
  fs.writeFileSync(f, t);
  console.log(`  ${rel} → ${prop} as const`);
}
console.log('done');
