// Widget da Maria (ElevenLabs ConvAI) — NgRx SignalStore (padrão do projeto).
import { inject } from '@angular/core';
import { signalStore, withHooks, withMethods, withProps } from '@ngrx/signals';
import { MariaService } from '@core/services/maria.service';

interface CallEventDetail {
  config: {
    clientTools?: Record<string, (p: unknown) => Promise<string | object>>;
    signedUrl?: string;
    dynamicVariables?: Record<string, string>;
  };
}

export const MariaWidgetStore = signalStore(
  withProps(() => ({
    m: inject(MariaService),
    /** Handler bound do evento `call` — guardado p/ remoção no destroy. */
    onCall: null as ((ev: Event) => void) | null,
  })),

  withProps((store) => ({
    get varsJson(): string {
      return JSON.stringify({ funcionario: store.m.funcionario });
    },
  })),

  withMethods((store) => ({
    /** O evento `call` dispara quando o usuário inicia a conversa — o config
     *  da sessão é mutável aqui: injetamos signed_url fresca + clientTools
     *  (JWT real do funcionário) e já repomos o cache pra próxima chamada. */
    aoIniciarChamada(ev: Event): void {
      const cfg = (ev as CustomEvent<CallEventDetail>).detail?.config;
      if (cfg) {
        cfg.clientTools = store.m.clientTools();
        const url = store.m.signedUrl();
        if (url) cfg.signedUrl = url;
        cfg.dynamicVariables = { funcionario: store.m.funcionario };
      }
      void store.m.preparar(); // signed_url é descartável — repõe p/ próxima
    },

    chaves(resumo: Record<string, unknown>): string[] {
      return Object.keys(resumo)
        .filter((k) => k !== 'idacao')
        .slice(0, 8);
    },

    rotuloAcao(acao: string): string {
      return acao.replace(/^preparar_/, '').replace(/_/g, ' ');
    },

    rotuloCampo(k: string): string {
      return k.replace(/_/g, ' ');
    },
  })),

  withHooks({
    onInit(store): void {
      // `elevenlabs-convai:call` borbulha do shadow pro document — escutar
      // aqui dispensa viewChild e não depende de quando o bundle define o
      // elemento (':' no nome inviabiliza o event binding do template).
      store.onCall = (ev: Event) => store['aoIniciarChamada'](ev);
      document.addEventListener('elevenlabs-convai:call', store.onCall);
      // Bundle do widget (~self-contained) só carrega junto do shell logado.
      void import('@elevenlabs/convai-widget-embed').catch((e: unknown) => {
        store.m.erro.set(`widget maria indisponível: ${e instanceof Error ? e.message : 'erro'}`);
      });
      void store.m.preparar();
    },
    onDestroy(store): void {
      if (store.onCall) document.removeEventListener('elevenlabs-convai:call', store.onCall);
      store.m.recusar();
    },
  }),
);
