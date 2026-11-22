// Lógica e estado de cms — separada da camada de UI (cms.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject, computed, effect } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AcomodacoesApi } from '@core/api/acomodacoes.api';
import { CmsApi } from '@core/api/cms.api';
import { ReservasApi } from '@core/api/reservas.api';
import { num } from '@core/utils/num.utils';
import { AuthStore } from '@core/services/auth.store';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import type { Signal } from '@angular/core';
import type { ElementRef } from '@angular/core';
import type { ColDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, AvatarNomeCell, StatusChipCell } from '@shared/data-grid/grid-cells';

interface ComodidadeForm {
  name: string;
  icon: string;
  highlight: boolean;
}

const PRESETS_COMODIDADES: ComodidadeForm[] = [
  { name: 'Ar-condicionado', icon: 'wind', highlight: true },
  { name: 'Banheiro privativo com chuveiro', icon: 'bath', highlight: true },
  { name: 'Televisão de tela plana', icon: 'tv', highlight: true },
  { name: 'Frigobar', icon: 'coffee', highlight: false },
  { name: 'Wi-Fi nas áreas da pousada', icon: 'wifi', highlight: false },
  { name: 'Varanda privativa', icon: 'sun', highlight: true },
  { name: 'Roupa de cama e toalhas', icon: 'sparkles', highlight: false },
  { name: 'Acesso à piscina externa', icon: 'waves', highlight: false },
];

export const ICONES_SITE: { id: string; label: string }[] = [
  { id: 'wind', label: 'Ar-condicionado (wind)' },
  { id: 'bath', label: 'Banheiro / Chuveiro (bath)' },
  { id: 'tv', label: 'Televisão (tv)' },
  { id: 'coffee', label: 'Frigobar / Café (coffee)' },
  { id: 'wifi', label: 'Wi-Fi (wifi)' },
  { id: 'sun', label: 'Varanda / Sol (sun)' },
  { id: 'sparkles', label: 'Conforto / Enxoval (sparkles)' },
  { id: 'waves', label: 'Piscina / Mar (waves)' },
  { id: 'users', label: 'Capacidade / Família (users)' },
  { id: 'bed', label: 'Cama (bed)' },
  { id: 'maximize', label: 'Espaço / Área (maximize)' },
  { id: 'eye', label: 'Vista (eye)' },
  { id: 'star', label: 'Destaque (star)' },
  { id: 'check', label: 'Item incluso (check)' },
];

type FiltroPub = 'todos' | 'pub' | 'rasc';
type AbaCms = 'quartos' | 'site' | 'widget';
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface CmsState {
  refs: CmsRefs | null;
  aba: AbaCms;
  items: M.AcomodacaoCmsView[];
  tipos: M.TipoAcomodacao[];
  carregando: boolean;
  modalAberto: boolean;
  modoNovo: boolean;
  editando: M.AcomodacaoCmsView | null;
  editandoMidias: M.Midia[];
  thumbs: Record<number, string>;
  midiaBlobs: Record<number, string>;
  enviando: boolean;
  salvando: boolean;
  comodidades: ComodidadeForm[];
  termo: string;
  filtro: FiltroPub;
  buscaFoco: boolean;
  previewIdx: number | null;
  widget: { url: string; qr_svg: string; snippet: string } | null;
  faq: { pergunta: string; resposta: string }[];
  salvandoSite: boolean;
}

export interface CmsRefs {
  lightboxEl: Signal<ElementRef<HTMLElement> | undefined>;
}

export const CmsStore = signalStore(
  withState<CmsState>({
    refs: null,
    aba: 'quartos',
    items: [],
    tipos: [],
    carregando: true,
    modalAberto: false,
    modoNovo: false,
    editando: null,
    editandoMidias: [],
    thumbs: {},
    midiaBlobs: {},
    enviando: false,
    salvando: false,
    comodidades: [],
    termo: '',
    filtro: 'todos',
    buscaFoco: false,
    previewIdx: null,
    widget: null,
    faq: [],
    salvandoSite: false,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      colunas: undefined as unknown as ColDef<M.AcomodacaoCmsView>[] /* lateInit */,
      skel: [0, 1, 2, 3],
      num: num,
      Number: Number,
      presets: PRESETS_COMODIDADES,
      iconesSite: ICONES_SITE,
      form: fb.nonNullable.group({
    nome: ['', Validators.required],
    numero: [101, [Validators.required, Validators.min(1)]],
    idtipo_acomodacao: [null as number | null],
    capacidade: [2, [Validators.required, Validators.min(1)]],
    valor: [0],
    slug: [''],
    subtitulo: ['', Validators.required],
    descricao_curta: [''],
    descricao_longa: [''],
    destaque_editorial: [''],
    camas: [''],
    banheiros: [1 as number | null],
    metragem: [null as number | null],
    vista: [''],
    andar: [''],
    ordem: [1],
    destaque: [true],
  }),
      siteForm: fb.nonNullable.group({
    hero_titulo: [''],
    hero_subtitulo: [''],
    seo_titulo: [''],
    seo_descricao: [''],
    seo_keywords: [''],
  }),
    };
  }),
  withComputed((store) => ({
    preview: computed<M.Midia | null>(() => {
    const i = store.previewIdx();
    return i === null ? null : (store.editandoMidias()[i] ?? null);
  }),
  })),
  withComputed((store) => ({
    totalPublicados: computed(
    () => store.items().filter((a) => a.ativo && a.cms?.status === 'publicado').length,
  ),
  })),
  withComputed((store) => ({
    totalRascunhos: computed(() => store.items().length - store.totalPublicados()),
  })),
  withComputed((store) => ({
    semFotos: computed(
    () => store.items().filter((a) => !a.midias.some((m) => m.tipo === 'foto')).length,
  ),
  })),
  withComputed((store) => ({
    filtrados: computed(() => {
    const t = store.termo().trim().toLowerCase();
    const f = store.filtro();
    return store.items().filter((a) => {
      if (f === 'pub' && !(a.ativo && a.cms?.status === 'publicado')) return false;
      if (f === 'rasc' && a.ativo && a.cms?.status === 'publicado') return false;
      if (!t) return true;
      return (
        a.nome.toLowerCase().includes(t) ||
        String(a.numero).includes(t) ||
        (a.cms?.slug ?? '').toLowerCase().includes(t) ||
        (a.cms?.subtitulo ?? '').toLowerCase().includes(t)
      );
    });
  }),
  })),
  withComputed((store) => ({
    siteUrl: computed(() => {
    const u = store.widget()?.url;
    return u ? u.replace(/\/reservar\/?$/, '') : '';
  }),
  })),
  withComputed((store) => ({
    qrSrc: computed(() => {
    const svg = store.widget()?.qr_svg;
    return svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : '';
  }),
  })),
  withMethods(
    (store,
      acomodacoesApi = inject(AcomodacoesApi),
      cmsApi = inject(CmsApi),
      reservasApi = inject(ReservasApi),
      notify = inject(NotifyService),
      confirm = inject(ConfirmService),
      tour = inject(TourService),
      rt = inject(RealtimeService),
      fb = inject(FormBuilder),
      auth = inject(AuthStore),
    ) => {
      let cmsVersion = 0;
      let pmsVersion = 0;

      return {
    vincular(r: CmsRefs): void {
      patchState(store, { refs: r });
    },
        definirAba(v: AbaCms): void {
                patchState(store, { aba: v });
              },
        definirTermo(v: string): void {
                patchState(store, { termo: v });
              },
        definirBuscaFoco(v: boolean): void {
                patchState(store, { buscaFoco: v });
              },
        definirFiltro(v: FiltroPub): void {
                patchState(store, { filtro: v });
              },

        carregarSite(): void {
            cmsApi.listarSiteSecoes().subscribe({
              next: (secoes) => {
                const por = new Map(secoes.map((s) => [s.secao, s.dados]));
                const str = (d: Record<string, unknown> | undefined, k: string, padrao = '') =>
                  d ? (typeof d[k] === 'string' ? (d[k] as string) : '') : padrao;
                store.siteForm.patchValue({
                  hero_titulo: str(
                    por.get('hero'),
                    'titulo',
                    'Pousada Espírito do Mar: sua estadia pertinho da Praia do Peró',
                  ),
                  hero_subtitulo: str(
                    por.get('hero'),
                    'subtitulo',
                    'Em Cabo Frio, aproveite dias de descanso em uma pousada acolhedora, com piscina e fácil acesso à Praia do Peró.',
                  ),
                  seo_titulo: str(
                    por.get('seo'),
                    'titulo',
                    'Pousada Espírito do Mar | Hospedagem no Peró, Cabo Frio',
                  ),
                  seo_descricao: str(
                    por.get('seo'),
                    'descricao',
                    'Conheça a Pousada Espírito do Mar, no Peró, em Cabo Frio. Explore as acomodações, conheça a estrutura e consulte a disponibilidade.',
                  ),
                  seo_keywords: str(
                    por.get('seo'),
                    'keywords',
                    'Pousada Espírito do Mar, pousada no Peró, pousada em Cabo Frio, hospedagem perto da Praia do Peró, Cabo Frio RJ',
                  ),
                });
                const itens = por.get('faq')?.['itens'];
                if (Array.isArray(itens)) {
                  patchState(store, { faq: itens
                      .filter((i): i is Record<string, unknown> => typeof i === 'object' && i !== null)
                      .map((i) => ({
                        pergunta: typeof i['pergunta'] === 'string' ? i['pergunta'] : '',
                        resposta: typeof i['resposta'] === 'string' ? i['resposta'] : '',
                      })) });
                }
              },
              error: () => {},
            });
          },
        montarDadosSite(secao: 'hero' | 'seo' | 'faq'): M.CmsSecaoDados {
            const v = store.siteForm.getRawValue();
            if (secao === 'hero') {
              return { titulo: v.hero_titulo.trim(), subtitulo: v.hero_subtitulo.trim() };
            }
            if (secao === 'seo') {
              return {
                titulo: v.seo_titulo.trim(),
                descricao: v.seo_descricao.trim(),
                keywords: v.seo_keywords.trim(),
              };
            }
            return {
              itens: store.faq()
                .map((f) => ({ pergunta: f.pergunta.trim(), resposta: f.resposta.trim() }))
                .filter((f) => f.pergunta && f.resposta),
            };
          },
        salvarSite(secao: 'hero' | 'seo' | 'faq'): void {
            patchState(store, { salvandoSite: true });
            cmsApi.salvarSiteSecao(secao, this.montarDadosSite(secao)).subscribe({
              next: () => {
                patchState(store, { salvandoSite: false });
                notify.ok('Seção salva — o site já reflete a mudança.');
              },
              error: (e) => {
                patchState(store, { salvandoSite: false });
                notify.erro(e);
              },
            });
          },
        async salvarTudoSite(): Promise<void> {
            patchState(store, { salvandoSite: true });
            try {
              await Promise.all([
                firstValueFrom(cmsApi.salvarSiteSecao('hero', this.montarDadosSite('hero'))),
                firstValueFrom(cmsApi.salvarSiteSecao('seo', this.montarDadosSite('seo'))),
                firstValueFrom(cmsApi.salvarSiteSecao('faq', this.montarDadosSite('faq'))),
              ]);
              notify.ok('Página inicial, SEO e FAQ salvos e publicados no site.');
            } catch (e) {
              notify.erro(e);
            } finally {
              patchState(store, { salvandoSite: false });
            }
          },
        addFaq(): void {
            patchState(store, { faq: ((l) => [...l, { pergunta: '', resposta: '' }])(store.faq()) });
          },
        delFaq(i: number): void {
            patchState(store, { faq: ((l) => l.filter((_, j) => j !== i))(store.faq()) });
          },
        setFaq(i: number, campo: 'pergunta' | 'resposta', ev: Event): void {
            const valor = (ev.target as HTMLInputElement | HTMLTextAreaElement).value;
            patchState(store, { faq: ((l) => l.map((f, j) => (j === i ? { ...f, [campo]: valor } : f)))(store.faq()) });
          },
        copiarWidget(texto: string): void {
            navigator.clipboard
              .writeText(texto)
              .then(() => notify.ok('Copiado.'))
              .catch(() => notify.erroMsg('Não foi possível copiar.'));
          },
        onEsc(): void {
            if (store.previewIdx() !== null) {
              this.fecharPreview();
              return;
            }
            if (store.modalAberto()) this.fecharEditor();
          },
        onSeta(dir: 1 | -1): void {
            if (store.previewIdx() !== null) this.navPreview(dir);
          },
        abrirPreview(i: number): void {
            patchState(store, { previewIdx: i });
          },
        fecharPreview(): void {
            patchState(store, { previewIdx: null });
          },
        navPreview(dir: 1 | -1): void {
            const n = store.editandoMidias().length;
            if (n < 2) return;
            patchState(store, { previewIdx: ((i) => (i === null ? null : (i + dir + n) % n))(store.previewIdx()) });
          },
        carregar(): void {
            cmsApi.listarCms().subscribe({
              next: (it) => {
                patchState(store, { items: it });
                patchState(store, { carregando: false });
                this.carregarThumbs(it);
              },
              error: () => {
                patchState(store, { carregando: false });
                notify.erroMsg('Falha ao carregar os quartos do CMS.');
              },
            });
          },
        contar(a: M.AcomodacaoCmsView, tipo: string): number {
            return a.midias.filter((m) => m.tipo === tipo).length;
          },
        carregarThumbs(it: M.AcomodacaoCmsView[]): void {
            for (const a of it) {
              const fotos = a.midias.filter((m) => m.tipo === 'foto');
              const capa = fotos.find((m) => m.capa) ?? fotos[0];
              if (capa) {
                cmsApi.midiaBlob(capa.id).subscribe({
                  next: (b) => patchState(store, { thumbs: ((t) => ({ ...t, [a.id]: URL.createObjectURL(b) }))(store.thumbs()) }),
                  error: () => {},
                });
              }
            }
          },
        midiaUrl(id: number): string {
            return store.midiaBlobs()[id] ?? '';
          },
        valorDe(e: Event): string {
            return (e.target as HTMLInputElement | HTMLSelectElement).value;
          },
        abrirNovo(): void {
            const proxNumero = store.items().reduce((m, a) => Math.max(m, a.numero), 100) + 1;
            const proxOrdem = store.items().length + 1;
            cmsVersion = 0;
            pmsVersion = 0;
            patchState(store, { modoNovo: true });
            patchState(store, { editando: null });
            patchState(store, { editandoMidias: [] });
            patchState(store, { comodidades: [
              { name: 'Ar-condicionado', icon: 'wind', highlight: true },
              { name: 'Banheiro privativo com chuveiro', icon: 'bath', highlight: true },
              { name: 'Televisão de tela plana', icon: 'tv', highlight: true },
              { name: 'Frigobar', icon: 'coffee', highlight: false },
              { name: 'Wi-Fi nas áreas da pousada', icon: 'wifi', highlight: false },
            ] });
            store.form.reset({
              nome: '',
              numero: proxNumero,
              idtipo_acomodacao: store.tipos()[0]?.id ?? null,
              capacidade: 2,
              valor: 0,
              slug: '',
              subtitulo: '',
              descricao_curta: '',
              descricao_longa: '',
              destaque_editorial: '',
              camas: '1 cama de casal',
              banheiros: 1,
              metragem: null,
              vista: 'Acesso às áreas internas da pousada',
              andar: 'Térreo ou piso superior',
              ordem: proxOrdem,
              destaque: true,
            });
            patchState(store, { modalAberto: true });
          },
        abrirEditor(a: M.AcomodacaoCmsView): void {
            const c = a.cms;
            cmsVersion = c?.version ?? 0;
            pmsVersion = a.version;
            patchState(store, { modoNovo: false });
            patchState(store, { editando: a });
            store.form.reset({
              nome: a.nome,
              numero: a.numero,
              idtipo_acomodacao: a.idtipo_acomodacao,
              capacidade: a.capacidade,
              valor: Number(a.valor) || 0,
              slug: c?.slug ?? '',
              subtitulo: c?.subtitulo ?? a.descricao ?? '',
              descricao_curta: c?.descricao_curta ?? a.descricao ?? '',
              descricao_longa: c?.descricao_longa ?? '',
              destaque_editorial: c?.destaque_editorial ?? '',
              camas: c?.camas ?? '',
              banheiros: c?.banheiros ?? 1,
              metragem: c?.metragem ? Number(c.metragem) : null,
              vista: c?.vista ?? '',
              andar: c?.andar ?? '',
              ordem: c?.ordem ?? 1,
              destaque: c?.destaque ?? true,
            });
            patchState(store, { comodidades: (c?.comodidades ?? []).map((x) => ({
                name: x.name,
                icon: x.icon || 'check',
                highlight: !!x.highlight,
              })) });
            patchState(store, { editandoMidias: [...a.midias].sort((x, y) => x.ordem - y.ordem || x.id - y.id) });
            for (const m of a.midias) {
              if (!store.midiaBlobs()[m.id]) {
                cmsApi.midiaBlob(m.id).subscribe({
                  next: (b) => patchState(store, { midiaBlobs: ((t) => ({ ...t, [m.id]: URL.createObjectURL(b) }))(store.midiaBlobs()) }),
                  error: () => {},
                });
              }
            }
            patchState(store, { modalAberto: true });
          },
        fecharEditor(): void {
            patchState(store, { previewIdx: null });
            patchState(store, { modalAberto: false });
            patchState(store, { editando: null });
          },
        temComodidade(name: string): boolean {
            return store.comodidades().some((c) => c.name.toLowerCase() === name.toLowerCase());
          },
        togglePreset(p: ComodidadeForm): void {
            if (this.temComodidade(p.name)) {
              patchState(store, { comodidades: ((list) =>
                list.filter((c) => c.name.toLowerCase() !== p.name.toLowerCase()))(store.comodidades()) });
            } else {
              patchState(store, { comodidades: ((list) => [...list, { ...p }])(store.comodidades()) });
            }
          },
        addComodidade(): void {
            patchState(store, { comodidades: ((c) => [...c, { name: '', icon: 'check', highlight: false }])(store.comodidades()) });
          },
        delComodidade(i: number): void {
            patchState(store, { comodidades: ((c) => c.filter((_, x) => x !== i))(store.comodidades()) });
          },
        atualizarComodidadeNome(i: number, ev: Event): void {
            const val = (ev.target as HTMLInputElement).value;
            patchState(store, { comodidades: ((list) =>
              list.map((item, idx) => (idx === i ? { ...item, name: val } : item)))(store.comodidades()) });
          },
        atualizarComodidadeIcone(i: number, val: string): void {
            patchState(store, { comodidades: ((list) =>
              list.map((item, idx) => (idx === i ? { ...item, icon: val } : item)))(store.comodidades()) });
          },
        atualizarComodidadeDestaque(i: number, ev: Event): void {
            const checked = (ev.target as HTMLInputElement).checked;
            patchState(store, { comodidades: ((list) =>
              list.map((item, idx) => (idx === i ? { ...item, highlight: checked } : item)))(store.comodidades()) });
          },
        async salvar(publicarDepois: boolean): Promise<void> {
            const v = store.form.getRawValue();
            if (!v.nome.trim()) {
              notify.erroMsg('Informe o nome do quarto.');
              return;
            }
            if (!v.subtitulo.trim()) {
              notify.erroMsg('Informe o subtítulo do quarto para o site.');
              return;
            }
        
            patchState(store, { salvando: true });
            try {
              let acomId = store.editando()?.id;
        
              const acomInput: M.AcomodacaoInput = {
                idtipo_acomodacao: v.idtipo_acomodacao,
                nome: v.nome.trim(),
                numero: Number(v.numero) || 101,
                valor: Number(v.valor) || 0,
                capacidade: Number(v.capacidade) || 2,
                descricao: v.descricao_curta.trim() || v.subtitulo.trim(),
                cor: store.editando()?.cor ?? '#18181b',
                version: acomId ? pmsVersion : undefined,
              };
        
              if (!acomId) {
                const criada = await firstValueFrom(acomodacoesApi.criarAcomodacao(acomInput));
                acomId = criada.id;
                pmsVersion = criada.version;
                firstValueFrom(acomodacoesApi.criarQuarto(acomId, String(acomInput.numero))).catch(
                  () => {},
                );
              } else {
                const atualizada = await firstValueFrom(
                  acomodacoesApi.atualizarAcomodacao(acomId, acomInput),
                );
                pmsVersion = atualizada.version;
              }
        
              const cmsInput: M.CmsInput = {
                slug: v.slug.trim() || null,
                subtitulo: v.subtitulo.trim(),
                descricao_curta: v.descricao_curta.trim() || null,
                descricao_longa: v.descricao_longa.trim() || null,
                destaque_editorial: v.destaque_editorial.trim() || null,
                camas: v.camas.trim() || null,
                banheiros: v.banheiros,
                metragem: v.metragem,
                vista: v.vista.trim() || null,
                andar: v.andar.trim() || null,
                comodidades: store.comodidades().filter((c) => c.name.trim() !== ''),
                destaque: v.destaque,
                ordem: Number(v.ordem) || 0,
                version: cmsVersion || undefined,
              };
        
              const cmsSalvo = await firstValueFrom(cmsApi.salvarCms(acomId, cmsInput));
              cmsVersion = cmsSalvo.version;
        
              if (publicarDepois) {
                await firstValueFrom(cmsApi.statusCms(acomId, true));
                notify.ok('Quarto gravado e publicado no site em tempo real.');
              } else {
                notify.ok('Quarto gravado com sucesso.');
              }
        
              this.carregar();
              this.fecharEditor();
            } catch (e) {
              notify.erro(e);
            } finally {
              patchState(store, { salvando: false });
            }
          },
        togglePublicacao(a: M.AcomodacaoCmsView, publicar: boolean): void {
            cmsApi.statusCms(a.id, publicar).subscribe({
              next: () => {
                notify.ok(publicar ? 'Quarto publicado no site.' : 'Quarto movido para rascunho.');
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        toggleAtivo(a: M.AcomodacaoCmsView): void {
            acomodacoesApi.statusAcomodacao(a.id, !a.ativo).subscribe({
              next: () => {
                notify.ok(!a.ativo ? 'Quarto ativado.' : 'Quarto desativado.');
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        async upload(ev: Event): Promise<void> {
            const inputEl = ev.target as HTMLInputElement;
            const files = inputEl.files ? Array.from(inputEl.files) : [];
            if (files.length === 0) return;
        
            let acomId = store.editando()?.id;
        
            if (!acomId) {
              const v = store.form.getRawValue();
              if (!v.nome.trim()) {
                notify.erroMsg('Preencha primeiro o Nome do quarto antes de enviar fotos.');
                inputEl.value = '';
                return;
              }
              try {
                patchState(store, { enviando: true });
                const criada = await firstValueFrom(
                  acomodacoesApi.criarAcomodacao({
                    idtipo_acomodacao: v.idtipo_acomodacao,
                    nome: v.nome.trim(),
                    numero: Number(v.numero) || 101,
                    valor: Number(v.valor) || 0,
                    capacidade: Number(v.capacidade) || 2,
                    descricao: v.subtitulo.trim() || v.nome.trim(),
                    cor: '#18181b',
                  }),
                );
                acomId = criada.id;
                pmsVersion = criada.version;
                patchState(store, { modoNovo: false });
                patchState(store, { editando: {
                  ...criada,
                  cms: null,
                  midias: [],
                } });
              } catch (e) {
                patchState(store, { enviando: false });
                notify.erro(e);
                return;
              }
            }
        
            patchState(store, { enviando: true });
            for (const file of files) {
              try {
                const m = await firstValueFrom(cmsApi.uploadMidia(acomId, file));
                patchState(store, { editandoMidias: ((l) => [...l, m])(store.editandoMidias()) });
                cmsApi.midiaBlob(m.id).subscribe({
                  next: (b) => patchState(store, { midiaBlobs: ((t) => ({ ...t, [m.id]: URL.createObjectURL(b) }))(store.midiaBlobs()) }),
                  error: () => {},
                });
              } catch (e) {
                notify.erro(e);
              }
            }
            patchState(store, { enviando: false });
            inputEl.value = '';
            this.carregar();
          },
        async excluirQuarto(a: M.AcomodacaoCmsView): Promise<void> {
            const ok = await confirm.perguntar(
              `Excluir o quarto ${a.nome} (Nº${a.numero})? Todo o conteúdo do site e as mídias armazenadas serão apagados.`,
              { titulo: 'Excluir quarto', confirmar: 'Excluir' },
            );
            if (!ok) return;
            acomodacoesApi.excluirAcomodacao(a.id).subscribe({
              next: (r) => {
                notify.ok(r.mensagem);
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        async removerMidia(m: M.Midia): Promise<void> {
            const ok = await confirm.perguntar('Remover esta mídia da galeria e do armazenamento?', {
              titulo: 'Remover mídia',
              confirmar: 'Remover',
            });
            if (!ok) return;
            this.fecharPreview();
            cmsApi.removerMidia(m.id).subscribe({
              next: () => {
                patchState(store, { editandoMidias: ((l) => l.filter((x) => x.id !== m.id))(store.editandoMidias()) });
                this.carregar();
              },
              error: () => notify.erroMsg('Falha ao remover a mídia.'),
            });
          },
        capa(id: number): void {
            cmsApi.definirCapa(id).subscribe({
              next: () => {
                patchState(store, { editandoMidias: ((l) => l.map((x) => ({ ...x, capa: x.id === id })))(store.editandoMidias()) });
                this.carregar();
              },
              error: () => notify.erroMsg('Falha ao definir a capa.'),
            });
          },
        mover(i: number, dir: number): void {
            const a = store.editando();
            const l = [...store.editandoMidias()];
            const j = i + dir;
            if (!a || j < 0 || j >= l.length) return;
            this.fecharPreview();
            [l[i], l[j]] = [l[j], l[i]];
            patchState(store, { editandoMidias: l });
            cmsApi
              .ordenarMidias(
                a.id,
                l.map((m) => m.id),
              )
              .subscribe({
                error: () => notify.erroMsg('Falha ao reordenar.'),
              });
          },
        iniciarTour(): void {
            patchState(store, { aba: 'quartos' });
            tour.iniciar([
              {
                popover: {
                  title: 'Conteúdo do site',
                  description:
                    'Gerencie as <b>acomodações</b>, a <b>página inicial / SEO</b> e a <b>integração do motor</b> em abas separadas.',
                },
              },
        
              {
                element: '#tour-resumo',
                popover: {
                  title: 'Resumo da operação',
                  description:
                    'Acompanhe o total de acomodações, quantas estão publicadas, em rascunho ou sem fotos.',
                  side: 'bottom',
                },
              },
              {
                element: '.cms-busca',
                popover: {
                  title: 'Busca e filtros',
                  description:
                    'Filtre por nome, número ou slug e alterne entre todos, publicados e rascunhos.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-tabela',
                popover: {
                  title: 'Lista de acomodações',
                  description:
                    'Alterne o status do sistema e da publicação direto na linha ou abra o editor completo.',
                  side: 'top',
                },
              },
              {
                element: '#tour-novo',
                popover: {
                  title: 'Editor unificado',
                  description:
                    'Cadastre dados e tarifa, textos editoriais, comodidades e galeria de fotos e vídeos.',
                  side: 'bottom',
                },
              },
            ]);
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        auth = inject(AuthStore),
        acomodacoesApi = inject(AcomodacoesApi),
        reservasApi = inject(ReservasApi),
        rt = inject(RealtimeService)) {
      
      // -- AG Grid -----------------------------------------------------------------
      store.colunas = [
    {
      headerName: 'Acomodação',
      field: 'nome',
      flex: 1.9,
      minWidth: 220,
      cellRenderer: AvatarNomeCell,
      cellRendererParams: {
        foto: (a: M.AcomodacaoCmsView) => store.thumbs()[a.id],
        iniciais: () => '',
        titulo: (a: M.AcomodacaoCmsView) =>
          a.cms?.destaque ? `${a.nome} ★` : a.nome,
        subtitulo: (a: M.AcomodacaoCmsView) =>
          `Nº ${a.numero} · ${a.capacidade} hóspede${a.capacidade === 1 ? '' : 's'}` +
          (a.cms?.slug ? ` · /${a.cms.slug}` : ''),
      },    },
    {
      headerName: 'Diária base',
      field: 'valor',
      width: 130,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) =>
        p.data && Number(p.data.valor) > 0
          ? `R$ ${num(p.data.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
          : 'Sob consulta',
    },
    {
      headerName: 'Mídia',
      width: 150,
      sortable: false,
      valueGetter: (p: ValueGetterParams) => {
        const a = p.data;
        if (!a) return '';
        const f = store.contar(a, 'foto');
        const v = store.contar(a, 'video');
        return `${f} foto${f === 1 ? '' : 's'} · ${v} vídeo${v === 1 ? '' : 's'}`;
      },
    },
    {
      headerName: 'Sistema',
      field: 'ativo',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (a: M.AcomodacaoCmsView) => (a.ativo ? 'Ativo' : 'Inativo'),
        tom: (a: M.AcomodacaoCmsView) => (a.ativo ? 'ok' : 'neutro'),
        onClick: (a: M.AcomodacaoCmsView) => store.toggleAtivo(a),
      },
    },
    {
      headerName: 'Publicação',
      width: 135,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (a: M.AcomodacaoCmsView) =>
          !a.cms ? 'Sem conteúdo' : a.cms.status === 'publicado' && a.ativo ? 'No ar' : 'Rascunho',
        tom: (a: M.AcomodacaoCmsView) =>
          !a.cms ? 'neutro' : a.cms.status === 'publicado' && a.ativo ? 'ok' : 'aviso',
        onClick: (a: M.AcomodacaoCmsView) => {
          if (!a.cms) return;
          store.togglePublicacao(a, !(a.cms.status === 'publicado' && a.ativo));
        },
      },
    },
    {
      headerName: 'Ações',
      width: 110,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (a: M.AcomodacaoCmsView): AcaoDef<M.AcomodacaoCmsView>[] => [
          { icone: 'edit', titulo: 'Abrir editor do quarto', onClick: (x) => store.abrirEditor(x) },
          ...(auth.isAdmin()
            ? [
                {
                  icone: 'delete_outline',
                  titulo: `Excluir quarto ${a.nome}`,
                  classe: 'perigo',
                  onClick: (x: M.AcomodacaoCmsView) => store.excluirQuarto(x),
                },
              ]
            : []),
        ],
      },
    },
  ];
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('acomodacao', 'acomodacao_cms', 'acomodacao_midia');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo && !store.modalAberto()) {
              ultimo = v;
              store.carregar();
            }
          });
          effect(() => {
            if (store.previewIdx() !== null) store.refs()!.lightboxEl()?.nativeElement.focus();
          });
      store.carregar();
          acomodacoesApi.listarTipos(true).subscribe({
            next: (ts) => patchState(store, { tipos: ts }),
            error: () => {},
          });
          reservasApi.widgetMotor().subscribe({
            next: (w) => patchState(store, { widget: w }),
            error: () => {},
          });
          store.carregarSite();
    },
  }),
);
export type CmsStore = InstanceType<typeof CmsStore>;
