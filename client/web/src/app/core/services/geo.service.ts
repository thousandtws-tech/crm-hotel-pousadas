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

/** Profissões frequentes — curadoria da CBO (Classificação Brasileira de Ocupações, MTE). */
export const PROFISSOES: readonly string[] = [
  'Administrador(a)', 'Advogado(a)', 'Açougueiro(a)', 'Agricultor(a)', 'Agrônomo(a)',
  'Ajudante geral', 'Alfaiate', 'Almoxarife', 'Analista', 'Analista de sistemas',
  'Aposentado(a)', 'Arquiteto(a)', 'Artesão(ã)', 'Artista', 'Assistente administrativo',
  'Assistente social', 'Atleta', 'Ator', 'Atriz', 'Atendente', 'Auditor(a)',
  'Autônomo(a)', 'Auxiliar administrativo', 'Auxiliar de cozinha',
  'Auxiliar de limpeza', 'Auxiliar de produção', 'Babá', 'Bancário(a)', 'Barbeiro',
  'Barista', 'Biomédico(a)', 'Biólogo(a)', 'Bombeiro militar', 'Borracheiro',
  'Cabeleireiro(a)', 'Camareiro(a)', 'Caminhoneiro', 'Cantor(a)', 'Carpinteiro',
  'Carteiro', 'Caseiro(a)', 'Chef de cozinha', 'Cientista', 'Cinegrafista',
  'Cobrador(a)', 'Comerciante', 'Comissário(a) de bordo', 'Confeiteiro(a)',
  'Consultor(a)', 'Contador(a)', 'Coordenador(a)', 'Corretor(a) de imóveis',
  'Costureira', 'Cozinheiro(a)', 'Cuidador(a) de idosos', 'Dançarino(a)', 'Dentista',
  'Desempregado', 'Designer', 'Despachante', 'Desenvolvedor(a)', 'Detetive particular',
  'Diarista', 'Diretor(a)', 'Dona de casa', 'Economista', 'Educador(a) físico',
  'Eletricista', 'Empreendedor(a)', 'Empresário(a)', 'Encanador', 'Enfermeiro(a)',
  'Engenheiro(a)', 'Engenheiro(a) civil', 'Escritor(a)', 'Estagiário(a)', 'Esteticista',
  'Estoquista', 'Estudante', 'Farmacêutico(a)', 'Feirante', 'Fisioterapeuta',
  'Fonoaudiólogo(a)', 'Fotógrafo(a)', 'Freelancer', 'Frentista', 'Funcionário(a) público',
  'Garçom/Garçonete', 'Gerente', 'Gesseiro', 'Guia de turismo', 'Influencer',
  'Instalador de ar-condicionado', 'Investidor(a)', 'Jardineiro', 'Jornalista',
  'Jovem aprendiz', 'Juiz(a)', 'Lavador de carros', 'Maquiador(a)', 'Manicure',
  'Marceneiro', 'Marinheiro', 'Massoterapeuta', 'Mecânico', 'Médico(a)',
  'Médico(a) veterinário', 'Missionário(a)', 'Modelo', 'Motoboy', 'Motorista',
  'Músico', 'Nutricionista', 'Operador(a) de caixa', 'Operador(a) de empilhadeira',
  'Operador(a) de telemarketing', 'Padeiro', 'Padre', 'Pastor(a)', 'Pedagogo(a)',
  'Pedreiro', 'Perito(a)', 'Personal trainer', 'Pescador(a)', 'Pesquisador(a)',
  'Piloto', 'Pintor(a)', 'Policial civil', 'Policial federal', 'Policial militar',
  'Político', 'Porteiro', 'Professor(a)', 'Professor(a) universitário', 'Programador(a)',
  'Psicólogo(a)', 'Publicitário(a)', 'Químico(a)', 'Recepcionista', 'Redator(a)',
  'Repositor(a)', 'Secretário(a)', 'Segurança', 'Serralheiro', 'Servente de obras',
  'Síndico', 'Social media', 'Soldador(a)', 'Supervisor(a)', 'Tatuador(a)', 'Taxista',
  'Técnico(a) agropecuário', 'Técnico(a) em enfermagem', 'Técnico(a) em informática',
  'Técnico(a) em refrigeração', 'Telefonista', 'Terapeuta ocupacional', 'Tradutor(a)',
  'Tratorista', 'Vendedor(a)', 'Vidraceiro', 'Vigilante', 'Zelador(a)',
];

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
