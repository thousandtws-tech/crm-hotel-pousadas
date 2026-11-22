// Colunas AG Grid da tabela "Eventos recebidos" — mesma em Detalhe, Spedy,
// Infobip e Z-API (todas leem EventoIntegracaoView).
import type { ColDef } from 'ag-grid-community';
import type { EventoIntegracaoView } from '@core/models/integracoes.models';
import { fmtDataHoraGrid, StatusChipCell, TextoSubCell } from '@shared/data-grid/grid-cells';
import { ROTULO_EVENTO } from './integracoes.const';

const TOM: Record<string, 'ok' | 'aviso' | 'erro' | 'neutro' | 'info'> = {
  'pill-ok': 'ok',
  'pill-info': 'info',
  'pill-erro': 'erro',
  'pill-warn': 'aviso',
};

/** `rotuloEvento` varia por provedor (Z-API traduz event_type); injete o da tela. */
export function colunasEventos(
  rotuloTipo: (tipo: string) => string,
): ColDef<EventoIntegracaoView>[] {
  return [
    {
      headerName: 'Evento',
      field: 'event_type',
      flex: 1.6,
      minWidth: 200,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (e: EventoIntegracaoView) => rotuloTipo(e.event_type),
        sub: (e: EventoIntegracaoView) => e.event_id,
      },
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 130,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (e: EventoIntegracaoView) => ROTULO_EVENTO[e.status]?.rotulo ?? e.status,
        tom: (e: EventoIntegracaoView) => TOM[ROTULO_EVENTO[e.status]?.pill ?? ''] ?? 'neutro',
      },
    },
    {
      headerName: 'Recebido em',
      field: 'recebido_em',
      width: 170,
      valueFormatter: (p) => fmtDataHoraGrid(p.data?.recebido_em, true),
    },
    {
      headerName: 'Último erro',
      field: 'ultimo_erro',
      flex: 1.4,
      minWidth: 160,
      valueFormatter: (p) => p.data?.ultimo_erro ?? '—',
    },
  ];
}
