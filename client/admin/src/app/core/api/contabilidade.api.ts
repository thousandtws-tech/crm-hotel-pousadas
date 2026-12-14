import { Service } from '@angular/core';
import { Dre, FluxoCaixa } from '@core/models/financeiro.models';
import { Page } from '@core/models';
import { ApiHttp } from './api-http';

export interface NotaContabil {
  id: number;
  numero: string | null;
  competencia: string | null;
  valor: string;
}

export type NotasContabeis = Pick<Page<NotaContabil>, 'items' | 'total'>;

@Service()
export class ContabilidadeApi extends ApiHttp {
  dre(inicio: string, fim: string) {
    return this.get<Dre>('/contabilidade/dre', { inicio, fim });
  }

  fluxo(inicio: string, fim: string) {
    return this.get<FluxoCaixa>('/contabilidade/fluxo-caixa', { inicio, fim });
  }

  notas(inicio: string, fim: string, pagina: number, canceladas: boolean) {
    return this.get<NotasContabeis>('/contabilidade/notas', {
      inicio,
      fim,
      pagina,
      canceladas,
    });
  }

  arquivo(id: number, tipo: 'pdf' | 'xml') {
    return this.http.get(`${this.base}/contabilidade/notas/${id}/arquivo/${tipo}`, {
      responseType: 'blob',
    });
  }
}
