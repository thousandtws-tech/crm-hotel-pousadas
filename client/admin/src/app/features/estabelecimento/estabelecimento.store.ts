// Lógica e estado de estabelecimento — separada da camada de UI (estabelecimento.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, inject, effect, DestroyRef } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EstabelecimentoApi } from '@core/api/estabelecimento.api';
import { GeoApi } from '@core/api/geo.api';
import { ImpressorasApi } from '@core/api/impressoras.api';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import type { ColDef, ValueGetterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, StatusChipCell, TextoSubCell } from '@shared/data-grid/grid-cells';

const SETORES = ['caixa', 'cozinha', 'bar', 'balcao', 'churrasqueira', 'recepcao'];

/** "1123851939" -> "(11) 2385-1939" */
function formatarFoneCnpj(t: string): string {
  const d = t.replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}

// Configurações do estabelecimento: dados fiscais, endereço, logo e
// impressoras térmicas por setor (roteamento de comprovantes e pedidos).
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface EstabelecimentoState {
  salvando: boolean;
  enviando: boolean;
  modalLogo: boolean;
  logoPreview: string | null;
  logoArquivo: File | null;
  logoOk: boolean;
  impressoras: M.Impressora[];
  modalImp: boolean;
  impEditando: M.Impressora | null;
  descobertas: M.ImpressoraDescoberta[];
  modalReg: M.ImpressoraDescoberta | null;
  dadosVersion: number | undefined;
  janelasTemporada: { inicio: string; fim: string; rotulo: string }[];
  endVersion: number | undefined;
  dadosOk: boolean;
  endOk: boolean;
  cnpjBuscando: boolean;
  cnpjMsg: string | null;
  cnpjSituacao: string | null;
}

export const EstabelecimentoStore = signalStore(
  withState<EstabelecimentoState>({
    salvando: false,
    enviando: false,
    modalLogo: false,
    logoPreview: null,
    logoArquivo: null,
    logoOk: false,
    impressoras: [],
    modalImp: false,
    impEditando: null,
    descobertas: [],
    modalReg: null,
    dadosVersion: undefined,
    janelasTemporada: [],
    endVersion: undefined,
    dadosOk: false,
    endOk: false,
    cnpjBuscando: false,
    cnpjMsg: null,
    cnpjSituacao: null,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      colunasImpressoras: undefined as unknown as ColDef<M.Impressora>[] /* lateInit */,
      regForm: fb.nonNullable.group({
    nome: [''],
    setor: [''],
    padrao: [false],
    etiqueta: [false],
  }),
      impForm: fb.nonNullable.group({
    nome: [''],
    setor: [''],
    ip: [''],
    porta: [9100],
    padrao: [false],
    etiqueta: [false],
    ativa: [true],
  }),
      dados: fb.nonNullable.group({
    cnpj: [''],
    razao_social: [''],
    site: [''],
    email: [''],
    telefone: [''],
    celular: [''],
    impressora_ip: [''],
    impressora_porta: [9100],
    impressora_ativa: [false],
    taxa_early: [0],
    taxa_late: [0],
    wifi_nome: [''],
    wifi_senha: [''],
    horario_checkin: [''],
    horario_checkout: [''],
    horario_cafe: [''],
    info_servicos: [''],
    cadastur: [''],
    dpo_email: [''],
    google_review_url: [''],
    retencao_dados_anos: [5],
    fnrh_assinatura: [false],
    // CDC — faixas escalonadas: reembolso integral, parcial e nenhum.
    pol1_dias: [15],
    pol1_pct: [100],
    pol2_dias: [7],
    pol2_pct: [50],
    pol3_pct: [0],
  }),
      endereco: fb.nonNullable.group({
    logradouro: [''],
    numero: [''],
    complemento: [''],
    bairro: [''],
    cidade: [''],
    cep: [''],
  }),
    };
  }),
  withComputed((store) => ({
    impOk: computed(() => store.impressoras().some((p) => p.padrao && p.ativa)),
  })),
  withComputed((store) => ({
    setoresOpcoes: computed(() => {
    const atual = store.impForm.value.setor?.trim();
    return atual && !SETORES.includes(atual) ? [...SETORES, atual] : SETORES;
  }),
  })),
  withMethods(
    (store,
      estabelecimentoApi = inject(EstabelecimentoApi),
      geo = inject(GeoApi),
      impressorasApi = inject(ImpressorasApi),
      notify = inject(NotifyService),
      confirm = inject(ConfirmService),
      rt = inject(RealtimeService),
      fb = inject(FormBuilder),
      tour = inject(TourService),
    ) => {
      let ultimoCnpj = '';
      let cnpjReq = 0;

      return {
        definirModalImp(v: boolean): void {
                patchState(store, { modalImp: v });
              },
        definirModalReg(v: M.ImpressoraDescoberta | null): void {
                patchState(store, { modalReg: v });
              },
        definirModalLogo(v: boolean): void {
                patchState(store, { modalLogo: v });
              },

        /** Máscara 00.000.000/0000-00; CNPJ completo consulta a BrasilAPI. */
        mascaraCnpj(e: Event): void {
            const el = e.target as HTMLInputElement;
            const d = el.value.replace(/\D/g, '').slice(0, 14);
            const v = d
              .replace(/(\d{2})(\d)/, '$1.$2')
              .replace(/(\d{3})(\d)/, '$1.$2')
              .replace(/(\d{3})(\d)/, '$1/$2')
              .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
            store.dados.controls.cnpj.setValue(v, { emitEvent: false });
            if (d.length === 14) this.buscarCnpj(d);
            else ultimoCnpj = '';
          },
        /** CNPJ completo -> BrasilAPI preenche campos vazios; falhas ficam manuais. */
        buscarCnpj(digitos: string): void {
            if (digitos === ultimoCnpj) return;
            ultimoCnpj = digitos;
            const req = ++cnpjReq;
            patchState(store, { cnpjBuscando: true });
            patchState(store, { cnpjMsg: null });
            geo.buscarCnpj(digitos).subscribe({
              next: (r) => {
                if (req !== cnpjReq) return;
                patchState(store, { cnpjBuscando: false });
                if (!r?.cnpj) {
                  patchState(store, { cnpjMsg: 'CNPJ não encontrado — preencha manualmente.' });
                  return;
                }
                patchState(store, { cnpjSituacao: r.descricao_situacao_cadastral && r.descricao_situacao_cadastral !== 'ATIVA'
                    ? r.descricao_situacao_cadastral
                    : null, });
                const d = store.dados.controls;
                if (!d.razao_social.value) d.razao_social.setValue(r.razao_social ?? '');
                const fone = r.ddd_telefone_1 || r.ddd_telefone_2;
                if (!d.telefone.value && fone) d.telefone.setValue(formatarFoneCnpj(fone));
                if (!d.email.value && r.email) d.email.setValue(r.email);
                const en = store.endereco.controls;
                if (!en.logradouro.value && r.logradouro)
                  en.logradouro.setValue(
                    [r.descricao_tipo_de_logradouro, r.logradouro].filter(Boolean).join(' '),
                  );
                if (!en.numero.value && r.numero) en.numero.setValue(r.numero);
                if (!en.complemento.value && r.complemento) en.complemento.setValue(r.complemento);
                if (!en.bairro.value && r.bairro) en.bairro.setValue(r.bairro);
                if (!en.cidade.value && r.municipio) en.cidade.setValue(r.municipio);
                if (!en.cep.value && r.cep) en.cep.setValue(r.cep);
              },
              error: (e) => {
                if (req === cnpjReq) {
                  patchState(store, { cnpjBuscando: false });
                  patchState(store, { cnpjMsg: M.msgErroCnpj(e) });
                }
              },
            });
          },
        onEsc(): void {
            if (store.modalImp()) patchState(store, { modalImp: false });
            else if (store.modalLogo()) patchState(store, { modalLogo: false });
          },
        salvarDados(): void {
            patchState(store, { salvando: true });
            const v = store.dados.getRawValue();
            const empty = (s: string) => s || null;
            estabelecimentoApi
              .salvarEstabelecimento({
                cnpj: empty(v.cnpj),
                razao_social: empty(v.razao_social),
                site: empty(v.site),
                email: empty(v.email),
                telefone: empty(v.telefone),
                celular: empty(v.celular),
                impressora_ip: empty(v.impressora_ip),
                impressora_porta: v.impressora_porta || 9100,
                impressora_ativa: v.impressora_ativa,
                taxa_early: Number(v.taxa_early) || 0,
                taxa_late: Number(v.taxa_late) || 0,
                wifi_nome: empty(v.wifi_nome),
                wifi_senha: empty(v.wifi_senha),
                horario_checkin: empty(v.horario_checkin),
                horario_checkout: empty(v.horario_checkout),
                horario_cafe: empty(v.horario_cafe),
                info_servicos: empty(v.info_servicos),
                cadastur: empty(v.cadastur),
                dpo_email: empty(v.dpo_email),
                google_review_url: empty(v.google_review_url),
                retencao_dados_anos: Number(v.retencao_dados_anos) || 5,
                fnrh_assinatura: !!v.fnrh_assinatura,
                politica_cancelamento: {
                  faixas: [
                    { ate_dias: Number(v.pol1_dias) || 0, pct: Number(v.pol1_pct) || 0 },
                    { ate_dias: Number(v.pol2_dias) || 0, pct: Number(v.pol2_pct) || 0 },
                    { ate_dias: 0, pct: Number(v.pol3_pct) || 0 },
                  ],
                },
                temporada_alta: store.janelasTemporada()
                  .filter((j) => j.inicio && j.fim)
                  .map((j) =>
                    j.rotulo
                      ? { inicio: j.inicio, fim: j.fim, rotulo: j.rotulo }
                      : { inicio: j.inicio, fim: j.fim },
                  ),
                version: store.dadosVersion(),
              })
              .subscribe({
                next: () => {
                  patchState(store, { salvando: false });
                  notify.ok('Dados salvos.');
                },
                error: (e) => {
                  patchState(store, { salvando: false });
                  notify.erro(e);
                },
              });
          },
        addJanela(): void {
            patchState(store, { janelasTemporada: ((j) => [...j, { inicio: '', fim: '', rotulo: '' }])(store.janelasTemporada()) });
          },
        removerJanela(i: number): void {
            patchState(store, { janelasTemporada: ((j) => j.filter((_, x) => x !== i))(store.janelasTemporada()) });
          },
        setJanela(i: number, campo: 'inicio' | 'fim' | 'rotulo', ev: Event): void {
            const valor = (ev.target as HTMLInputElement).value;
            patchState(store, { janelasTemporada: ((j) => j.map((w, x) => (x === i ? { ...w, [campo]: valor } : w)))(store.janelasTemporada()) });
          },
        salvarEndereco(): void {
            patchState(store, { salvando: true });
            const v = store.endereco.getRawValue();
            const empty = (s: string) => s || null;
            estabelecimentoApi
              .salvarEndereco({
                logradouro: empty(v.logradouro),
                numero: empty(v.numero),
                complemento: empty(v.complemento),
                bairro: empty(v.bairro),
                cidade: empty(v.cidade),
                cep: empty(v.cep),
                version: store.endVersion(),
              })
              .subscribe({
                next: () => {
                  patchState(store, { salvando: false });
                  notify.ok('Endereço salvo.');
                },
                error: (e) => {
                  patchState(store, { salvando: false });
                  notify.erro(e);
                },
              });
          },
        // -- logo -----------------------------------------------------------------
        abrirLogo(): void {
            patchState(store, { logoArquivo: null });
            patchState(store, { logoPreview: null });
            // logo atual via GET /estabelecimento/logo (404 = não configurada)
            estabelecimentoApi.logoAtual().subscribe({
              next: (b) => patchState(store, { logoPreview: URL.createObjectURL(b) }),
              error: () => undefined,
            });
            patchState(store, { modalLogo: true });
          },
        selecionarLogo(e: Event): void {
            const f = (e.target as HTMLInputElement).files?.[0] ?? null;
            patchState(store, { logoArquivo: f });
            if (f) {
              URL.revokeObjectURL(store.logoPreview() ?? '');
              patchState(store, { logoPreview: URL.createObjectURL(f) });
            }
          },
        enviarLogo(): void {
            const f = store.logoArquivo();
            if (!f) return;
            patchState(store, { enviando: true });
            estabelecimentoApi.uploadLogo(f).subscribe({
              next: () => {
                patchState(store, { enviando: false });
                patchState(store, { modalLogo: false });
                patchState(store, { logoOk: true });
                notify.ok('Logo atualizada.');
              },
              error: (err) => {
                patchState(store, { enviando: false });
                notify.erro(err);
              },
            });
          },
        // -- impressoras por setor --------------------------------------------------
        carregarImpressoras(): void {
            impressorasApi.listarImpressoras().subscribe({
              next: (l) => patchState(store, { impressoras: l }),
              error: () => undefined,
            });
          },
        abrirImpressora(p?: M.Impressora): void {
            patchState(store, { impEditando: p ?? null });
            store.impForm.reset({
              nome: p?.nome ?? '',
              setor: p?.setor ?? '',
              ip: p?.ip ?? '',
              porta: p?.porta ?? 9100,
              padrao: p?.padrao ?? false,
              etiqueta: p?.etiqueta ?? false,
              ativa: p?.ativa ?? true,
            });
            patchState(store, { modalImp: true });
          },
        salvarImpressora(): void {
            const v = store.impForm.getRawValue();
            patchState(store, { salvando: true });
            const edit = store.impEditando();
            const req = edit
              ? impressorasApi.atualizarImpressora(edit.id, { ...v, version: edit.version })
              : impressorasApi.criarImpressora(v);
            req.subscribe({
              next: () => {
                patchState(store, { salvando: false });
                patchState(store, { modalImp: false });
                notify.ok(edit ? 'Impressora atualizada.' : 'Impressora cadastrada.');
                this.carregarImpressoras();
              },
              error: (e) => {
                patchState(store, { salvando: false });
                notify.erro(e);
              },
            });
          },
        statusImpressora(p: M.Impressora): void {
            impressorasApi.statusImpressora(p.id, !p.ativa).subscribe({
              next: () => this.carregarImpressoras(),
              error: (e) => notify.erro(e),
            });
          },
        testar(p: M.Impressora): void {
            impressorasApi.testarImpressora(p.id).subscribe({
              next: () => notify.ok('Teste de impressão enviado.'),
              error: (e) => notify.erro(e),
            });
          },
        async removerImpressora(p: M.Impressora): Promise<void> {
            const ok = await confirm.perguntar(`Excluir a impressora "${p.nome}" (${p.setor})?`, {
              titulo: 'Excluir impressora',
              confirmar: 'Excluir',
            });
            if (!ok) return;
            impressorasApi.removerImpressora(p.id).subscribe({
              next: () => {
                notify.ok('Impressora excluída.');
                this.carregarImpressoras();
              },
              error: (e) => notify.erro(e),
            });
          },
        // -- auto-descoberta (agente local) ----------------------------------------
        carregarDescobertas(): void {
            impressorasApi.listarDescobertasImpressoras().subscribe({
              next: (l) => patchState(store, { descobertas: l }),
              error: () => undefined,
            });
          },
        abrirRegistro(d: M.ImpressoraDescoberta): void {
            patchState(store, { modalReg: d });
            store.regForm.reset({ nome: d.modelo ?? '', setor: '', padrao: false, etiqueta: false });
          },
        registrar(): void {
            const d = store.modalReg();
            if (!d) return;
            const v = store.regForm.getRawValue();
            patchState(store, { salvando: true });
            impressorasApi.registrarDescoberta(d.id, v).subscribe({
              next: () => {
                patchState(store, { salvando: false });
                patchState(store, { modalReg: null });
                notify.ok('Impressora registrada.');
                this.carregarImpressoras();
                this.carregarDescobertas();
              },
              error: (e) => {
                patchState(store, { salvando: false });
                notify.erro(e);
              },
            });
          },
        async ignorar(d: M.ImpressoraDescoberta): Promise<void> {
            const ok = await confirm.perguntar(
              `Ignorar "${d.modelo ?? d.endereco}"? Novas varreduras podem reabri-la.`,
              { titulo: 'Ignorar dispositivo', confirmar: 'Ignorar' },
            );
            if (!ok) return;
            impressorasApi.ignorarDescoberta(d.id).subscribe({
              next: () => this.carregarDescobertas(),
              error: (e) => notify.erro(e),
            });
          },
        /** Tour guiado da tela (driver.js). */
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Bem-vindo às configurações da pousada!',
                  description:
                    'Aqui ficam os dados que aparecem em <b>comprovantes, documentos ' +
                    'e na impressão térmica</b>. Avance com <b>Próximo</b>.',
                },
              },
              {
                element: '#tour-check',
                popover: {
                  title: 'Checklist de configuração',
                  description:
                    'Os 4 itens essenciais: <b>dados fiscais</b>, <b>endereço</b>, ' +
                    '<b>logo</b> e <b>impressora padrão</b>. O ícone verde indica ' +
                    'item pronto; o de alerta indica pendência.',
                  side: 'bottom',
                },
              },
              {
                element: '.est-secoes',
                popover: {
                  title: 'Dados da pousada',
                  description:
                    'Razão social, CNPJ, contatos e endereço — tudo isso sai no ' +
                    '<b>cabeçalho dos comprovantes</b> e na ficha do hóspede. ' +
                    'Cada card grava separado.',
                  side: 'top',
                },
              },
              {
                element: '#tour-imp',
                popover: {
                  title: 'Impressoras por setor',
                  description:
                    'A impressora marcada como <b>padrão</b> recebe os comprovantes ' +
                    'de check-out. Pedidos de consumo saem na impressora do ' +
                    '<b>setor da categoria</b> (cozinha, bar…). O botão print testa na hora.',
                  side: 'top',
                },
              },
              {
                element: '#tour-logo',
                popover: {
                  title: 'Logo da pousada',
                  description:
                    'Envie a logo aqui — ela aparece nos <b>comprovantes ' +
                    'impressos</b> e documentos do sistema.',
                  side: 'bottom',
                },
              },
              {
                popover: {
                  title: 'Pronto!',
                  description:
                    'Deixe os 4 itens do checklist verdes e a operação de ' +
                    'impressão/documentos estará redonda.',
                },
              },
            ]);
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        estabelecimentoApi = inject(EstabelecimentoApi),
        rt = inject(RealtimeService)) {
      const destroy = inject(DestroyRef);
      
      // -- AG Grid -----------------------------------------------------------------
      store.colunasImpressoras = [
    { headerName: 'Impressora', field: 'nome', flex: 1.4, minWidth: 180 },
    {
      headerName: 'Setor',
      field: 'setor',
      width: 140,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (p: M.Impressora) => p.setor,
        tom: () => 'info',
      },    },
    {
      headerName: 'Endereço',
      width: 150,
      valueGetter: (p: ValueGetterParams) => `${p.data?.ip ?? '—'}:${p.data?.porta ?? ''}`,
    },
    {
      headerName: 'Padrão',
      width: 170,
      sortable: false,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (p: M.Impressora) =>
          [p.etiqueta ? 'etiquetas' : '', p.padrao ? 'comprovantes' : '']
            .filter(Boolean)
            .join(' · ') || '—',
        sub: () => '',
      },
    },
    {
      headerName: 'Status',
      field: 'ativa',
      width: 105,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (p: M.Impressora) => (p.ativa ? 'Ativa' : 'Inativa'),
        tom: (p: M.Impressora) => (p.ativa ? 'ok' : 'neutro'),
        onClick: (p: M.Impressora) => store.statusImpressora(p),
      },
    },
    {
      headerName: 'Ações',
      width: 135,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (): AcaoDef<M.Impressora>[] => [
          { icone: 'print', titulo: 'Imprimir página de teste', onClick: (p) => store.testar(p) },
          { icone: 'edit', titulo: 'Editar', onClick: (p) => store.abrirImpressora(p) },
          {
            icone: 'delete',
            titulo: 'Excluir',
            classe: 'perigo',
            onClick: (p) => void store.removerImpressora(p),
          },
        ],
      },
    },
  ];
          store.dados.valueChanges.pipe(takeUntilDestroyed(destroy)).subscribe((v) => {
            patchState(store, { dadosOk: !!(v.razao_social?.trim() && v.cnpj?.trim()) });
          });
          store.endereco.valueChanges.pipe(takeUntilDestroyed(destroy)).subscribe((v) => {
            patchState(store, { endOk: !!(v.logradouro?.trim() && v.cidade?.trim() && v.cep?.trim()) });
          });
          let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('impressora', 'categoria_estoque', 'impressora_descoberta');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregarImpressoras();
              store.carregarDescobertas();
            }
          });
      estabelecimentoApi.obterEstabelecimento().subscribe({
            next: (e) => {
              patchState(store, { dadosVersion: e.version });
              const faixas = (
                e.politica_cancelamento as { faixas?: { ate_dias: number; pct: number }[] } | null
              )?.faixas;
              const fx = (i: number) => faixas?.[i];
              store.dados.patchValue({
                cnpj: e.cnpj ?? '',
                razao_social: e.razao_social ?? '',
                site: e.site ?? '',
                email: e.email ?? '',
                telefone: e.telefone ?? '',
                celular: e.celular ?? '',
                impressora_ip: e.impressora_ip ?? '',
                impressora_porta: e.impressora_porta ?? 9100,
                impressora_ativa: e.impressora_ativa ?? false,
                taxa_early: Number(e.taxa_early ?? 0),
                taxa_late: Number(e.taxa_late ?? 0),
                wifi_nome: e.wifi_nome ?? '',
                wifi_senha: e.wifi_senha ?? '',
                horario_checkin: e.horario_checkin ?? '',
                horario_checkout: e.horario_checkout ?? '',
                horario_cafe: e.horario_cafe ?? '',
                info_servicos: e.info_servicos ?? '',
                cadastur: e.cadastur ?? '',
                dpo_email: e.dpo_email ?? '',
                google_review_url: e.google_review_url ?? '',
                retencao_dados_anos: e.retencao_dados_anos ?? 5,
                fnrh_assinatura: e.fnrh_assinatura ?? false,
                pol1_dias: fx(0)?.ate_dias ?? 15,
                pol1_pct: fx(0)?.pct ?? 100,
                pol2_dias: fx(1)?.ate_dias ?? 7,
                pol2_pct: fx(1)?.pct ?? 50,
                pol3_pct: fx(2)?.pct ?? 0,
              });
              patchState(store, { janelasTemporada: (e.temporada_alta ?? []).map((j) => ({
                  inicio: j.inicio,
                  fim: j.fim,
                  rotulo: j.rotulo ?? '',
                })), });
            },
            error: () => undefined,
          });
          store.carregarImpressoras();
          store.carregarDescobertas();
          estabelecimentoApi.logoAtual().subscribe({
            next: () => patchState(store, { logoOk: true }),
            error: () => patchState(store, { logoOk: false }),
          });
          estabelecimentoApi.obterEndereco().subscribe({
            next: (e) => {
              patchState(store, { endVersion: e.version });
              store.endereco.patchValue({
                logradouro: e.logradouro ?? '',
                numero: e.numero ?? '',
                complemento: e.complemento ?? '',
                bairro: e.bairro ?? '',
                cidade: e.cidade ?? '',
                cep: e.cep ?? '',
              });
            },
            error: () => undefined,
          });
    },
  }),
);
export type EstabelecimentoStore = InstanceType<typeof EstabelecimentoStore>;
