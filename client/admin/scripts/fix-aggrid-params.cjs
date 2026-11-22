const fs = require('fs'), path = require('path');
const KEYS = { valueFormatter: 'ValueFormatterParams', valueGetter: 'ValueGetterParams', tooltipValueGetter: 'ValueGetterParams', cellClass: 'CellClassParams', cellStyle: 'CellStyleParams', editable: 'CellClassParams', onCellClicked: 'CellClickedEvent', onCellValueChanged: 'CellValueChangedEvent', cellRenderer: 'ICellRendererParams', onSelectionChanged: 'SelectionChangedEvent', onRowClicked: 'RowClickedEvent' };
function* walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) yield* walk(p); else if (e.name.endsWith('.store.ts')) yield p; } }
for (const f of walk('src/app')) {
  let t = fs.readFileSync(f, 'utf8'), ch = false;
  for (const [k, ty] of Object.entries(KEYS)) {
    const re = new RegExp(`\\b${k}: \\((\\w+)\\) =>`, 'g');
    if (re.test(t)) { t = t.replace(re, `${k}: ($1: ${ty}) =>`); ch = true; }
  }
  if (!ch) continue;
  const used = [...new Set(Object.values(KEYS).filter(ty => t.includes(`: ${ty}`) || t.includes(`<${ty}`)))];
  const m = t.match(/import type \{([^}]*)\} from 'ag-grid-community';/);
  if (m) {
    const cur = new Set(m[1].split(',').map(s => s.trim()));
    const add = used.filter(u => !cur.has(u));
    if (add.length) t = t.replace(m[0], `import type { ${[...cur, ...add].join(', ')} } from 'ag-grid-community';`);
  } else if (/from 'ag-grid-community';/.test(t)) {
    t = t.replace(/import \{([^}]*)\} from 'ag-grid-community';/, (w, n) => `import type { ${[...new Set([...n.split(',').map(s=>s.trim()), ...used])].join(', ')} } from 'ag-grid-community';`);
  } else t = `import type { ${used.join(', ')} } from 'ag-grid-community';\n` + t;
  fs.writeFileSync(f, t);
  console.log('OK', path.basename(f));
}
