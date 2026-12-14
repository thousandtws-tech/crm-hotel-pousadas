import { DestroyRef, Directive, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { EstabelecimentoApi } from '@core/api/estabelecimento.api';
import type { IdentidadeVisual } from '@core/models/estabelecimento.models';
import { IdentidadePousadaStore } from '@core/services/identidade-pousada.store';
import { NotifyService } from '@core/services/notify.service';
import {
  CORES_PADRAO,
  COR_HEX,
  ESTILO_ICONES,
  LOGO_PADRAO,
  NOME_PADRAO,
  contrasteComBranco,
  corLegivelDoIcone,
  textoSobreCor,
} from '@core/utils/identidade-visual.utils';

const PALETAS = [
  { nome: 'Original', cores: CORES_PADRAO },
  { nome: 'Atlântico', cores: { primaria: '#18304d', secundaria: '#275d84', destaque: '#94c9ea' } },
  { nome: 'Botânico', cores: { primaria: '#233f34', secundaria: '#38614d', destaque: '#b6cc91' } },
  { nome: 'Terracota', cores: { primaria: '#542e29', secundaria: '#8b4736', destaque: '#edb68f' } },
];

const COR_OPCIONAL = Validators.pattern(COR_HEX);
const CORES_AUTOMATICAS = {
  cor_icones: '',
  cor_icones_menu: '',
  grafico_primaria: '',
  grafico_secundaria: '',
  grafico_terciaria: '',
  fundo_cartoes: '',
  borda_cartoes: '',
};

@Directive()
export abstract class IdentidadeVisualStore {
  protected readonly identidade = inject(IdentidadePousadaStore);
  private readonly api = inject(EstabelecimentoApi);
  private readonly avisos = inject(NotifyService);
  private readonly destroy = inject(DestroyRef);
  protected readonly paletas = PALETAS;
  protected readonly campos = [
    { chave: 'primaria', rotulo: 'Principal', descricao: 'Navegação e botões principais' },
    { chave: 'secundaria', rotulo: 'Secundária', descricao: 'Links, seleção e bordas de foco' },
    { chave: 'destaque', rotulo: 'Destaque', descricao: 'Chamadas e detalhes da marca' },
  ] as const;
  protected readonly gruposAparencia = [
    {
      titulo: 'Ícones',
      cores: [
        { chave: 'cor_icones', rotulo: 'Ícones do painel' },
        { chave: 'cor_icones_menu', rotulo: 'Ícones do menu lateral' },
      ],
    },
    {
      titulo: 'Gráficos',
      cores: [
        { chave: 'grafico_primaria', rotulo: 'Primeira série' },
        { chave: 'grafico_secundaria', rotulo: 'Segunda série' },
        { chave: 'grafico_terciaria', rotulo: 'Terceira série' },
      ],
    },
    {
      titulo: 'Cartões',
      cores: [
        { chave: 'fundo_cartoes', rotulo: 'Tom do fundo' },
        { chave: 'borda_cartoes', rotulo: 'Cor da borda' },
      ],
    },
  ] as const;
  protected readonly eixosIcones = [
    { chave: 'peso_icones', rotulo: 'Peso', min: 100, max: 700 },
    { chave: 'grau_icones', rotulo: 'Grau', min: -50, max: 200 },
    { chave: 'tamanho_optico_icones', rotulo: 'Tamanho óptico', min: 20, max: 48 },
  ] as const;
  protected readonly form = inject(FormBuilder).nonNullable.group({
    nome: ['', Validators.maxLength(80)],
    primaria: [CORES_PADRAO.primaria, [Validators.required, Validators.pattern(COR_HEX)]],
    secundaria: [CORES_PADRAO.secundaria, [Validators.required, Validators.pattern(COR_HEX)]],
    destaque: [CORES_PADRAO.destaque, [Validators.required, Validators.pattern(COR_HEX)]],
    cor_icones: ['', COR_OPCIONAL],
    cor_icones_menu: ['', COR_OPCIONAL],
    grafico_primaria: ['', COR_OPCIONAL],
    grafico_secundaria: ['', COR_OPCIONAL],
    grafico_terciaria: ['', COR_OPCIONAL],
    fundo_cartoes: ['', COR_OPCIONAL],
    borda_cartoes: ['', COR_OPCIONAL],
    preenchimento_icones: [ESTILO_ICONES.preenchimento_icones],
    peso_icones: [ESTILO_ICONES.peso_icones],
    grau_icones: [ESTILO_ICONES.grau_icones],
    tamanho_optico_icones: [ESTILO_ICONES.tamanho_optico_icones],
  });
  private readonly valores = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  private referencia: IdentidadeVisual | null = null;
  protected readonly gravando = signal(false);
  protected readonly arquivo = signal<File | null>(null);
  protected readonly arquivoIcone = signal<File | null>(null);
  protected readonly removerIcone = signal(false);
  protected readonly erroIcone = signal('');
  protected readonly restaurarLogo = signal(false);
  protected readonly erroLogo = signal('');
  protected readonly conflito = signal(false);
  protected readonly restaurandoAparencia = signal(false);
  private readonly logoLocal = signal<string | null>(null);
  private readonly iconeLocal = signal<string | null>(null);
  protected readonly nomePreview = computed(() => this.valores().nome?.trim() || NOME_PADRAO);
  protected readonly coresPreview = computed(() => {
    const v = this.valores();
    const cor = (chave: keyof typeof CORES_PADRAO) => {
      const valor = v[chave];
      return valor && COR_HEX.test(valor) ? valor : CORES_PADRAO[chave];
    };
    return { primaria: cor('primaria'), secundaria: cor('secundaria'), destaque: cor('destaque') };
  });
  protected readonly contrasteValido = computed(() => {
    const { primaria, secundaria } = this.coresPreview();
    return contrasteComBranco(primaria) >= 4.5 && contrasteComBranco(secundaria) >= 4.5;
  });
  protected readonly textoDestaque = computed(() => textoSobreCor(this.coresPreview().destaque));
  protected readonly aparenciaPreview = computed(() => {
    const valores = this.valores();
    const cores = this.coresPreview();
    const cor = (valor: string | undefined, padrao: string) =>
      valor && COR_HEX.test(valor) ? valor : padrao;
    return {
      cor_icones: corLegivelDoIcone(cor(valores.cor_icones, cores.primaria), '#dedede', '#000000'),
      cor_icones_menu: corLegivelDoIcone(cor(valores.cor_icones_menu, '#ffffff'), cores.secundaria, '#ffffff'),
      grafico_primaria: cor(valores.grafico_primaria, cores.secundaria),
      grafico_secundaria: cor(valores.grafico_secundaria, cores.destaque),
      grafico_terciaria: cor(valores.grafico_terciaria, cores.primaria),
      fundo_cartoes: cor(valores.fundo_cartoes, '#ffffff'),
      borda_cartoes: cor(valores.borda_cartoes, '#d6e2e8'),
      fill: valores.preenchimento_icones === 1 ? 1 : 0,
      peso: valores.peso_icones ?? ESTILO_ICONES.peso_icones,
      grau: valores.grau_icones ?? ESTILO_ICONES.grau_icones,
      optico: valores.tamanho_optico_icones ?? ESTILO_ICONES.tamanho_optico_icones,
    };
  });
  protected readonly logoPreview = computed(() =>
    this.restaurarLogo() ? LOGO_PADRAO : (this.logoLocal() ?? this.identidade.logo()),
  );
  protected readonly logoEstendidaPreview = computed(() => this.logoPreview() !== LOGO_PADRAO);
  private readonly iconeConfiguradoPreview = computed(() =>
    this.iconeLocal() ?? (this.removerIcone() ? null : this.identidade.iconeMarca()),
  );
  protected readonly marcaMenuPreview = computed(() =>
    this.logoEstendidaPreview() ? this.logoPreview() : (this.iconeConfiguradoPreview() ?? this.logoPreview()),
  );
  protected readonly iconePreview = computed(() =>
    this.iconeConfiguradoPreview() ??
    (this.logoEstendidaPreview() ? this.logoPreview() : 'icons/icon-192-v2.png'),
  );

  constructor() {
    effect(() => {
      const atual = this.identidade.configuracao();
      if (atual && !this.referencia) this.carregarFormulario(atual);
    });
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      this.restaurandoAparencia.set(false);
    });
    this.destroy.onDestroy(() => {
      this.limparArquivo();
      this.limparArquivoIcone();
    });
  }

  aplicarPaleta(cores: typeof CORES_PADRAO): void {
    this.form.patchValue(cores);
    this.form.markAsDirty();
  }

  restaurarAparenciaPadrao(): void {
    this.form.patchValue({ ...CORES_PADRAO, ...CORES_AUTOMATICAS, ...ESTILO_ICONES });
    this.form.markAsDirty();
    this.restaurandoAparencia.set(true);
  }

  selecionarLogo(evento: Event): void {
    const arquivo = arquivoSelecionado(evento);
    if (!arquivo) return;
    if (!imagemValida(arquivo, 2048)) {
      this.erroLogo.set('Escolha uma imagem PNG, JPG ou WebP de até 2 MB.');
      return;
    }
    this.limparArquivo();
    this.arquivo.set(arquivo);
    this.logoLocal.set(URL.createObjectURL(arquivo));
    this.restaurarLogo.set(false);
    this.erroLogo.set('');
  }

  selecionarIcone(evento: Event): void {
    const arquivo = arquivoSelecionado(evento);
    if (!arquivo) return;
    if (!imagemValida(arquivo, 512)) {
      this.erroIcone.set('Escolha uma imagem PNG, JPG ou WebP de até 512 KB.');
      return;
    }
    this.limparArquivoIcone();
    this.arquivoIcone.set(arquivo);
    this.iconeLocal.set(URL.createObjectURL(arquivo));
    this.removerIcone.set(false);
    this.erroIcone.set('');
  }

  usarIconeAutomatico(): void {
    this.limparArquivoIcone();
    this.removerIcone.set(true);
    this.erroIcone.set('');
  }

  usarLogoOriginal(): void {
    this.limparArquivo();
    this.restaurarLogo.set(true);
    this.erroLogo.set('');
  }

  async descartar(): Promise<void> {
    if (this.conflito()) {
      this.gravando.set(true);
      try {
        const atual = await firstValueFrom(
          this.api.obterIdentidade().pipe(takeUntilDestroyed(this.destroy)),
        );
        this.identidade.aplicar(atual);
        this.carregarFormulario(atual);
        this.conflito.set(false);
      } catch (erro) {
        if (!this.destroy.destroyed) this.avisos.erro(erro);
      } finally {
        this.gravando.set(false);
      }
      return;
    }
    const atual = this.identidade.configuracao();
    if (atual) {
      this.carregarFormulario(atual);
      this.avisos.ok('Alterações descartadas. A versão publicada voltou à prévia.');
    }
  }

  async publicar(): Promise<void> {
    if (
      !this.referencia ||
      this.gravando() ||
      this.conflito() ||
      this.form.invalid ||
      !this.contrasteValido()
    )
      return;
    this.gravando.set(true);
    const valores = this.form.getRawValue();
    const arquivo = this.arquivo();
    const arquivoIcone = this.arquivoIcone();
    try {
      const [logo, icone] = await Promise.all([prepararImagem(arquivo), prepararImagem(arquivoIcone)]);
      const cor = (chave: keyof typeof CORES_PADRAO) => {
        const valor = valores[chave].toLowerCase();
        return valor === CORES_PADRAO[chave] ? null : valor;
      };
      const publicada = await firstValueFrom(
        this.api
          .salvarIdentidade({
            nome: valores.nome.trim() || null,
            primaria: cor('primaria'),
            secundaria: cor('secundaria'),
            destaque: cor('destaque'),
            version: this.referencia.version,
            aparencia: {
              cor_icones: valores.cor_icones.toLowerCase() || null,
              cor_icones_menu: valores.cor_icones_menu.toLowerCase() || null,
              grafico_primaria: valores.grafico_primaria.toLowerCase() || null,
              grafico_secundaria: valores.grafico_secundaria.toLowerCase() || null,
              grafico_terciaria: valores.grafico_terciaria.toLowerCase() || null,
              fundo_cartoes: valores.fundo_cartoes.toLowerCase() || null,
              borda_cartoes: valores.borda_cartoes.toLowerCase() || null,
              preenchimento_icones: valores.preenchimento_icones,
              peso_icones: valores.peso_icones,
              grau_icones: valores.grau_icones,
              tamanho_optico_icones: valores.tamanho_optico_icones,
            },
            logo,
            restaurar_logo: this.restaurarLogo(),
            icone,
            remover_icone: this.removerIcone(),
          })
          .pipe(takeUntilDestroyed(this.destroy)),
      );
      this.identidade.aplicar(publicada);
      this.carregarFormulario(publicada);
      this.avisos.ok('Identidade visual publicada.');
    } catch (erro) {
      if (this.destroy.destroyed) return;
      this.conflito.set(
        !!erro && typeof erro === 'object' && 'status' in erro && erro.status === 409,
      );
      this.avisos.erro(erro);
    } finally {
      this.gravando.set(false);
    }
  }

  private carregarFormulario(atual: IdentidadeVisual): void {
    this.referencia = atual;
    this.form.reset({
      nome: atual.nome ?? '',
      primaria: atual.primaria ?? CORES_PADRAO.primaria,
      secundaria: atual.secundaria ?? CORES_PADRAO.secundaria,
      destaque: atual.destaque ?? CORES_PADRAO.destaque,
      cor_icones: atual.aparencia?.cor_icones ?? '',
      cor_icones_menu: atual.aparencia?.cor_icones_menu ?? '',
      grafico_primaria: atual.aparencia?.grafico_primaria ?? '',
      grafico_secundaria: atual.aparencia?.grafico_secundaria ?? '',
      grafico_terciaria: atual.aparencia?.grafico_terciaria ?? '',
      fundo_cartoes: atual.aparencia?.fundo_cartoes ?? '',
      borda_cartoes: atual.aparencia?.borda_cartoes ?? '',
      preenchimento_icones: atual.aparencia?.preenchimento_icones ?? ESTILO_ICONES.preenchimento_icones,
      peso_icones: atual.aparencia?.peso_icones ?? ESTILO_ICONES.peso_icones,
      grau_icones: atual.aparencia?.grau_icones ?? ESTILO_ICONES.grau_icones,
      tamanho_optico_icones: atual.aparencia?.tamanho_optico_icones ?? ESTILO_ICONES.tamanho_optico_icones,
    });
    this.limparArquivo();
    this.limparArquivoIcone();
    this.restaurarLogo.set(false);
    this.erroLogo.set('');
    this.removerIcone.set(false);
    this.erroIcone.set('');
  }

  private limparArquivo(): void {
    const antiga = this.logoLocal();
    if (antiga) URL.revokeObjectURL(antiga);
    this.logoLocal.set(null);
    this.arquivo.set(null);
  }

  private limparArquivoIcone(): void {
    const url = this.iconeLocal();
    if (url) URL.revokeObjectURL(url);
    this.iconeLocal.set(null);
    this.arquivoIcone.set(null);
  }
}

function arquivoSelecionado(evento: Event): File | undefined {
  const campo = evento.target as HTMLInputElement;
  const arquivo = campo.files?.[0];
  campo.value = '';
  return arquivo;
}

function imagemValida(arquivo: File, limiteKb: number): boolean {
  return ['image/png', 'image/jpeg', 'image/webp'].includes(arquivo.type) &&
    arquivo.size > 0 && arquivo.size <= limiteKb * 1024;
}

async function prepararImagem(arquivo: File | null) {
  return arquivo ? { mime: arquivo.type, conteudo: await lerBase64(arquivo) } : undefined;
}

function lerBase64(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(',')[1]);
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}
