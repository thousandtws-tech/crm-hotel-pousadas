// UI de comunicacao — template, estilos e bindings. A lógica vive em comunicacao.store.ts.
import { afterNextRender, Component, ElementRef, inject, Injector, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink } from '@angular/router';
import { BottomSheetComponent } from '@shared/components/bottom-sheet/bottom-sheet.component';
import { Atendimento } from '@core/models/comunicacao.models';
import { ComunicacaoStore } from './comunicacao.store';
import { RespostaRapidaInputComponent } from './resposta-rapida-input.component';
import { DataGridComponent } from '@shared/data-grid/data-grid.component';

@Component({
  selector: 'app-comunicacao',
  imports: [
    FormsModule,
    DatePipe,
    MatIconModule,
    MatMenuModule,
    RouterLink,
    BottomSheetComponent,
    RespostaRapidaInputComponent,
    DataGridComponent,
  ],
  templateUrl: './comunicacao.component.html',
  styleUrls: ['./comunicacao.component.css'],
})
export class ComunicacaoComponent extends ComunicacaoStore {
  private readonly injector = inject(Injector);
  private readonly tituloProtocolo = viewChild<ElementRef<HTMLElement>>('tituloAtend');
  private readonly buscaFila = viewChild<ElementRef<HTMLInputElement>>('busca');

  protected abrirProtocolo(a: Atendimento): void {
    this.abrirAtend(a);
    afterNextRender(() => this.tituloProtocolo()?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  protected voltarParaFila(): void {
    this.fecharAtend();
    afterNextRender(() => this.buscaFila()?.nativeElement.focus(), { injector: this.injector });
  }
}
