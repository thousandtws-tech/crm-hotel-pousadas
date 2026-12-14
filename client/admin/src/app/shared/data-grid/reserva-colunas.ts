// Colunas compartilhadas pelas listas de Reservas e Recepção.
import type { ColDef } from 'ag-grid-community';
import type { ReservaResumo } from '@core/models/reservas.models';
import { num } from '@core/utils/num.utils';
import {
  AcaoDef,
  AcoesCell,
  AvatarNomeCell,
  DotTextoCell,
  fmtDataGrid,
  StatusChipCell,
  TextoSubCell,
} from './grid-cells';

export interface ReservaColunasDeps {
  iniciais: (nome: string) => string;
  noites: (r: ReservaResumo) => number;
  emCurso: (r: ReservaResumo) => boolean;
  chegaHoje: (r: ReservaResumo) => boolean;
  st: (status: ReservaResumo['status']) => { rotulo: string; bg: string; fg: string };
  abrir: (r: ReservaResumo) => void;
  acoes: (r: ReservaResumo) => AcaoDef<ReservaResumo>[];
}

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function periodo(r: ReservaResumo): string {
  const entrada = fmtDataGrid(r.entradaprevista);
  const saida = fmtDataGrid(r.saidaprevista);
  const mesmoAno = entrada.slice(-4) === saida.slice(-4);
  return `${mesmoAno ? entrada.slice(0, 5) : entrada} a ${saida}`;
}

export function reservaColunas(d: ReservaColunasDeps): ColDef<ReservaResumo>[] {
  return [
    {
      headerName: 'Hóspede',
      field: 'cliente_nome',
      flex: 1.8,
      minWidth: 208,
      cellRenderer: AvatarNomeCell,
      cellRendererParams: {
        fotoClienteId: (r: ReservaResumo) => r.cliente_tem_foto === false ? null : r.idcliente,
        iniciais: (r: ReservaResumo) => d.iniciais(r.cliente_nome),
        abrir: d.abrir,
        titulo: (r: ReservaResumo) => r.cliente_nome,
        subtitulo: (r: ReservaResumo) =>
          `Reserva nº ${r.id} · ${r.quantidade_hospedes} ${r.quantidade_hospedes === 1 ? 'hóspede' : 'hóspedes'}`,
      },
    },
    {
      headerName: 'Acomodação',
      field: 'acomodacao_nome',
      flex: 1.2,
      minWidth: 150,
      tooltipField: 'acomodacao_nome',
      cellRenderer: DotTextoCell,
      cellRendererParams: {
        cor: (r: ReservaResumo) => r.acomodacao_cor,
        titulo: (r: ReservaResumo) => r.acomodacao_nome,
        sub: (r: ReservaResumo) => `Nº ${r.acomodacao_numero}`,
      },
    },
    {
      headerName: 'Estadia',
      field: 'entradaprevista',
      flex: 1.4,
      minWidth: 170,
      tooltipValueGetter: ({ data }) => data && periodo(data),
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: periodo,
        sub: (r: ReservaResumo) => {
          const n = d.noites(r);
          const tags = d.emCurso(r) ? ' · em curso' : d.chegaHoje(r) ? ' · chega hoje' : '';
          return `${n} ${n === 1 ? 'noite' : 'noites'}${tags}`;
        },
      },
    },
    {
      headerName: 'Diária',
      field: 'valordiaria',
      minWidth: 142,
      valueGetter: ({ data }) => data ? num(data.valordiaria) : null,
      filter: 'agNumberColumnFilter',
      cellClass: 'dg-valores-reserva',
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (r: ReservaResumo) => BRL.format(num(r.valordiaria)),
        sub: (r: ReservaResumo) =>
          r.valor_estadia != null ? `Total ${BRL.format(num(r.valor_estadia))}` : '',
      },
    },
    {
      headerName: 'Status',
      field: 'status',
      minWidth: 112,
      filterValueGetter: ({ data }) => data
        ? [d.st(data.status).rotulo, data.consumo_lancado ? 'Com consumo' : ''].filter(Boolean).join(' · ')
        : '',
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (r: ReservaResumo) => d.st(r.status).rotulo,
        extra: (r: ReservaResumo) => r.consumo_lancado ? 'Com consumo' : '',
        tom: () => 'neutro' as const,
        cor: (r: ReservaResumo) => ({ fundo: d.st(r.status).bg, texto: d.st(r.status).fg }),
      },
    },
    {
      headerName: 'Ações',
      colId: 'acoes',
      width: 168,
      suppressSizeToFit: true,
      suppressAutoSize: true,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (r: ReservaResumo): AcaoDef<ReservaResumo>[] => [
          { icone: 'visibility', titulo: 'Abrir reserva', rotulo: 'Abrir', onClick: d.abrir },
          ...d.acoes(r),
        ],
      },
    },
  ];
}
