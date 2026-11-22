// Colunas da lista de reservas — compartilhada entre features/reservas e
// features/recepcao (mesma linha visual: avatar, dot da acomodacao, periodo,
// diaria, status, acoes). Recebe os helpers/acoes da tela via deps.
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
  acoes: (r: ReservaResumo) => AcaoDef<ReservaResumo>[];
}

export function reservaColunas(d: ReservaColunasDeps): ColDef<ReservaResumo>[] {
  return [
    {
      headerName: 'Hóspede',
      field: 'cliente_nome',
      flex: 1.8,
      minWidth: 200,
      cellRenderer: AvatarNomeCell,
      cellRendererParams: {
        iniciais: (r: ReservaResumo) => d.iniciais(r.cliente_nome),
        titulo: (r: ReservaResumo) => r.cliente_nome,
        subtitulo: (r: ReservaResumo) =>
          `Reserva Nº${r.id} · ${r.quantidade_hospedes} ${r.quantidade_hospedes === 1 ? 'hóspede' : 'hóspedes'}`,
      },
    },
    {
      headerName: 'Acomodação',
      field: 'acomodacao_nome',
      flex: 1.2,
      minWidth: 150,
      cellRenderer: DotTextoCell,
      cellRendererParams: {
        cor: (r: ReservaResumo) => r.acomodacao_cor,
        titulo: (r: ReservaResumo) => r.acomodacao_nome,
        sub: (r: ReservaResumo) => `Nº ${r.acomodacao_numero}`,
      },
    },
    {
      headerName: 'Período',
      field: 'entradaprevista',
      flex: 1.4,
      minWidth: 170,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (r: ReservaResumo) =>
          `${fmtDataGrid(String(r.entradaprevista).slice(0, 10)).slice(0, 5)} → ${fmtDataGrid(String(r.saidaprevista).slice(0, 10))}`,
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
      width: 150,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (r: ReservaResumo) =>
          `R$ ${num(r.valordiaria).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
        sub: (r: ReservaResumo) =>
          r.valor_estadia !== null
            ? `total R$ ${num(r.valor_estadia).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
            : '',
      },
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 130,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (r: ReservaResumo) => d.st(r.status).rotulo,
        tom: () => 'neutro' as const,
        cor: (r: ReservaResumo) => ({ fundo: d.st(r.status).bg, texto: d.st(r.status).fg }),
      },
    },
    {
      headerName: 'Ações',
      width: 140,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: { acoes: (r: ReservaResumo) => d.acoes(r) },
    },
  ];
}
