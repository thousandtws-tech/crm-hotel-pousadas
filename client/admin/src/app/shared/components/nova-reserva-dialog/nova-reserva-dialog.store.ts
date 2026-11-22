// Lógica e estado de nova-reserva-dialog — separada da camada de UI (nova-reserva-dialog.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { inject } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { Validators } from '@angular/forms';
import { ClientesApi } from '@core/api/clientes.api';
import { ReservasApi } from '@core/api/reservas.api';
import { num } from '@core/utils/num.utils';
import { Cliente } from '@core/models/clientes.models';
import { AcomodacaoDisponivel, DisponibilidadeResponse, ReservaInput } from '@core/models/reservas.models';
import { NotifyService } from '@core/services/notify.service';
import { linkPagamento, msgLinkPagamento, whatsappUrl } from '@core/utils/link-pagamento.utils';
import { debounceTime, distinctUntilChanged, switchMap } from 'rxjs';
import { of } from 'rxjs';
import type { InputSignal, OutputEmitterRef, Signal } from '@angular/core';

/** Drawer lateral de nova reserva — fluxo: hóspede → período → disponibilidade → detalhes. */
import { patchState, signalStore, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface NovaReservaDialogState {
  refs: NovaReservaRefs | null;
  clientes: Cliente[];
  clienteSel: Cliente | null;
  disp: DisponibilidadeResponse | null;
  idAcom: number;
  salvando: boolean;
  verificando: boolean;
  linkGerado: { url: string; wa: string } | null;
  buscaFoco: boolean;
  novoCli: boolean;
  salvandoCli: boolean;
}

export interface NovaReservaRefs {
  preseed: Signal<{ idacomodacao: number; entrada: string; saida: string } | null>;
  criada: OutputEmitterRef<void>;
}

let seedPendente = 0;

export const NovaReservaDialogStore = signalStore(
  withState<NovaReservaDialogState>({
    refs: null,
    clientes: [],
    clienteSel: null,
    disp: null,
    idAcom: 0,
    salvando: false,
    verificando: false,
    linkGerado: null,
    buscaFoco: false,
    novoCli: false,
    salvandoCli: false,
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      num: num,
      buscaCliente: fb.nonNullable.control(''),
      formCli: fb.nonNullable.group({
    nome: ['', Validators.required],
    cpf: ['', [Validators.required, Validators.minLength(14)]],
    data_nascimento: ['', Validators.required],
    telefone: [''],
  }),
      form: fb.nonNullable.group({
    entrada: ['', Validators.required],
    saida: ['', Validators.required],
    hospedes: [1, [Validators.required, Validators.min(1)]],
    valordiaria: [null as number | null],
    early_checkin: [false],
    late_checkout: [false],
    obs: [''],
  }),
    };
  }),
  withMethods(
    (store,
      clientesApi = inject(ClientesApi),
      reservasApi = inject(ReservasApi),
      notify = inject(NotifyService),
      fb = inject(FormBuilder),
    ) => {


      return {
    vincular(r: NovaReservaRefs): void {
      patchState(store, { refs: r });
    },
        definirNovoCli(v: boolean): void {
                patchState(store, { novoCli: v });
              },
        definirBuscaFoco(v: boolean): void {
                patchState(store, { buscaFoco: v });
              },
        definirIdAcom(v: number): void {
                patchState(store, { idAcom: v });
              },

        limparDisp(): void {
            patchState(store, { disp: null });
            patchState(store, { idAcom: 0 });
          },
        selecionarCliente(c: Cliente): void {
            patchState(store, { clienteSel: c });
            patchState(store, { clientes: [] });
          },
        limparCliente(): void {
            patchState(store, { clienteSel: null });
            store.buscaCliente.setValue('');
          },
        /** Abre o mini-cadastro levando o que já foi digitado na busca (nome ou CPF). */
        abrirNovoCliente(): void {
            patchState(store, { novoCli: true });
            const v = store.buscaCliente.value.trim();
            if (!v) return;
            if (/^\d[\d.\-]*$/.test(v) && v.replace(/\D/g, '').length >= 3) {
              this.mascaraCpf(v);
            } else {
              store.formCli.patchValue({ nome: v });
            }
          },
        mascaraCpf(v: string): void {
            const d = v.replace(/\D/g, '').slice(0, 11);
            const m =
              d.length > 9
                ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
                : d.length > 6
                  ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`
                  : d.length > 3
                    ? `${d.slice(0, 3)}.${d.slice(3)}`
                    : d;
            store.formCli.controls.cpf.setValue(m, { emitEvent: false });
          },
        criarClienteRapido(): void {
            if (store.formCli.invalid) {
              notify.aviso('Preencha nome, CPF e data de nascimento.');
              return;
            }
            patchState(store, { salvandoCli: true });
            const v = store.formCli.getRawValue();
            clientesApi
              .criarCliente({
                nome: v.nome.trim(),
                cpf: v.cpf.replace(/\D/g, ''),
                data_nascimento: v.data_nascimento,
                telefone: v.telefone.trim() || null,
              })
              .subscribe({
                next: (c) => {
                  patchState(store, { salvandoCli: false });
                  patchState(store, { novoCli: false });
                  patchState(store, { clienteSel: c });
                  patchState(store, { clientes: [] });
                  store.buscaCliente.setValue('', { emitEvent: false });
                  notify.ok(`Hóspede ${c.nome} cadastrado e selecionado.`);
                },
                error: (e) => {
                  patchState(store, { salvandoCli: false });
                  notify.erro(e);
                },
              });
          },
        datasValidas(): boolean {
            const { entrada, saida } = store.form.getRawValue();
            return !!entrada && !!saida && saida > entrada;
          },
        verificar(): void {
            if (!this.datasValidas()) return;
            patchState(store, { verificando: true });
            const { entrada, saida } = store.form.getRawValue();
            reservasApi.disponibilidade(entrada, saida).subscribe({
              next: (d) => {
                patchState(store, { verificando: false });
                patchState(store, { disp: d });
                if (d.acomodacoes.length === 1) {
                  patchState(store, { idAcom: d.acomodacoes[0].id });
                } else {
                  patchState(store, { idAcom: 0 });
                }
                if (seedPendente) {
                  const id = seedPendente;
                  seedPendente = 0;
                  if (d.acomodacoes.some((a) => a.id === id)) patchState(store, { idAcom: id });
                }
              },
              error: (e) => {
                patchState(store, { verificando: false });
                notify.erro(e);
              },
            });
          },
        pronto(): boolean {
            return (
              store.form.valid &&
              store.clienteSel() !== null &&
              store.disp()?.acomodacoes.some((a: AcomodacaoDisponivel) => a.id === store.idAcom()) === true
            );
          },
        salvar(): void {
            const c = store.clienteSel();
            if (!c || !this.pronto()) return;
            patchState(store, { salvando: true });
            const v = store.form.getRawValue();
            const input: ReservaInput = {
              idacomodacao: store.idAcom(),
              idcliente: c.id,
              quantidade_hospedes: v.hospedes,
              entradaprevista: v.entrada,
              saidaprevista: v.saida,
              obs: v.obs || null,
              valordiaria: v.valordiaria ?? null,
              early_checkin: v.early_checkin === true,
              late_checkout: v.late_checkout === true,
            };
            reservasApi.criarReserva(input).subscribe({
              next: (res) => {
                patchState(store, { salvando: false });
                // Reserva criada → já oferece o link de pagamento para enviar
                // "na hora" (WhatsApp/cópia) sem sair do drawer.
                if (res.token_publico) {
                  const url = linkPagamento(res.token_publico);
                  const acom =
                    store.disp()?.acomodacoes.find((a) => a.id === store.idAcom())?.nome ?? '';
                  const wa = whatsappUrl(
                    c.telefone,
                    msgLinkPagamento({
                      hospede: c.nome,
                      acomodacao: acom,
                      entrada: v.entrada,
                      saida: v.saida,
                      url,
                    }),
                  );
                  patchState(store, { linkGerado: { url, wa } });
                } else {
                  store.refs()!.criada.emit();
                }
              },
              error: (e) => {
                patchState(store, { salvando: false });
                notify.erro(e);
              },
            });
          },
        async copiarLink(): Promise<void> {
            const l = store.linkGerado();
            if (!l) return;
            try {
              await navigator.clipboard.writeText(l.url);
              notify.ok('Link de pagamento copiado.');
            } catch {
              notify.aviso('Não foi possível copiar — selecione e copie manualmente.');
            }
          },
        abrirWhatsApp(): void {
            const l = store.linkGerado();
            if (l) window.open(l.wa, '_blank', 'noopener');
          },
        concluir(): void {
            store.refs()!.criada.emit();
          },
        iniciais(nome: string): string {
            const p = nome.trim().split(/\s+/).filter(Boolean);
            return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?';
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        clientesApi = inject(ClientesApi)) {
      
      store.buscaCliente.valueChanges
            .pipe(
              debounceTime(300),
              distinctUntilChanged(),
              switchMap((v) =>
                v.length >= 2 ? clientesApi.listarClientes(v, 1, 8, true) : of(null),
              ),
            )
            .subscribe((p) => patchState(store, { clientes: p?.items ?? [] }));
      
          // Só as datas invalidam a disponibilidade já verificada.
          store.form.controls.entrada.valueChanges.subscribe(() => store.limparDisp());
          store.form.controls.saida.valueChanges.subscribe(() => store.limparDisp());
      
          const seed = store.refs()!.preseed();
          if (seed) {
            store.form.patchValue(
              { entrada: seed.entrada, saida: seed.saida },
              { emitEvent: false },
            );
            seedPendente = seed.idacomodacao;
            store.verificar();
          }    },
  }),
);
export type NovaReservaDialogStore = InstanceType<typeof NovaReservaDialogStore>;
