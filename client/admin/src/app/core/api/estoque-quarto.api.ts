import { Service } from '@angular/core';
import {
  EntradaEstoqueQuarto, EstoqueQuarto, EstoqueQuartoItem, EstoqueQuartoMovimento,
} from '../models/estoque-quarto.models';
import { ApiHttp } from './api-http';

@Service()
export class EstoqueQuartoApi extends ApiHttp {
  quartos() { return this.get<EstoqueQuarto[]>('/estoque/quartos'); }
  itens(id: number) { return this.get<EstoqueQuartoItem[]>(`/estoque/quartos/${id}/itens`); }
  historico(id: number) {
    return this.get<EstoqueQuartoMovimento[]>(`/estoque/quartos/${id}/movimentos`);
  }
  configurar(id: number, item: number, meta: number) {
    return this.put<void>(`/estoque/quartos/${id}/itens/${item}`, { meta });
  }
  movimentar(id: number, entrada: EntradaEstoqueQuarto) {
    return this.post<void>(`/estoque/quartos/${id}/movimentos`, entrada);
  }
}
