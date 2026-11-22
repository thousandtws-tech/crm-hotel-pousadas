// Lógica e estado de operadoras — separada da camada de UI (operadoras.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, inject } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { Validators } from '@angular/forms';
import { OperadorasApi } from '@core/api/operadoras.api';
import { GeoApi } from '@core/api/geo.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import type { ColDef, ValueFormatterParams } from 'ag-grid-community';
import { AcaoDef, AcoesCell, StatusChipCell, TextoSubCell } from '@shared/data-grid/grid-cells';

/**
 * Operadoras & consolidadoras B2B — cadastro com % de comissão (tarifa
 * net), credencial de extranet (revelar/rotacionar) e faturamento
 * segregado por período.
 */
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

function hoje (): string {
    return new Date().toISOString().slice(0, 10);
  }

function mesPassado (): string {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    return d.toISOString().slice(0, 10);
  }

interface OperadorasState {
  operadoras: M.Operadora[];
  carregando: boolean;
  salvando: boolean;
  modalForm: boolean;
  editando: M.Operadora | null;
  modalToken: { id: number; nome: string; token: string } | null;
  modalFat: M.FaturamentoOperadora | null;
  fatDe: string;
  fatAte: string;
  cnpjBuscando: boolean;
  cnpjMsg: string | null;
}

export const OperadorasStore = signalStore(
  withState<OperadorasState>({
    operadoras: [],
    carregando: true,
    salvando: false,
    modalForm: false,
    editando: null,
    modalToken: null,
    modalFat: null,
    fatDe: mesPassado(),
    fatAte: hoje(),
    cnpjBuscando: false,
    cnpjMsg: null,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      colunas: undefined as unknown as ColDef<M.Operadora>[] /* lateInit */,
      form: fb.nonNullable.group({
    nome: ['', [Validators.required, Validators.minLength(3)]],
    cnpj: [''],
    comissao_pct: [15],
    contato: [''],
    email: [''],
    telefone: [''],
    notas: [''],
  }),
    };
  }),
  withComputed((store) => ({
    ativas: computed(() => store.operadoras().filter((o) => o.ativa).length),
  })),
  withComputed((store) => ({
    inativas: computed(() => store.operadoras().length - store.ativas()),
  })),
  withComputed((store) => ({
    comissaoMedia: computed(() => {
    const ativas = store.operadoras().filter((o) => o.ativa);
    if (!ativas.length) return '—';
    const soma = ativas.reduce((acc, o) => acc + Number(o.comissao_pct || 0), 0);
    return `${(soma / ativas.length).toFixed(1).replace('.', ',')}%`;
  }),
  })),
  withMethods(
    (store,
      operadorasApi = inject(OperadorasApi),
      geo = inject(GeoApi),
      notify = inject(NotifyService),
      tour = inject(TourService),
      fb = inject(FormBuilder),
    ) => {
      let ultimoCnpj = '';
      let cnpjReq = 0;

      return {
        valorDe(ev: Event): string {
            return (ev.target as HTMLInputElement).value;
          },
        brl(v: string): string {
            return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v));
          },
        dataBr(iso: string): string {
            const [a, m, d] = iso.split('-');
            return `${d}/${m}/${a}`;
          },
        statusRotulo(s: string): string {
            return { p: 'Pendente', i: 'Em curso', f: 'Finalizada', c: 'Cancelada' }[s] ?? s;
          },
        fecharModal(): void {
            patchState(store, { modalForm: false });
          },
        fecharToken(): void {
            patchState(store, { modalToken: null });
          },
        fecharFat(): void {
            patchState(store, { modalFat: null });
          },
        setFatDe(v: string): void {
            patchState(store, { fatDe: v });
          },
        setFatAte(v: string): void {
            patchState(store, { fatAte: v });
          },
        carregar(): void {
            operadorasApi.listarOperadoras().subscribe({
              next: (l) => {
                patchState(store, { operadoras: l });
                patchState(store, { carregando: false });
              },
              error: () => {
                patchState(store, { carregando: false });
                notify.erroMsg('Falha ao carregar operadoras.');
              },
            });
          },
        abrirForm(o: M.Operadora | null): void {
            patchState(store, { editando: o });
            patchState(store, { cnpjMsg: null });
            ultimoCnpj = '';
            store.form.reset({
              nome: o?.nome ?? '',
              cnpj: o?.cnpj ?? '',
              comissao_pct: Number(o?.comissao_pct ?? 15),
              contato: o?.contato ?? '',
              email: o?.email ?? '',
              telefone: o?.telefone ?? '',
              notas: o?.notas ?? '',
            });
            patchState(store, { modalForm: true });
          },
        salvar(): void {
            if (store.form.invalid) {
              store.form.markAllAsTouched();
              return;
            }
            const v = store.form.getRawValue();
            const input: M.OperadoraInput = {
              nome: v.nome.trim(),
              cnpj: v.cnpj.trim() || null,
              comissao_pct: v.comissao_pct,
              contato: v.contato.trim() || null,
              email: v.email.trim() || null,
              telefone: v.telefone.trim() || null,
              notas: v.notas.trim() || null,
            };
            patchState(store, { salvando: true });
            const op = store.editando();
            if (op) {
              operadorasApi.atualizarOperadora(op.id, input).subscribe({
                next: (salva) => this.posSalvamento(salva, null),
                error: (e) => this.falhaSalvamento(e),
              });
            } else {
              operadorasApi.criarOperadora(input).subscribe({
                next: (resp) => this.posSalvamento(resp.operadora, resp.token),
                error: (e) => this.falhaSalvamento(e),
              });
            }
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
            store.form.controls.cnpj.setValue(v, { emitEvent: false });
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
                const f = store.form.controls;
                if (!f.nome.value) f.nome.setValue(r.nome_fantasia || r.razao_social || '');
                const fone = r.ddd_telefone_1 || r.ddd_telefone_2;
                if (!f.telefone.value && fone) {
                  const d = fone.replace(/\D/g, '');
                  f.telefone.setValue(
                    d.length === 11
                      ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
                      : d.length === 10
                        ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
                        : d,
                  );
                }
                const socio = r.qsa?.[0]?.nome_socio?.trim();
                if (!f.contato.value && socio) {
                  f.contato.setValue(socio.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()));
                }
              },
              error: (e) => {
                if (req === cnpjReq) {
                  patchState(store, { cnpjBuscando: false });
                  patchState(store, { cnpjMsg: M.msgErroCnpj(e) });
                }
              },
            });
          },
        // Aplica a entidade retornada direto na lista — evita o refetch de 1 RTT.
        upsert(salva: M.Operadora): void {
            patchState(store, { operadoras: ((l) => {
              const i = l.findIndex((o) => o.id === salva.id);
              const nl = i >= 0 ? l.map((o) => (o.id === salva.id ? salva : o)) : [...l, salva];
              return [...nl].sort((a, b) => a.nome.localeCompare(b.nome));
            })(store.operadoras()) });
          },
        posSalvamento(salva: M.Operadora, token: string | null): void {
            patchState(store, { salvando: false });
            patchState(store, { modalForm: false });
            this.upsert(salva);
            if (token) {
              patchState(store, { modalToken: { id: salva.id, nome: salva.nome, token } });
              notify.ok('Operadora criada — copie o token da extranet.');
            } else {
              notify.ok('Operadora salva.');
            }
          },
        falhaSalvamento(e: unknown): void {
            patchState(store, { salvando: false });
            const erro = (e as { error?: { erro?: string } })?.error?.erro;
            notify.erroMsg(erro ?? 'Falha ao salvar.');
          },
        alternar(o: M.Operadora): void {
            operadorasApi.definirOperadoraAtiva(o.id, !o.ativa).subscribe({
              next: (salva) => this.upsert(salva),
              error: () => notify.erroMsg('Falha ao alterar o status.'),
            });
          },
        verToken(o: M.Operadora): void {
            operadorasApi.tokenOperadora(o.id).subscribe({
              next: (t) => patchState(store, { modalToken: { id: o.id, nome: o.nome, token: t.token } }),
              error: () => notify.erroMsg('Falha ao obter o token.'),
            });
          },
        rotacionar(id: number): void {
            if (!confirm('Rotacionar o token? A credencial atual para de funcionar imediatamente.')) return;
            operadorasApi.rotacionarTokenOperadora(id).subscribe({
              next: (t) => {
                const cur = store.modalToken();
                if (cur) patchState(store, { modalToken: { ...cur, token: t.token } });
                notify.ok('Token rotacionado.');
              },
              error: () => notify.erroMsg('Falha ao rotacionar.'),
            });
          },
        abrirFaturamento(o: M.Operadora): void {
            this.buscarFaturamento(o.id);
          },
        buscarFaturamento(id: number): void {
            operadorasApi.faturamentoOperadora(id, store.fatDe(), store.fatAte()).subscribe({
              next: (f) => patchState(store, { modalFat: f }),
              error: () => notify.erroMsg('Falha ao carregar o faturamento.'),
            });
          },
        copiar(texto: string): void {
            navigator.clipboard
              .writeText(texto)
              .then(() => notify.ok('Token copiado.'))
              .catch(() => notify.erroMsg('Não foi possível copiar.'));
          },
        iniciarTour(): void {
            tour.iniciar([
              {
                popover: {
                  title: 'Operadoras B2B',
                  description:
                    'Parceiros que vendem sua pousada: cada um tem <b>tarifa net</b>, ' +
                    'uma <b>extranet por token</b> e faturamento separado.',
                },
              },
              {
                element: '#tour-nova',
                popover: {
                  title: 'Cadastro',
                  description:
                    'Cadastre a operadora e o sistema gera a <b>credencial de ' +
                    'extranet</b> — o token aparece uma vez; copie e envie ao parceiro.',
                  side: 'bottom',
                },
              },
              {
                element: '#tour-lista',
                popover: {
                  title: 'Parceiros ativos',
                  description:
                    'Reservas, faturamento e status por operadora. O faturamento ' +
                    'segregado facilita o acerto no fim do mês.',
                  side: 'top',
                },
              },
            ]);
          },
      };
    },
  ),
  withHooks({
    onInit(store) {
      
      // -- AG Grid -----------------------------------------------------------------
      store.colunas = [
    {
      headerName: 'Operadora',
      field: 'nome',
      flex: 1.6,
      minWidth: 190,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (o: M.Operadora) => o.nome,
        sub: (o: M.Operadora) => [o.cnpj, o.notas].filter(Boolean).join(' · '),
      },    },
    {
      headerName: 'Comissão',
      field: 'comissao_pct',
      width: 120,
      type: 'rightAligned',
      valueFormatter: (p: ValueFormatterParams) => `${p.data?.comissao_pct ?? '—'}% net`,
    },
    {
      headerName: 'Contato',
      flex: 1.4,
      minWidth: 180,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (o: M.Operadora) => o.contato ?? '',
        sub: (o: M.Operadora) => `${o.email ?? '—'} · ${o.telefone ?? '—'}`,
      },
    },
    {
      headerName: 'Status',
      field: 'ativa',
      width: 105,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (o: M.Operadora) => (o.ativa ? 'Ativa' : 'Inativa'),
        tom: (o: M.Operadora) => (o.ativa ? 'ok' : 'neutro'),
      },
    },
    {
      headerName: 'Ações',
      width: 170,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (o: M.Operadora): AcaoDef<M.Operadora>[] => [
          { icone: 'key', titulo: 'Ver token da extranet', onClick: (x) => store.verToken(x) },
          {
            icone: 'receipt_long',
            titulo: 'Faturamento segregado',
            onClick: (x) => store.abrirFaturamento(x),
          },
          { icone: 'edit', titulo: 'Editar', onClick: (x) => store.abrirForm(x) },
          {
            icone: o.ativa ? 'block' : 'check_circle',
            titulo: o.ativa ? 'Desativar' : 'Reativar',
            classe: o.ativa ? 'perigo' : 'ok',
            onClick: (x) => store.alternar(x),
          },
        ],
      },
    },
  ];
      store.carregar();
    },
  }),
);
export type OperadorasStore = InstanceType<typeof OperadorasStore>;
