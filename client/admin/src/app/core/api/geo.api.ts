// Cliente HTTP dos serviços públicos de geografia e dados cadastrais
// (ViaCEP + REST Countries + BrasilAPI). São APIs externas: não passam pelo
// ApiHttp (que é da clarituz-api) e o interceptor de auth não injeta Bearer
// nelas — ver auth.interceptor.ts.

import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, catchError, map, shareReplay, throwError, timeout } from 'rxjs';
import { BrasilApiCnpj, CnpjWsResponse, IbgeEstado, IbgeMunicipio, PaisGeo, RestCountry, UfGeo, ViaCepResponse } from '@core/models/geo.models';

const VIACEP = 'https://viacep.com.br/ws';
const RESTCOUNTRIES = 'https://restcountries.com/v3.1';
const BRASILAPI = 'https://brasilapi.com.br/api';
const CNPJWS = 'https://publica.cnpj.ws/cnpj';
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

  /** CNPJ com 14 dígitos -> dados cadastrais da Receita. BrasilAPI primeiro;
   *  em falha de rede/5xx/timeout cai no publica.cnpj.ws (mesma fonte oficial).
   *  4xx da BrasilAPI é resposta legítima (não encontrado/inválido) e não
   *  dispara o fallback. */
  buscarCnpj(cnpj: string): Observable<BrasilApiCnpj> {
    return this.http.get<BrasilApiCnpj>(`${BRASILAPI}/cnpj/v1/${cnpj}`).pipe(
      timeout(8000),
      catchError((e: HttpErrorResponse) => {
        const st = e.status ?? 0;
        if (st >= 400 && st < 500) return throwError(() => e);
        return this.http.get<CnpjWsResponse>(`${CNPJWS}/${cnpj}`).pipe(
          timeout(8000),
          map(cnpjWsParaBrasilApi),
          // Se o fallback também falhar, reporta o erro original.
          catchError(() => throwError(() => e)),
        );
      }),
    );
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

/** publica.cnpj.ws devolve os dados do CNPJ em `estabelecimento.*` — normaliza
 *  para o shape que o formulário já consome (BrasilApiCnpj). */
function cnpjWsParaBrasilApi(r: CnpjWsResponse): BrasilApiCnpj {
  const e = r.estabelecimento ?? {};
  const fone = (d?: string | null, t?: string | null) => (d && t ? `${d}${t}` : undefined);
  const cep = (e.cep ?? '').replace(/\D/g, '');
  return {
    cnpj: e.cnpj,
    razao_social: r.razao_social,
    nome_fantasia: e.nome_fantasia,
    descricao_situacao_cadastral: e.situacao_cadastral?.toUpperCase(),
    ddd_telefone_1: fone(e.ddd1, e.telefone1),
    ddd_telefone_2: fone(e.ddd2, e.telefone2),
    email: e.email ?? undefined,
    cep: cep.length === 8 ? `${cep.slice(0, 5)}-${cep.slice(5)}` : e.cep,
    logradouro: e.logradouro,
    numero: e.numero,
    complemento: e.complemento,
    bairro: e.bairro,
    municipio: e.cidade?.nome,
    uf: e.estado?.sigla,
    descricao_tipo_de_logradouro: e.tipo_logradouro,
  };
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
