// Lógica e estado de estabelecimento — separada da camada de UI (estabelecimento.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, inject, signal, OnInit, effect, DestroyRef, Directive } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder } from '@angular/forms';
import { EstabelecimentoApi } from '@core/api/estabelecimento.api';
import { GeoApi } from '@core/api/geo.api';
import { ImpressorasApi } from '@core/api/impressoras.api';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import type { ColDef } from 'ag-grid-community';
import {
  AcaoDef,
  AcoesCell,
  StatusChipCell,
  TextoSubCell,
} from '@shared/data-grid/grid-cells';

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
@Directive()
export abstract class EstabelecimentoStore implements OnInit {
  private readonly estabelecimentoApi = inject(EstabelecimentoApi);
  private readonly geo = inject(GeoApi);
  private readonly impressorasApi = inject(ImpressorasApi);
  private readonly notify = inject(NotifyService);
  private readonly confirm = inject(ConfirmService);
  private readonly rt = inject(RealtimeService);
  private readonly fb = inject(FormBuilder);
  private readonly tour = inject(TourService);

  protected readonly salvando = signal(false);
  protected readonly enviando = signal(false);
  protected readonly modalLogo = signal(false);
  protected readonly logoPreview = signal<string | null>(null);
  protected readonly logoArquivo = signal<File | null>(null);
  protected readonly logoOk = signal(false);
  protected readonly impressoras = signal<M.Impressora[]>([]);

  // -- AG Grid -----------------------------------------------------------------
  protected readonly colunasImpressoras: ColDef<M.Impressora>[] = [
    { headerName: 'Impressora', field: 'nome', flex: 1.4, minWidth: 180 },
    {
      headerName: 'Setor',
      field: 'setor',
      width: 140,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (p: M.Impressora) => p.setor,
        tom: () => 'info',
      },
    },
    {
      headerName: 'Endereço',
      width: 150,
      valueGetter: (p) => `${p.data?.ip ?? '—'}:${p.data?.porta ?? ''}`,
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
        onClick: (p: M.Impressora) => this.statusImpressora(p),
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
          { icone: 'print', titulo: 'Imprimir página de teste', onClick: (p) => this.testar(p) },
          { icone: 'edit', titulo: 'Editar', onClick: (p) => this.abrirImpressora(p) },
          {
            icone: 'delete',
            titulo: 'Excluir',
            classe: 'perigo',
            onClick: (p) => void this.removerImpressora(p),
          },
        ],
      },
    },
  ];
  protected readonly modalImp = signal(false);
  protected readonly impEditando = signal<M.Impressora | null>(null);
  protected readonly descobertas = signal<M.ImpressoraDescoberta[]>([]);
  protected readonly modalReg = signal<M.ImpressoraDescoberta | null>(null);
  protected readonly regForm = this.fb.nonNullable.group({
    nome: [''],
    setor: [''],
    padrao: [false],
    etiqueta: [false],
  });

  protected readonly impForm = this.fb.nonNullable.group({
    nome: [''],
    setor: [''],
    ip: [''],
    porta: [9100],
    padrao: [false],
    etiqueta: [false],
    ativa: [true],
  });

  protected readonly dados = this.fb.nonNullable.group({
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
    pix_chave: [''],
    pix_tipo: [''],
    pix_beneficiario: [''],
    pix_banco: [''],
    pagamento_recepcao_ativo: [true],
    pagamento_recepcao_msg: [''],
    retencao_dados_anos: [5],
    fnrh_assinatura: [false],
    // CDC — faixas escalonadas: reembolso integral, parcial e nenhum.
    pol1_dias: [15],
    pol1_pct: [100],
    pol2_dias: [7],
    pol2_pct: [50],
    pol3_pct: [0],
  });
  private readonly dadosVersion = signal<number | undefined>(undefined);
  /** Janelas de alta temporada — bloqueiam early/late no site e no portal. */
  protected readonly janelasTemporada = signal<{ inicio: string; fim: string; rotulo: string }[]>([]);
  private readonly endVersion = signal<number | undefined>(undefined);
  protected readonly endereco = this.fb.nonNullable.group({
    logradouro: [''],
    numero: [''],
    complemento: [''],
    bairro: [''],
    cidade: [''],
    cep: [''],
  });

  protected readonly dadosOk = signal(false);
  protected readonly endOk = signal(false);
  protected readonly cnpjBuscando = signal(false);
  /** Motivo da falha na consulta (not_found/inválido/indisponível). */
  protected readonly cnpjMsg = signal<string | null>(null);
  protected readonly cnpjSituacao = signal<string | null>(null);
  private ultimoCnpj = '';
  private cnpjReq = 0;
  protected readonly impOk = computed(() => this.impressoras().some((p) => p.padrao && p.ativa));
  protected readonly setoresOpcoes = computed(() => {
    const atual = this.impForm.value.setor?.trim();
    return atual && !SETORES.includes(atual) ? [...SETORES, atual] : SETORES;
  });

  constructor() {
    const destroy = inject(DestroyRef);
    this.dados.valueChanges.pipe(takeUntilDestroyed(destroy)).subscribe((v) => {
      this.dadosOk.set(!!(v.razao_social?.trim() && v.cnpj?.trim()));
    });
    this.endereco.valueChanges.pipe(takeUntilDestroyed(destroy)).subscribe((v) => {
      this.endOk.set(!!(v.logradouro?.trim() && v.cidade?.trim() && v.cep?.trim()));
    });
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca('impressora', 'categoria_estoque', 'impressora_descoberta');
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v !== ultimo) {
        ultimo = v;
        this.carregarImpressoras();
        this.carregarDescobertas();
      }
    });
  }

  /** Máscara 00.000.000/0000-00; CNPJ completo consulta a BrasilAPI. */
  mascaraCnpj(e: Event): void {
    const el = e.target as HTMLInputElement;
    const d = el.value.replace(/\D/g, '').slice(0, 14);
    const v = d
      .replace(/(\d{2})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1/$2')
      .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
    this.dados.controls.cnpj.setValue(v, { emitEvent: false });
    if (d.length === 14) this.buscarCnpj(d);
    else this.ultimoCnpj = '';
  }

  /** CNPJ completo -> BrasilAPI preenche campos vazios; falhas ficam manuais. */
  private buscarCnpj(digitos: string): void {
    if (digitos === this.ultimoCnpj) return;
    this.ultimoCnpj = digitos;
    const req = ++this.cnpjReq;
    this.cnpjBuscando.set(true);
    this.cnpjMsg.set(null);
    this.geo.buscarCnpj(digitos).subscribe({
      next: (r) => {
        if (req !== this.cnpjReq) return;
        this.cnpjBuscando.set(false);
        if (!r?.cnpj) {
          this.cnpjMsg.set('CNPJ não encontrado — preencha manualmente.');
          return;
        }
        this.cnpjSituacao.set(
          r.descricao_situacao_cadastral && r.descricao_situacao_cadastral !== 'ATIVA'
            ? r.descricao_situacao_cadastral
            : null,
        );
        const d = this.dados.controls;
        if (!d.razao_social.value) d.razao_social.setValue(r.razao_social ?? '');
        const fone = r.ddd_telefone_1 || r.ddd_telefone_2;
        if (!d.telefone.value && fone) d.telefone.setValue(formatarFoneCnpj(fone));
        if (!d.email.value && r.email) d.email.setValue(r.email);
        const en = this.endereco.controls;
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
        if (req === this.cnpjReq) {
          this.cnpjBuscando.set(false);
          this.cnpjMsg.set(M.msgErroCnpj(e));
        }
      },
    });
  }

  ngOnInit(): void {
    this.estabelecimentoApi.obterEstabelecimento().subscribe({
      next: (e) => {
        if (!e) return;
        this.dadosVersion.set(e.version);
        const faixas = (
          e.politica_cancelamento as { faixas?: { ate_dias: number; pct: number }[] } | null
        )?.faixas;
        const fx = (i: number) => faixas?.[i];
        this.dados.patchValue({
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
          pix_chave: e.pix_chave ?? '',
          pix_tipo: e.pix_tipo ?? '',
          pix_beneficiario: e.pix_beneficiario ?? '',
          pix_banco: e.pix_banco ?? '',
          pagamento_recepcao_ativo: e.pagamento_recepcao_ativo ?? true,
          pagamento_recepcao_msg: e.pagamento_recepcao_msg ?? '',
          retencao_dados_anos: e.retencao_dados_anos ?? 5,
          fnrh_assinatura: e.fnrh_assinatura ?? false,
          pol1_dias: fx(0)?.ate_dias ?? 15,
          pol1_pct: fx(0)?.pct ?? 100,
          pol2_dias: fx(1)?.ate_dias ?? 7,
          pol2_pct: fx(1)?.pct ?? 50,
          pol3_pct: fx(2)?.pct ?? 0,
        });
        this.janelasTemporada.set(
          (e.temporada_alta ?? []).map((j) => ({
            inicio: j.inicio,
            fim: j.fim,
            rotulo: j.rotulo ?? '',
          })),
        );
        this.ultimoCnpj = (e.cnpj ?? '').replace(/\D/g, '');
      },
      error: () => undefined,
    });
    this.carregarImpressoras();
    this.carregarDescobertas();
    this.estabelecimentoApi.logoAtual().subscribe({
      next: (b) => this.logoOk.set(b.size > 0),
      error: () => this.logoOk.set(false),
    });
    this.estabelecimentoApi.obterEndereco().subscribe({
      next: (e) => {
        if (!e) return;
        this.endVersion.set(e.version);
        this.endereco.patchValue({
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
  }

  onEsc(): void {
    if (this.modalImp()) this.modalImp.set(false);
    else if (this.modalLogo()) this.modalLogo.set(false);
  }

  salvarDados(): void {
    this.salvando.set(true);
    const v = this.dados.getRawValue();
    const empty = (s: string) => s || null;
    this.estabelecimentoApi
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
        pix_chave: empty(v.pix_chave),
        pix_tipo: empty(v.pix_tipo),
        pix_beneficiario: empty(v.pix_beneficiario),
        pix_banco: empty(v.pix_banco),
        pagamento_recepcao_ativo: !!v.pagamento_recepcao_ativo,
        pagamento_recepcao_msg: empty(v.pagamento_recepcao_msg),
        retencao_dados_anos: Number(v.retencao_dados_anos) || 5,
        fnrh_assinatura: !!v.fnrh_assinatura,
        politica_cancelamento: {
          faixas: [
            { ate_dias: Number(v.pol1_dias) || 0, pct: Number(v.pol1_pct) || 0 },
            { ate_dias: Number(v.pol2_dias) || 0, pct: Number(v.pol2_pct) || 0 },
            { ate_dias: 0, pct: Number(v.pol3_pct) || 0 },
          ],
        },
        temporada_alta: this.janelasTemporada()
          .filter((j) => j.inicio && j.fim)
          .map((j) =>
            j.rotulo
              ? { inicio: j.inicio, fim: j.fim, rotulo: j.rotulo }
              : { inicio: j.inicio, fim: j.fim },
          ),
        version: this.dadosVersion(),
      })
      .subscribe({
        next: (nova) => {
          this.dadosVersion.set(nova.version);
          this.salvando.set(false);
          this.notify.ok('Dados salvos.');
        },
        error: (e) => {
          this.salvando.set(false);
          this.notify.erro(e);
        },
      });
  }

  addJanela(): void {
    this.janelasTemporada.update((j) => [...j, { inicio: '', fim: '', rotulo: '' }]);
  }

  removerJanela(i: number): void {
    this.janelasTemporada.update((j) => j.filter((_, x) => x !== i));
  }

  setJanela(i: number, campo: 'inicio' | 'fim' | 'rotulo', ev: Event): void {
    const valor = (ev.target as HTMLInputElement).value;
    this.janelasTemporada.update((j) => j.map((w, x) => (x === i ? { ...w, [campo]: valor } : w)));
  }

  salvarEndereco(): void {
    this.salvando.set(true);
    const v = this.endereco.getRawValue();
    const empty = (s: string) => s || null;
    this.estabelecimentoApi
      .salvarEndereco({
        logradouro: empty(v.logradouro),
        numero: empty(v.numero),
        complemento: empty(v.complemento),
        bairro: empty(v.bairro),
        cidade: empty(v.cidade),
        cep: empty(v.cep),
        version: this.endVersion(),
      })
      .subscribe({
        next: (nova) => {
          this.endVersion.set(nova.version);
          this.salvando.set(false);
          this.notify.ok('Endereço salvo.');
        },
        error: (e) => {
          this.salvando.set(false);
          this.notify.erro(e);
        },
      });
  }

  // -- logo -----------------------------------------------------------------

  abrirLogo(): void {
    this.logoArquivo.set(null);
    this.logoPreview.set(null);
    // logo atual via GET /estabelecimento/logo (204 = não configurada)
    this.estabelecimentoApi.logoAtual().subscribe({
      next: (b) => {
        if (b.size > 0) this.logoPreview.set(URL.createObjectURL(b));
      },
      error: () => undefined,
    });
    this.modalLogo.set(true);
  }

  selecionarLogo(e: Event): void {
    const f = (e.target as HTMLInputElement).files?.[0] ?? null;
    this.logoArquivo.set(f);
    if (f) {
      URL.revokeObjectURL(this.logoPreview() ?? '');
      this.logoPreview.set(URL.createObjectURL(f));
    }
  }

  enviarLogo(): void {
    const f = this.logoArquivo();
    if (!f) return;
    this.enviando.set(true);
    this.estabelecimentoApi.uploadLogo(f).subscribe({
      next: () => {
        this.enviando.set(false);
        this.modalLogo.set(false);
        this.logoOk.set(true);
        this.notify.ok('Logo atualizada.');
      },
      error: (err) => {
        this.enviando.set(false);
        this.notify.erro(err);
      },
    });
  }

  // -- impressoras por setor --------------------------------------------------

  private carregarImpressoras(): void {
    this.impressorasApi.listarImpressoras().subscribe({
      next: (l) => this.impressoras.set(l),
      error: () => undefined,
    });
  }

  abrirImpressora(p?: M.Impressora): void {
    this.impEditando.set(p ?? null);
    this.impForm.reset({
      nome: p?.nome ?? '',
      setor: p?.setor ?? '',
      ip: p?.ip ?? '',
      porta: p?.porta ?? 9100,
      padrao: p?.padrao ?? false,
      etiqueta: p?.etiqueta ?? false,
      ativa: p?.ativa ?? true,
    });
    this.modalImp.set(true);
  }

  salvarImpressora(): void {
    const v = this.impForm.getRawValue();
    this.salvando.set(true);
    const edit = this.impEditando();
    const req = edit
      ? this.impressorasApi.atualizarImpressora(edit.id, { ...v, version: edit.version })
      : this.impressorasApi.criarImpressora(v);
    req.subscribe({
      next: () => {
        this.salvando.set(false);
        this.modalImp.set(false);
        this.notify.ok(edit ? 'Impressora atualizada.' : 'Impressora cadastrada.');
        this.carregarImpressoras();
      },
      error: (e) => {
        this.salvando.set(false);
        this.notify.erro(e);
      },
    });
  }

  statusImpressora(p: M.Impressora): void {
    this.impressorasApi.statusImpressora(p.id, !p.ativa).subscribe({
      next: () => this.carregarImpressoras(),
      error: (e) => this.notify.erro(e),
    });
  }

  testar(p: M.Impressora): void {
    this.impressorasApi.testarImpressora(p.id).subscribe({
      next: () => this.notify.ok('Teste de impressão enviado.'),
      error: (e) => this.notify.erro(e),
    });
  }

  async removerImpressora(p: M.Impressora): Promise<void> {
    const ok = await this.confirm.perguntar(`Excluir a impressora "${p.nome}" (${p.setor})?`, {
      titulo: 'Excluir impressora',
      confirmar: 'Excluir',
    });
    if (!ok) return;
    this.impressorasApi.removerImpressora(p.id).subscribe({
      next: () => {
        this.notify.ok('Impressora excluída.');
        this.carregarImpressoras();
      },
      error: (e) => this.notify.erro(e),
    });
  }

  // -- auto-descoberta (agente local) ----------------------------------------

  private carregarDescobertas(): void {
    this.impressorasApi.listarDescobertasImpressoras().subscribe({
      next: (l) => this.descobertas.set(l),
      error: () => undefined,
    });
  }

  abrirRegistro(d: M.ImpressoraDescoberta): void {
    this.modalReg.set(d);
    this.regForm.reset({ nome: d.modelo ?? '', setor: '', padrao: false, etiqueta: false });
  }

  registrar(): void {
    const d = this.modalReg();
    if (!d) return;
    const v = this.regForm.getRawValue();
    this.salvando.set(true);
    this.impressorasApi.registrarDescoberta(d.id, v).subscribe({
      next: () => {
        this.salvando.set(false);
        this.modalReg.set(null);
        this.notify.ok('Impressora registrada.');
        this.carregarImpressoras();
        this.carregarDescobertas();
      },
      error: (e) => {
        this.salvando.set(false);
        this.notify.erro(e);
      },
    });
  }

  async ignorar(d: M.ImpressoraDescoberta): Promise<void> {
    const ok = await this.confirm.perguntar(
      `Ignorar "${d.modelo ?? d.endereco}"? Novas varreduras podem reabri-la.`,
      { titulo: 'Ignorar dispositivo', confirmar: 'Ignorar' },
    );
    if (!ok) return;
    this.impressorasApi.ignorarDescoberta(d.id).subscribe({
      next: () => this.carregarDescobertas(),
      error: (e) => this.notify.erro(e),
    });
  }

  /** Tour guiado da tela (driver.js). */
  iniciarTour(): void {
    this.tour.iniciar([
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
  }
}
