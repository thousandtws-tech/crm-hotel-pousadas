// Captura de foto/scan via webcam — NgRx SignalStore (padrão do projeto).
// Signals do componente são ligados via `vincular` no construtor; o
// componente inicia a câmera chamando `iniciar()` e o hook onDestroy
// garante o teardown.
import { computed } from '@angular/core';
import type { ElementRef, InputSignal, OutputEmitterRef, Signal } from '@angular/core';
import { patchState, signalStore, withHooks, withMethods, withProps, withState } from '@ngrx/signals';

type EstadoCam = 'iniciando' | 'ativa' | 'capturada' | 'erro';
export type ModoCaptura = 'rosto' | 'documento';

const LADO_FOTO = 640;
const LARGURA_SCAN = 1600;
/** Proporção de cartão de identificação (CR80: 85,6 × 54 mm). */
const RATIO_DOC = 1.586;
const QUALIDADE_JPEG = 0.85;

export interface FotoCaptureRefs {
  modo: InputSignal<ModoCaptura>;
  confirmada: OutputEmitterRef<Blob>;
  cancelada: OutputEmitterRef<void>;
  video: Signal<ElementRef<HTMLVideoElement> | undefined>;
}

interface FotoState {
  estado: EstadoCam;
  erroMsg: string;
  preview: string | null;
}

export const FotoCaptureStore = signalStore(
  withState<FotoState>({ estado: 'iniciando', erroMsg: '', preview: null }),

  withProps(() => ({
    /** Título do modal — criado de verdade em `vincular` (depende do modo). */
    titulo: computed(() => 'Foto do cliente'),
  })),

  withMethods((store) => {
    let refs: FotoCaptureRefs | null = null;
    let stream: MediaStream | null = null;
    let blob: Blob | null = null;

    const liberarPreview = (): void => {
      const url = store.preview();
      if (url) URL.revokeObjectURL(url);
      patchState(store, { preview: null });
    };

    const pararCamera = (): void => {
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      liberarPreview();
    };

    const mensagemErro = (e: unknown): string => {
      const nome = e instanceof DOMException ? e.name : '';
      if (nome === 'NotAllowedError') {
        return 'Permissão de câmera negada. Libere o acesso no navegador e tente novamente.';
      }
      if (nome === 'NotFoundError') {
        return 'Nenhuma câmera encontrada neste computador.';
      }
      if (nome === 'NotReadableError') {
        return 'A câmera está em uso por outro aplicativo.';
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        return 'Este navegador/contexto não suporta câmera (requer HTTPS ou localhost).';
      }
      return 'Não foi possível acessar a câmera.';
    };

    return {
      vincular(r: FotoCaptureRefs): void {
        refs = r;
        store.titulo = computed(() =>
          r.modo() === 'documento' ? 'Digitalizar documento' : 'Foto do cliente',
        );
      },

      pararCamera,

      async iniciar(): Promise<void> {
        patchState(store, { estado: 'iniciando', erroMsg: '' });
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
          const el = refs?.video()?.nativeElement;
          if (el) el.srcObject = stream;
          patchState(store, { estado: 'ativa' });
        } catch (e) {
          stream = null;
          patchState(store, { erroMsg: mensagemErro(e), estado: 'erro' });
        }
      },

      capturar(): void {
        const v = refs?.video()?.nativeElement;
        if (!v || !v.videoWidth || !v.videoHeight) return;
        const doc = refs?.modo() === 'documento';
        const ratio = doc ? RATIO_DOC : 1;
        // Maior recorte central com a proporção alvo do modo.
        let cw = v.videoWidth;
        let ch = v.videoHeight;
        if (cw / ch > ratio) cw = Math.round(ch * ratio);
        else ch = Math.round(cw / ratio);
        const sx = (v.videoWidth - cw) / 2;
        const sy = (v.videoHeight - ch) / 2;
        const outW = doc ? Math.min(cw, LARGURA_SCAN) : Math.min(LADO_FOTO, cw);
        const outH = Math.round(outW / ratio);
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        if (!doc) {
          // Espelha como o preview (selfie) para não confundir o operador.
          ctx.translate(outW, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(v, sx, sy, cw, ch, 0, 0, outW, outH);
        canvas.toBlob(
          (b) => {
            if (!b) return;
            blob = b;
            liberarPreview();
            patchState(store, { preview: URL.createObjectURL(b), estado: 'capturada' });
          },
          'image/jpeg',
          QUALIDADE_JPEG,
        );
      },

      refazer(): void {
        blob = null;
        liberarPreview();
        patchState(store, { estado: 'ativa' });
      },

      usar(): void {
        const b = blob;
        if (b) refs?.confirmada.emit(b);
      },

      cancelar(): void {
        refs?.cancelada.emit();
      },
    };
  }),

  withHooks({
    onDestroy: (store) => store['pararCamera'](),
  }),
);
