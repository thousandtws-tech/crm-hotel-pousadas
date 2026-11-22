// Cell renderers Angular p/ AG Grid — estilos autossuficientes (as classes
// originais eram duplicadas por feature; aqui viram componentes únicos).
// Params sempre recebem a linha via função: (d: TRow) => valor.
import { Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ICellRendererAngularComp } from 'ag-grid-angular';
import { ICellRendererParams } from 'ag-grid-community';

export interface AcaoDef<T> {
  icone: string;
  titulo: string;
  onClick: (d: T) => void;
  /** Classe extra do botão — ex.: 'perigo' p/ ações destrutivas. */
  classe?: string;
}

/** Botões de ação no padrão `.acao-btn` (ícone Material). */
@Component({
  imports: [MatIconModule],
  template: `
    @for (a of itens; track a.icone + a.titulo) {
      <button
        type="button"
        class="dg-acao {{ a.classe ?? '' }}"
        [title]="a.titulo"
        [attr.aria-label]="a.titulo"
        (click)="executar($event, a)"
      >
        <mat-icon>{{ a.icone }}</mat-icon>
      </button>
    }
  `,
  styles: `
    :host { display:flex; align-items:center; gap:2px; height:100%; justify-content:center; }
    .dg-acao { display:inline-flex; align-items:center; justify-content:center;
      width:30px; height:30px; border:1px solid #d7e0e6; border-radius:6px;
      background:#fff; color:#5d6d7e; cursor:pointer; padding:0; }
    .dg-acao:hover { background:#eef4f7; color:#054054; }
    .dg-acao.perigo:hover { background:#fdecea; color:#b3261e; border-color:#f3c1bd; }
    .dg-acao mat-icon { font-size:18px; width:18px; height:18px; }
  `,
})
export class AcoesCell<T = unknown> implements ICellRendererAngularComp {
  protected itens: AcaoDef<T>[] = [];
  private dado!: T;

  agInit(params: ICellRendererParams<T> & { acoes: (d: T) => AcaoDef<T>[] }): void {
    this.dado = params.data as T;
    this.itens = params.acoes(this.dado);
  }
  refresh(): boolean {
    return false;
  }
  protected executar(ev: MouseEvent, a: AcaoDef<T>): void {
    ev.stopPropagation();
    a.onClick(this.dado);
  }
}

export interface StatusCellParams<T> {
  rotulo: (d: T) => string;
  /** Classes do chip — ex.: (d) => d.ativo ? 'ok' : 'off'. Mapeadas p/ dg-st-<x>. */
  tom: (d: T) => 'ok' | 'aviso' | 'erro' | 'neutro' | 'info';
  onClick?: (d: T) => void;
  title?: (d: T) => string;
}

/** Chip de status pill (verde/âmbar/vermelho/cinza/azul), opcionalmente clicável. */
@Component({
  template: `
    @if (acao) {
      <button type="button" class="dg-st dg-btn" [class]="tom" [title]="dica" (click)="clicar($event)">
        {{ texto }}
      </button>
    } @else {
      <span class="dg-st" [class]="tom">{{ texto }}</span>
    }
  `,
  styles: `
    :host { display:flex; align-items:center; height:100%; }
    .dg-st { padding:.18rem .6rem; border-radius:999px; font-size:.75rem; font-weight:600;
      white-space:nowrap; }
    .dg-st.ok { background:#e4f6e8; color:#146c2e; }
    .dg-st.aviso { background:#fdf3d7; color:#8a6200; }
    .dg-st.erro { background:#fdecea; color:#b3261e; }
    .dg-st.info { background:#e3f0f7; color:#0b5478; }
    .dg-st.neutro { background:#eceff1; color:#546e7a; }
    .dg-btn { border:none; cursor:pointer; }
    .dg-btn:hover { filter:brightness(.96); }
  `,
})
export class StatusChipCell<T = unknown> implements ICellRendererAngularComp {
  protected texto = '';
  protected tom = 'neutro';
  protected dica = '';
  protected acao: ((d: T) => void) | null = null;
  private dado!: T;

  agInit(params: ICellRendererParams<T> & StatusCellParams<T>): void {
    this.dado = params.data as T;
    this.texto = params.rotulo(this.dado);
    this.tom = params.tom(this.dado);
    this.dica = params.title?.(this.dado) ?? '';
    this.acao = params.onClick ?? null;
  }
  refresh(): boolean {
    return false;
  }
  protected clicar(ev: MouseEvent): void {
    ev.stopPropagation();
    this.acao?.(this.dado);
  }
}

export interface LinhaPrincipal<T> {
  foto?: (d: T) => string | null | undefined;
  iniciais?: (d: T) => string;
  titulo: (d: T) => string;
  subtitulo?: (d: T) => string;
}

/** Avatar (foto ou iniciais) + título forte + subtítulo — célula "quem". */
@Component({
  template: `
    <span class="dg-avatar">
      @if (url) {
        <img loading="lazy" decoding="async" [src]="url" alt="" />
      } @else {
        <span class="dg-iniciais">{{ letras }}</span>
      }
    </span>
    <span class="dg-txt">
      <strong>{{ titulo }}</strong>
      @if (sub) {
        <small>{{ sub }}</small>
      }
    </span>
  `,
  styles: `
    :host { display:flex; align-items:center; gap:.6rem; height:100%; min-width:0; }
    .dg-avatar { display:inline-flex; align-items:center; justify-content:center;
      width:34px; height:34px; border-radius:50%; overflow:hidden; flex-shrink:0;
      background:#054054; color:#fff; font-size:.72rem; font-weight:700; }
    .dg-avatar img { width:100%; height:100%; object-fit:cover; }
    .dg-txt { display:flex; flex-direction:column; min-width:0; line-height:1.2; }
    .dg-txt strong { font-size:.85rem; color:#1c313a; white-space:nowrap;
      overflow:hidden; text-overflow:ellipsis; }
    .dg-txt small { font-size:.74rem; color:#78909c; white-space:nowrap;
      overflow:hidden; text-overflow:ellipsis; }
  `,
})
export class AvatarNomeCell<T = unknown> implements ICellRendererAngularComp {
  protected url: string | null = null;
  protected letras = '';
  protected titulo = '';
  protected sub = '';

  agInit(params: ICellRendererParams<T> & LinhaPrincipal<T>): void {
    const d = params.data as T;
    this.url = params.foto?.(d) ?? null;
    this.letras = params.iniciais?.(d) ?? '';
    this.titulo = params.titulo(d);
    this.sub = params.subtitulo?.(d) ?? '';
  }
  refresh(): boolean {
    return false;
  }
}

export interface TagOuTextoParams<T> {
  /** Se true, mostra tag com ícone (ex.: "Via site"); senão texto mono. */
  tag: (d: T) => boolean;
  icone: string;
  textoTag: string;
  texto: (d: T) => string;
}

/** Alterna entre uma tag com ícone e texto monoespaçado. */
@Component({
  imports: [MatIconModule],
  template: `
    @if (mostrarTag) {
      <span class="dg-tag" [title]="titleTag"><mat-icon>{{ icone }}</mat-icon> {{ textoTag }}</span>
    } @else {
      <span class="dg-mono">{{ texto }}</span>
    }
  `,
  styles: `
    :host { display:flex; align-items:center; height:100%; }
    .dg-tag { display:inline-flex; align-items:center; gap:.25rem; padding:.15rem .55rem;
      border-radius:999px; background:#e3f0f7; color:#0b5478; font-size:.72rem;
      font-weight:600; }
    .dg-tag mat-icon { font-size:14px; width:14px; height:14px; }
    .dg-mono { font-family:'Roboto Mono',monospace; font-size:.82rem; color:#455a64; }
  `,
})
export class TagOuTextoCell<T = unknown> implements ICellRendererAngularComp {
  protected mostrarTag = false;
  protected icone = '';
  protected textoTag = '';
  protected titleTag = '';
  protected texto = '';

  agInit(params: ICellRendererParams<T> & TagOuTextoParams<T>): void {
    const d = params.data as T;
    this.mostrarTag = params.tag(d);
    this.icone = params.icone;
    this.textoTag = params.textoTag;
    this.titleTag = params.textoTag;
    this.texto = params.texto(d);
  }
  refresh(): boolean {
    return false;
  }
}
