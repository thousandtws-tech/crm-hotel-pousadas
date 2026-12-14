import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-ia-sheet',
  imports: [MatButtonModule, MatIconModule],
  host: { class: 'ia-sheet' },
  template: `
    <header>
      <div><p class="eyebrow">{{ categoria() }}</p><h2>{{ titulo() }}</h2><p>{{ descricao() }}</p></div>
      <button mat-icon-button type="button" [attr.aria-label]="rotuloFechar()" (click)="fechar.emit()">
        <mat-icon aria-hidden="true">close</mat-icon>
      </button>
    </header>
    <ng-content select="[ia-sheet-nav]" />
    <div class="corpo"><ng-content /></div>
  `,
  styles: [`
    :host { display: flex; flex-direction: column; min-width: 0; max-height: min(85dvh,820px); background: var(--bg-card,#fff); color: var(--tx,#101828); }
    header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex: none; border-bottom: 1px solid var(--bd,#e4e7ec); padding: 19px clamp(16px,4vw,26px) 15px; }
    h2 { margin: 0; font-size: clamp(1.15rem,3vw,1.45rem); letter-spacing: -.025em; }
    p { margin: 5px 0 0; font-size: .88rem; color: var(--tx-sec,#475467); }
    p.eyebrow { margin: 0 0 5px; font-size: .72rem; font-weight: 700; letter-spacing: .11em; text-transform: uppercase; }
    .corpo { min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 15px clamp(16px,4vw,26px) max(20px,env(safe-area-inset-bottom)); }
    @media (max-width:760px) { header { padding-top: 15px; } }
  `],
})
export class IaSheetComponent {
  readonly categoria = input('Chat IA');
  readonly titulo = input.required<string>();
  readonly descricao = input.required<string>();
  readonly rotuloFechar = input('Fechar');
  readonly fechar = output<void>();
}
