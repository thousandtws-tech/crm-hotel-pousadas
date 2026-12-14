// UI de cafe — template, estilos e bindings. A lógica vive em cafe.store.ts.
import { Component, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { DateInputComponent } from '@shared/components/date-input/date-input.component';
import { LoaderComponent } from '@shared/loaders';
import { BottomSheetComponent } from '@shared/components/bottom-sheet/bottom-sheet.component';
import { CafeQuadroItem } from '@core/models/cafe.models';
import { CafeStore } from './cafe.store';

@Component({
  selector: 'app-cafe',
  imports: [MatIconModule, DateInputComponent, LoaderComponent, BottomSheetComponent],
  templateUrl: './cafe.component.html',
  styleUrl: './cafe.component.css',
})
export class CafeComponent extends CafeStore {
  protected readonly presencaConfirmada = signal<{
    data: string;
    reservaId: number;
    servidos: number;
    total: number;
  } | null>(null);

  protected readonly sheet = signal<{
    acao: 'marcar' | 'desfazer';
    reserva: CafeQuadroItem;
    data: string;
  } | null>(null);

  protected revisarPresenca(reserva: CafeQuadroItem, acao: 'marcar' | 'desfazer'): void {
    if (this.ocupando() || this.sheet()) return;
    this.presencaConfirmada.set(null);
    this.erroPresenca.set(null);
    this.qtd.set(reserva.quantidade_hospedes);
    this.sheet.set({ acao, reserva, data: this.dia() });
  }

  override mudarDia(d: number): void {
    this.presencaConfirmada.set(null);
    super.mudarDia(d);
  }

  override definirDia(v: string): void {
    if (v && v !== this.dia()) this.presencaConfirmada.set(null);
    super.definirDia(v);
  }

  override hoje(): void {
    if (!this.ehHoje()) this.presencaConfirmada.set(null);
    super.hoje();
  }

  protected cancelarRevisao(): void {
    if (!this.ocupando()) this.sheet.set(null);
  }

  protected salvarRevisao(): void {
    const alvo = this.sheet();
    if (!alvo || this.ocupando() || alvo.data !== this.dia()) return;
    const atual = this.quadro().find((r) => r.idreserva === alvo.reserva.idreserva);
    if (!atual || atual.presenca_id !== alvo.reserva.presenca_id || atual.quantidade_hospedes !== alvo.reserva.quantidade_hospedes) {
      this.erroPresenca.set('A reserva mudou enquanto este painel estava aberto. Feche e confira a lista antes de tentar de novo.');
      return;
    }
    const concluir = () => this.sheet.set(null);
    if (alvo.acao === 'desfazer') {
      this.desmarcar(alvo.reserva, concluir);
      return;
    }
    const servidos = this.qtd();
    this.confirmar(alvo.reserva, alvo.data, () => {
      concluir();
      this.presencaConfirmada.set({
        data: alvo.data,
        reservaId: alvo.reserva.idreserva,
        servidos,
        total: alvo.reserva.quantidade_hospedes,
      });
    });
  }
}
