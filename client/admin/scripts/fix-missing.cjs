// Re-injeta `const nome = inject(Tipo)` no bloco que usa o nome.
const fs = require('fs');
const { execSync } = require('child_process');
const out = fs.readFileSync(process.argv[2], 'utf8'); // tsc dump
const errs = [];
for (const l of out.split('\n')) {
  const m = l.match(/(src[\\/]app[\\/][^\s(]+)\((\d+),\d+\): error TS(2304|2552): Cannot find name '(\w+)'/);
  if (m) errs.push({ file: m[1].replace(/\\/g, '/'), line: +m[2], name: m[4] });
}
const FALLBACK = { fb: 'FormBuilder', rt: 'RealtimeService', auth: 'AuthStore', router: 'Router', notify: 'NotifyService', tour: 'TourService', confirm: 'ConfirmService', destroyRef: 'DestroyRef', location: 'Location', dialog: 'MatDialog' };
const byFile = {};
for (const e of errs) (byFile[e.file] ||= []).push(e);
const IMPORTS = { FormBuilder: "@angular/forms", RealtimeService: "@core/services/realtime.service", AuthStore: "@core/services/auth.store", Router: "@angular/router", NotifyService: "@core/services/notify.service", TourService: "@core/services/tour.service", ConfirmService: "@core/services/confirm.service", DestroyRef: "@angular/core", Location: "@angular/common", MatDialog: "@angular/material/dialog" };
for (const [file, es] of Object.entries(byFile)) {
  let t = fs.readFileSync(file, 'utf8');
  const map = new Map(Object.entries(FALLBACK));
  for (const m of t.matchAll(/(\w+)\s*=\s*inject\((\w+)\)/g)) map.set(m[1], m[2]);
  const lines = t.split('\n');
  for (const e of es.sort((a, b) => b.line - a.line)) { // bottom-up
    const type = map.get(e.name);
    if (!type) { console.log('SEM TIPO', file, e.name); continue; }
    if (new RegExp('const ' + e.name + ' = inject').test(t)) continue;
    // sobe a partir da linha do erro até achar `{` de um `=> {` / `) {` de factory/hook
    let ins = -1;
    for (let i = e.line - 1; i >= 0 && ins < 0; i--) {
      const s = lines[i];
      if (/=>\s*\{\s*$|\)\s*\{\s*$|^\s*(onInit|onDestroy)\s*\([^)]*\)\s*\{/.test(s)) { ins = i; break; }
    }
    if (ins < 0) { console.log('SEM BLOCO', file, e.name, e.line); continue; }
    const indent = '      ';
    lines.splice(ins + 1, 0, `${indent}const ${e.name} = inject(${type});`);
    t = lines.join('\n');
    // garante import
    if (!new RegExp("import[^;]*\b" + type + "\b[^;]*from").test(t)) {
      const src = IMPORTS[type];
      if (src) t = t.replace(/^(import [^\n]+\n)/m, `$1import { ${type} } from '${src}';\n`);
      else console.log('SEM IMPORT SRC', type, file);
    }
  }
  fs.writeFileSync(file, t);
}
console.log('arquivos:', Object.keys(byFile).length);
