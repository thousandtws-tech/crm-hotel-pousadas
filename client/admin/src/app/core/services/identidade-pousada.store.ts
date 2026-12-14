import { DOCUMENT, Service, computed, effect, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { catchError, map, of, switchMap, timeout } from 'rxjs';
import { EstabelecimentoApi } from '@core/api/estabelecimento.api';
import type { IdentidadeVisual } from '@core/models/estabelecimento.models';
import {
  COR_HEX,
  CORES_APARENCIA,
  CORES_PADRAO,
  ESTILO_ICONES,
  LOGO_PADRAO,
  NOME_PADRAO,
  corLegivelDoIcone,
  textoSobreCor,
} from '@core/utils/identidade-visual.utils';
import { AuthStore } from './auth.store';

@Service()
export class IdentidadePousadaStore {
  private readonly auth = inject(AuthStore);
  private readonly api = inject(EstabelecimentoApi);
  private readonly documento = inject(DOCUMENT);
  private readonly titulo = inject(Title);
  private readonly publicada = signal<IdentidadeVisual | null>(null);
  private readonly falhaLogo = signal<number | null>(null);
  private readonly falhaIcone = signal<number | null>(null);
  readonly configuracao = this.publicada.asReadonly();
  readonly carregando = signal(false);
  readonly nome = computed(() => this.publicada()?.nome || NOME_PADRAO);
  readonly logo = computed(() => {
    const versao = this.publicada()?.logo_versao;
    return versao && versao !== this.falhaLogo() ? this.api.urlLogoPublica(versao) : LOGO_PADRAO;
  });
  readonly logoMenu = computed(() =>
    this.logo() === LOGO_PADRAO ? 'icons/icon-192-v2.png' : this.logo(),
  );
  readonly logoPersonalizada = computed(() => this.logo() !== LOGO_PADRAO);
  readonly iconeMarca = computed(() => {
    const versao = this.publicada()?.icone_versao;
    return versao && versao !== this.falhaIcone() ? this.api.urlIconePublico(versao) : null;
  });

  readonly id = toSignal(
    toObservable(this.auth.autenticado).pipe(
      switchMap((autenticado) =>
        autenticado
          ? this.api.obterEstabelecimento().pipe(
              map((estabelecimento) => estabelecimento?.id ?? null),
              catchError(() => of(null)),
            )
          : of(null),
      ),
    ),
    { initialValue: null },
  );

  constructor() {
    this.carregar();
    effect(() => {
      const identidade = this.publicada();
      const estilo = this.documento.documentElement.style;
      for (const tom of ['primaria', 'secundaria', 'destaque'] as const) {
        const cor = identidade?.[tom];
        if (cor && COR_HEX.test(cor)) {
          estilo.setProperty('--identidade-' + tom, cor);
          estilo.setProperty('--identidade-sobre-' + tom, textoSobreCor(cor));
        } else {
          estilo.removeProperty('--identidade-' + tom);
          estilo.removeProperty('--identidade-sobre-' + tom);
        }
      }
      const aparencia = identidade?.aparencia;
      for (const [campo, propriedade] of Object.entries(CORES_APARENCIA)) {
        let cor = aparencia?.[campo as keyof typeof CORES_APARENCIA];
        if (!cor || !COR_HEX.test(cor)) {
          estilo.removeProperty(propriedade);
          continue;
        }
        if (campo === 'cor_icones') cor = corLegivelDoIcone(cor, '#dedede', '#000000');
        if (campo === 'cor_icones_menu') {
          cor = corLegivelDoIcone(cor, identidade?.secundaria ?? CORES_PADRAO.secundaria, '#ffffff');
        }
        estilo.setProperty(propriedade, cor);
      }
      estilo.setProperty('--icon-fill', String(aparencia?.preenchimento_icones ?? ESTILO_ICONES.preenchimento_icones));
      estilo.setProperty('--icon-weight', String(aparencia?.peso_icones ?? ESTILO_ICONES.peso_icones));
      estilo.setProperty('--icon-grade', String(aparencia?.grau_icones ?? ESTILO_ICONES.grau_icones));
      estilo.setProperty('--icon-optical', String(aparencia?.tamanho_optico_icones ?? ESTILO_ICONES.tamanho_optico_icones));
      this.titulo.setTitle(`CRM | ${this.nome()}`);
    });
  }

  carregar(): void {
    if (this.carregando()) return;
    this.carregando.set(true);
    this.api
      .obterIdentidade()
      .pipe(timeout(6000))
      .subscribe({
        next: (identidade) => {
          if (identidade?.version) this.aplicar(identidade);
          this.carregando.set(false);
        },
        error: () => this.carregando.set(false),
      });
  }

  aplicar(identidade: IdentidadeVisual): void {
    this.falhaLogo.set(null);
    this.falhaIcone.set(null);
    this.publicada.set(identidade);
  }

  usarLogoPadrao(): void {
    this.falhaLogo.set(this.publicada()?.logo_versao ?? null);
  }

  ignorarIconeIndisponivel(): void {
    this.falhaIcone.set(this.publicada()?.icone_versao ?? null);
  }
}
