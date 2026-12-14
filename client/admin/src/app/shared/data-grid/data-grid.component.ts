// Grid de dados padrão — wrapper sobre AG Grid Community (free).
// Sort, filtro por coluna, resize/reorder e paginação já vêm prontos.
// Uso: <app-data-grid [dados]="items()" [colunas]="colunas" [carregando]="carregando()" />
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import { AgGridAngular } from 'ag-grid-angular';
import { MatIconModule } from '@angular/material/icon';
import { GridLoadingOverlayComponent } from '../loaders/grid-loading-overlay.component';
import {
  AllCommunityModule,
  ColDef,
  GetRowIdParams,
  GridApi,
  GridReadyEvent,
  INoRowsOverlayParams,
  ModuleRegistry,
  RowClickedEvent,
  themeQuartz,
} from 'ag-grid-community';
import { AG_GRID_LOCALE_BR } from '@ag-grid-community/locale';

ModuleRegistry.registerModules([AllCommunityModule]);

const TEMA = themeQuartz.withParams({
  accentColor: 'var(--brand-action)',
  headerBackgroundColor: '#f7f9fa',
  headerTextColor: '#455a64',
  borderColor: '#e2e8f0',
  rowHoverColor: 'var(--brand-hover)',
  wrapperBorderRadius: 10,
  rowVerticalPaddingScale: 0.9,
});
const TEMA_RESERVAS = TEMA.withParams({
  headerBackgroundColor: '#eff5f7',
  headerTextColor: '#254f60',
  headerFontWeight: 650,
  oddRowBackgroundColor: '#fbfdfe',
  borderColor: '#dbe6eb',
});
const TEMA_CLIENTES = TEMA.withParams({
  headerBackgroundColor: '#edf4f6',
  headerTextColor: '#254f60',
  headerFontWeight: 600,
  borderColor: '#dbe6eb',
  wrapperBorder: false,
  wrapperBorderRadius: 0,
});

/** Overlay de "sem linhas" — ícone + mensagem parametrizáveis. */
@Component({
  selector: 'app-grid-vazio',
  imports: [MatIconModule],
  template: `
    <div class="dg-vazio">
      <mat-icon>{{ icone }}</mat-icon>
      <p>{{ texto }}</p>
    </div>
  `,
  styles: `
    .dg-vazio { display:flex; flex-direction:column; align-items:center; gap:.5rem;
      padding:2.5rem 1rem; color:#78909c; }
    .dg-vazio mat-icon { font-size:40px; width:40px; height:40px; opacity:.6; }
    .dg-vazio p { margin:0; font-size:.9rem; }
  `,
})
export class GridVazioOverlay {
  icone = 'inbox';
  texto = 'Nenhum registro.';

  agInit(params: INoRowsOverlayParams & { icone?: string; texto?: string }): void {
    if (params.icone) this.icone = params.icone;
    if (params.texto) this.texto = params.texto;
  }
}

@Component({
  selector: 'app-data-grid',
  imports: [AgGridAngular],
  host: { '[class.dg-reservas]': "variante() === 'reservas'" },
  template: `
    @if (variante() === 'reservas' && dados().length && !carregando()) {
      <p class="dg-dica">Deslize para ver as outras colunas.</p>
    }
    <ag-grid-angular
      class="dg"
      [style.height]="altura()"
      [theme]="tema()"
      [rowData]="dados()"
      [columnDefs]="colunas()"
      [defaultColDef]="padrao"
      [localeText]="locale"
      [domLayout]="altura() ? 'normal' : 'autoHeight'"
      [pagination]="paginacao()"
      [paginationPageSize]="tamanhoPagina()"
      [paginationPageSizeSelector]="[20, 50, 100]"
      [loading]="carregando()"
      [loadingOverlayComponent]="carregandoComp"
      [noRowsOverlayComponent]="vazioComp"
      [noRowsOverlayComponentParams]="vazioParams()"
      [getRowId]="rowId"
      [rowClassRules]="linhaRegras()"
      [tooltipShowDelay]="variante() === 'reservas' ? 350 : 2000"
      [suppressCellFocus]="true"
      [rowHeight]="alturasLinha[variante()]"
      [headerHeight]="42"
      (rowClicked)="clicou.emit($event)"
      (gridReady)="gridPronto($event)"
      (firstDataRendered)="ajustar()"
    />
  `,
  styles: `
    :host { display: block; width: 100%; }
    .dg { width: 100%; }
    :host(.dg-reservas) {
      container-type: inline-size;
      --dg-acoes-alinhamento: flex-start;
      --dg-acoes-espaco: 4px;
      --dg-perigo-margem: auto;
      --dg-avatar-fundo: #e7f0f3;
      --dg-avatar-texto: #254f60;
      --dg-texto-secundario: #536a75;
      --dg-marcador-tamanho: 8px;
    }
    .dg-dica { display: none; }
    @container (max-width: 952px) {
      .dg-dica { display: block; margin: 0 0 6px; color: #536a75; font-size: .75rem; }
    }
  `,
})
export class DataGridComponent<T = unknown> {
  readonly dados = input.required<T[]>();
  readonly colunas = input.required<ColDef<T>[]>();
  readonly variante = input<'padrao' | 'reservas' | 'clientes'>('padrao');
  readonly carregando = input(false);
  /** Paginação client-side do grid. Server-side: desligue e use paginator externo. */
  readonly paginacao = input(false);
  readonly tamanhoPagina = input(20);
  /** null → autoHeight: grid cresce com as linhas e a página rola inteira. */
  readonly altura = input<string | null>(null);
  readonly campoId = input('id');
  /** Chave composta custom (quando não há `id` único) — sobrepõe `campoId`. */
  readonly chave = input<((d: T) => string | number) | null>(null);
  readonly vazioIcone = input('inbox');
  readonly vazioTexto = input('Nenhum registro.');
  /** Regras de classe por linha (AG Grid rowClassRules) — ex.: destaque de urgência. */
  readonly linhaRegras = input<Record<string, (p: { data?: T }) => boolean> | undefined>(
    undefined,
  );
  readonly clicou = output<RowClickedEvent<T>>();

  protected readonly tema = computed(() => {
    switch (this.variante()) {
      case 'reservas': return TEMA_RESERVAS;
      case 'clientes': return TEMA_CLIENTES;
      default: return TEMA;
    }
  });
  protected readonly locale = AG_GRID_LOCALE_BR;
  protected readonly alturasLinha = { padrao: 44, reservas: 54, clientes: 56 };
  protected readonly vazioComp = GridVazioOverlay;
  protected readonly carregandoComp = GridLoadingOverlayComponent;
  protected readonly vazioParams = computed(() => ({
    icone: this.vazioIcone(),
    texto: this.vazioTexto(),
  }));

  protected readonly padrao: ColDef<T> = {
    sortable: true,
    resizable: true,
    filter: true,
    suppressHeaderMenuButton: true,
  };

  protected readonly rowId = (p: GetRowIdParams<T>) => {
    const f = this.chave();
    return f
      ? String(f(p.data as T))
      : String((p.data as Record<string, unknown>)[this.campoId()]);
  };

  // ---- ajuste automático de largura -----------------------------------------

  private api: GridApi<T> | null = null;
  private readonly el = inject(ElementRef);

  constructor() {
    // Container mudou de tamanho (sidebar, responsivo, janela)? Reajusta.
    const ro = new ResizeObserver(() => this.ajustar());
    ro.observe(this.el.nativeElement as HTMLElement);
    inject(DestroyRef).onDestroy(() => ro.disconnect());
    // Dados trocados inteiramente (outra aba/filtro)? Reajusta após o render.
    effect(() => {
      this.dados();
      queueMicrotask(() => this.ajustar());
    });
  }

  protected gridPronto(e: GridReadyEvent<T>): void {
    this.api = e.api;
    this.ajustar();
  }

  /** Ajusta cada coluna ao conteúdo; se sobrar espaço, distribui para
      preencher a largura — se faltar, rolagem horizontal em vez de texto cortado. */
  protected ajustar(): void {
    const larguraGrid = (this.el.nativeElement as HTMLElement).clientWidth;
    if (!this.api || !larguraGrid) return;
    this.api.autoSizeAllColumns(false);
    const cols = this.api.getAllDisplayedColumns();
    const larguraCols = cols.reduce((s, c) => s + c.getActualWidth(), 0);
    if (larguraCols < larguraGrid - 2) {
      this.api.sizeColumnsToFit({ defaultMinWidth: 80 });
    }
  }
}
