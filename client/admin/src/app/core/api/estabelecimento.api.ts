// Cliente HTTP tipado do domínio estabelecimento para clarituz-api.
// Chamadas passam pelo interceptor de auth (Bearer + rotação de refresh em 401).

import { Service } from '@angular/core';
import * as M from '@core/models';
import { ApiHttp } from './api-http';

@Service()
export class EstabelecimentoApi extends ApiHttp {
  obterIdentidade() {
    return this.get<M.IdentidadeVisual>('/publico/identidade');
  }

  salvarIdentidade(input: M.IdentidadeVisualInput) {
    return this.put<M.IdentidadeVisual>('/estabelecimento/identidade', input);
  }

  urlLogoPublica(versao: number): string {
    return `${this.base}/publico/identidade/logo?v=${versao}`;
  }

  urlIconePublico(versao: number): string {
    return `${this.base}/publico/identidade/icone?v=${versao}`;
  }

  obterEstabelecimento() {
    return this.get<M.Estabelecimento | null>('/estabelecimento');
  }

  salvarEstabelecimento(input: Omit<M.Estabelecimento, 'id'>) {
    return this.put<M.Estabelecimento>('/estabelecimento', input);
  }

  /** Pix direto da pousada com copia-e-cola/QR — 404 quando a chave não
   *  está configurada (a UI esconde o bloco nesse caso). */
  pix(valorCentavos?: number, txid?: string) {
    const qs: string[] = [];
    if (valorCentavos && valorCentavos > 0) qs.push(`valor_centavos=${Math.round(valorCentavos)}`);
    if (txid) qs.push(`txid=${encodeURIComponent(txid)}`);
    const q = qs.length ? `?${qs.join('&')}` : '';
    return this.get<M.PixEstabelecimento>(`/estabelecimento/pix${q}`);
  }

  obterEndereco() {
    return this.get<M.EnderecoEstabelecimento | null>('/estabelecimento/endereco');
  }

  salvarEndereco(input: Omit<M.EnderecoEstabelecimento, 'id'>) {
    return this.put<M.EnderecoEstabelecimento>('/estabelecimento/endereco', input);
  }

}
