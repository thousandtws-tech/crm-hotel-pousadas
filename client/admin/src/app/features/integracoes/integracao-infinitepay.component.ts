import { afterRenderEffect, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import {
  InfiniteApi,
  InfinitepayComponent,
  type Config,
} from '../../modules/infinitepay.component';
import { IntegracaoNavegacaoComponent } from './integracao-navegacao.component';

@Component({
  selector: 'app-integracao-infinitepay',
  imports: [
    FormsModule,
    RouterLink,
    MatIconModule,
    IntegracaoNavegacaoComponent,
    InfinitepayComponent,
  ],
  templateUrl: './integracao-infinitepay.component.html',
  styleUrls: ['./integracao-infinitepay.component.css', './integracao-workspace.css'],
})
export class IntegracaoInfinitepayComponent {
  private readonly api = inject(InfiniteApi);
  readonly config = signal<Config | null>(null);
  readonly cofre = signal(false);
  apiKey = '';
  readonly chave = signal(false);
  readonly ativo = signal(false);
  readonly aviso = signal('');
  readonly ocupado = signal(false);
  readonly falhou = signal(false);
  readonly secoes = [
    { id: 'conta', rotulo: 'Conta', icone: 'key' },
    { id: 'checkout', rotulo: 'Checkout', icone: 'tune' },
    { id: 'cobrancas', rotulo: 'Cobranças', icone: 'receipt_long' },
  ];
  constructor() {
    const rota = inject(ActivatedRoute);
    if (rota.snapshot.fragment === 'integracao-secao-cobrancas') {
      afterRenderEffect(() => {
        if (this.config()) document.getElementById('integracao-secao-cobrancas')?.focus();
      });
    }
    this.carregar();
  }
  carregar() {
    this.falhou.set(false);
    this.api.config().subscribe({
      next: (r) => {
        this.config.set(r.config);
        this.chave.set(r.chave);
        this.cofre.set(r.cofre === true);
        this.ativo.set(r.config.ativo);
      },
      error: () => this.falhou.set(true),
    });
  }
  async salvar(c: Config, test: boolean) {
    if (this.ocupado()) return;
    const key = this.apiKey.trim();
    if (key && !this.cofre()) {
      this.aviso.set('Cofre de credenciais indisponível.');
      return;
    }
    const payload = key ? { ...c, api_key: key } : c;
    this.ocupado.set(true);
    this.aviso.set('');
    try {
      if (test) {
        const r = await firstValueFrom(this.api.test(payload));
        this.aviso.set(
          r.ok
            ? 'Formato válido. Nenhuma cobrança criada.'
            : 'Revise a InfiniteTag, a chave, os prazos e as URLs HTTPS.',
        );
        return;
      }
      await firstValueFrom(this.api.save(payload));
      if (key) {
        this.apiKey = '';
        this.chave.set(true);
      }
      this.ativo.set(c.ativo);
      this.aviso.set('Configuração salva.');
    } catch {
      this.aviso.set('Revise a configuração. Não foi possível salvar ou validar.');
    } finally {
      this.ocupado.set(false);
    }
  }
}
