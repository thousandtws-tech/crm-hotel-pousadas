import { Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-suprimentos',
  imports: [MatIconModule, RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <header class="sup-head">
      <h2>Suprimentos</h2>
      <nav aria-label="Áreas de suprimentos">
        @for (area of areas; track area.rota) {
          <a
            [routerLink]="area.rota"
            routerLinkActive="atual"
            [routerLinkActiveOptions]="opcoesRota"
            ariaCurrentWhenActive="page"
          >
            <mat-icon aria-hidden="true">{{ area.icone }}</mat-icon>
            {{ area.rotulo }}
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
    .sup-head {
      margin-bottom: 16px;
    }
    .sup-head h2 {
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
      background: #fff;
      border: 1px solid #d8e5ea;
      border-radius: 12px;
    }
    nav a {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 40px;
      padding: 8px 12px;
      border-radius: 8px;
      color: #365461;
      text-decoration: none;
      font-size: 0.875rem;
      font-weight: 600;
    }
    nav a:hover {
      background: #f1f6f7;
    }
    nav a.atual {
      background: #e6f0f3;
      color: #054054;
      box-shadow: inset 0 0 0 1px #bed7df;
    }
    nav a:focus-visible {
      outline: 2px solid #17647c;
      outline-offset: 1px;
    }
    nav mat-icon {
      width: 18px;
      height: 18px;
      font-size: 18px;
    }
    @media (max-width: 540px) {
      nav {
        width: 100%;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
  `,
})
export class SuprimentosComponent {
  protected readonly opcoesRota = {
    paths: 'exact',
    queryParams: 'ignored',
    matrixParams: 'ignored',
    fragment: 'ignored',
  } as const;
  protected readonly areas = [
    { rota: '/suprimentos', rotulo: 'Visão geral', icone: 'dashboard' },
    { rota: '/suprimentos/estoque', rotulo: 'Estoque', icone: 'inventory_2' },
    { rota: '/suprimentos/quartos', rotulo: 'Estoque por quarto', icone: 'meeting_room' },
    { rota: '/suprimentos/insumos', rotulo: 'Insumos', icone: 'science' },
    { rota: '/suprimentos/compras', rotulo: 'Compras', icone: 'shopping_cart' },
  ];
}
