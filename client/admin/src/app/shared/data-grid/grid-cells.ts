// Cell renderers Angular p/ AG Grid — estilos autossuficientes (as classes
// originais eram duplicadas por feature; aqui viram componentes únicos).
// Params sempre recebem a linha via função: (d: TRow) => valor.

/** dd/MM/yy (data ISO ou Date). */
export function fmtDataGrid(v: string | null | undefined): string {
  if (!v) return '—';
  const d = new Date(v.length <= 10 ? `${v}T00:00:00` : v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString('pt-BR');
}

/** "dd/MM HH:mm" ou "dd/MM/yy HH:mm" (comAno). */
export function fmtDataHoraGrid(v: string | null | undefined, comAno = false): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  const p = (n: number) => String(n).padStart(2, '0');
  const data = comAno
    ? `${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`
    : `${p(d.getDate())}/${p(d.getMonth() + 1)}`;
  return `${data} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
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
      width:30px; height:30px; border:1px solid #dde5ea; border-radius:8px;
      background:#fff; color:#4e6270; cursor:pointer; padding:0;
      transition:background-color .12s, border-color .12s, color .12s, box-shadow .12s; }
    .dg-acao:hover { background:#eef4f7; border-color:#9db6c2; color:#054054; }
    .dg-acao:focus-visible { outline:2px solid #054054; outline-offset:1px; }
    .dg-acao.perigo { color:#b3261e; border-color:#f0d3d1; background:#fdf7f6; }
    .dg-acao.perigo:hover { background:#fdecea; border-color:#e5a49f; box-shadow:0 1px 3px rgba(179,38,30,.18); }
    .dg-acao.ok { color:#146c2e; border-color:#cde8d3; background:#f4faf5; }
    .dg-acao.ok:hover { background:#e4f6e8; border-color:#9fd4ad; }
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
  /** Cores customizadas (sobrepõe o tom) — ex.: mapa de status por cor do domínio. */
  cor?: (d: T) => { fundo: string; texto: string } | null;
  onClick?: (d: T) => void;
  title?: (d: T) => string;
  /** true → chip renderiza desabilitado (ex.: não pode inativar a si mesmo). */
  desabilitado?: (d: T) => boolean;
}

/** Chip de status pill (verde/âmbar/vermelho/cinza/azul), opcionalmente clicável. */
@Component({
  template: `
    @if (acao) {
      <button
        type="button"
        class="dg-st dg-btn"
        [class]="corCustom ? '' : tom"
        [style.background]="corCustom?.fundo"
        [style.color]="corCustom?.texto"
        [title]="dica"
        [disabled]="desab"
        (click)="clicar($event)"
      >
        {{ texto }}
      </button>
    } @else {
      <span
        class="dg-st"
        [class]="corCustom ? '' : tom"
        [style.background]="corCustom?.fundo"
        [style.color]="corCustom?.texto"
        >{{ texto }}</span
      >
    }
  `,
  styles: `
    :host { display:flex; align-items:center; height:100%; }
    .dg-st { padding:.18rem .55rem; border-radius:4px; font-size:.75rem; font-weight:600;
      white-space:nowrap; }
    /* Tons dessaturados — fundo quase neutro + texto escuro, padrão enterprise. */
    .dg-st.ok { background:#e9f1ea; color:#2f5d3d; }
    .dg-st.aviso { background:#f2efe6; color:#6d5a1c; }
    .dg-st.erro { background:#f3eae9; color:#8c3b34; }
    .dg-st.info { background:#e9eff3; color:#2f5670; }
    .dg-st.neutro { background:#eef0f1; color:#5d6b73; }
    .dg-btn { border:none; cursor:pointer; }
    .dg-btn:hover { filter:brightness(.96); }
    .dg-btn:disabled { cursor:not-allowed; opacity:.55; }
  `,
})
export class StatusChipCell<T = unknown> implements ICellRendererAngularComp {
  protected texto = '';
  protected tom = 'neutro';
  protected corCustom: { fundo: string; texto: string } | null = null;
  protected dica = '';
  protected acao: ((d: T) => void) | null = null;
  protected desab = false;
  private dado!: T;

  agInit(params: ICellRendererParams<T> & StatusCellParams<T>): void {
    this.dado = params.data as T;
    this.texto = params.rotulo(this.dado);
    this.tom = params.tom(this.dado);
    this.corCustom = params.cor?.(this.dado) ?? null;
    this.dica = params.title?.(this.dado) ?? '';
    this.acao = params.onClick ?? null;
    this.desab = params.desabilitado?.(this.dado) ?? false;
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

export interface TextoSubParams<T> {
  titulo: (d: T) => string;
  sub?: (d: T) => string;
}

/** Título + subtítulo pequeno embaixo — célula de texto rico sem avatar. */
@Component({
  template: `
    <span class="dg-ts">
      <strong>{{ titulo }}</strong>
      @if (sub) {
        <small>{{ sub }}</small>
      }
    </span>
  `,
  styles: `
    :host { display:flex; align-items:center; height:100%; min-width:0; }
    .dg-ts { display:flex; flex-direction:column; min-width:0; line-height:1.2; }
    .dg-ts strong { font-size:.85rem; color:#1c313a; font-weight:600; white-space:nowrap;
      overflow:hidden; text-overflow:ellipsis; }
    .dg-ts small { font-size:.72rem; color:#78909c; white-space:nowrap;
      overflow:hidden; text-overflow:ellipsis; }
  `,
})
export class TextoSubCell<T = unknown> implements ICellRendererAngularComp {
  protected titulo = '';
  protected sub = '';

  agInit(params: ICellRendererParams<T> & TextoSubParams<T>): void {
    const d = params.data as T;
    this.titulo = params.titulo(d);
    this.sub = params.sub?.(d) ?? '';
  }
  refresh(): boolean {
    return false;
  }
}

export interface DataAlertaParams<T> {
  /** Data ISO (yyyy-MM-dd) — formatada p/ dd/MM/yy.
   * (nome `iso`, não `data`: `cellRendererParams` sobrescreve params do grid). */
  iso: (d: T) => string | null | undefined;
  /** true → texto vermelho + ícone de alerta (ex.: vencido). */
  alerta: (d: T) => boolean;
}

/** Data com indicador de alerta (vencimento, SLA…). */
@Component({
  imports: [MatIconModule],
  template: `
    <span class="dg-data" [class.venc]="venc">{{ txt }}</span>
    @if (venc) {
      <mat-icon class="dg-alerta" aria-label="Vencido">warning</mat-icon>
    }
  `,
  styles: `
    :host { display:flex; align-items:center; gap:.3rem; height:100%; }
    .dg-data { font-size:.84rem; color:#455a64; }
    .dg-data.venc { color:#b3261e; font-weight:600; }
    .dg-alerta { font-size:16px; width:16px; height:16px; color:#b3261e; }
  `,
})
export class DataAlertaCell<T = unknown> implements ICellRendererAngularComp {
  protected txt = '';
  protected venc = false;

  agInit(params: ICellRendererParams<T> & DataAlertaParams<T>): void {
    const d = params.data as T;
    const iso = params.iso(d);
    this.venc = params.alerta(d);
    if (!iso) {
      this.txt = '—';
      return;
    }
    const dt = new Date(`${iso.slice(0, 10)}T00:00:00`);
    this.txt = Number.isNaN(dt.getTime()) ? iso : dt.toLocaleDateString('pt-BR');
  }
  refresh(): boolean {
    return false;
  }
}

/** Valor monetário com sinal — positivo verde, negativo vermelho (direita). */
@Component({
  template: `<span [class]="cls">{{ txt }}</span>`,
  styles: `
    :host { display:flex; align-items:center; justify-content:flex-end; height:100%; }
    .pos { color:#146c2e; font-weight:600; font-variant-numeric:tabular-nums; }
    .neg { color:#b3261e; font-weight:600; font-variant-numeric:tabular-nums; }
    .zero { color:#455a64; font-variant-numeric:tabular-nums; }
  `,
})
export class ValorSinalCell<T = unknown> implements ICellRendererAngularComp {
  protected txt = '';
  protected cls = 'zero';

  agInit(
    params: ICellRendererParams<T> & {
      valor: (d: T) => number | string | null;
      fmt: (v: number | string | null) => string;
    },
  ): void {
    const v = Number(params.valor(params.data as T));
    this.txt = params.fmt(params.valor(params.data as T));
    this.cls = v > 0 ? 'pos' : v < 0 ? 'neg' : 'zero';
  }
  refresh(): boolean {
    return false;
  }
}

/** Score percentual em pill — ≥80% verde (match forte). */
@Component({
  template: `@if (tem) {
      <span class="dg-score" [class.alto]="alto">{{ txt }}</span>
    } @else {
      <span class="dg-nada">—</span>
    }`,
  styles: `
    :host { display:flex; align-items:center; justify-content:center; height:100%; }
    .dg-score { padding:.12rem .5rem; border-radius:999px; background:#eceff1;
      color:#546e7a; font-size:.75rem; font-weight:700; }
    .dg-score.alto { background:#e4f6e8; color:#146c2e; }
    .dg-nada { color:#b0bec5; }
  `,
})
export class ScoreCell<T = unknown> implements ICellRendererAngularComp {
  protected tem = false;
  protected alto = false;
  protected txt = '';

  agInit(params: ICellRendererParams<T> & { score: (d: T) => number | string | null }): void {
    const v = params.score(params.data as T);
    if (v === null || v === undefined || v === '') return;
    const n = Number(v);
    if (Number.isNaN(n)) return;
    this.tem = true;
    this.alto = n >= 80;
    this.txt = `${n.toFixed(0)}%`;
  }
  refresh(): boolean {
    return false;
  }
}

export interface DotTextoParams<T> {
  cor: (d: T) => string | null | undefined;
  titulo: (d: T) => string;
  sub?: (d: T) => string;
}

/** Bolinha colorida (legenda da acomodação/quarto) + título e subtítulo. */
@Component({
  template: `
    <span class="dg-dot" [style.background]="cor"></span>
    <span class="dg-dt">
      <strong>{{ titulo }}</strong>
      @if (sub) {
        <small>{{ sub }}</small>
      }
    </span>
  `,
  styles: `
    :host { display:flex; align-items:center; gap:.55rem; height:100%; min-width:0; }
    .dg-dot { width:12px; height:12px; border-radius:50%; flex-shrink:0; }
    .dg-dt { display:flex; flex-direction:column; min-width:0; line-height:1.2; }
    .dg-dt strong { font-size:.85rem; color:#1c313a; white-space:nowrap;
      overflow:hidden; text-overflow:ellipsis; }
    .dg-dt small { font-size:.72rem; color:#78909c; }
  `,
})
export class DotTextoCell<T = unknown> implements ICellRendererAngularComp {
  protected cor = '#8fa3ab';
  protected titulo = '';
  protected sub = '';

  agInit(params: ICellRendererParams<T> & DotTextoParams<T>): void {
    const d = params.data as T;
    this.cor = params.cor(d) ?? '#8fa3ab';
    this.titulo = params.titulo(d);
    this.sub = params.sub?.(d) ?? '';
  }
  refresh(): boolean {
    return false;
  }
}

export interface SelectCellParams<T> {
  opcoes: { valor: string; rotulo: string }[] | ((d: T) => { valor: string; rotulo: string }[]);
  valor: (d: T) => string;
  onChange: (d: T, v: string) => void;
  rotulo?: string;
}

/** `<select>` inline na linha — status editável direto na grade. */
@Component({
  imports: [],
  template: `
    <select
      class="dg-sel"
      [attr.aria-label]="rotulo"
      [value]="valor"
      (change)="trocou($event)"
      (click)="$event.stopPropagation()"
    >
      @for (o of opcoes; track o.valor) {
        <option [value]="o.valor" [selected]="o.valor === valor">{{ o.rotulo }}</option>
      }
    </select>
  `,
  styles: `
    :host { display:flex; align-items:center; height:100%; }
    .dg-sel { font:inherit; font-size:.8rem; padding:.3rem .45rem; border:1px solid #d7dde0;
      border-radius:8px; background:#fff; color:#1c313a; cursor:pointer; }
    .dg-sel:hover { border-color:#9db1ba; }
    .dg-sel:focus-visible { outline:2px solid #054054; outline-offset:1px; }
  `,
})
export class SelectCell<T = unknown> implements ICellRendererAngularComp {
  protected opcoes: { valor: string; rotulo: string }[] = [];
  protected valor = '';
  protected rotulo = 'Status';
  private mudar: ((d: T, v: string) => void) | null = null;
  private dado!: T;

  agInit(params: ICellRendererParams<T> & SelectCellParams<T>): void {
    this.dado = params.data as T;
    this.opcoes = typeof params.opcoes === 'function' ? params.opcoes(this.dado) : params.opcoes;
    this.valor = params.valor(this.dado);
    this.mudar = params.onChange;
    this.rotulo = params.rotulo ?? 'Status';
  }
  refresh(): boolean {
    return false;
  }
  protected trocou(e: Event): void {
    this.mudar?.(this.dado, (e.target as HTMLSelectElement).value);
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
