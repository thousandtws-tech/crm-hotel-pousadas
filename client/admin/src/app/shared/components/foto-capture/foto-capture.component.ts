// UI de foto-capture — template, estilos e bindings. A lógica vive em foto-capture.store.ts.
import { Component, ElementRef, input, output, viewChild } from '@angular/core';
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
  override readonly modo = input<ModoCaptura>('rosto');
  override readonly confirmada = output<Blob>();
  override readonly cancelada = output<void>();
  protected override readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
}
