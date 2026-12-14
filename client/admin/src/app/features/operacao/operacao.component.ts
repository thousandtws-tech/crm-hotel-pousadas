import { Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-operacao',
  imports: [MatIconModule, RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <header>
      <h2>Operação</h2>
      <nav aria-label="Áreas de operação">
        @for (area of areas; track area.rota) {
          <a [routerLink]="area.rota" routerLinkActive="atual" ariaCurrentWhenActive="page">
            <mat-icon aria-hidden="true">{{ area.icone }}</mat-icon>
            {{ area.nome }}
          </a>
        }
      </nav>
    </header>
    <router-outlet />
  `,
  styles: `
    :host {
      display: block;
    }
    header {
      margin: 0 0 16px;
    }
    h2 {
      margin: 0 0 12px;
      color: #054054;
      font-size: 1.5rem;
      font-weight: 600;
    }
    nav {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      padding: 4px;
      width: fit-content;
      max-width: 100%;
      border: 1px solid #d8e5ea;
      border-radius: 12px;
      background: #fff;
    }
    a {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      padding: 8px 12px;
      border-radius: 8px;
      color: #365461;
      text-decoration: none;
      font-size: 0.875rem;
      font-weight: 600;
    }
    a:hover {
      background: #f1f6f7;
    }
    a.atual {
      background: #e6f0f3;
      color: #054054;
      box-shadow: inset 0 0 0 1px #bed7df;
    }
    a:focus-visible {
      outline: 2px solid #17647c;
      outline-offset: 1px;
    }
    mat-icon {
      width: 18px;
      height: 18px;
      font-size: 18px;
    }
    @media (max-width: 540px) {
      nav {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        width: 100%;
      }
      a {
        padding-inline: 2px;
        gap: 4px;
        font-size: 0.8125rem;
      }
      mat-icon {
        display: none;
      }
    }
  `,
})
export class OperacaoComponent {
  protected readonly areas = [
    { rota: 'governanca', nome: 'Governança', icone: 'cleaning_services' },
    { rota: 'manutencao', nome: 'Manutenção', icone: 'build' },
    { rota: 'escalas', nome: 'Escalas', icone: 'schedule' },
  ];
}
