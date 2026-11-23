// Cliente HTTP tipado do domínio orcamentos para clarituz-api.
// Cotação é leitura pura — nenhuma chamada aqui bloqueia inventário.

import { Service } from '@angular/core';
import * as M from '@core/models';
import { ApiHttp } from './api-http';

@Service()
export class OrcamentosApi extends ApiHttp {
  /** Vagas por categoria no período — read-only. */
  cotacao(q: M.OrcamentoCotacaoQuery) {
    return this.post<M.OrcamentoCotacaoResponse>('/orcamentos/cotacao', q);
  }

  criar(input: M.OrcamentoInput) {
    return this.post<M.Orcamento>('/orcamentos', input);
  }

  listar(page = 1, porPagina = 20) {
    return this.get<M.Page<M.Orcamento>>('/orcamentos', { page, por_pagina: porPagina });
  }

  buscar(id: number) {
    return this.get<M.OrcamentoDetalhe>(`/orcamentos/${id}`);
  }

  status(id: number, status: M.OrcamentoStatus) {
    return this.patch<void>(`/orcamentos/${id}/status`, { status });
  }

  /** PDF da proposta — blob autenticado (createObjectURL). */
  pdf(id: number) {
    return this.http.get(`${this.base}/orcamentos/${id}/pdf`, { responseType: 'blob' });
  }
}
