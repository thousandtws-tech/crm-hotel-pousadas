import { Component, effect, inject, input, signal } from '@angular/core';
import { ClientesApi } from '@core/api/clientes.api';

@Component({
  selector: 'app-foto-cliente',
  template: `
    @if (url(); as foto) {
      <img [src]="foto" alt="" decoding="async" (error)="url.set(null)" />
    } @else {
      <ng-content />
    }
  `,
  styles: `
    :host { display: inline-grid; place-items: center; width: 100%; height: 100%; }
    img { width: 100%; height: 100%; object-fit: cover; }
  `,
})
export class FotoClienteComponent {
  readonly idCliente = input.required<number>();
  protected readonly url = signal<string | null>(null);
  private readonly api = inject(ClientesApi);

  constructor() {
    effect((limpar) => {
      const id = this.idCliente();
      this.url.set(null);
      let objectUrl: string | undefined;
      const consulta = this.api.fotoCliente(id).subscribe({
        next: (blob) => {
          if (!blob.size || !blob.type.startsWith('image/')) return;
          objectUrl = URL.createObjectURL(blob);
          this.url.set(objectUrl);
        },
        error: () => undefined,
      });
      limpar(() => {
        consulta.unsubscribe();
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      });
    });
  }
}
