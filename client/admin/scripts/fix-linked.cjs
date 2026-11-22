// Liga membros do componente (input/output/viewChild) ao store via `refs` no state.
const fs = require('fs');

const CFG = [
  {
    store: 'src/app/features/clientes/documentos-modal.store.ts',
    comp: 'src/app/features/clientes/documentos-modal.component.ts',
    iface: 'DocModalRefs',
    members: `  cliente: Signal<Cliente>;
  fechou: OutputEmitterRef<void>;`,
    compMembers: `  readonly cliente = input.required<Cliente>();
  readonly fechou = output<void>();`,
    uses: /\bstore\.(cliente|fechou)\b/g,
    rep: 'store.refs()!.$1',
  },
  {
    store: 'src/app/features/cms/cms.store.ts',
    comp: 'src/app/features/cms/cms.component.ts',
    iface: 'CmsRefs',
    members: `  lightboxEl: Signal<ElementRef<HTMLElement> | undefined>;`,
    compMembers: `  protected readonly lightboxEl = viewChild<ElementRef<HTMLElement>>('lightbox');`,
    uses: /\bstore\.(lightboxEl)\b/g,
    rep: 'store.refs()!.$1',
  },
  {
    store: 'src/app/features/pdv/pdv.store.ts',
    comp: 'src/app/features/pdv/pdv.component.ts',
    iface: 'PdvRefs',
    members: `  modalVoltar: Signal<ElementRef<HTMLButtonElement> | undefined>;`,
    compMembers: `  protected readonly modalVoltar = viewChild<ElementRef<HTMLButtonElement>>('modalVoltar');`,
    uses: /\bstore\.(modalVoltar)\b/g,
    rep: 'store.refs()!.$1',
  },
  {
    store: 'src/app/shared/components/tape-chart/tape-chart.store.ts',
    comp: 'src/app/shared/components/tape-chart/tape-chart.component.ts',
    iface: 'TapeChartRefs',
    members: `  mapa: Signal<MapaQuarto[]>;
  quartoAcao: OutputEmitterRef<{ q: MapaQuarto; acao: 'bloquear' | 'desbloquear' | 'limpar' | 'manut' }>;
  novaReserva: OutputEmitterRef<{ idacomodacao: number; entrada: string; saida: string }>;`,
    compMembers: `  readonly mapa = input<MapaQuarto[]>([]);
  readonly quartoAcao = output<{ q: MapaQuarto; acao: 'bloquear' | 'desbloquear' | 'limpar' | 'manut' }>();
  readonly novaReserva = output<{ idacomodacao: number; entrada: string; saida: string }>();`,
    uses: /\bstore\.(mapa|quartoAcao|novaReserva)\b/g,
    rep: 'store.refs()!.$1',
  },
  {
    store: 'src/app/shared/components/nova-reserva-dialog/nova-reserva-dialog.store.ts',
    comp: 'src/app/shared/components/nova-reserva-dialog/nova-reserva-dialog.component.ts',
    iface: 'NovaReservaRefs',
    members: `  preseed: Signal<{ idacomodacao: number; entrada: string; saida: string } | null>;
  criada: OutputEmitterRef<void>;`,
    compMembers: `  readonly preseed = input<{ idacomodacao: number; entrada: string; saida: string } | null>(null);
  readonly criada = output<void>();`,
    uses: /\bstore\.(preseed|criada)\b/g,
    rep: 'store.refs()!.$1',
  },
];

for (const c of CFG) {
  let t = fs.readFileSync(c.store, 'utf8');
  const cls = (t.match(/export const (\w+) = signalStore/) || [])[1];
  const stateIface = (t.match(/interface (\w+State)\s*\{/) || [])[1];
  // 1) interface de refs antes do signalStore
  if (!t.includes(`interface ${c.iface}`)) {
    t = t.replace(new RegExp(`(\\n)(export const ${cls} = signalStore)`),
      `\nexport interface ${c.iface} {\n${c.members}\n}\n$1$2`);
  }
  // 2) refs no state
  if (stateIface && !new RegExp(`interface ${stateIface} \\{[^}]*refs:`).test(t)) {
    t = t.replace(new RegExp(`(interface ${stateIface} \\{)`), `$1\n  refs: ${c.iface} | null;`);
    t = t.replace(/(withState<\w+State>\(\{)/, `$1\n    refs: null,`);
  }
  // 3) metodo vincular no return do withMethods
  if (!t.includes('vincular(')) {
    const wi = t.indexOf('withMethods(');
    if (wi < 0) { console.log('SEM withMethods', c.store); continue; }
    const ri = t.indexOf('return {', wi);
    t = t.slice(0, ri + 8) + `\n    vincular(r: ${c.iface}): void {\n      patchState(store, { refs: r });\n    },` + t.slice(ri + 8);
  }
  // 4) usos
  t = t.replace(c.uses, c.rep);
  fs.writeFileSync(c.store, t);

  // 5) componente: declara membros + chama vincular
  let ct = fs.readFileSync(c.comp, 'utf8');
  const firstMember = c.compMembers.split('\n')[0].trim().split(/[= ]/)[0].replace('readonly', '');
  if (!ct.includes('vincular')) {
    // remove declaracoes duplicadas ja existentes no componente
    const keep = [];
    for (const line of c.compMembers.split('\n')) {
      const nm = (line.match(/readonly (\w+)/) || [])[1];
      if (nm && !new RegExp(`\\b${nm}\\s*=\\s*(input|output|model|viewChild)`).test(ct)) keep.push(line);
    }
    const all = keep.join('\n');
    // injeta apos "protected readonly store = inject(X);"
    ct = ct.replace(/(protected readonly store = inject\(\w+Store\);)/,
      `$1\n${all}\n\n  constructor() {\n    this.store.vincular({ ${Object.keys({}).length ? '' : ''}${
        c.members.split('\n').map(l => l.trim().split(':')[0]).map(n => `${n}: this.${n}`).join(', ')
      } });\n  }`);
    // garante imports de input/output/viewChild conforme usados
    const needIn = c.members.includes('Signal<') && c.compMembers.includes('input');
    const needOut = c.members.includes('OutputEmitterRef');
    const needVc = c.compMembers.includes('viewChild');
    ct = ct.replace(/import \{([^}]*)\} from '@angular\/core';/, (w, n) => {
      const cur = new Set(n.split(',').map(s => s.trim()));
      if (needIn) cur.add('input');
      if (needOut) cur.add('output');
      if (needVc) { cur.add('viewChild'); cur.add('ElementRef'); }
      return `import { ${[...cur].join(', ')} } from '@angular/core';`;
    });
    fs.writeFileSync(c.comp, ct);
  }
  console.log('OK', cls);
}
console.log('fim');
