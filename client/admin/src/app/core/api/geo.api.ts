// Cliente HTTP dos serviços públicos de geografia e dados cadastrais
// (ViaCEP + REST Countries + BrasilAPI). São APIs externas: não passam pelo
// ApiHttp (que é da clarituz-api) e o interceptor de auth não injeta Bearer
// nelas — ver auth.interceptor.ts.

import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, map, shareReplay } from 'rxjs';
import { BrasilApiCnpj, IbgeEstado, IbgeMunicipio, PaisGeo, RestCountry, UfGeo, ViaCepResponse } from '@core/models/geo.models';

const VIACEP = 'https://viacep.com.br/ws';
const RESTCOUNTRIES = 'https://restcountries.com/v3.1';
const BRASILAPI = 'https://brasilapi.com.br/api';
const IBGE = 'https://servicodados.ibge.gov.br/api/v1/localidades';

@Service()
export class GeoApi {
  private readonly http = inject(HttpClient);
  private paises$: Observable<PaisGeo[]> | null = null;
  private estados$: Observable<UfGeo[]> | null = null;
  private readonly municipios = new Map<string, Observable<string[]>>();

  /** CEP com 8 dígitos -> endereço (logradouro/bairro/cidade/UF). */
  buscarCep(cep: string): Observable<ViaCepResponse> {
    return this.http.get<ViaCepResponse>(`${VIACEP}/${cep}/json/`);
  }

  /** CNPJ com 14 dígitos -> dados cadastrais da Receita (via BrasilAPI). */
  buscarCnpj(cnpj: string): Observable<BrasilApiCnpj> {
    return this.http.get<BrasilApiCnpj>(`${BRASILAPI}/cnpj/v1/${cnpj}`);
  }

  /** Todos os países em português — uma única chamada, cacheada na sessão. */
  listarPaises(): Observable<PaisGeo[]> {
    this.paises$ ??= this.http
      .get<RestCountry[]>(`${RESTCOUNTRIES}/all?fields=name,cca2,translations,idd`)
      .pipe(map(paisesDeRest), shareReplay(1));
    return this.paises$;
  }

  /** UFs oficiais do IBGE ordenadas por nome — uma chamada, cacheada. */
  listarEstados(): Observable<UfGeo[]> {
    this.estados$ ??= this.http
      .get<IbgeEstado[]>(`${IBGE}/estados?orderBy=nome`)
      .pipe(
        map((l) => (l ?? []).map((e) => ({ sigla: e.sigla ?? '', nome: e.nome ?? '' })).filter((e) => e.sigla)),
        shareReplay(1),
      );
    return this.estados$;
  }

  /** Municípios da UF (IBGE) — cache por UF; alimenta o datalist de cidade. */
  listarMunicipios(uf: string): Observable<string[]> {
    const k = uf.toUpperCase();
    let obs = this.municipios.get(k);
    if (!obs) {
      obs = this.http
        .get<IbgeMunicipio[]>(`${IBGE}/estados/${k}/municipios?orderBy=nome`)
        .pipe(map((l) => (l ?? []).map((m) => m.nome ?? '').filter(Boolean)), shareReplay(1));
      this.municipios.set(k, obs);
    }
    return obs;
  }
}

function paisesDeRest(lista: RestCountry[]): PaisGeo[] {
  return (lista ?? [])
    .map((r): PaisGeo => ({
      cca2: (r.cca2 ?? '').toUpperCase(),
      nome: r.translations?.por?.common ?? r.name?.common ?? '',
      ddi: r.idd?.root ? r.idd.root + (r.idd.suffixes?.[0] ?? '') : null,
    }))
    .filter((p) => p.cca2.length === 2 && !!p.nome)
    .sort((a, b) => (a.cca2 === 'BR' ? -1 : b.cca2 === 'BR' ? 1 : a.nome.localeCompare(b.nome, 'pt-BR')));
}
