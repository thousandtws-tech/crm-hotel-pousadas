import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, shareReplay } from 'rxjs';

/** Resposta de https://viacep.com.br/ws/{cep}/json/ */
export interface ViaCepResponse {
  logradouro?: string;
  complemento?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
  erro?: boolean;
}

interface IbgeEstado {
  sigla?: string;
  nome?: string;
}

/** UF normalizada para o seletor de estado. */
export interface UfGeo {
  sigla: string;
  nome: string;
}

const VIACEP = 'https://viacep.com.br/ws';
const IBGE = 'https://servicodados.ibge.gov.br/api/v1/localidades';

/** APIs públicas de geografia — ViaCEP + IBGE, sem chave, cacheadas na sessão. */
@Injectable({ providedIn: 'root' })
export class GeoService {
  private readonly http = inject(HttpClient);
  private estados$: Observable<UfGeo[]> | null = null;
  private readonly municipios = new Map<string, Observable<string[]>>();

  /** CEP com 8 dígitos -> endereço (logradouro/bairro/cidade/UF). */
  public buscarCep(cep: string): Observable<ViaCepResponse> {
    return this.http.get<ViaCepResponse>(`${VIACEP}/${cep}/json/`);
  }

  /** UFs oficiais do IBGE ordenadas por nome — uma chamada, cacheada. */
  public listarEstados(): Observable<UfGeo[]> {
    this.estados$ ??= this.http
      .get<IbgeEstado[]>(`${IBGE}/estados?orderBy=nome`)
      .pipe(
        map((l) =>
          (l ?? []).map((e) => ({ sigla: e.sigla ?? '', nome: e.nome ?? '' })).filter((e) => e.sigla)
        ),
        shareReplay(1)
      );
    return this.estados$;
  }

  /** Municípios da UF (IBGE) — cache por UF; alimenta o datalist de cidade. */
  public listarMunicipios(uf: string): Observable<string[]> {
    const k = uf.toUpperCase();
    let obs = this.municipios.get(k);
    if (!obs) {
      obs = this.http
        .get<{ nome?: string }[]>(`${IBGE}/estados/${k}/municipios?orderBy=nome`)
        .pipe(
          map((l) => (l ?? []).map((m) => m.nome ?? '').filter(Boolean)),
          shareReplay(1)
        );
      this.municipios.set(k, obs);
    }
    return obs;
  }
}
