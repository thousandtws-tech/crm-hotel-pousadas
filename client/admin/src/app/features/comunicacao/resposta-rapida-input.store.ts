// Textarea com expansão de respostas rápidas — NgRx SignalStore.
// Digitar '/atalho' abre o menu filtrado (setas navegam, Enter/Tab
// confirma, Esc fecha). O texto substitui o token '/consulta' e o
// atendente revisa antes de enviar. Signals do componente são ligados
// uma vez via `vincular` no construtor.
import { computed, signal } from '@angular/core';
import type { ElementRef, InputSignal, ModelSignal, Signal } from '@angular/core';
import { patchState, signalStore, withMethods, withProps, withState } from '@ngrx/signals';
import { RespostaRapida } from '@core/models/comunicacao.models';

interface RRState {
  menuAberto: boolean;
  indice: number;
  /** Token '/consulta' em edição — posições no valor atual. */
  token: { ini: number; fim: number } | null;
  consulta: string;
}

export interface RRRefs {
  texto: ModelSignal<string>;
  respostas: InputSignal<RespostaRapida[]>;
  ta: Signal<ElementRef<HTMLTextAreaElement> | undefined>;
}

export const RespostaRapidaInputStore = signalStore(
  withState<RRState>({ menuAberto: false, indice: 0, token: null, consulta: '' }),

  withProps(() => ({
    /** Sugestões filtradas — criada de verdade em `vincular` (depende do input). */
    sugestoes: signal<RespostaRapida[]>([]).asReadonly(),
    ativoDesc: signal<string | null>(null).asReadonly(),
  })),

  withMethods((store) => {
    let refs: RRRefs | null = null;

    const fechar = (): void =>
      patchState(store, { menuAberto: false, token: null, consulta: '' });

    /** '/xyz' conta como token só no início de uma palavra (evita disparar
     *  em datas, URLs ou frações digitadas no meio do texto). */
    const avaliar = (caret: number): void => {
      if (!refs) return;
      const antes = refs.texto().slice(0, caret);
      const m = /(?:^|\s)\/([a-zA-Z0-9_-]*)$/.exec(antes);
      if (!m) {
        fechar();
        return;
      }
      patchState(store, {
        token: { ini: caret - m[1].length - 1, fim: caret },
        consulta: m[1].toLowerCase(),
        indice: 0,
        menuAberto: true,
      });
    };

    return {
      /** Liga os signals do componente ao store — chamar no construtor. */
      vincular(r: RRRefs): void {
        refs = r;
        store.sugestoes = computed(() => {
          const q = store.consulta().toLowerCase();
          return r
            .respostas()
            .filter((x) => x.ativo)
            .filter((x) => !q || x.atalho.includes(q) || x.titulo.toLowerCase().includes(q))
            .slice(0, 8);
        });
        store.ativoDesc = computed(() =>
          store.menuAberto() && store.sugestoes().length
            ? `rr-op-${store.sugestoes()[store.indice()]?.id}`
            : null,
        );
      },

      fecharMenu(): void {
        patchState(store, { menuAberto: false });
      },

      digitar(e: Event): void {
        const el = e.target as HTMLTextAreaElement;
        refs?.texto.set(el.value);
        avaliar(el.selectionStart);
      },

      tecla(e: KeyboardEvent): void {
        if (!store.menuAberto()) return;
        const n = store.sugestoes().length;
        if (e.key === 'Escape') {
          fechar();
          e.preventDefault();
        } else if (e.key === 'ArrowDown' && n > 0) {
          patchState(store, { indice: (store.indice() + 1) % n });
          e.preventDefault();
        } else if (e.key === 'ArrowUp' && n > 0) {
          patchState(store, { indice: (store.indice() - 1 + n) % n });
          e.preventDefault();
        } else if ((e.key === 'Enter' || e.key === 'Tab') && n > 0) {
          this.escolher(store.sugestoes()[store.indice()]);
          e.preventDefault();
        }
      },

      escolher(r: RespostaRapida): void {
        const t = store.token();
        const el = refs?.ta()?.nativeElement;
        if (!t || !el || !refs) return;
        const v = refs.texto();
        const nova = v.slice(0, t.ini) + r.texto + ' ' + v.slice(t.fim);
        refs.texto.set(nova);
        el.value = nova;
        fechar();
        const pos = t.ini + r.texto.length + 1;
        el.focus();
        el.setSelectionRange(pos, pos);
      },
    };
  }),
);
