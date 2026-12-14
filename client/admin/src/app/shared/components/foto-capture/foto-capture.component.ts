// UI de foto-capture — template, estilos e bindings. A lógica vive em foto-capture.store.ts.
import { Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { FotoCaptureStore, type ModoCaptura } from './foto-capture.store';
import { LoaderComponent } from '@shared/loaders';

@Component({
  selector: 'app-foto-capture',
  imports: [MatIconModule, LoaderComponent],
  templateUrl: './foto-capture.component.html',
  styleUrl: './foto-capture.component.css',
})
export class FotoCaptureComponent extends FotoCaptureStore {
  readonly emDialogo = input(false);
  readonly statusPassaporte = input('');
  readonly identidade = input(false);
  readonly statusIdentidade = input('');
  readonly repetirIdentidade = input(false);
  readonly videoIdentidade = output<HTMLVideoElement>();
  readonly identidadeManual = output<void>();
  protected readonly capturaManual = signal(false);
  readonly repetirPassaporte = input(false);
  readonly videoPassaporte = output<HTMLVideoElement>();
  override readonly passaporte = input(false);
  override readonly modo = input<ModoCaptura>('rosto');
  override readonly confirmada = output<Blob>();
  override readonly cancelada = output<void>();
  protected override readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');

  protected capturarIdentidadeManual(): void {
    this.capturaManual.set(true);
    this.identidadeManual.emit();
    this.capturar();
  }

  protected emitirVideoIdentidade(): void {
    const video = this.video()?.nativeElement;
    if (this.identidade() && !this.capturaManual() && video?.videoWidth) this.videoIdentidade.emit(video);
  }

  protected emitirVideoPassaporte(): void {
    const video = this.video()?.nativeElement;
    if (this.passaporte() && video?.videoWidth) this.videoPassaporte.emit(video);
  }
}
