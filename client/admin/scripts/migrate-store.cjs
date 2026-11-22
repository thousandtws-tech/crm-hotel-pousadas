#!/usr/bin/env node
/**
 * migrate-store.cjs — codemod: @Directive() abstract XStore → signalStore()
 * Uso: node scripts/migrate-store.cjs <arquivo.store.ts> [--apply]
 */
const fs = require('fs');
const file = process.argv[2];
const apply = process.argv.includes('--apply');
if (!file) { console.error('uso: migrate-store.cjs <store.ts> [--apply]'); process.exit(1); }
const src = fs.readFileSync(file, 'utf8');
const warn = (m) => console.error(`  ! ${m}`);

function matchParen(s, pos, open = '(', close = ')') {
  let d = 0, i = pos, str = null;
  while (i < s.length) {
    const c = s[i];
    if (str) { if (c === '\\') { i += 2; continue; } if (c === str) str = null; i++; continue; }
    if (c === "'" || c === '"' || c === '`') { str = c; i++; continue; }
    if (c === open) d++;
    else if (c === close) { d--; if (d === 0) return i; }
    i++;
  }
  return -1;
}

/** remove comentários line/block do início e devolve {comment, rest} */
function stripLeadingComments(t) {
  let comment = '', rest = t;
  for (;;) {
    rest = rest.trimStart();
    if (rest.startsWith('//')) {
      const e = rest.indexOf('\n');
      comment += rest.slice(0, e === -1 ? rest.length : e) + '\n';
      rest = e === -1 ? '' : rest.slice(e + 1);
      continue;
    }
    if (rest.startsWith('/*')) {
      const e = rest.indexOf('*/');
      comment += rest.slice(0, e + 2) + '\n';
      rest = rest.slice(e + 2);
      continue;
    }
    break;
  }
  return { comment: comment.trimEnd(), rest: rest.trimStart() };
}

const ACCESS_SRC = 'protected|private|public|readonly|static|abstract|override|declare';
const stripAccess = (s) => s.replace(new RegExp(`^\\s*(?:(?:${ACCESS_SRC})\\s+)*`), '');

// ---- localizar a classe ----------------------------------------------------
const cm = src.match(/@Directive\(\)[\s\S]*?export\s+abstract\s+class\s+(\w+)(?:\s+implements\s+[^\{]+)?\s*\{/);
if (!cm) { console.error('classe @Directive não encontrada'); process.exit(1); }
const className = cm[1];
const classStart = src.indexOf('{', cm.index + cm[0].length - 1);
let depth = 0, classEnd = -1;
for (let i = classStart; i < src.length; i++) {
  const c = src[i];
  if (c === '{') depth++;
  else if (c === '}') { depth--; if (depth === 0) { classEnd = i; break; } }
}
const body = src.slice(classStart + 1, classEnd);
const header = src.slice(0, cm.index);

// ---- separar membros top-level ----------------------------------------------
// campo termina em `;` quando TODAS as profundidades (), [], {} são 0.
// método termina no `}` que fecha seu bloco (depth 0) SE o membro pendente
// parecer método (nome( ou nome<...>( ou get nome() após modificadores).
const members = [];
{
  let i = 0, b = 0, p = 0, k = 0, cur = '', str = null;
  let depth0BraceIsType = false; // `{` no depth0 precedida de : | & = , → literal de tipo, não corpo
  const prevNonWs = () => {
    for (let j = cur.length - 2; j >= 0; j--) if (!/\s/.test(cur[j])) return cur[j];
    return '';
  };
  const pendingIsMethod = () => {
    const t = stripLeadingComments(cur).rest;
    const s = stripAccess(t);
    if (/^(get|set)\s+\w+\s*\(/.test(s)) return true;
    if (/^(async\s+)?\w+\s*(<[^(]*>)?\s*\(/.test(s)) return true;
    if (/^constructor\s*\(/.test(s)) return true;
    return false;
  };
  while (i < body.length) {
    const c = body[i];
    if (str) {
      cur += c;
      if (c === '\\') { cur += body[i + 1] || ''; i += 2; continue; }
      if (c === str) str = null;
      i++; continue;
    }
    if (c === '/' && body[i + 1] === '/') {
      const e = body.indexOf('\n', i);
      cur += body.slice(i, e === -1 ? body.length : e);
      i = e === -1 ? body.length : e;
      continue;
    }
    if (c === '/' && body[i + 1] === '*') {
      const e = body.indexOf('*/', i);
      cur += body.slice(i, e === -1 ? body.length : e + 2);
      i = e === -1 ? body.length : e + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { str = c; cur += c; i++; continue; }
    if (c === '{') {
      if (b === 0) depth0BraceIsType = /[:|&=,<]/.test(prevNonWs());
      b++; cur += c; i++; continue;
    }
    if (c === '}') {
      b--; cur += c;
      if (b === 0 && p === 0 && k === 0 && !depth0BraceIsType && pendingIsMethod()) {
        const t = cur.trim(); if (t) members.push(t); cur = ''; i++;
        while (i < body.length && /\s/.test(body[i])) i++;
        continue;
      }
      i++; continue;
    }
    cur += c;
    if (c === '(') p++;
    else if (c === ')') p--;
    else if (c === '[') k++;
    else if (c === ']') k--;
    else if (c === ';' && b === 0 && p === 0 && k === 0) { const t = cur.trim(); if (t) members.push(t); cur = ''; i++; while (i < body.length && /\s/.test(body[i])) i++; continue; }
    i++;
  }
  const t = cur.trim(); if (t) members.push(t);
}

// ---- classificar -------------------------------------------------------------
const deps = [], state = [], computeds = [], props = [], closures = [], methods = [], moduleFns = [];
const hooks = { onInit: [], onDestroy: [] };
const compMembers = [];

const MODS = '(?:(?:protected|private|public|readonly|static|abstract|override|async)\\s+)*';
for (const raw of members) {
  const { comment, rest: t0 } = stripLeadingComments(raw);
  const t = t0.trim();
  if (!t) continue;
  if (/^constructor\s*\(/.test(t)) {
    const bi = t.indexOf('{');
    hooks.onInit.push(t.slice(bi + 1, t.lastIndexOf('}')).trim());
    continue;
  }
  const lc = t.match(new RegExp(`^${MODS}(ngOn\\w+|ngAfter\\w+)\\s*\\([^)]*\\)\\s*(?::\\s*[^{]+)?\\{`));
  if (lc) {
    const bi = t.indexOf('{');
    const inner = t.slice(bi + 1, t.lastIndexOf('}')).trim();
    if (lc[1] === 'ngOnInit') hooks.onInit.push(inner);
    else if (lc[1] === 'ngOnDestroy') hooks.onDestroy.push(inner);
    else warn(`hook ${lc[1]} ignorado — revisar`);
    continue;
  }
  // declare/abstract → membros do componente (hostDirectives / inputs da rota)
  if (/^(?:declare\s+)?(?:protected|public|readonly|private|abstract|\s)*\b(?:declare|abstract)\b/.test(t)) {
    const nm = t.match(/(\w+)\s*[:=]/);
    if (nm) { compMembers.push({ name: nm[1], text: t, comment }); continue; }
  }
  // campo: `mods nome (: T)? = INIT ;` — tipo permite `=>` (arrow types)
  const fm = t.match(new RegExp(`^(${MODS.replace(/\s/g, '\\s')})?(\\w+)\\s*(?::\\s*((?:[^;=]|=(?=>)|\\{(?:[^{}]|\\{[^{}]*\\})*\\})+?))?\\s*=(?![>=])\\s*([\\s\\S]+);$`));
  if (fm) {
    const [, mods = '', name, type, initRaw] = fm;
    const iv = initRaw.trim();
    if (/^(input|output|model|viewChild|viewChildren|contentChild)\s*[<(]/.test(iv)) {
      compMembers.push({ name, text: t, comment });
      continue;
    }
    const inj = iv.match(/^inject(?:<([^>]+)>)?\((\w+)?\)\s*$/);
    if (inj) { deps.push({ name, type: inj[1] || inj[2] }); continue; }
    if (/^inject\(/.test(iv)) { props.push({ name, init: iv, type, comment }); continue; }
    const sm = iv.match(/^signal(?:<([\s\S]+)>)?\(([\s\S]+)\)$/);
    if (sm) { state.push({ name, init: sm[2].trim().replace(/,\s*$/, ''), type: sm[1]?.trim(), comment }); continue; }
    if (/^computed\s*[<(]/.test(iv)) { computeds.push({ name, expr: iv, comment }); continue; }
    if (/^linkedSignal\s*[<(]/.test(iv)) { warn(`linkedSignal "${name}" → prop`); props.push({ name, init: iv, type, comment }); continue; }
    if (mods.includes('private')) { closures.push({ name, init: iv, type }); continue; }
    props.push({ name, init: iv, type, comment });
    continue;
  }
  // campo sem init: `mods nome: T;`
  const bm = t.match(new RegExp(`^(${MODS.replace(/\s/g, '\\s')})?(\\w+)\\s*:\\s*([^=;]+);$`));
  if (bm && !bm[3].includes('(')) {
    const [, mods = '', name, type] = bm;
    if (mods.includes('private')) closures.push({ name, type: type.trim() });
    else { warn(`campo público sem init: ${name}`); props.push({ name, init: 'undefined!', type: type.trim(), comment }); }
    continue;
  }
  // getter ou método
  const gm = t.match(/^(?:(?:protected|private|public)\s+)?get\s+(\w+)\s*\(\s*\)/);
  const mm = t.match(new RegExp(`^(${MODS.replace(/\s/g, '\\s')})?(\\w+)\\s*[<(]`));
  if ((gm || mm) && t.endsWith('}')) {
    const name = (gm || mm)[gm ? 2 : 2] || (gm || mm)[1];
    const methName = gm ? gm[1] : mm[2];
    const isPrivate = /\bprivate\b/.test(t.slice(0, 60));
    const isStatic = /\bstatic\b/.test(t.slice(0, 60));
    const clean = t.replace(/^((?:protected|private|public|readonly|static|abstract|override|declare)\s+)+/, '');
    methods.push({ name: methName, text: clean, priv: isPrivate, static: isStatic, comment, usesThis: /\bthis\./.test(clean) });
    continue;
  }
  warn(`não classificado: ${t.slice(0, 100).replace(/\n/g, ' ')}`);
}

const depNames = new Set(deps.map(d => d.name));
const stateNames = new Set(state.map(s => s.name));
const propNames = new Set(props.map(p => p.name));
const compNames = new Set(computeds.map(c => c.name));
const closureNames = new Set(closures.map(c => c.name));
const methodNamesAll = new Set(methods.map(m => m.name));
const storeNames = new Set([...stateNames, ...propNames, ...compNames]);

// métodos privados/static SEM this. → funções de módulo (inits podem usá-los)
for (const m of methods) {
  if ((m.priv || m.static) && !m.usesThis) moduleFns.push(m);
}
const moduleFnNames = new Set(moduleFns.map(m => m.name));
const realMethods = methods.filter(m => !moduleFnNames.has(m.name));

// deps referenciados em inits de props/state → hoist no withProps factory
const propDeps = new Set();
for (const p of props.concat(state)) {
  for (const d of depNames) if (p.init.includes(`this.${d}`)) propDeps.add(d);
}

// props/state cujo init referencia métodos (this.m) ou closures/members
// → init tardio: valor no onInit, quando `store` já tem métodos.
const lateProps = new Set(), lateState = new Set();
for (const p of props) {
  if (/\bthis\./.test(p.init)) {
    // refs a deps são resolvidos no factory; refs a métodos/estado → tardio
    const afterDeps = p.init.replace(new RegExp(`\\bthis\\.(?:${[...depNames].join('|')})\\b`, 'g'), '');
    if (/\bthis\./.test(afterDeps)) lateProps.add(p.name);
  }
}
for (const s of state) {
  if (/\bthis\./.test(s.init)) {
    const afterDeps = s.init.replace(new RegExp(`\\bthis\\.(?:${[...depNames].join('|')}|${[...closureNames].join('|')})\\b`, 'g'), '');
    // moduleFns ainda não existem como this.m — viram bare calls, ok no init
    const afterFns = afterDeps.replace(new RegExp(`\\bthis\\.(?:${[...moduleFnNames].join('|') || 'NOFN'})\\b`, 'g'), '');
    if (/\bthis\./.test(afterFns)) lateState.add(s.name);
  }
}

function rewrite(code, inPropFactory = false) {
  let out = code;
  for (const n of moduleFnNames) out = out.replace(new RegExp(`\\b${className}\\.${n}\\b`, 'g'), n);
  for (const d of depNames) out = out.replace(new RegExp(`\\bthis\\.${d}\\b`, 'g'), d);
  for (const n of closureNames) out = out.replace(new RegExp(`\\bthis\\.${n}\\b`, 'g'), n);
  for (const n of moduleFnNames) out = out.replace(new RegExp(`\\bthis\\.${n}\\b`, 'g'), n);
  for (const n of storeNames) out = out.replace(new RegExp(`\\bthis\\.${n}\\b`, 'g'), `store.${n}`);
  // métodos privados com this. ficam dentro do return → this.x() vira this.x() (mesmo objeto)
  for (const n of stateNames) {
    for (const op of ['set', 'update']) {
      const needle = `store.${n}.${op}(`;
      let idx;
      while ((idx = out.indexOf(needle)) !== -1) {
        const open = idx + needle.length - 1;
        const close = matchParen(out, open);
        if (close === -1) break;
        const arg = out.slice(open + 1, close).trim().replace(/[,;]\s*$/, '');
        const repl = op === 'set'
          ? `patchState(store, { ${n}: ${arg} })`
          : `patchState(store, { ${n}: (${arg})(store.${n}()) })`;
        out = out.slice(0, idx) + repl + out.slice(close + 1);
      }
    }
  }
  return out;
}

function inferType(init) {
  const t = init.trim();
  if (t === 'true' || t === 'false') return 'boolean';
  if (/^-?[\d.]+$/.test(t)) return 'number';
  if (t === 'null' || t === 'undefined') return t;
  if (/^['"`]/.test(t)) return 'string';
  if (/^\[\s*\]/.test(t)) return 'never[] /* FIX */';
  if (t.startsWith('[')) return 'unknown[] /* FIX */';
  if (t.startsWith('{')) return 'Record<string, unknown> /* FIX */';
  if (t === 'new Map()' || t === 'new Set()') return t;
  return 'unknown /* FIX */';
}

const stateName = className.replace(/Store$/, '') + 'State';
const out = [];
out.push(header.trimEnd());
out.push(`import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';`);
out.push('');
// funções de módulo (privadas sem this)
for (const m of moduleFns) {
  const txt = m.text.replace(/^(async\s+)?(\w+)\s*/, (a, asy, n) => `${asy || ''}function ${n} `);
  out.push(txt);
  out.push('');
}
if (state.length) {
  out.push(`interface ${stateName} {`);
  for (const s of state) out.push(`  ${s.name}: ${s.type || inferType(s.init)};`);
  out.push(`}\n`);
}
out.push(`export const ${className} = signalStore(`);
if (state.length) {
  out.push(`  withState<${stateName}>({`);
  for (const s of state) {
    let init = s.init;
    for (const d of depNames) init = init.replace(new RegExp(`\\bthis\\.${d}\\b`, 'g'), d);
    for (const n of closureNames) init = init.replace(new RegExp(`\\bthis\\.${n}\\b`, 'g'), n);
    for (const n of moduleFnNames) init = init.replace(new RegExp(`\\bthis\\.${n}\\b`, 'g'), n);
    if (lateState.has(s.name)) init = `null as unknown as ${s.type || inferType(s.init)} /* lateInit */`;
    if (/\bthis\./.test(init)) { warn(`state "${s.name}" init usa this. — revisar`); init = init.replace(/\bthis\./g, 'store.'); }
    out.push(`    ${s.name}: ${init},`);
  }
  out.push(`  }),`);
}
const realProps = props.filter(p => p.init);
if (realProps.length) {
  if (propDeps.size) {
    out.push(`  withProps(() => {`);
    for (const d of propDeps) {
      const dep = deps.find(x => x.name === d);
      out.push(`    const ${d} = inject(${dep.type});`);
    }
    out.push(`    return {`);
    for (const p of realProps) {
      let init = p.init;
      for (const d of depNames) init = init.replace(new RegExp(`\\bthis\\.${d}\\b`, 'g'), d);
      for (const n of closureNames) init = init.replace(new RegExp(`\\bthis\\.${n}\\b`, 'g'), n);
      for (const n of moduleFnNames) init = init.replace(new RegExp(`\\bthis\\.${n}\\b`, 'g'), n);
      if (lateProps.has(p.name)) init = `undefined as unknown as ${p.type || 'unknown /* FIX */'} /* lateInit */`;
      for (const n of moduleFnNames) init = init.replace(new RegExp(`\\b${className}\\.${n}\\b`, 'g'), n);
      if (/\bthis\./.test(init)) { warn(`prop "${p.name}" init usa this. — revisar`); init = init.replace(/\bthis\./g, 'store.'); }
      out.push(`      ${p.name}: ${init},`);
    }
    out.push(`    };`);
    out.push(`  }),`);
  } else {
    out.push(`  withProps(() => ({`);
    for (const p of realProps) {
      let init = p.init;
      for (const n of closureNames) init = init.replace(new RegExp(`\\bthis\\.${n}\\b`, 'g'), n);
      for (const n of moduleFnNames) init = init.replace(new RegExp(`\\bthis\\.${n}\\b`, 'g'), n);
      if (lateProps.has(p.name)) init = `undefined as unknown as ${p.type || 'unknown /* FIX */'} /* lateInit */`;
      for (const n of moduleFnNames) init = init.replace(new RegExp(`\\b${className}\\.${n}\\b`, 'g'), n);
      if (/\bthis\./.test(init)) { warn(`prop "${p.name}" init usa this. — revisar`); init = init.replace(/\bthis\./g, 'store.'); }
      out.push(`    ${p.name}: ${init},`);
    }
    out.push(`  })),`);
  }
}
for (const c of computeds) {
  const expr = rewrite(c.expr);
  if (/\bthis\./.test(expr)) warn(`computed "${c.name}" com this. residual — revisar`);
  out.push(`  withComputed((store) => ({`);
  out.push(`    ${c.name}: ${expr},`);
  out.push(`  })),`);
}
out.push(`  withMethods(`);
out.push(`    (store${deps.length ? ',' : ''}`);
if (deps.length) out.push(`      ${deps.map(d => `${d.name} = inject(${d.type})`).join(',\n      ')},`);
out.push(`    ) => {`);
for (const c of closures) out.push(`      let ${c.name}${c.type ? `: ${c.type}` : ''}${c.init ? ` = ${c.init}` : ''};`);
if (closures.length) out.push('');
out.push(`      return {`);
for (const m of realMethods) {
  const text = rewrite(m.text);
  const residual = text.replace(/\bthis\.\w+\s*\(/g, '');
  if (/\bthis\./.test(residual)) warn(`método "${m.name}" com this. residual`);
  if (m.comment) out.push('        ' + m.comment.replace(/\n/g, '\n        '));
  out.push('        ' + text.replace(/\n/g, '\n        ') + ',');
}
out.push(`      };`);
out.push(`    },`);
out.push(`  ),`);
if (hooks.onInit.length || hooks.onDestroy.length || lateProps.size || lateState.size) {
  out.push(`  withHooks({`);
  out.push(`    onInit(store) {`);
  const hookRewrite = (code) => rewrite(code).replace(/\bthis\.(\w+)/g, 'store.$1');
  for (const p of props) {
    if (!lateProps.has(p.name)) continue;
    let init = hookRewrite(p.init);
    if (p.comment) out.push('      ' + p.comment.replace(/\n/g, '\n      '));
    out.push(`      store.${p.name} = ${init};`);
  }
  for (const s of state) {
    if (!lateState.has(s.name)) continue;
    let init = hookRewrite(s.init);
    out.push(`      patchState(store, { ${s.name}: ${init} });`);
  }
  for (const h of hooks.onInit) {
    out.push('      ' + hookRewrite(h).replace(/\n/g, '\n      '));
  }
  out.push(`    },`);
  if (hooks.onDestroy.length) {
    out.push(`    onDestroy(store) {`);
    for (const h of hooks.onDestroy) {
      out.push('      ' + hookRewrite(h).replace(/\n/g, '\n      '));
    }
    out.push(`    },`);
  }
  out.push(`  }),`);
}
out.push(`);`);
out.push(`export type ${className} = InstanceType<typeof ${className}>;`);
out.push('');

// limpar imports mortos: nome não usado no corpo final → remove
let result = out.join('\n');
{
  const bodyOnly = result.replace(/import[\s\S]*?from\s*'[^']+';/g, '');
  result = result.replace(/import\s*\{([^}]*)\}\s*from\s*'([^']+)';/g, (whole, names, mod) => {
    const keep = names.split(',').map(s => s.trim()).filter(n => {
      if (!n) return false;
      const base = n.split(/\s+as\s+/).pop();
      return new RegExp(`\\b${base}\\b`).test(bodyOnly) && !/^(Directive|OnInit|OnDestroy|AfterViewInit|AfterViewChecked|OnChanges|SimpleChanges|Type|HostBinding|HostListener|Input|Output|ViewChild|ContentChild)$/.test(base);
    });
    return keep.length ? `import { ${keep.join(', ')} } from '${mod}';` : '';
  });
  result = result.replace(/\n{3,}/g, '\n\n');
}
if (apply) {
  fs.writeFileSync(file, result);
  const allNames = [...new Set([...stateNames, ...propNames, ...compNames, ...realMethods.map(m => m.name)])];
  fs.writeFileSync(`/tmp/${className}.members.json`, JSON.stringify({ store: className, members: allNames, compMembers: compMembers.map(c => c.name) }, null, 1));
} else console.log(result);
console.error(`OK ${className}: ${state.length} state · ${props.length} props · ${computeds.length} computed · ${realMethods.length} métodos(+${moduleFns.length} modfns) · ${deps.length} deps · ${closures.length} closures${compMembers.length ? ' · COMP: ' + compMembers.map(c => c.name).join(',') : ''}`);
