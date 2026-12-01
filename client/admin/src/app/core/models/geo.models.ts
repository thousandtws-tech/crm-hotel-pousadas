// Contratos dos serviços públicos de geografia usados no cadastro:
// ViaCEP (CEP -> endereço) e REST Countries (países, bandeiras, DDI).
// Ambos gratuitos, sem chave — chamados direto do navegador.

/** Resposta de https://viacep.com.br/ws/{cep}/json/ */
export interface ViaCepResponse {
  cep?: string;
  logradouro?: string;
  complemento?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
  /** ViaCEP devolve 200 com { erro: true } quando o CEP não existe. */
  erro?: boolean;
}

/** Resposta de https://brasilapi.com.br/api/cnpj/v1/{cnpj} */
export interface BrasilApiCnpj {
  cnpj?: string;
  razao_social?: string;
  nome_fantasia?: string;
  ddd_telefone_1?: string;
  email?: string | null;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  municipio?: string;
  uf?: string;
  ddd_telefone_2?: string;
  descricao_tipo_de_logradouro?: string;
  descricao_situacao_cadastral?: string;
  /** Quadro de sócios — primeiro nome pode sugerir a pessoa de contato. */
  qsa?: { nome_socio?: string; qualificacao_socio?: string }[];
  /** BrasilAPI devolve erro HTTP com { message, type, name } no corpo. */
  message?: string;
  type?: string;
}

/** Erros BrasilAPI vêm como { name, message, type } no corpo do erro HTTP. */
export function msgErroCnpj(e: { error?: { type?: string } } | null): string {
  switch (e?.error?.type) {
    case 'not_found':
      return 'CNPJ não encontrado — preencha manualmente.';
    case 'bad_request':
      return 'CNPJ inválido — confira os dígitos.';
    case 'service_unavailable':
      return 'Consulta CNPJ indisponível no momento — preencha manualmente.';
    default:
      return 'Não foi possível consultar o CNPJ — preencha manualmente.';
  }
}

/** Shape mínimo de https://publica.cnpj.ws/cnpj/{cnpj} — fallback do BrasilAPI
 *  (mesma fonte da Receita; dados do estabelecimento vêm aninhados). */
export interface CnpjWsResponse {
  razao_social?: string;
  estabelecimento?: {
    cnpj?: string;
    nome_fantasia?: string;
    situacao_cadastral?: string;
    tipo_logradouro?: string;
    logradouro?: string;
    numero?: string;
    complemento?: string;
    bairro?: string;
    cep?: string;
    ddd1?: string | null;
    telefone1?: string | null;
    ddd2?: string | null;
    telefone2?: string | null;
    email?: string | null;
    cidade?: { nome?: string } | null;
    estado?: { sigla?: string } | null;
  } | null;
}

/** País normalizado para o seletor com bandeira. */
export interface PaisGeo {
  /** ISO 3166-1 alpha-2 — chave das imagens no flagcdn. */
  cca2: string;
  /** Nome em português (translations.por.common). */
  nome: string;
  /** DDI internacional já formatado ("+55"), quando disponível. */
  ddi: string | null;
}

/** Shape bruto relevante do REST Countries v3.1. */
export interface RestCountry {
  cca2?: string;
  name?: { common?: string };
  translations?: { por?: { common?: string } };
  idd?: { root?: string; suffixes?: string[] };
}

/** UF normalizada para o seletor de estado. */
export interface UfGeo {
  sigla: string;
  nome: string;
}

/** Shape bruto de https://servicodados.ibge.gov.br/api/v1/localidades/estados */
export interface IbgeEstado {
  id?: number;
  sigla?: string;
  nome?: string;
}

/** Shape bruto de .../localidades/estados/{UF}/municipios */
export interface IbgeMunicipio {
  id?: number;
  nome?: string;
}

/** Nacionalidades frequentes no cadastro (texto livre com datalist). */
export const NACIONALIDADES: readonly string[] = [
  'Brasileira', 'Argentina', 'Uruguaia', 'Paraguaia', 'Chilena', 'Boliviana',
  'Peruana', 'Colombiana', 'Venezuelana', 'Americana', 'Canadense', 'Mexicana',
  'Portuguesa', 'Espanhola', 'Italiana', 'Francesa', 'Alemã', 'Inglesa',
  'Holandesa', 'Suíça', 'Belga', 'Irlandesa', 'Austríaca', 'Sueca', 'Norueguesa',
  'Dinamarquesa', 'Finlandesa', 'Polonesa', 'Russa', 'Ucraniana', 'Japonesa',
  'Chinesa', 'Coreana', 'Israelense', 'Libanesa', 'Australiana', 'Neozelandesa',
  'Sul-africana', 'Angolana', 'Moçambicana', 'Cabo-verdiana', 'Cubana',
  'Dominicana', 'Haitiana', 'Equatoriana', 'Guianense', 'Surinamesa',
];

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
