// Lógica e estado de comunicacao — separada da camada de UI (comunicacao.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject, computed, effect } from '@angular/core';
import { ComunicacaoApi } from '@core/api/comunicacao.api';
import { ReservasApi } from '@core/api/reservas.api';
import { AuthStore } from '@core/services/auth.store';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { environment } from '../../../environments/environment';
import { Atendimento, AtendimentoNota, AtendimentoRelatorio, Avaliacao, AvaliacoesDash, CanalEnvio, ItemFila, LgpdSolicitacao, RegraMatriz, RespostaRapida } from '@core/models/comunicacao.models';
import { FnrhTransmissao } from '@core/models/reservas.models';
import type { ColDef, ValueFormatterParams, ValueGetterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, fmtDataHoraGrid, StatusChipCell, TextoSubCell } from '@shared/data-grid/grid-cells';

type Aba = 'avaliacoes' | 'fila' | 'matriz' | 'lgpd' | 'atend' | 'respostas' | 'fnrh';
const CANAIS: CanalEnvio[] = ['inbox', 'push', 'email', 'whatsapp'];
const PAPEIS = [1, 2, 3];
const PAPEL_ROTULO: Record<number, string> = { 1: 'Admin', 2: 'Gerente', 3: 'Todos' };

/** Central de comunicação — reputação, fila de envio e matriz de alertas. */
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

function b64paraBytes (b64: string): ArrayBuffer {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replaceAll('-', '+').replaceAll('_', '/'));
    const buf = new ArrayBuffer(raw.length);
    const view = new Uint8Array(buf);
    for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i);
    return buf;
  }

interface ComunicacaoState {
  aba: Aba;
  dash: AvaliacoesDash | null;
  avaliacoes: Avaliacao[];
  fila: ItemFila[];
  matriz: RegraMatriz[];
  lgpd: LgpdSolicitacao[];
  atends: Atendimento[];
  atendFiltro: string;
  atendSel: Atendimento | null;
  notas: AtendimentoNota[];
  relatorio: AtendimentoRelatorio | null;
  transmissoes: FnrhTransmissao[];
  txFiltro: string;
  modalLgpd: LgpdSolicitacao | null;
  modalAv: Avaliacao | null;
  pushAtivo: boolean;
  respostas: RespostaRapida[];
  modalRr: RespostaRapida | null;
  gerandoIa: boolean;
}

const TOM_FILA: Record<string, 'ok' | 'aviso' | 'erro' | 'neutro'> = {
    enviado: 'ok',
    pendente: 'aviso',
    enviando: 'aviso',
    falhou: 'erro',
  };

export const ComunicacaoStore = signalStore(
  withState<ComunicacaoState>({
    aba: 'avaliacoes',
    dash: null,
    avaliacoes: [],
    fila: [],
    matriz: [],
    lgpd: [],
    atends: [],
    atendFiltro: 'aberto',
    atendSel: null,
    notas: [],
    relatorio: null,
    transmissoes: [],
    txFiltro: '',
    modalLgpd: null,
    modalAv: null,
    pushAtivo: false,
    respostas: [],
    modalRr: null,
    gerandoIa: false,
  }),
  withProps(() => ({
    abas: [
    { id: 'avaliacoes', rotulo: 'Avaliações' },
    { id: 'fila', rotulo: 'Fila de envio' },
    { id: 'matriz', rotulo: 'Matriz de alertas' },
    { id: 'lgpd', rotulo: 'Privacidade (LGPD)' },
    { id: 'atend', rotulo: 'Atendimentos' },
    { id: 'fnrh', rotulo: 'FNRH / SERPRO' },
    { id: 'respostas', rotulo: 'Respostas rápidas' },
  ] as const,
    notaTexto: '',
    agendarTexto: '',
    agendarQuando: '',
    setores: ['recepcao', 'governanca', 'manutencao', 'gerencia'],
    tagsSugeridas: ['reclamacao', 'elogio', 'upsell', 'urgente', 'vip', 'reembolso'],
    relInicio: '',
    relFim: '',
    txInicio: '',
    txFim: '',
    textoLgpd: '',
    textoResposta: '',
    canais: CANAIS,
    papeis: PAPEIS,
    papelRotulo: PAPEL_ROTULO,
    rrForm: { id: 0, atalho: '', titulo: '', texto: '', ordem: 0, ativo: true },
    colAvaliacoes: undefined as unknown as ColDef<Avaliacao>[] /* lateInit */,
    colFila: ([
    { headerName: 'Canal', field: 'canal', width: 105 },
    { headerName: 'Destino', field: 'destino', flex: 1.2, minWidth: 150 },
    { headerName: 'Template', field: 'template', flex: 1, minWidth: 130 },
    {
      headerName: 'Reserva',
      field: 'idreserva',
      width: 105,
      valueFormatter: (p: ValueFormatterParams) => (p.value ? `#${p.value}` : '—'),
    },
    { headerName: 'Tent.', field: 'tentativas', width: 80, type: 'numericColumn' },
    {
      headerName: 'Status',
      field: 'status',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (f: ItemFila) => f.status,
        tom: (f: ItemFila) => TOM_FILA[f.status] ?? 'neutro',
      },
    },
    {
      headerName: 'Último erro',
      field: 'ultimo_erro',
      flex: 1.4,
      minWidth: 140,
      valueFormatter: (p: ValueFormatterParams) => p.value ?? '',
    },
    {
      headerName: 'Enviado',
      field: 'enviado_em',
      width: 120,
      valueFormatter: (p: ValueFormatterParams) => fmtDataHoraGrid(p.value),
    },
  ]) as ColDef<ItemFila>[],
    colLgpd: undefined as unknown as ColDef<LgpdSolicitacao>[] /* lateInit */,
    colAtend: undefined as unknown as ColDef<Atendimento>[] /* lateInit */,
    colFnrh: undefined as unknown as ColDef<FnrhTransmissao>[] /* lateInit */,
    colRespostas: undefined as unknown as ColDef<RespostaRapida>[] /* lateInit */,
  })),
  withComputed((store, auth = inject(AuthStore)) => ({
    gerencial: computed(() => (auth.user()?.nivel ?? 9) <= 2),
  })),
  withComputed((store) => ({
    eventos: computed(() =>
    [...new Set(store.matriz().map((r) => r.evento))].sort(),
  ),
  })),
  withMethods(
    (store,
      comunicacaoApi = inject(ComunicacaoApi),
      reservasApi = inject(ReservasApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      auth = inject(AuthStore),
      confirm = inject(ConfirmService),
      rt = inject(RealtimeService),
    ) => {

      return {
        definirAba(v: Aba): void {
                patchState(store, { aba: v });
              },
        definirAtendFiltro(v: string): void {
                patchState(store, { atendFiltro: v });
              },
        definirTxFiltro(v: string): void {
                patchState(store, { txFiltro: v });
              },
        definirModalRr(v: RespostaRapida | null): void {
                patchState(store, { modalRr: v });
              },
        definirModalLgpd(v: LgpdSolicitacao | null): void {
                patchState(store, { modalLgpd: v });
              },
        definirModalAv(v: Avaliacao | null): void {
                patchState(store, { modalAv: v });
              },

        carregarRespostas(): void {
            comunicacaoApi.respostasRapidas().subscribe({
              next: (r) => patchState(store, { respostas: r }),
              error: () => undefined,
            });
          },
        novaResposta(): void {
            store.rrForm = {
              id: 0,
              atalho: '',
              titulo: '',
              texto: '',
              ordem: store.respostas().length + 1,
              ativo: true,
            };
            patchState(store, { modalRr: { ...store.rrForm } });
          },
        editarResposta(r: RespostaRapida): void {
            store.rrForm = {
              id: r.id,
              atalho: r.atalho,
              titulo: r.titulo,
              texto: r.texto,
              ordem: r.ordem,
              ativo: r.ativo,
            };
            patchState(store, { modalRr: r });
          },
        salvarResposta(): void {
            const f = store.rrForm;
            if (!f.atalho.trim() || !f.titulo.trim() || !f.texto.trim()) return;
            comunicacaoApi
              .gravarRespostaRapida({
                atalho: f.atalho.trim(),
                titulo: f.titulo.trim(),
                texto: f.texto,
                ordem: f.ordem,
                ativo: f.ativo,
              })
              .subscribe({
                next: () => {
                  notify.ok('Resposta rápida salva.');
                  patchState(store, { modalRr: null });
                  this.carregarRespostas();
                },
                error: (e) =>
                  notify.erroMsg(e?.error?.erro?.mensagem ?? 'Não foi possível salvar.'),
              });
          },
        async removerResposta(r: RespostaRapida): Promise<void> {
            const ok = await confirm.perguntar(
              `Excluir a resposta "/${r.atalho}"? Atendentes perdem o atalho na hora.`,
              { confirmar: 'Excluir' },
            );
            if (!ok) return;
            comunicacaoApi.removerRespostaRapida(r.id).subscribe({
              next: () => {
                notify.ok('Resposta excluída.');
                this.carregarRespostas();
              },
              error: () => notify.erroMsg('Não foi possível excluir.'),
            });
          },
        carregar(): void {
            // 1 request consolidada — campos gerenciais vêm null sem acesso,
            // mantendo o comportamento anterior (erros silenciosos → listas vazias).
            comunicacaoApi.painelComunicacao().subscribe({
              next: (p) => {
                patchState(store, { dash: p.avaliacoes_dash });
                patchState(store, { avaliacoes: p.avaliacoes ?? [] });
                patchState(store, { fila: p.fila ?? [] });
                patchState(store, { matriz: p.matriz ?? [] });
                patchState(store, { lgpd: p.lgpd });
                // O painel traz só 'aberto' — com outro filtro ativo, recarrega filtrado.
                if (store.atendFiltro() === 'aberto') patchState(store, { atends: p.atendimentos });
                else this.carregarAtend();
              },
              error: () => undefined,
            });
          },
        carregarAtend(): void {
            this.carregarRelatorio();
            comunicacaoApi.atendimentos(store.atendFiltro()).subscribe({
              next: (a) => patchState(store, { atends: a }),
              error: () => undefined,
            });
          },
        aceitarAtend(a: Atendimento): void {
            comunicacaoApi.atendAceitar(a.id).subscribe({
              next: () => this.carregarAtend(),
              error: () => notify.erroMsg('Não foi possível assumir o protocolo.'),
            });
          },
        resolverAtend(a: Atendimento): void {
            comunicacaoApi.atendResolver(a.id).subscribe({
              next: () => {
                notify.ok(`Protocolo ${a.protocolo} resolvido.`);
                this.carregarAtend();
              },
              error: () => notify.erroMsg('Não foi possível resolver o protocolo.'),
            });
          },
        abrirAtend(a: Atendimento): void {
            patchState(store, { atendSel: a });
            store.notaTexto = '';
            store.agendarTexto = '';
            store.agendarQuando = '';
            comunicacaoApi.atendNotas(a.id).subscribe({
              next: (n) => patchState(store, { notas: n }),
              error: () => patchState(store, { notas: [] }),
            });
          },
        fecharAtend(): void {
            patchState(store, { atendSel: null });
            patchState(store, { notas: [] });
          },
        atualizarAtendSel(a: Atendimento): void {
            patchState(store, { atendSel: a });
            patchState(store, { atends: ((l) => l.map((x) => (x.id === a.id ? a : x)))(store.atends()) });
          },
        anotarAtend(): void {
            const a = store.atendSel();
            const texto = store.notaTexto.trim();
            if (!a || !texto) return;
            comunicacaoApi.atendAnotar(a.id, texto).subscribe({
              next: (n) => {
                patchState(store, { notas: ((l) => [...l, n])(store.notas()) });
                store.notaTexto = '';
              },
              error: () => notify.erroMsg('Não foi possível salvar a nota.'),
            });
          },
        transferirAtend(setor: string): void {
            const a = store.atendSel();
            if (!a || setor === a.setor) return;
            comunicacaoApi.atendTransferir(a.id, setor).subscribe({
              next: (novo) => {
                notify.ok(`Protocolo ${a.protocolo} → ${setor}.`);
                this.atualizarAtendSel(novo);
              },
              error: () => notify.erroMsg('Não foi possível transferir.'),
            });
          },
        toggleTag(tag: string): void {
            const a = store.atendSel();
            if (!a) return;
            const tags = a.tags.includes(tag)
              ? a.tags.filter((t) => t !== tag)
              : [...a.tags, tag];
            comunicacaoApi.atendTags(a.id, tags).subscribe({
              next: (novo) => this.atualizarAtendSel(novo),
              error: () => notify.erroMsg('Não foi possível salvar as etiquetas.'),
            });
          },
        agendarMsg(): void {
            const a = store.atendSel();
            const texto = store.agendarTexto.trim();
            if (!a || !texto || !store.agendarQuando) return;
            const quando = new Date(store.agendarQuando);
            if (Number.isNaN(quando.getTime()) || quando.getTime() <= Date.now()) {
              notify.erroMsg('Escolha um horário futuro.');
              return;
            }
            comunicacaoApi.atendAgendarMsg(a.id, texto, quando.toISOString()).subscribe({
              next: () => {
                notify.ok('Mensagem agendada — sai na fila de envio no horário.');
                store.agendarTexto = '';
                store.agendarQuando = '';
              },
              error: () => notify.erroMsg('Não foi possível agendar a mensagem.'),
            });
          },
        carregarRelatorio(): void {
            const p = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
            const pf = (d: string) => (d ? new Date(`${d}T23:59:59`).toISOString() : undefined);
            comunicacaoApi
              .atendRelatorio(p(store.relInicio), pf(store.relFim))
              .subscribe({ next: (r) => patchState(store, { relatorio: r }), error: () => undefined });
          },
        pctSla(): string {
            const r = store.relatorio();
            if (!r || !r.atribuidos) return '—';
            return `${Math.round((r.dentro_sla / r.atribuidos) * 100)}%`;
          },
        minFmt(v: number | null): string {
            if (v == null) return '—';
            if (v < 60) return `${Math.round(v)}min`;
            return `${(v / 60).toFixed(1).replace('.', ',')}h`;
          },
        carregarTransmissoes(): void {
            reservasApi
              .fnrhTransmissoes(store.txInicio || undefined, store.txFim || undefined, store.txFiltro() || undefined)
              .subscribe({ next: (t) => patchState(store, { transmissoes: t }), error: () => undefined });
          },
        reenviarTx(t: FnrhTransmissao): void {
            reservasApi.fnrhReenviar(t.id).subscribe({
              next: () => {
                notify.ok(`Ficha ${t.idfnrh} reenviada — acompanhe o status.`);
                this.carregarTransmissoes();
              },
              error: () => notify.erroMsg('Não foi possível reenviar.'),
            });
          },
        txSt(s: string): string {
            const m: Record<string, string> = {
              pendente: 'st st-pendente',
              transmitida: 'st st-resolvido',
              erro: 'st st-falhou',
            };
            return m[s] ?? 'st';
          },
        carregarLgpd(): void {
            comunicacaoApi
              .lgpdSolicitacoes()
              .subscribe({ next: (s) => patchState(store, { lgpd: s }), error: () => undefined });
          },
        tipoLgpd(t: string): string {
            const m: Record<string, string> = {
              acesso: 'Acesso aos dados',
              retificacao: 'Retificação',
              eliminacao: 'Eliminação',
              portabilidade: 'Portabilidade',
              revogacao: 'Revogar consentimento',
            };
            return m[t] ?? t;
          },
        stLgpd(s: string): string {
            return `st st-${s}`;
          },
        responderLgpd(s: LgpdSolicitacao): void {
            store.textoLgpd = '';
            patchState(store, { modalLgpd: s });
          },
        enviarRespostaLgpd(): void {
            const s = store.modalLgpd();
            if (!s || !store.textoLgpd.trim()) return;
            comunicacaoApi.lgpdResponder(s.id, store.textoLgpd.trim()).subscribe({
              next: () => {
                notify.ok('Resposta registrada — solicitação respondida.');
                patchState(store, { modalLgpd: null });
                this.carregarLgpd();
              },
              error: () => notify.erroMsg('Não foi possível registrar a resposta.'),
            });
          },
        nota(v: number | null): string {
            return v !== null ? v.toFixed(1) : '—';
          },
        stClass(s: string): string {
            return `st st-${s}`;
          },
        stFila(s: string): string {
            return `st st-${s}`;
          },
        regra(evento: string, canal: CanalEnvio, papel: number): RegraMatriz | undefined {
            return store.matriz().find((r) => r.evento === evento && r.canal === canal && r.papel === papel);
          },
        toggle(evento: string, canal: CanalEnvio, papel: number): void {
            const atual = this.regra(evento, canal, papel);
            const nova: RegraMatriz = { evento, canal, papel, ativo: !(atual?.ativo ?? false) };
            comunicacaoApi.gravarRegraMatriz(nova).subscribe({
              next: () => {
                patchState(store, { matriz: ((m) => {
                  const i = m.findIndex(
                    (r) => r.evento === evento && r.canal === canal && r.papel === papel,
                  );
                  if (i < 0) return [...m, nova];
                  const copia = [...m];
                  copia[i] = nova;
                  return copia;
                })(store.matriz()) });
              },
              error: () => notify.erroMsg('Não foi possível salvar a regra.'),
            });
          },
        responder(av: Avaliacao): void {
            store.textoResposta = '';
            patchState(store, { modalAv: av });
          },
        async sugerirIa(): Promise<void> {
            const av = store.modalAv();
            const token = auth.accessToken();
            if (!av || !token) return;
            patchState(store, { gerandoIa: true });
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
              store.textoResposta = String(data.resposta ?? '');
            } catch (e) {
              notify.erroMsg(`Maria não respondeu: ${e instanceof Error ? e.message : e}`);
            } finally {
              patchState(store, { gerandoIa: false });
            }
          },
        enviarResposta(): void {
            const av = store.modalAv();
            if (!av) return;
            comunicacaoApi.responderAvaliacao(av.id, store.textoResposta.trim()).subscribe({
              next: () => {
                patchState(store, { modalAv: null });
                notify.ok('Resposta publicada.');
                this.carregar();
              },
              error: () => notify.erroMsg('Falha ao publicar a resposta.'),
            });
          },
        async ativarPush(): Promise<void> {
            try {
              const reg = await navigator.serviceWorker.register('/push-sw.js');
              const { publica } = (await comunicacaoApi.pushVapidKey().toPromise()) ?? {};
              if (!publica) {
                notify.erroMsg('Push não configurado no servidor (VAPID).');
                return;
              }
              const perm = await Notification.requestPermission();
              if (perm !== 'granted') {
                notify.erroMsg('Permissão de notificação negada pelo navegador.');
                return;
              }
              const sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: b64paraBytes(publica),
              });
              const j = sub.toJSON();
              await comunicacaoApi
                .pushSubscribe({
                  endpoint: j.endpoint ?? '',
                  p256dh: j.keys?.['p256dh'] ?? '',
                  auth: j.keys?.['auth'] ?? '',
                  user_agent: navigator.userAgent,
                })
                .toPromise();
              localStorage.setItem('push_subscribed', '1');
              patchState(store, { pushAtivo: true });
              notify.ok('Notificações ativadas neste navegador.');
            } catch {
              notify.erroMsg('Não foi possível ativar as notificações.');
            }
          },
        iniciarTour(): void {
            tour.iniciar([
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
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        comunicacaoApi = inject(ComunicacaoApi),
        rt = inject(RealtimeService)) {
      
      store.colAvaliacoes = [
    { headerName: 'Reserva', field: 'idreserva', width: 105, valueFormatter: (p: ValueFormatterParams) => `#${p.value}` },
    { headerName: 'Canal', field: 'plataforma', width: 110 },
    {
      headerName: 'Nota',
      field: 'nota_geral',
      width: 85,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => (p.value === null ? '—' : `${p.value}/5`),
    },
    {
      headerName: 'NPS',
      field: 'nps',
      width: 80,
      type: 'numericColumn',
      valueFormatter: (p: ValueFormatterParams) => p.value ?? '—',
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
      headerName: '',
      width: 110,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (a: Avaliacao): AcaoDef<Avaliacao>[] =>
          a.status === 'respondida' && !a.resposta
            ? [{ icone: 'reply', titulo: 'Responder', onClick: (x) => store.responder(x) }]
            : [],
      },
    },
  ];
      store.colLgpd = [
    { headerName: 'Protocolo', field: 'id', width: 100, valueFormatter: (p: ValueFormatterParams) => `#${p.value}` },
    {
      headerName: 'Tipo',
      field: 'tipo',
      width: 165,
      valueFormatter: (p: ValueFormatterParams) => store.tipoLgpd(p.value),
    },
    {
      headerName: 'Cliente',
      field: 'idcliente',
      width: 95,
      valueFormatter: (p: ValueFormatterParams) => (p.value ? `#${p.value}` : '—'),
    },
    {
      headerName: 'Reserva',
      field: 'idreserva',
      width: 95,
      valueFormatter: (p: ValueFormatterParams) => (p.value ? `#${p.value}` : '—'),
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
      valueFormatter: (p: ValueFormatterParams) => fmtDataHoraGrid(p.value, true),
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
      headerName: '',
      width: 110,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (s: LgpdSolicitacao): AcaoDef<LgpdSolicitacao>[] =>
          s.status === 'aberta'
            ? [{ icone: 'reply', titulo: 'Responder', onClick: (x) => store.responderLgpd(x) }]
            : [],
      },
    },
  ];
      store.colAtend = [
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
      valueFormatter: (p: ValueFormatterParams) => (p.value ? `#${p.value}` : '—'),
    },
    {
      headerName: 'Assunto',
      flex: 2,
      minWidth: 180,
      valueGetter: (p: ValueGetterParams) => p.data?.ultima_msg ?? p.data?.assunto,
    },
    {
      headerName: 'Aberto em',
      field: 'criado_em',
      width: 135,
      valueFormatter: (p: ValueFormatterParams) => fmtDataHoraGrid(p.value, true),
    },
    {
      headerName: 'SLA aceite',
      field: 'prazo_aceite',
      width: 105,
      valueFormatter: (p: ValueFormatterParams) =>
        p.value
          ? new Date(p.value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
          : '—',
    },
    {
      headerName: '',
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
                  onClick: (x: Atendimento) => store.aceitarAtend(x),
                },
              ]
            : []),
          ...(a.status !== 'resolvido'
            ? [{ icone: 'check', titulo: 'Resolver', onClick: (x: Atendimento) => store.resolverAtend(x) }]
            : []),
          { icone: 'visibility', titulo: 'Detalhe', onClick: (x) => store.abrirAtend(x) },
        ],
      },
    },
  ];
      store.colFnrh = [
    {
      headerName: 'Ficha',
      field: 'idfnrh',
      width: 100,
      cellStyle: { fontWeight: '700' },
      valueFormatter: (p: ValueFormatterParams) => `#${p.value}`,
    },
    { headerName: 'Reserva', field: 'idreserva', width: 100, valueFormatter: (p: ValueFormatterParams) => `#${p.value}` },
    { headerName: 'Hóspede', field: 'hospede', flex: 1.4, minWidth: 150 },
    {
      headerName: 'Acomodação',
      field: 'acomodacao',
      flex: 1,
      minWidth: 120,
      valueFormatter: (p: ValueFormatterParams) => p.value ?? '—',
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
      valueFormatter: (p: ValueFormatterParams) => p.value ?? '—',
    },
    { headerName: 'Tent.', field: 'tentativas', width: 75, type: 'numericColumn' },
    {
      headerName: 'Criada',
      field: 'criado_em',
      width: 135,
      valueFormatter: (p: ValueFormatterParams) => fmtDataHoraGrid(p.value, true),
    },
    {
      headerName: 'Transmitida',
      field: 'transmitida_em',
      width: 135,
      valueFormatter: (p: ValueFormatterParams) => fmtDataHoraGrid(p.value, true),
    },
    {
      headerName: '',
      width: 105,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (t: FnrhTransmissao): AcaoDef<FnrhTransmissao>[] =>
          t.status !== 'transmitida'
            ? [{ icone: 'send', titulo: 'Reenviar', onClick: (x) => store.reenviarTx(x) }]
            : [],
      },
    },
  ];
      store.colRespostas = [
    {
      headerName: 'Atalho',
      field: 'atalho',
      width: 110,
      valueFormatter: (p: ValueFormatterParams) => `/${p.value}`,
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
      headerName: '',
      width: 120,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (): AcaoDef<RespostaRapida>[] =>
          store.gerencial()
            ? [
                { icone: 'edit', titulo: 'Editar', onClick: (x) => store.editarResposta(x) },
                {
                  icone: 'delete',
                  titulo: 'Excluir',
                  classe: 'perigo',
                  onClick: (x) => void store.removerResposta(x),
                },
              ]
            : [],
      },
    },
  ];
      // realtime — painel consolidado + catálogos refletem outras sessões sem F5
          let ultimo = -1;
          effect(() => {
            const v = rt.mudanca(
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
            store.carregar();
            store.carregarRespostas();
            if (store.aba() === 'fnrh') store.carregarTransmissoes();
            const sel = store.atendSel();
            if (sel) {
              comunicacaoApi.atendNotas(sel.id).subscribe({
                next: (n) => patchState(store, { notas: n }),
                error: () => undefined,
              });
            }
          });
          // painel FNRH carrega sob demanda na primeira abertura da aba
          effect(() => {
            if (store.aba() === 'fnrh') store.carregarTransmissoes();
          });
      store.carregar();
          store.carregarRespostas();
          patchState(store, { pushAtivo: localStorage.getItem('push_subscribed') === '1' });
    },
  }),
);
export type ComunicacaoStore = InstanceType<typeof ComunicacaoStore>;
