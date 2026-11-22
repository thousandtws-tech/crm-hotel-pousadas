// UI de foto-capture — template, estilos e bindings. A lógica vive em foto-capture.store.ts.
import { Component, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { FotoCaptureStore, type ModoCaptura } from './foto-capture.store';

@Component({
  selector: 'app-foto-capture',
  imports: [MatIconModule, MatProgressSpinnerModule],
  providers: [FotoCaptureStore],
  templateUrl: './foto-capture.component.html',
  styleUrl: './foto-capture.component.css',
})
export class FotoCaptureComponent {
  protected readonly store = inject(FotoCaptureStore);
  /** 'rosto' (padrão — retrato do hóspede) ou 'documento' (scan de ID). */
  readonly modo = input<ModoCaptura>('rosto');
  /** Foto/scan confirmado — JPEG pronto para upload. */
  readonly confirmada = output<Blob>();
  readonly cancelada = output<void>();
  protected readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');

  constructor() {
    this.store.vincular({
      modo: this.modo,
      confirmada: this.confirmada,
      cancelada: this.cancelada,
      video: this.video,
    });
    void this.store.iniciar();
  }
}
