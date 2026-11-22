// Lógica e estado de comunicacao — separada da camada de UI (comunicacao.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { OnInit, inject, signal, computed, effect, Directive } from '@angular/core';
import { ComunicacaoApi } from '@core/api/comunicacao.api';
import { ReservasApi } from '@core/api/reservas.api';
import { AuthStore } from '@core/services/auth.store';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { environment } from '../../../environments/environment';
import {
  Atendimento,
  AtendimentoNota,
  AtendimentoRelatorio,
  Avaliacao,
  AvaliacoesDash,
  CanalEnvio,
  ItemFila,
  LgpdSolicitacao,
  RegraMatriz,
  RespostaRapida,
} from '@core/models/comunicacao.models';
import { FnrhTransmissao } from '@core/models/reservas.models';
import type { ColDef } from 'ag-grid-community';
import {
  AcaoDef,
  AcoesCell,
  fmtDataHoraGrid,
  StatusChipCell,
  TextoSubCell,
} from '@shared/data-grid/grid-cells';

type Aba = 'avaliacoes' | 'fila' | 'matriz' | 'lgpd' | 'atend' | 'respostas' | 'fnrh';
const CANAIS: CanalEnvio[] = ['inbox', 'push', 'email', 'whatsapp'];
const PAPEIS = [1, 2, 3];
const PAPEL_ROTULO: Record<number, string> = { 1: 'Admin', 2: 'Gerente', 3: 'Todos' };

/** Central de comunicação — reputação, fila de envio e matriz de alertas. */
@Directive()
export abstract class ComunicacaoStore implements OnInit {
  private readonly comunicacaoApi = inject(ComunicacaoApi);
  private readonly reservasApi = inject(ReservasApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);
  private readonly auth = inject(AuthStore);
  private readonly confirm = inject(ConfirmService);
  private readonly rt = inject(RealtimeService);

  protected readonly aba = signal<Aba>('avaliacoes');
  protected readonly abas: { id: Aba; rotulo: string }[] = [
    { id: 'avaliacoes', rotulo: 'Avaliações' },
    { id: 'fila', rotulo: 'Fila de envio' },
    { id: 'matriz', rotulo: 'Matriz de alertas' },
    { id: 'lgpd', rotulo: 'Privacidade (LGPD)' },
    { id: 'atend', rotulo: 'Atendimentos' },
    { id: 'fnrh', rotulo: 'FNRH / SERPRO' },
    { id: 'respostas', rotulo: 'Respostas rápidas' },
  ];

  protected readonly dash = signal<AvaliacoesDash | null>(null);
  protected readonly avaliacoes = signal<Avaliacao[]>([]);
  protected readonly fila = signal<ItemFila[]>([]);
  protected readonly matriz = signal<RegraMatriz[]>([]);
  protected readonly lgpd = signal<LgpdSolicitacao[]>([]);
  protected readonly atends = signal<Atendimento[]>([]);
  protected readonly atendFiltro = signal<string>('aberto');

  // -- detalhe do protocolo: notas internas, transferência, tags, agendado ------
  protected readonly atendSel = signal<Atendimento | null>(null);
  protected readonly notas = signal<AtendimentoNota[]>([]);
  protected notaTexto = '';
  protected agendarTexto = '';
  /** `datetime-local` — convertido pra ISO no envio. */
  protected agendarQuando = '';
  protected readonly setores = ['recepcao', 'governanca', 'manutencao', 'gerencia'];
  protected readonly tagsSugeridas = ['reclamacao', 'elogio', 'upsell', 'urgente', 'vip', 'reembolso'];

  // -- relatório do atendimento (últimos 30 dias por padrão) ---------------------
  protected readonly relatorio = signal<AtendimentoRelatorio | null>(null);
  protected relInicio = '';
  protected relFim = '';

  // -- FNRH/SERPRO — painel de transmissões -------------------------------------
  protected readonly transmissoes = signal<FnrhTransmissao[]>([]);
  protected txFiltro = signal<string>('');
  protected txInicio = '';
  protected txFim = '';
  protected readonly modalLgpd = signal<LgpdSolicitacao | null>(null);
  protected textoLgpd = '';
  protected readonly modalAv = signal<Avaliacao | null>(null);
  protected readonly pushAtivo = signal(false);
  protected textoResposta = '';

  protected readonly canais = CANAIS;
  protected readonly papeis = PAPEIS;
  protected readonly papelRotulo = PAPEL_ROTULO;

  // -- respostas rápidas ('/atalho') ------------------------------------------
  protected readonly respostas = signal<RespostaRapida[]>([]);
  protected readonly modalRr = signal<RespostaRapida | null>(null);
  /** Form da resposta em edição/criação — `id` 0 = novo. */
  protected rrForm = { id: 0, atalho: '', titulo: '', texto: '', ordem: 0, ativo: true };
  /** Gerência edita o catálogo; atendentes só usam no autocomplete. */
  protected readonly gerencial = computed(() => (this.auth.user()?.nivel ?? 9) <= 2);

  protected readonly eventos = computed(() =>
    [...new Set(this.matriz().map((r) => r.evento))].sort(),
  );

  // -- AG Grid -----------------------------------------------------------------
  private static readonly TOM_FILA: Record<string, 'ok' | 'aviso' | 'erro' | 'neutro'> = {
    enviado: 'ok',
    pendente: 'aviso',
    enviando: 'aviso',
    falhou: 'erro',
  };

  protected readonly colAvaliacoes: ColDef<Avaliacao>[] = [
    { headerName: 'Reserva', field: 'idreserva', width: 105, valueFormatter: (p) => `#${p.value}` },
    { headerName: 'Canal', field: 'plataforma', width: 110 },
    {
      headerName: 'Nota',
      field: 'nota_geral',
      width: 85,
      type: 'numericColumn',
      valueFormatter: (p) => (p.value === null ? '—' : `${p.value}/5`),
    },
    {
      headerName: 'NPS',
      field: 'nps',
      width: 80,
      type: 'numericColumn',
      valueFormatter: (p) => p.value ?? '—',
    },
    {
      headerName: 'Comentário',
      field: 'comentario',
      flex: 2,
      minWidth: 220,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (a: Avaliacao) => a.comentario ?? '—',
        sub: (a: Avaliacao) => (a.resposta ? `↳ ${a.resposta}` : ''),
      },
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (a: Avaliacao) => a.status,
        tom: (a: Avaliacao) => (a.status === 'respondida' ? 'ok' : 'aviso'),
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
        acoes: (a: Avaliacao): AcaoDef<Avaliacao>[] =>
          a.status === 'respondida' && !a.resposta
            ? [{ icone: 'reply', titulo: 'Responder', onClick: (x) => this.responder(x) }]
            : [],
      },
    },
  ];

  protected readonly colFila: ColDef<ItemFila>[] = [
    { headerName: 'Canal', field: 'canal', width: 105 },
    { headerName: 'Destino', field: 'destino', flex: 1.2, minWidth: 150 },
    { headerName: 'Template', field: 'template', flex: 1, minWidth: 130 },
    {
      headerName: 'Reserva',
      field: 'idreserva',
      width: 105,
      valueFormatter: (p) => (p.value ? `#${p.value}` : '—'),
    },
    { headerName: 'Tent.', field: 'tentativas', width: 80, type: 'numericColumn' },
    {
      headerName: 'Status',
      field: 'status',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (f: ItemFila) => f.status,
        tom: (f: ItemFila) => ComunicacaoStore.TOM_FILA[f.status] ?? 'neutro',
      },
    },
    {
      headerName: 'Último erro',
      field: 'ultimo_erro',
      flex: 1.4,
      minWidth: 140,
      valueFormatter: (p) => p.value ?? '',
    },
    {
      headerName: 'Enviado',
      field: 'enviado_em',
      width: 120,
      valueFormatter: (p) => fmtDataHoraGrid(p.value),
    },
  ];

  protected readonly colLgpd: ColDef<LgpdSolicitacao>[] = [
    { headerName: 'Protocolo', field: 'id', width: 100, valueFormatter: (p) => `#${p.value}` },
    {
      headerName: 'Tipo',
      field: 'tipo',
      width: 165,
      valueFormatter: (p) => this.tipoLgpd(p.value),
    },
    {
      headerName: 'Cliente',
      field: 'idcliente',
      width: 95,
      valueFormatter: (p) => (p.value ? `#${p.value}` : '—'),
    },
    {
      headerName: 'Reserva',
      field: 'idreserva',
      width: 95,
      valueFormatter: (p) => (p.value ? `#${p.value}` : '—'),
    },
    {
      headerName: 'Detalhe',
      field: 'detalhe',
      flex: 2,
      minWidth: 200,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (s: LgpdSolicitacao) => s.detalhe ?? '—',
        sub: (s: LgpdSolicitacao) => (s.resposta ? `↳ ${s.resposta}` : ''),
      },
    },
    { headerName: 'Canal', field: 'canal', width: 105 },
    {
      headerName: 'Aberta em',
      field: 'criado_em',
      width: 135,
      valueFormatter: (p) => fmtDataHoraGrid(p.value, true),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (s: LgpdSolicitacao) => s.status,
        tom: (s: LgpdSolicitacao) => (s.status === 'aberta' ? 'aviso' : 'ok'),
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
        acoes: (s: LgpdSolicitacao): AcaoDef<LgpdSolicitacao>[] =>
          s.status === 'aberta'
            ? [{ icone: 'reply', titulo: 'Responder', onClick: (x) => this.responderLgpd(x) }]
            : [],
      },
    },
  ];

  protected readonly colAtend: ColDef<Atendimento>[] = [
    {
      headerName: 'Protocolo',
      field: 'protocolo',
      width: 130,
      cellStyle: { fontWeight: '700' },
    },
    { headerName: 'Setor', field: 'setor', width: 115 },
    {
      headerName: 'Prioridade',
      field: 'prioridade',
      width: 110,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (a: Atendimento) => a.prioridade,
        tom: (a: Atendimento) => (a.prioridade === 'urgente' ? 'erro' : 'ok'),
      },
    },
    { headerName: 'Origem', field: 'origem', width: 105 },
    {
      headerName: 'Reserva',
      field: 'idreserva',
      width: 95,
      valueFormatter: (p) => (p.value ? `#${p.value}` : '—'),
    },
    {
      headerName: 'Assunto',
      flex: 2,
      minWidth: 180,
      valueGetter: (p) => p.data?.ultima_msg ?? p.data?.assunto,
    },
    {
      headerName: 'Aberto em',
      field: 'criado_em',
      width: 135,
      valueFormatter: (p) => fmtDataHoraGrid(p.value, true),
    },
    {
      headerName: 'SLA aceite',
      field: 'prazo_aceite',
      width: 105,
      valueFormatter: (p) =>
        p.value
          ? new Date(p.value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
          : '—',
    },
    {
      headerName: 'Ações',
      width: 200,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (a: Atendimento): AcaoDef<Atendimento>[] => [
          ...(a.status === 'aberto' || a.status === 'escalado'
            ? [
                {
                  icone: 'person_raised_hand',
                  titulo: 'Assumir',
                  classe: 'ok',
                  onClick: (x: Atendimento) => this.aceitarAtend(x),
                },
              ]
            : []),
          ...(a.status !== 'resolvido'
            ? [{ icone: 'check', titulo: 'Resolver', onClick: (x: Atendimento) => this.resolverAtend(x) }]
            : []),
          { icone: 'visibility', titulo: 'Detalhe', onClick: (x) => this.abrirAtend(x) },
        ],
      },
    },
  ];

  protected readonly colFnrh: ColDef<FnrhTransmissao>[] = [
    {
      headerName: 'Ficha',
      field: 'idfnrh',
      width: 100,
      cellStyle: { fontWeight: '700' },
      valueFormatter: (p) => `#${p.value}`,
    },
    { headerName: 'Reserva', field: 'idreserva', width: 100, valueFormatter: (p) => `#${p.value}` },
    { headerName: 'Hóspede', field: 'hospede', flex: 1.4, minWidth: 150 },
    {
      headerName: 'Acomodação',
      field: 'acomodacao',
      flex: 1,
      minWidth: 120,
      valueFormatter: (p) => p.value ?? '—',
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 130,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (t: FnrhTransmissao) => t.status,
        sub: (t: FnrhTransmissao) => t.erro ?? '',
      },
    },
    {
      headerName: 'Protocolo SERPRO',
      field: 'protocolo',
      width: 150,
      valueFormatter: (p) => p.value ?? '—',
    },
    { headerName: 'Tent.', field: 'tentativas', width: 75, type: 'numericColumn' },
    {
      headerName: 'Criada',
      field: 'criado_em',
      width: 135,
      valueFormatter: (p) => fmtDataHoraGrid(p.value, true),
    },
    {
      headerName: 'Transmitida',
      field: 'transmitida_em',
      width: 135,
      valueFormatter: (p) => fmtDataHoraGrid(p.value, true),
    },
    {
      headerName: 'Ações',
      width: 105,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (t: FnrhTransmissao): AcaoDef<FnrhTransmissao>[] =>
          t.status !== 'transmitida'
            ? [{ icone: 'send', titulo: 'Reenviar', onClick: (x) => this.reenviarTx(x) }]
            : [],
      },
    },
  ];

  protected readonly colRespostas: ColDef<RespostaRapida>[] = [
    {
      headerName: 'Atalho',
      field: 'atalho',
      width: 110,
      valueFormatter: (p) => `/${p.value}`,
      cellStyle: { fontFamily: 'monospace', fontWeight: '700' },
    },
    { headerName: 'Título', field: 'titulo', flex: 1, minWidth: 140 },
    { headerName: 'Texto', field: 'texto', flex: 2, minWidth: 200 },
    { headerName: 'Ordem', field: 'ordem', width: 85, type: 'numericColumn' },
    {
      headerName: 'Status',
      field: 'ativo',
      width: 105,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (r: RespostaRapida) => (r.ativo ? 'ativa' : 'inativa'),
        tom: (r: RespostaRapida) => (r.ativo ? 'ok' : 'neutro'),
      },
    },
    {
      headerName: 'Ações',
      width: 120,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (): AcaoDef<RespostaRapida>[] =>
          this.gerencial()
            ? [
                { icone: 'edit', titulo: 'Editar', onClick: (x) => this.editarResposta(x) },
                {
                  icone: 'delete',
                  titulo: 'Excluir',
                  classe: 'perigo',
                  onClick: (x) => void this.removerResposta(x),
                },
              ]
            : [],
      },
    },
  ];

  constructor() {
    // realtime — painel consolidado + catálogos refletem outras sessões sem F5
    let ultimo = -1;
    effect(() => {
      const v = this.rt.mudanca(
        'avaliacao',
        'fila_envio',
        'notificacao_matriz',
        'lgpd_solicitacao',
        'atendimento',
        'atendimento_nota',
        'fnrh_transmissao',
        'comunicacao_resposta_rapida',
      );
      if (ultimo < 0) {
        ultimo = v;
        return;
      }
      if (v === ultimo) return;
      ultimo = v;
      this.carregar();
      this.carregarRespostas();
      if (this.aba() === 'fnrh') this.carregarTransmissoes();
      const sel = this.atendSel();
      if (sel) {
        this.comunicacaoApi.atendNotas(sel.id).subscribe({
          next: (n) => this.notas.set(n),
          error: () => undefined,
        });
      }
    });
    // painel FNRH carrega sob demanda na primeira abertura da aba
    effect(() => {
      if (this.aba() === 'fnrh') this.carregarTransmissoes();
    });
  }

  ngOnInit(): void {
    this.carregar();
    this.carregarRespostas();
    this.pushAtivo.set(localStorage.getItem('push_subscribed') === '1');
  }

  carregarRespostas(): void {
    this.comunicacaoApi.respostasRapidas().subscribe({
      next: (r) => this.respostas.set(r),
      error: () => undefined,
    });
  }

  novaResposta(): void {
    this.rrForm = {
      id: 0,
      atalho: '',
      titulo: '',
      texto: '',
      ordem: this.respostas().length + 1,
      ativo: true,
    };
    this.modalRr.set({ ...this.rrForm });
  }

  editarResposta(r: RespostaRapida): void {
    this.rrForm = {
      id: r.id,
      atalho: r.atalho,
      titulo: r.titulo,
      texto: r.texto,
      ordem: r.ordem,
      ativo: r.ativo,
    };
    this.modalRr.set(r);
  }

  salvarResposta(): void {
    const f = this.rrForm;
    if (!f.atalho.trim() || !f.titulo.trim() || !f.texto.trim()) return;
    this.comunicacaoApi
      .gravarRespostaRapida({
        atalho: f.atalho.trim(),
        titulo: f.titulo.trim(),
        texto: f.texto,
        ordem: f.ordem,
        ativo: f.ativo,
      })
      .subscribe({
        next: () => {
          this.notify.ok('Resposta rápida salva.');
          this.modalRr.set(null);
          this.carregarRespostas();
        },
        error: (e) =>
          this.notify.erroMsg(e?.error?.erro?.mensagem ?? 'Não foi possível salvar.'),
      });
  }

  async removerResposta(r: RespostaRapida): Promise<void> {
    const ok = await this.confirm.perguntar(
      `Excluir a resposta "/${r.atalho}"? Atendentes perdem o atalho na hora.`,
      { confirmar: 'Excluir' },
    );
    if (!ok) return;
    this.comunicacaoApi.removerRespostaRapida(r.id).subscribe({
      next: () => {
        this.notify.ok('Resposta excluída.');
        this.carregarRespostas();
      },
      error: () => this.notify.erroMsg('Não foi possível excluir.'),
    });
  }

  carregar(): void {
    // 1 request consolidada — campos gerenciais vêm null sem acesso,
    // mantendo o comportamento anterior (erros silenciosos → listas vazias).
    this.comunicacaoApi.painelComunicacao().subscribe({
      next: (p) => {
        this.dash.set(p.avaliacoes_dash);
        this.avaliacoes.set(p.avaliacoes ?? []);
        this.fila.set(p.fila ?? []);
        this.matriz.set(p.matriz ?? []);
        this.lgpd.set(p.lgpd);
        // O painel traz só 'aberto' — com outro filtro ativo, recarrega filtrado.
        if (this.atendFiltro() === 'aberto') this.atends.set(p.atendimentos);
        else this.carregarAtend();
      },
      error: () => undefined,
    });
  }

  carregarAtend(): void {
    this.carregarRelatorio();
    this.comunicacaoApi.atendimentos(this.atendFiltro()).subscribe({
      next: (a) => this.atends.set(a),
      error: () => undefined,
    });
  }

  aceitarAtend(a: Atendimento): void {
    this.comunicacaoApi.atendAceitar(a.id).subscribe({
      next: () => this.carregarAtend(),
      error: () => this.notify.erroMsg('Não foi possível assumir o protocolo.'),
    });
  }

  resolverAtend(a: Atendimento): void {
    this.comunicacaoApi.atendResolver(a.id).subscribe({
      next: () => {
        this.notify.ok(`Protocolo ${a.protocolo} resolvido.`);
        this.carregarAtend();
      },
      error: () => this.notify.erroMsg('Não foi possível resolver o protocolo.'),
    });
  }

  abrirAtend(a: Atendimento): void {
    this.atendSel.set(a);
    this.notaTexto = '';
    this.agendarTexto = '';
    this.agendarQuando = '';
    this.comunicacaoApi.atendNotas(a.id).subscribe({
      next: (n) => this.notas.set(n),
      error: () => this.notas.set([]),
    });
  }

  fecharAtend(): void {
    this.atendSel.set(null);
    this.notas.set([]);
  }

  private atualizarAtendSel(a: Atendimento): void {
    this.atendSel.set(a);
    this.atends.update((l) => l.map((x) => (x.id === a.id ? a : x)));
  }

  anotarAtend(): void {
    const a = this.atendSel();
    const texto = this.notaTexto.trim();
    if (!a || !texto) return;
    this.comunicacaoApi.atendAnotar(a.id, texto).subscribe({
      next: (n) => {
        this.notas.update((l) => [...l, n]);
        this.notaTexto = '';
      },
      error: () => this.notify.erroMsg('Não foi possível salvar a nota.'),
    });
  }

  transferirAtend(setor: string): void {
    const a = this.atendSel();
    if (!a || setor === a.setor) return;
    this.comunicacaoApi.atendTransferir(a.id, setor).subscribe({
      next: (novo) => {
        this.notify.ok(`Protocolo ${a.protocolo} → ${setor}.`);
        this.atualizarAtendSel(novo);
      },
      error: () => this.notify.erroMsg('Não foi possível transferir.'),
    });
  }

  toggleTag(tag: string): void {
    const a = this.atendSel();
    if (!a) return;
    const tags = a.tags.includes(tag)
      ? a.tags.filter((t) => t !== tag)
      : [...a.tags, tag];
    this.comunicacaoApi.atendTags(a.id, tags).subscribe({
      next: (novo) => this.atualizarAtendSel(novo),
      error: () => this.notify.erroMsg('Não foi possível salvar as etiquetas.'),
    });
  }

  agendarMsg(): void {
    const a = this.atendSel();
    const texto = this.agendarTexto.trim();
    if (!a || !texto || !this.agendarQuando) return;
    const quando = new Date(this.agendarQuando);
    if (Number.isNaN(quando.getTime()) || quando.getTime() <= Date.now()) {
      this.notify.erroMsg('Escolha um horário futuro.');
      return;
    }
    this.comunicacaoApi.atendAgendarMsg(a.id, texto, quando.toISOString()).subscribe({
      next: () => {
        this.notify.ok('Mensagem agendada — sai na fila de envio no horário.');
        this.agendarTexto = '';
        this.agendarQuando = '';
      },
      error: () => this.notify.erroMsg('Não foi possível agendar a mensagem.'),
    });
  }

  carregarRelatorio(): void {
    const p = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
    const pf = (d: string) => (d ? new Date(`${d}T23:59:59`).toISOString() : undefined);
    this.comunicacaoApi
      .atendRelatorio(p(this.relInicio), pf(this.relFim))
      .subscribe({ next: (r) => this.relatorio.set(r), error: () => undefined });
  }

  pctSla(): string {
    const r = this.relatorio();
    if (!r || !r.atribuidos) return '—';
    return `${Math.round((r.dentro_sla / r.atribuidos) * 100)}%`;
  }

  minFmt(v: number | null): string {
    if (v == null) return '—';
    if (v < 60) return `${Math.round(v)}min`;
    return `${(v / 60).toFixed(1).replace('.', ',')}h`;
  }

  carregarTransmissoes(): void {
    this.reservasApi
      .fnrhTransmissoes(this.txInicio || undefined, this.txFim || undefined, this.txFiltro() || undefined)
      .subscribe({ next: (t) => this.transmissoes.set(t), error: () => undefined });
  }

  reenviarTx(t: FnrhTransmissao): void {
    this.reservasApi.fnrhReenviar(t.id).subscribe({
      next: () => {
        this.notify.ok(`Ficha ${t.idfnrh} reenviada — acompanhe o status.`);
        this.carregarTransmissoes();
      },
      error: () => this.notify.erroMsg('Não foi possível reenviar.'),
    });
  }

  txSt(s: string): string {
    const m: Record<string, string> = {
      pendente: 'st st-pendente',
      transmitida: 'st st-resolvido',
      erro: 'st st-falhou',
    };
    return m[s] ?? 'st';
  }

  carregarLgpd(): void {
    this.comunicacaoApi
      .lgpdSolicitacoes()
      .subscribe({ next: (s) => this.lgpd.set(s), error: () => undefined });
  }

  tipoLgpd(t: string): string {
    const m: Record<string, string> = {
      acesso: 'Acesso aos dados',
      retificacao: 'Retificação',
      eliminacao: 'Eliminação',
      portabilidade: 'Portabilidade',
      revogacao: 'Revogar consentimento',
    };
    return m[t] ?? t;
  }

  stLgpd(s: string): string {
    return `st st-${s}`;
  }

  responderLgpd(s: LgpdSolicitacao): void {
    this.textoLgpd = '';
    this.modalLgpd.set(s);
  }

  enviarRespostaLgpd(): void {
    const s = this.modalLgpd();
    if (!s || !this.textoLgpd.trim()) return;
    this.comunicacaoApi.lgpdResponder(s.id, this.textoLgpd.trim()).subscribe({
      next: () => {
        this.notify.ok('Resposta registrada — solicitação respondida.');
        this.modalLgpd.set(null);
        this.carregarLgpd();
      },
      error: () => this.notify.erroMsg('Não foi possível registrar a resposta.'),
    });
  }

  nota(v: number | null): string {
    return v !== null ? v.toFixed(1) : '—';
  }

  stClass(s: string): string {
    return `st st-${s}`;
  }

  stFila(s: string): string {
    return `st st-${s}`;
  }

  regra(evento: string, canal: CanalEnvio, papel: number): RegraMatriz | undefined {
    return this.matriz().find((r) => r.evento === evento && r.canal === canal && r.papel === papel);
  }

  toggle(evento: string, canal: CanalEnvio, papel: number): void {
    const atual = this.regra(evento, canal, papel);
    const nova: RegraMatriz = { evento, canal, papel, ativo: !(atual?.ativo ?? false) };
    this.comunicacaoApi.gravarRegraMatriz(nova).subscribe({
      next: () => {
        this.matriz.update((m) => {
          const i = m.findIndex(
            (r) => r.evento === evento && r.canal === canal && r.papel === papel,
          );
          if (i < 0) return [...m, nova];
          const copia = [...m];
          copia[i] = nova;
          return copia;
        });
      },
      error: () => this.notify.erroMsg('Não foi possível salvar a regra.'),
    });
  }

  responder(av: Avaliacao): void {
    this.textoResposta = '';
    this.modalAv.set(av);
  }

  /** Pede à Maria (HTTP stateless no serviço Maria) uma resposta pública
   *  sugerida — o texto cai no textarea pra revisão humana antes de publicar. */
  protected readonly gerandoIa = signal(false);
  async sugerirIa(): Promise<void> {
    const av = this.modalAv();
    const token = this.auth.accessToken();
    if (!av || !token) return;
    this.gerandoIa.set(true);
    try {
      const base =
        (environment as { mariaUrl?: string }).mariaUrl
          ?.replace(/^wss:/, 'https:')
          .replace(/\/ws\/maria.*$/, '') ?? '';
      const res = await fetch(`${base}/ia/resposta-avaliacao`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          nota: av.nota_geral ?? 3,
          nps: av.nps,
          comentario: av.comentario ?? '',
          categorias: {
            limpeza: av.nota_limpeza ?? 0,
            atendimento: av.nota_atendimento ?? 0,
            custo_beneficio: av.nota_custo ?? 0,
            localizacao: av.nota_localizacao ?? 0,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? 'IA indisponível');
      this.textoResposta = String(data.resposta ?? '');
    } catch (e) {
      this.notify.erroMsg(`Maria não respondeu: ${e instanceof Error ? e.message : e}`);
    } finally {
      this.gerandoIa.set(false);
    }
  }

  enviarResposta(): void {
    const av = this.modalAv();
    if (!av) return;
    this.comunicacaoApi.responderAvaliacao(av.id, this.textoResposta.trim()).subscribe({
      next: () => {
        this.modalAv.set(null);
        this.notify.ok('Resposta publicada.');
        this.carregar();
      },
      error: () => this.notify.erroMsg('Falha ao publicar a resposta.'),
    });
  }

  async ativarPush(): Promise<void> {
    try {
      const reg = await navigator.serviceWorker.register('/push-sw.js');
      const { publica } = (await this.comunicacaoApi.pushVapidKey().toPromise()) ?? {};
      if (!publica) {
        this.notify.erroMsg('Push não configurado no servidor (VAPID).');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        this.notify.erroMsg('Permissão de notificação negada pelo navegador.');
        return;
      }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: this.b64paraBytes(publica),
      });
      const j = sub.toJSON();
      await this.comunicacaoApi
        .pushSubscribe({
          endpoint: j.endpoint ?? '',
          p256dh: j.keys?.['p256dh'] ?? '',
          auth: j.keys?.['auth'] ?? '',
          user_agent: navigator.userAgent,
        })
        .toPromise();
      localStorage.setItem('push_subscribed', '1');
      this.pushAtivo.set(true);
      this.notify.ok('Notificações ativadas neste navegador.');
    } catch {
      this.notify.erroMsg('Não foi possível ativar as notificações.');
    }
  }

  private b64paraBytes(b64: string): ArrayBuffer {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replaceAll('-', '+').replaceAll('_', '/'));
    const buf = new ArrayBuffer(raw.length);
    const view = new Uint8Array(buf);
    for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i);
    return buf;
  }

  iniciarTour(): void {
    this.tour.iniciar([
      {
        popover: {
          title: 'Central de Comunicação',
          description:
            'Aqui mora a voz do hóspede: <b>avaliações</b>, <b>mensagens</b>, ' +
            'protocolos de atendimento e a matriz de notificações automáticas.',
        },
      },
      {
        element: '#tour-push',
        popover: {
          title: 'Notificações no navegador',
          description:
            'Ative uma vez e receba <b>aviso de mensagem nova</b> mesmo com ' +
            'a aba em segundo plano — essencial para não deixar o hóspede ' +
            'esperando.',
          side: 'bottom',
        },
      },
      {
        element: '#tour-abas',
        popover: {
          title: 'Seções',
          description:
            '<b>Avaliações</b> com NPS e reputação · <b>Fila</b> do que está ' +
            'saindo · <b>Atendimentos</b> com protocolo e notas internas · ' +
            '<b>Matriz</b> para escolher quais alertas automáticos cada papel ' +
            'recebe · <b>LGPD</b> e <b>FNRH</b>.',
          side: 'bottom',
        },
      },
      {
        element: '#tour-nps',
        popover: {
          title: 'Reputação em números',
          description:
            'NPS e médias por quesito (limpeza, atendimento, localização). ' +
            'Responda avaliações direto na grade — a taxa de resposta conta ' +
            'para a reputação.',
          side: 'top',
        },
      },
    ]);
  }
}
