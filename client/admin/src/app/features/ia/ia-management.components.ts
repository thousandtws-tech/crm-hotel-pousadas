import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import type { IaAgente } from '@core/models';

export type IaManageSection = 'aprovacoes' | 'agentes' | 'automacoes' | 'conhecimento';

@Component({
  selector: 'app-ia-manage-nav',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav aria-label="Seções de gestão">
      @for (section of sections; track section.id) {
        <button mat-button type="button" [attr.aria-pressed]="active() === section.id" (click)="selectSection.emit(section.id)">
          {{ section.label }}
          @if (section.id === 'aprovacoes' && pending()) {
            <span class="count" [attr.aria-label]="pending() + ' pendentes'">{{ pending() }}</span>
          }
        </button>
      }
    </nav>
  `,
  styles: `
    :host { display:block; flex:none; border-bottom:1px solid var(--bd,#e4e7ec); background:var(--bg-card,#fff); }
    nav { display:flex; flex-wrap:wrap; gap:5px; padding:10px clamp(16px,4vw,26px); }
    button { font:inherit; font-size:.86rem; min-height:42px; border-radius:10px; }
    button[aria-pressed=true] { color:var(--brand-700,#3538cd); background:var(--brand-50,#eef4ff); font-weight:650; }
    button:focus-visible { outline:2px solid var(--brand-600,#444ce7); outline-offset:2px; }
    .count { margin-inline-start:4px; padding:2px 6px; border-radius:999px; background:var(--bg-alt,#f2f4f7); font-size:.72rem; }
  `,
})
export class IaManageNavComponent {
  readonly active = input.required<IaManageSection>();
  readonly pending = input(0);
  readonly selectSection = output<IaManageSection>();
  protected readonly sections: ReadonlyArray<{ id: IaManageSection; label: string }> = [
    { id: 'aprovacoes', label: 'Aprovações' },
    { id: 'agentes', label: 'Agentes' },
    { id: 'automacoes', label: 'Automações' },
    { id: 'conhecimento', label: 'Conhecimento' },
  ];
}

@Component({
  selector: 'app-ia-agent-card',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article [attr.aria-labelledby]="'ia-agent-'+agent().id">
      <header>
        <div class="identity"><h4 [id]="'ia-agent-'+agent().id">{{ agent().nome }}</h4>
          <p>{{ provider() }} @if (agent().modelo) { · {{ agent().modelo }} } · v{{ agent().versao || 1 }}</p></div>
        <span class="status" [class.enabled]="agent().ativo">{{ agent().ativo ? 'Ativo' : 'Inativo' }}</span>
      </header>
      @if (agent().descricao) { <p class="description">{{ agent().descricao }}</p> }
      <p>{{ agent().ferramentas.length }} {{ agent().ferramentas.length === 1 ? 'ferramenta' : 'ferramentas' }} @if (policy()) { · {{ policy() }} }</p>
      <footer>
        <button mat-stroked-button type="button" (click)="edit.emit()">Editar</button>
        <button mat-button type="button" (click)="toggle.emit()">{{ agent().ativo ? 'Desabilitar' : 'Habilitar' }}</button>
      </footer>
    </article>
  `,
  styles: `
    :host { display:block; min-width:0; }
    article { display:grid; gap:9px; height:100%; padding:14px; border:1px solid var(--bd,#e4e7ec); border-radius:14px; background:var(--bg-card,#fff); }
    header { display:flex; align-items:flex-start; gap:10px; justify-content:space-between; }
    .identity { min-width:0; }
    h4 { font-size:1rem; margin:0 0 4px; font-weight:700; overflow-wrap:anywhere; }
    p { margin:0; color:var(--tx-sec,#475467); font-size:.78rem; overflow-wrap:anywhere; }
    .description { color:var(--tx,#101828); font-size:.88rem; }
    .status { flex:none; border-radius:999px; padding:3px 8px; background:var(--bg-alt,#f2f4f7); color:var(--tx-sec,#475467); font-size:.73rem; }
    .status.enabled { background:var(--brand-50,#eef4ff); color:var(--brand-700,#3538cd); }
    footer { display:flex; flex-wrap:wrap; gap:6px; align-self:end; }
    button { font:inherit; font-size:.83rem; min-height:40px; }
    button:focus-visible { outline:2px solid var(--brand-600,#444ce7); outline-offset:2px; }
  `,
})
export class IaAgentCardComponent {
  readonly agent = input.required<IaAgente>();
  readonly provider = input.required<string>();
  readonly policy = input('');
  readonly edit = output<void>();
  readonly toggle = output<void>();
}
