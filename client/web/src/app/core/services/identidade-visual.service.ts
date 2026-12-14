import { HttpClient } from '@angular/common/http';
import { DOCUMENT, Injectable, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, of, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { API_URL } from '../config/api-url';
import { HOTEL_CONFIG } from '../config/hotel-config';

interface IdentidadePublica {
  nome: string | null;
  primaria: string | null;
  secundaria: string | null;
  destaque: string | null;
  logo_versao: number | null;
  aparencia?: { fundo_cartoes?: string | null; borda_cartoes?: string | null };
}

@Injectable({ providedIn: 'root' })
export class IdentidadeVisualService {
  private readonly documento = inject(DOCUMENT);
  private readonly api = inject(API_URL);
  private readonly identidade = toSignal(
    inject(HttpClient).get<IdentidadePublica>(`${this.api}/publico/identidade`)
      .pipe(timeout(3000), catchError(() => of(null))),
    { initialValue: null },
  );
  private readonly logoFalhou = signal(false);
  readonly configuracao = this.identidade;
  readonly nome = computed(() => this.identidade()?.nome || HOTEL_CONFIG.name);
  readonly logoPersonalizada = computed(() => !!this.identidade()?.logo_versao && !this.logoFalhou());
  readonly logo = computed(() => this.logoPersonalizada()
    ? `${environment.apiUrl}/publico/identidade/logo?v=${this.identidade()?.logo_versao}`
    : '/logo.svg');

  constructor() {
    effect(() => {
      const configuracao = this.identidade();
      if (!configuracao) return;
      const estilo = this.documento.documentElement.style;
      for (const tom of ['primaria', 'secundaria', 'destaque'] as const) {
        const cor = configuracao[tom];
        if (cor && /^#[0-9a-f]{6}$/i.test(cor)) {
          estilo.setProperty('--identidade-' + tom, cor);
          if (tom === 'destaque') estilo.setProperty('--identidade-sobre-destaque', textoSobreCor(cor));
        }
      }
      const titulo = this.documento.title;
      if (titulo.includes(HOTEL_CONFIG.name)) {
        this.documento.title = titulo.replaceAll(HOTEL_CONFIG.name, this.nome());
      }
    });
  }

  usarLogoPadrao(): void {
    this.logoFalhou.set(true);
  }
}

function textoSobreCor(cor: string): string {
  const canais = [1, 3, 5].map((posicao) => {
    const canal = Number.parseInt(cor.slice(posicao, posicao + 2), 16) / 255;
    return canal <= 0.04045 ? canal / 12.92 : ((canal + 0.055) / 1.055) ** 2.4;
  });
  const luminancia = canais[0] * 0.2126 + canais[1] * 0.7152 + canais[2] * 0.0722;
  return 1.05 / (luminancia + 0.05) >= 4.5 ? '#fff' : '#000';
}
