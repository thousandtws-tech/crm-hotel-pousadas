// Lógica e estado de funcionarios — separada da camada de UI (funcionarios.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, inject, effect } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { Validators } from '@angular/forms';
import { PageEvent } from '@angular/material/paginator';
import { FuncionariosApi } from '@core/api/funcionarios.api';
import { CargosApi } from '@core/api/cargos.api';
import { VerificacaoApi } from '@core/api/verificacao.api';
import * as M from '@core/models';
import { Cargo, Funcionario, FuncionarioInput, FuncionarioUpdate } from '@core/models/funcionarios.models';
import { ConfirmService } from '@core/services/confirm.service';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { AuthStore } from '@core/services/auth.store';
import { TourService } from '@core/services/tour.service';
import type { ColDef, ValueFormatterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, AvatarNomeCell, StatusChipCell, TextoSubCell } from '@shared/data-grid/grid-cells';

// Gestão da equipe: contas de acesso ao sistema (Recepção / Gerente / Administrador).
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface FuncionariosState {
  verificacoes: Map<number, M.VerificacaoIdentidade>;
  linkVerificacao: { url: string; nome: string } | null;
  gerandoLink: number;
  items: Funcionario[];
  total: number;
  carregando: boolean;
  pagina: number;
  editando: Funcionario | null;
  trocaSenha: boolean;
  verSenha: boolean;
  drawerAberto: boolean;
  tentou: boolean;
  termo: string;
  buscaFoco: boolean;
  cargos: Cargo[];
  cargosAberto: boolean;
  editandoCargo: Cargo | null;
  tentouCargo: boolean;
  pageSize: number;
}

export const FuncionariosStore = signalStore(
  withState<FuncionariosState>({
    verificacoes: new Map<number, M.VerificacaoIdentidade>(),
    linkVerificacao: null,
    gerandoLink: 0,
    items: [],
    total: 0,
    carregando: true,
    pagina: 0,
    editando: null,
    trocaSenha: false,
    verSenha: false,
    drawerAberto: false,
    tentou: false,
    termo: '',
    buscaFoco: false,
    cargos: [],
    cargosAberto: false,
    editandoCargo: null,
    tentouCargo: false,
    pageSize: 10,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      skel: [0, 1, 2, 3, 4],
      form: fb.nonNullable.group({
    nome: ['', Validators.required],
    data_nascimento: ['', Validators.required],
    cpf: ['', Validators.required],
    cargo_id: [0, [Validators.required, Validators.min(1)]],
    login: ['', Validators.required],
    senha: ['', [Validators.required, Validators.minLength(8)]],
  }),
      cargoForm: fb.nonNullable.group({
    nome: ['', Validators.required],
    descricao: [''],
    nivel: [3, Validators.required],
  }),
      porNivel: undefined as unknown as (n: number) => number /* lateInit */,
      colunas: undefined as unknown as ColDef<Funcionario>[] /* lateInit */,
    };
  }),
  withComputed((store) => ({
    cargosPorId: computed(() => {
    const mapa = new Map<number, Cargo>();
    for (const c of store.cargos()) mapa.set(c.id, c);
    return mapa;
  }),
  })),
  withComputed((store) => ({
    ativos: computed(() => store.items().filter((f) => f.ativo).length),
  })),
  withComputed((store) => ({
    filtrados: computed(() => {
    const t = store.termo().trim().toLowerCase();
    if (!t) return store.items();
    return store.items().filter(
      (f) =>
        f.nome.toLowerCase().includes(t) ||
        f.login.toLowerCase().includes(t) ||
        (f.cpf ?? '').includes(t),
    );
  }),
  })),
  withComputed((store) => ({
    paginados: computed(() => {
    const ini = store.pagina() * store.pageSize();
    return store.filtrados().slice(ini, ini + store.pageSize());
  }),
  })),
  withMethods(
    (store,
      funcionariosApi = inject(FuncionariosApi),
      cargosApi = inject(CargosApi),
      verificacaoApi = inject(VerificacaoApi),
      notify = inject(NotifyService),
      confirm = inject(ConfirmService),
      rt = inject(RealtimeService),
      fb = inject(FormBuilder),
      tour = inject(TourService),
      auth = inject(AuthStore),
    ) => {
      return {
        definirTermo(v: string): void {
                patchState(store, { termo: v });
              },
        definirPagina(v: number): void {
                patchState(store, { pagina: v });
              },
        definirBuscaFoco(v: boolean): void {
                patchState(store, { buscaFoco: v });
              },
        definirLinkVerificacao(v: { url: string; nome: string } | null): void {
                patchState(store, { linkVerificacao: v });
              },
        alternarVerSenha(): void {
                patchState(store, { verSenha: !store.verSenha() });
              },

        onEsc(): void {
            if (store.cargosAberto()) this.fecharCargos();
            else if (store.drawerAberto()) this.fecharDrawer();
          },
        carregar(): void {
            funcionariosApi.listarFuncionarios(1, 500).subscribe({
              next: (p) => {
                patchState(store, { items: p.items });
                patchState(store, { total: p.total });
                patchState(store, { carregando: false });
              },
              error: (e) => {
                patchState(store, { carregando: false });
                notify.erro(e);
              },
            });
            // Badges de identidade — falha silenciosa quando a Didit não está
            // configurada (a coluna mostra "—" para todo mundo).
            verificacaoApi.listar('producao').subscribe({
              next: (p) => {
                const mapa = new Map<number, M.VerificacaoIdentidade>();
                for (const v of p.items) {
                  if (!mapa.has(v.verificacao.funcionario_id)) {
                    mapa.set(v.verificacao.funcionario_id, v.verificacao);
                  }
                }
                patchState(store, { verificacoes: mapa });
              },
              error: () => patchState(store, { verificacoes: new Map() }),
            });
          },
        carregarCargos(): void {
            cargosApi.listar().subscribe({
              next: (cs) => patchState(store, { cargos: cs }),
              error: (e) => notify.erro(e),
            });
          },
        /** Título do cargo do funcionário; cai no nível quando não veio da lista. */
        cargoNome(f: Funcionario): string {
            return store.cargosPorId().get(f.cargo_id)?.nome ?? this.nivelNome(f.nivel);
          },
        /** Rótulo + selo + classe do badge de identidade. */
        verificacaoDe(id: number): { rotulo: string; cls: string; icone: string; titulo: string } {
            const v = store.verificacoes().get(id);
            if (!v) {
              return {
                rotulo: '—',
                cls: 'v-off',
                icone: 'person_outline',
                titulo: 'Sem verificação de identidade — gere um link pelo ícone ao lado',
              };
            }
            const quando = v.decidido_em
              ? ` em ${new Date(v.decidido_em).toLocaleDateString('pt-BR')}`
              : '';
            switch (v.status) {
              case 'aprovada':
                return {
                  rotulo: 'Verificado',
                  cls: 'v-ok',
                  icone: 'verified',
                  titulo: `Identidade verificada via Didit${quando}`,
                };
              case 'recusada':
                return {
                  rotulo: 'Recusada',
                  cls: 'v-erro',
                  icone: 'cancel',
                  titulo: `Verificação recusada${quando} — gere um novo link`,
                };
              case 'em_revisao':
                return {
                  rotulo: 'Em revisão',
                  cls: 'v-warn',
                  icone: 'pending_actions',
                  titulo: 'Verificação em revisão manual pela Didit',
                };
              case 'expirada':
              case 'abandonada':
              case 'kyc_expirada':
                return {
                  rotulo: 'Expirada',
                  cls: 'v-off',
                  icone: 'schedule',
                  titulo: 'Verificação expirada — gere um novo link',
                };
              default:
                return {
                  rotulo: 'Pendente',
                  cls: 'v-warn',
                  icone: 'hourglass_empty',
                  titulo: 'Aguardando o funcionário concluir a verificação',
                };
            }
          },
        /** Gera (ou recupera a viva) a sessão Didit e mostra o link para envio. */
        verificar(f: Funcionario): void {
            patchState(store, { gerandoLink: f.id });
            verificacaoApi.sessaoFuncionario(f.id).subscribe({
              next: (s) => {
                patchState(store, { gerandoLink: 0 });
                patchState(store, { linkVerificacao: { url: s.url, nome: f.nome } });
                this.carregar();
              },
              error: (e) => {
                patchState(store, { gerandoLink: 0 });
                notify.erro(e?.error?.message ?? 'Não foi possível gerar o link — Didit configurada?');
              },
            });
          },
        copiarLink(): void {
            const l = store.linkVerificacao();
            if (l) navigator.clipboard.writeText(l.url).then(() => notify.ok('Link copiado.'));
          },
        mudouPagina(e: PageEvent): void {
            patchState(store, { pagina: e.pageIndex });
            patchState(store, { pageSize: e.pageSize });
          },
        nivelNome(n: number): string {
            return n === 1 ? 'Administrador' : n === 2 ? 'Gerente' : 'Recepção';
          },
        nivelIcone(n: number): string {
            return n === 1 ? 'admin_panel_settings' : n === 2 ? 'manage_accounts' : 'room_service';
          },
        iniciais(nome: string | null | undefined): string {
            if (!nome) return '?';
            const p = nome.trim().split(/\s+/);
            return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
          },
        valorDe(e: Event): string {
            return (e.target as HTMLInputElement).value;
          },
        invalido(campo: string): boolean {
            const c = store.form.get(campo);
            return !!c && c.invalid && (c.touched || store.tentou());
          },
        status(f: Funcionario, ativo: boolean): void {
            funcionariosApi.statusFuncionario(f.id, ativo).subscribe({
              next: (novo) => patchState(store, { items: ((xs) => xs.map((x) => (x.id === novo.id ? novo : x)))(store.items()) }),
              error: (e) => notify.erro(e),
            });
          },
        async excluir(f: Funcionario): Promise<void> {
            const ok = await confirm.perguntar(
              `Excluir o funcionário ${f.nome}? A conta de acesso será apagada.`,
              { titulo: 'Excluir funcionário', confirmar: 'Excluir' },
            );
            if (!ok) return;
            funcionariosApi.excluirFuncionario(f.id).subscribe({
              next: () => {
                notify.ok('Funcionário excluído.');
                this.carregar();
              },
              error: (e) => notify.erro(e),
            });
          },
        abrirNovo(): void {
            patchState(store, { editando: null });
            patchState(store, { trocaSenha: false });
            patchState(store, { verSenha: false });
            patchState(store, { tentou: false });
            store.form.controls.senha.enable();
            store.form.controls.senha.setValidators([Validators.required, Validators.minLength(8)]);
            store.form.controls.senha.updateValueAndValidity();
            store.form.reset({
              nome: '',
              data_nascimento: '',
              cpf: '',
              cargo_id:
                store.cargos().find((c) => c.sistema && c.nivel === 3)?.id ??
                store.cargos().find((c) => c.ativo)?.id ??
                0,
              login: '',
              senha: '',
            });
            patchState(store, { drawerAberto: true });
            setTimeout(() => document.getElementById('fu-nome')?.focus(), 250);
          },
        abrirEdicao(f: Funcionario): void {
            patchState(store, { editando: f });
            patchState(store, { trocaSenha: false });
            patchState(store, { verSenha: false });
            patchState(store, { tentou: false });
            store.form.controls.senha.disable();
            store.form.controls.senha.setValidators([Validators.minLength(8)]);
            store.form.controls.senha.updateValueAndValidity();
            store.form.reset({
              nome: f.nome,
              data_nascimento: f.data_nascimento ?? '',
              cpf: f.cpf ?? '',
              cargo_id: f.cargo_id,
              login: f.login,
              senha: '',
            });
            patchState(store, { drawerAberto: true });
          },
        fecharDrawer(): void {
            patchState(store, { drawerAberto: false });
            patchState(store, { editando: null });
          },
        /** Habilita/desabilita o campo de senha na edição (checkbox "Alterar senha"). */
        alternarSenha(): void {
            const on = !store.trocaSenha();
            patchState(store, { trocaSenha: on });
            const ctrl = store.form.controls.senha;
            if (on) {
              ctrl.enable();
              ctrl.setValidators([Validators.required, Validators.minLength(8)]);
            } else {
              ctrl.disable();
              ctrl.setValue('');
              ctrl.setValidators([Validators.minLength(8)]);
            }
            ctrl.updateValueAndValidity();
          },
        salvar(): void {
            patchState(store, { tentou: true });
            if (store.form.invalid) {
              setTimeout(
                () => document.querySelector('.drawer .inval')?.scrollIntoView({ block: 'center' }),
                60,
              );
              return;
            }
            const v = store.form.getRawValue();
            const f = store.editando();
        
            if (!f) {
              const input: FuncionarioInput = {
                nome: v.nome,
                login: v.login,
                senha: v.senha,
                cpf: v.cpf || null,
                data_nascimento: v.data_nascimento || null,
                cargo_id: v.cargo_id,
              };
              funcionariosApi.criarFuncionario(input).subscribe({
                next: (salvo) => {
                  notify.ok('Funcionário cadastrado.');
                  this.fecharDrawer();
                  patchState(store, { items: ((xs) =>
                    [...xs, salvo].sort((a, b) => a.nome.localeCompare(b.nome)))(store.items()) });
                },
                error: (e) => notify.erro(e),
              });
            } else {
              const input: FuncionarioUpdate = {
                nome: v.nome,
                login: v.login,
                cpf: v.cpf || null,
                data_nascimento: v.data_nascimento || null,
                cargo_id: v.cargo_id,
                version: f.version,
              };
              if (v.senha) input.senha = v.senha;
              funcionariosApi.atualizarFuncionario(f.id, input).subscribe({
                next: (salvo) => {
                  notify.ok('Funcionário salvo.');
                  this.fecharDrawer();
                  patchState(store, { items: ((xs) => xs.map((x) => (x.id === salvo.id ? salvo : x)))(store.items()) });
                },
                error: (e) => notify.erro(e),
              });
            }
          },
        // ---------- gestão de cargos ----------
        abrirCargos(): void {
            this.cancelarCargo();
            patchState(store, { cargosAberto: true });
          },
        fecharCargos(): void {
            patchState(store, { cargosAberto: false });
            this.cancelarCargo();
          },
        invalidoCargo(campo: string): boolean {
            const c = store.cargoForm.get(campo);
            return !!c && c.invalid && (c.touched || store.tentouCargo());
          },
        editarCargo(c: Cargo): void {
            patchState(store, { editandoCargo: c });
            patchState(store, { tentouCargo: false });
            store.cargoForm.reset({ nome: c.nome, descricao: c.descricao ?? '', nivel: c.nivel });
            // Cargo-base: nível travado (o backend recusa mudança).
            if (c.sistema) store.cargoForm.controls.nivel.disable();
            else store.cargoForm.controls.nivel.enable();
            setTimeout(() => document.getElementById('cg-nome')?.focus(), 150);
          },
        cancelarCargo(): void {
            patchState(store, { editandoCargo: null });
            patchState(store, { tentouCargo: false });
            store.cargoForm.controls.nivel.enable();
            store.cargoForm.reset({ nome: '', descricao: '', nivel: 3 });
          },
        salvarCargo(): void {
            patchState(store, { tentouCargo: true });
            if (store.cargoForm.invalid) return;
            const v = store.cargoForm.getRawValue();
            const editando = store.editandoCargo();
            const descricao = v.descricao.trim() || null;
        
            if (!editando) {
              cargosApi.criar({ nome: v.nome.trim(), descricao, nivel: v.nivel }).subscribe({
                next: () => {
                  notify.ok('Cargo criado.');
                  this.cancelarCargo();
                  this.carregarCargos();
                },
                error: (e) => notify.erro(e),
              });
              return;
            }
        
            // Cargo-base: o select fica desabilitado — não envia `nivel` (o backend
            // recusa mudança). Demais campos seguem o formulário.
            cargosApi
              .atualizar(editando.id, {
                nome: v.nome.trim(),
                descricao,
                ...(editando.sistema ? {} : { nivel: v.nivel }),
              })
              .subscribe({
                next: () => {
                  notify.ok('Cargo salvo.');
                  this.cancelarCargo();
                  this.carregarCargos();
                },
                error: (e) => notify.erro(e),
              });
          },
        statusCargo(c: Cargo, ativo: boolean): void {
            cargosApi.atualizar(c.id, { ativo }).subscribe({
              next: () => this.carregarCargos(),
              error: (e) => notify.erro(e),
            });
          },
        async excluirCargo(c: Cargo): Promise<void> {
            const ok = await confirm.perguntar(
              `Excluir o cargo ${c.nome}? Funcionários com este cargo impedem a exclusão.`,
              { titulo: 'Excluir cargo', confirmar: 'Excluir' },
            );
            if (!ok) return;
            cargosApi.excluir(c.id).subscribe({
              next: () => {
                notify.ok('Cargo excluído.');
                this.carregarCargos();
              },
              error: (e) => notify.erro(e),
            });
          },
        /** Tour guiado da tela (driver.js) — abre o drawer no meio do caminho. */
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Bem-vindo à tela de Funcionários!',
                  description:
                    'Aqui você cadastra a <b>equipe</b> que acessa o sistema e ' +
                    'define o que cada um pode fazer. Avance com <b>Próximo</b>.',
                },
              },
              {
                element: '.fn-resumo',
                popover: {
                  title: 'Sua equipe em números',
                  description:
                    'Total de funcionários, quantos estão <b>ativos</b> e a ' +
                    'distribuição por função: Recepção, Gerentes e Administradores.',
                  side: 'bottom',
                },
              },
              {
                element: '.fn-busca',
                popover: {
                  title: 'Busca instantânea',
                  description:
                    'Digite <b>nome, login ou CPF</b> — a lista filtra sozinha, ' + 'sem apertar botão.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-tabela',
                popover: {
                  title: 'Lista da equipe',
                  description:
                    'O selo de <b>função</b> indica o nível de acesso. O selo ' +
                    '<b>Status</b> ativa/desativa a conta. Você não pode mexer na ' +
                    'sua própria conta — segurança.',
                  side: 'top',
                },
              },
              {
                element: '#tour-novo',
                popover: {
                  title: 'Novo funcionário',
                  description: 'Abre o painel lateral de cadastro. Vou abrir agora para você ver…',
                  side: 'bottom',
                },
              },
              {
                element: '.drawer',
                popover: {
                  title: 'Cadastro em 2 etapas',
                  description:
                    '<b>Dados pessoais</b> (nome, nascimento, CPF) e <b>Função & ' +
                    'acesso</b> (cargo, login e senha). Na edição, a senha só muda se ' +
                    'você marcar "Alterar senha atual".',
                  side: 'left',
                },
              },
              {
                popover: {
                  title: 'Pronto!',
                  description:
                    'Equipe configurada. Cada ação fica registrada em ' +
                    '<b>Auditoria</b> com o nome de quem fez — transparência total.',
                },
              },
            ]);
            setTimeout(() => this.abrirNovo(), 600);
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        auth = inject(AuthStore),
        rt = inject(RealtimeService)) {
      
      store.porNivel = (n: number) =>
    store.items().filter((f) => f.nivel === n && f.ativo).length;
      // -- AG Grid -----------------------------------------------------------------
      store.colunas = [
    {
      headerName: 'Funcionário',
      field: 'nome',
      flex: 1.7,
      minWidth: 200,
      cellRenderer: AvatarNomeCell,
      cellRendererParams: {
        iniciais: (f: Funcionario) => store.iniciais(f.nome),
        titulo: (f: Funcionario) =>
          f.id === auth.user()?.id ? `${f.nome} (você)` : f.nome,
        subtitulo: (f: Funcionario) => `@${f.login}`,
      },    },
    {
      headerName: 'CPF',
      field: 'cpf',
      width: 150,
      valueFormatter: (p: ValueFormatterParams) => p.data?.cpf ?? '—',
    },
    {
      headerName: 'Função',
      flex: 1,
      minWidth: 140,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (f: Funcionario) => store.cargoNome(f),
        sub: (f: Funcionario) => store.nivelNome(f.nivel),
      },
    },
    {
      headerName: 'Status',
      field: 'ativo',
      width: 115,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (f: Funcionario) => (f.ativo ? 'Ativo' : 'Inativo'),
        tom: (f: Funcionario) => (f.ativo ? 'ok' : 'neutro'),
        onClick: (f: Funcionario) => {
          if (f.id !== auth.user()?.id) store.status(f, !f.ativo);
        },
      },
    },
    {
      headerName: 'Identidade',
      width: 200,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (f: Funcionario) => store.verificacaoDe(f.id).rotulo,
        tom: () => 'info',
      },
    },
    {
      headerName: 'Ações',
      width: 150,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (f: Funcionario): AcaoDef<Funcionario>[] => [
          {
            icone: store.gerandoLink() === f.id ? 'hourglass_top' : 'link',
            titulo: `Gerar link de verificação Didit para ${f.nome}`,
            onClick: (x) => store.verificar(x),
          },
          { icone: 'edit', titulo: 'Editar funcionário', onClick: (x) => store.abrirEdicao(x) },
          ...(f.id === auth.user()?.id
            ? []
            : [
                {
                  icone: 'delete',
                  titulo: 'Excluir funcionário',
                  classe: 'perigo',
                  onClick: (x: Funcionario) => void store.excluir(x),
                },
              ]),
        ],
      },
    },
  ];
      let ultimo = -1;
          effect(() => {
            const v = rt.mudanca('funcionario');
            if (ultimo < 0) {
              ultimo = v;
              return;
            }
            if (v !== ultimo) {
              ultimo = v;
              store.carregar();
            }
          });
          let ultimoCargo = -1;
          effect(() => {
            const v = rt.mudanca('cargo');
            if (ultimoCargo < 0) {
              ultimoCargo = v;
              return;
            }
            if (v !== ultimoCargo) {
              ultimoCargo = v;
              store.carregarCargos();
            }
          });
      store.carregar();
          store.carregarCargos();
    },
  }),
);
export type FuncionariosStore = InstanceType<typeof FuncionariosStore>;
