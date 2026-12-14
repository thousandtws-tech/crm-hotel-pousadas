import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

interface SecaoIntegracao {
  id: string;
  rotulo: string;
  icone: string;
}

@Component({
  selector: 'app-integracao-navegacao',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    <nav aria-label="Seções da integração">
      <p class="rotulo">Nesta integração</p>
      <ul>
        @for (secao of secoes(); track secao.id) {
          @if (!ocultas().includes(secao.id)) {
            <li>
              <button
                type="button"
                [attr.aria-controls]="'integracao-secao-' + secao.id"
                (click)="irPara(secao.id)"
              >
                <mat-icon aria-hidden="true">{{ secao.icone }}</mat-icon>
                <span>{{ secao.rotulo }}</span>
                <mat-icon class="seta" aria-hidden="true">arrow_forward</mat-icon>
              </button>
            </li>
          }
        }
      </ul>
    </nav>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    nav {
      background: #fff;
      border: 1px solid #dbe6ed;
      border-radius: 14px;
      padding: 12px;
    }
    .rotulo {
      margin: 0 0 8px;
      padding-inline: 8px;
      color: #455d70;
      font-size: 0.72rem;
      letter-spacing: 0.08em;
      font-weight: 750;
      text-transform: uppercase;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 2px;
    }
    button {
      display: flex;
      align-items: center;
      gap: 9px;
      text-align: left;
      width: 100%;
      min-height: 44px;
      padding: 7px 8px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: #213e51;
      font: inherit;
      font-size: 0.87rem;
      font-weight: 600;
    }
    button:hover {
      background: #ecf5f8;
      color: #07566b;
    }
    button:focus-visible {
      outline: 2px solid #176b83;
      outline-offset: 1px;
    }
    mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: #176b83;
    }
    .seta {
      margin-left: auto;
      font-size: 15px;
      width: 15px;
      height: 15px;
    }
    @media (max-width: 1050px) {
      ul {
        grid-template-columns: repeat(auto-fit, minmax(min(147px, 100%), 1fr));
        gap: 4px;
      }
      button {
        background: #f3f7fa;
      }
    }
  `,
})
export class IntegracaoNavegacaoComponent {
  private readonly document = inject(DOCUMENT);
  readonly secoes = input.required<readonly SecaoIntegracao[]>();
  readonly ocultas = input<readonly string[]>([]);

  protected irPara(id: string): void {
    const titulo = this.document.getElementById('integracao-secao-' + id);
    titulo?.focus({ preventScroll: true });
    titulo?.scrollIntoView({ block: 'start' });
  }
}
