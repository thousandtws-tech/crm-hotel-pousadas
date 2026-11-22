// Lógica e estado de documentos-modal — separada da camada de UI (documentos-modal.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { computed, inject, input } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { Validators } from '@angular/forms';
import { ClientesApi } from '@core/api/clientes.api';
import { Cliente, ClienteDocumento, DocumentoInput, TIPOS_DOCUMENTO, TipoDocumento } from '@core/models/clientes.models';
import { Fnrh } from '@core/models/reservas.models';
import { NotifyService } from '@core/services/notify.service';
import { ConfirmService } from '@core/services/confirm.service';
import { imprimirFnrh } from '@shared/utils/fnrh-print';
import type { InputSignal, OutputEmitterRef, Signal } from '@angular/core';

/** Largura máxima da imagem de scan normalizada (upload de arquivo). */
const LARGURA_SCAN = 1600;

const TIPOS = Object.entries(TIPOS_DOCUMENTO) as [TipoDocumento, string][];

/** Campos pertinentes a cada tipo de documento — espelha o que os PMS pedem
 *  (CPF não tem emissor/validade; passaporte pede país, não UF; etc.). */
interface CamposDoc {
  orgao: boolean;
  uf: boolean;
  pais: boolean;
  validade: boolean;
  numLabel: string;
  numPlaceholder: string;
  orgaoPlaceholder: string;
}

const CAMPOS_DOC: Record<TipoDocumento, CamposDoc> = {
  rg: {
    orgao: true,
    uf: true,
    pais: false,
    validade: false,
    numLabel: 'Número do RG',
    numPlaceholder: '00.000.000-0',
    orgaoPlaceholder: 'SSP, IFP…',
  },
  cpf: {
    orgao: false,
    uf: false,
    pais: false,
    validade: false,
    numLabel: 'Número do CPF',
    numPlaceholder: '000.000.000-00',
    orgaoPlaceholder: '',
  },
  cnh: {
    orgao: true,
    uf: true,
    pais: false,
    validade: true,
    numLabel: 'Número da CNH',
    numPlaceholder: 'Registro de 11 dígitos',
    orgaoPlaceholder: 'DETRAN',
  },
  passaporte: {
    orgao: false,
    uf: false,
    pais: true,
    validade: true,
    numLabel: 'Número do passaporte',
    numPlaceholder: 'AA000000',
    orgaoPlaceholder: '',
  },
  rne: {
    orgao: true,
    uf: false,
    pais: true,
    validade: true,
    numLabel: 'Número do RNE/CRNM',
    numPlaceholder: 'V000000-0',
    orgaoPlaceholder: 'Polícia Federal',
  },
  outro: {
    orgao: true,
    uf: true,
    pais: true,
    validade: true,
    numLabel: 'Número do documento',
    numPlaceholder: '',
    orgaoPlaceholder: 'Órgão emissor',
  },
};
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

interface DocumentosModalState {
  refs: DocModalRefs | null;
  docs: ClienteDocumento[];
  fichas: Fnrh[];
  carregando: boolean;
  editando: ClienteDocumento | null;
  docScan: ClienteDocumento | null;
  alvoArquivo: ClienteDocumento | null;
  ampliado: string | null;
  scans: ReadonlyMap<number, string>;
}

export interface DocModalRefs {
  cliente: Signal<Cliente>;
  fechou: OutputEmitterRef<void>;
}

export const DocumentosModalStore = signalStore(
  withState<DocumentosModalState>({
    refs: null,
    docs: [],
    fichas: [],
    carregando: true,
    editando: null,
    docScan: null,
    alvoArquivo: null,
    ampliado: null,
    scans: new Map(),
  }),
  withProps(() => {
      const fb = inject(FormBuilder);
    return {
      tipos: TIPOS,
      tipoSel: undefined as unknown as Signal<TipoDocumento> /* lateInit */,
      form: fb.nonNullable.group({
    tipo: ['rg' as TipoDocumento, Validators.required],
    numero: ['', Validators.required],
    orgao_emissor: [''],
    uf_emissor: [''],
    pais_emissor: [''],
    validade: [''],
  }),
    };
  }),
  withComputed((store) => ({
    campos: computed(() => CAMPOS_DOC[store.tipoSel()]),
  })),
  withComputed((store) => ({
    duplicado: computed(() => {
    const ed = store.editando();
    return store.docs().some((d) => d.tipo === store.tipoSel() && d.id !== ed?.id);
  }),
  })),
  withMethods(
    (store,
      clientesApi = inject(ClientesApi),
      notify = inject(NotifyService),
      fb = inject(FormBuilder),
      confirm = inject(ConfirmService),
    ) => {
      return {
    vincular(r: DocModalRefs): void {
      patchState(store, { refs: r });
    },
        definirAmpliado(v: string | null): void {
                patchState(store, { ampliado: v });
              },
        definirDocScan(v: ClienteDocumento | null): void {
                patchState(store, { docScan: v });
              },
        definirAlvoArquivo(v: ClienteDocumento | null): void {
                patchState(store, { alvoArquivo: v });
              },

        maiuscula(e: Event): void {
            const el = e.target as HTMLInputElement;
            const v = el.value.replace(/[^a-z]/gi, '').toUpperCase();
            if (v !== el.value) store.form.controls.uf_emissor.setValue(v);
          },
        /** Exibição com máscara para CPF/RG; demais tipos como digitados. */
        formatarNumero(d: ClienteDocumento): string {
            const n = d.numero.replace(/\D/g, '');
            if (d.tipo === 'cpf' && n.length === 11)
              return n.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
            if (d.tipo === 'rg' && n.length === 9 && /^\d+$/.test(d.numero))
              return n.replace(/(\d{2})(\d{3})(\d{3})(\d)/, '$1.$2.$3-$4');
            return d.numero;
          },
        vencido(d: ClienteDocumento): boolean {
            if (!d.validade) return false;
            const hoje = new Date();
            const iso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
            return d.validade.slice(0, 10) < iso;
          },
        rotulo(t: TipoDocumento): string {
            return TIPOS_DOCUMENTO[t] ?? t;
          },
        emissor(d: ClienteDocumento): string {
            return [d.orgao_emissor, d.uf_emissor, d.pais_emissor].filter(Boolean).join('/') || '—';
          },
        editar(d: ClienteDocumento): void {
            patchState(store, { editando: d });
            store.form.reset({
              tipo: d.tipo,
              numero: d.numero,
              orgao_emissor: d.orgao_emissor ?? '',
              uf_emissor: d.uf_emissor ?? '',
              pais_emissor: d.pais_emissor ?? '',
              validade: d.validade ?? '',
            });
          },
        cancelarEdicao(): void {
            patchState(store, { editando: null });
            store.form.reset({ tipo: 'rg', numero: '' });
          },
        salvar(): void {
            if (store.form.invalid) return;
            const v = store.form.getRawValue();
            const c = store.campos();
            const input: DocumentoInput = {
              tipo: v.tipo,
              numero: v.numero.trim(),
              // Campos ocultos para o tipo vão sempre como null — não guarda lixo.
              orgao_emissor: c.orgao ? v.orgao_emissor || null : null,
              uf_emissor: c.uf ? v.uf_emissor || null : null,
              pais_emissor: c.pais ? v.pais_emissor || null : null,
              validade: c.validade ? v.validade || null : null,
              version: store.editando()?.version,
            };
            const ed = store.editando();
            const op = ed
              ? clientesApi.atualizarDocumento(ed.id, input)
              : clientesApi.criarDocumento(store.refs()!.cliente().id, input);
            op.subscribe({
              next: (salvo) => {
                patchState(store, { docs: ((xs) =>
                  ed ? xs.map((x) => (x.id === salvo.id ? salvo : x)) : [...xs, salvo])(store.docs()) });
                this.cancelarEdicao();
                notify.ok(ed ? 'Documento atualizado.' : 'Documento adicionado.');
              },
              error: (e) => notify.erro(e),
            });
          },
        async excluir(d: ClienteDocumento): Promise<void> {
            const ok = await confirm.perguntar(
              `Excluir o ${this.rotulo(d.tipo)} ${this.formatarNumero(d)}?`,
              {
                titulo: 'Excluir documento',
                confirmar: 'Excluir',
                detalhe: 'O scan vinculado também será apagado.',
              },
            );
            if (!ok) return;
            clientesApi.removerDocumento(d.id).subscribe({
              next: () => {
                this.liberarScan(d.id);
                patchState(store, { docs: ((xs) => xs.filter((x) => x.id !== d.id))(store.docs()) });
                notify.ok('Documento excluído.');
              },
              error: (e) => notify.erro(e),
            });
          },
        // -- scan -----------------------------------------------------------------
        scanCapturado(d: ClienteDocumento, blob: Blob): void {
            patchState(store, { docScan: null });
            this.enviarScan(d, blob);
          },
        arquivoScan(ev: Event): void {
            const input = ev.target as HTMLInputElement;
            const file = input.files?.[0];
            input.value = '';
            const doc = store.alvoArquivo();
            patchState(store, { alvoArquivo: null });
            if (!file || !doc) return;
            // Normaliza para JPEG ≤1600px de largura, mantendo a proporção.
            createImageBitmap(file)
              .then((bmp) => {
                const escala = Math.min(1, LARGURA_SCAN / bmp.width);
                const canvas = document.createElement('canvas');
                canvas.width = Math.round(bmp.width * escala);
                canvas.height = Math.round(bmp.height * escala);
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                  bmp.close();
                  return null;
                }
                ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
                bmp.close();
                return new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
              })
              .then((blob) => {
                if (blob) this.enviarScan(doc, blob);
                else notify.aviso('Não foi possível processar a imagem escolhida.');
              })
              .catch(() => notify.aviso('Não foi possível ler a imagem escolhida.'));
          },
        async removerScan(d: ClienteDocumento): Promise<void> {
            const ok = await confirm.perguntar(`Remover o scan do ${this.rotulo(d.tipo)}?`, {
              titulo: 'Remover scan',
              confirmar: 'Remover',
            });
            if (!ok) return;
            clientesApi.removerScanDocumento(d.id).subscribe({
              next: () => {
                this.liberarScan(d.id);
                patchState(store, { docs: ((xs) => xs.map((x) => (x.id === d.id ? { ...x, tem_scan: false } : x)))(store.docs()) });
                notify.ok('Scan removido.');
              },
              error: (e) => notify.erro(e),
            });
          },
        imprimirFnrh(f: Fnrh): void {
            imprimirFnrh(f);
          },
        // -- internos ---------------------------------------------------------------
        enviarScan(d: ClienteDocumento, blob: Blob): void {
            clientesApi.uploadScanDocumento(d.id, blob).subscribe({
              next: () => {
                patchState(store, { docs: ((xs) => xs.map((x) => (x.id === d.id ? { ...x, tem_scan: true } : x)))(store.docs()) });
                this.liberarScan(d.id);
                this.carregarScans([{ ...d, tem_scan: true }]);
                notify.ok('Scan salvo.');
              },
              error: (e) => notify.erro(e),
            });
          },
        carregarScans(lista: ClienteDocumento[]): void {
            for (const d of lista) {
              if (d.tem_scan && !store.scans().has(d.id)) {
                clientesApi.scanDocumento(d.id).subscribe({
                  next: (b) =>
                    patchState(store, { scans: ((m) => {
                      const n = new Map(m);
                      n.set(d.id, URL.createObjectURL(b));
                      return n;
                    })(store.scans()) }),
                  error: () => undefined,
                });
              }
            }
          },
        liberarScan(id: number): void {
            const url = store.scans().get(id);
            if (url) URL.revokeObjectURL(url);
            patchState(store, { scans: ((m) => {
              const n = new Map(m);
              n.delete(id);
              return n;
            })(store.scans()) });
          },
      };
    },
  ),
  withHooks({
    onInit(store,
        clientesApi = inject(ClientesApi),
        notify = inject(NotifyService)) {
      store.tipoSel = toSignal(store.form.controls.tipo.valueChanges, {
        initialValue: store.form.controls.tipo.value,
      });
      clientesApi.listarDocumentos(store.refs()!.cliente().id).subscribe({
            next: (docs) => {
              patchState(store, { docs: docs });
              patchState(store, { carregando: false });
              store.carregarScans(docs);
            },
            error: (e) => {
              patchState(store, { carregando: false });
              notify.erro(e);
            },
          });
          clientesApi.fnrhCliente(store.refs()!.cliente().id).subscribe({
            next: (f) => patchState(store, { fichas: f }),
            error: () => undefined,
          });    },
    onDestroy(store) {
      
      for (const url of store.scans().values()) URL.revokeObjectURL(url);
          const ampliado = store.ampliado();
          if (ampliado && !ampliado.startsWith('blob:shared')) URL.revokeObjectURL(ampliado);    },
  }),
);
export type DocumentosModalStore = InstanceType<typeof DocumentosModalStore>;
