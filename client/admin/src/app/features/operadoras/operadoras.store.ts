// Lógica e estado de operadoras — separada da camada de UI (operadoras.component.ts).
// O componente herda os membros; templates e comportamento não mudam.
import { OnInit, computed, inject, signal, Directive } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { OperadorasApi } from '@core/api/operadoras.api';
import { GeoApi } from '@core/api/geo.api';
import { NotifyService } from '@core/services/notify.service';
import { TourService } from '@core/services/tour.service';
import * as M from '@core/models';
import type { ColDef } from 'ag-grid-community';
import {
  AcaoDef,
  AcoesCell,
  StatusChipCell,
  TextoSubCell,
} from '@shared/data-grid/grid-cells';

/**
 * Operadoras & consolidadoras B2B — cadastro com % de comissão (tarifa
 * net), credencial de extranet (revelar/rotacionar) e faturamento
 * segregado por período.
 */
@Directive()
export abstract class OperadorasStore implements OnInit {
  private readonly operadorasApi = inject(OperadorasApi);
  private readonly geo = inject(GeoApi);
  private readonly notify = inject(NotifyService);
  private readonly tour = inject(TourService);
  private readonly fb = inject(FormBuilder);

  protected readonly operadoras = signal<M.Operadora[]>([]);

  // -- AG Grid -----------------------------------------------------------------
  protected readonly colunas: ColDef<M.Operadora>[] = [
    {
      headerName: 'Operadora',
      field: 'nome',
      flex: 1.6,
      minWidth: 190,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (o: M.Operadora) => o.nome,
        sub: (o: M.Operadora) => [o.cnpj, o.notas].filter(Boolean).join(' · '),
      },
    },
    {
      headerName: 'Comissão',
      field: 'comissao_pct',
      width: 120,
      type: 'rightAligned',
      valueFormatter: (p) => `${p.data?.comissao_pct ?? '—'}% net`,
    },
    {
      headerName: 'Contato',
      flex: 1.4,
      minWidth: 180,
      cellRenderer: TextoSubCell,
      cellRendererParams: {
        titulo: (o: M.Operadora) => o.contato ?? '',
        sub: (o: M.Operadora) => `${o.email ?? '—'} · ${o.telefone ?? '—'}`,
      },
    },
    {
      headerName: 'Status',
      field: 'ativa',
      width: 105,
      cellRenderer: StatusChipCell,
      cellRendererParams: {
        rotulo: (o: M.Operadora) => (o.ativa ? 'Ativa' : 'Inativa'),
        tom: (o: M.Operadora) => (o.ativa ? 'ok' : 'neutro'),
      },
    },
    {
      headerName: 'Ações',
      width: 170,
      sortable: false,
      filter: false,
      resizable: false,
      cellRenderer: AcoesCell,
      cellRendererParams: {
        acoes: (o: M.Operadora): AcaoDef<M.Operadora>[] => [
          { icone: 'key', titulo: 'Ver token da extranet', onClick: (x) => this.verToken(x) },
          {
            icone: 'receipt_long',
            titulo: 'Faturamento segregado',
            onClick: (x) => this.abrirFaturamento(x),
          },
          { icone: 'edit', titulo: 'Editar', onClick: (x) => this.abrirForm(x) },
          {
            icone: o.ativa ? 'block' : 'check_circle',
            titulo: o.ativa ? 'Desativar' : 'Reativar',
            classe: o.ativa ? 'perigo' : 'ok',
            onClick: (x) => this.alternar(x),
          },
        ],
      },
    },
  ];
  protected readonly carregando = signal(true);
  protected readonly salvando = signal(false);
  protected readonly modalForm = signal(false);
  protected readonly editando = signal<M.Operadora | null>(null);
  protected readonly modalToken = signal<{ id: number; nome: string; token: string } | null>(null);
  protected readonly modalFat = signal<M.FaturamentoOperadora | null>(null);
  protected readonly fatDe = signal(this.mesPassado());
  protected readonly fatAte = signal(this.hoje());

  protected readonly ativas = computed(() => this.operadoras().filter((o) => o.ativa).length);
  protected readonly inativas = computed(() => this.operadoras().length - this.ativas());
  protected readonly comissaoMedia = computed(() => {
    const ativas = this.operadoras().filter((o) => o.ativa);
    if (!ativas.length) return '—';
    const soma = ativas.reduce((acc, o) => acc + Number(o.comissao_pct || 0), 0);
    return `${(soma / ativas.length).toFixed(1).replace('.', ',')}%`;
  });

  protected readonly cnpjBuscando = signal(false);
  protected readonly cnpjMsg = signal<string | null>(null);
  private ultimoCnpj = '';
  private cnpjReq = 0;

  protected readonly form = this.fb.nonNullable.group({
    nome: ['', [Validators.required, Validators.minLength(3)]],
    cnpj: [''],
    comissao_pct: [15],
    contato: [''],
    email: [''],
    telefone: [''],
    notas: [''],
  });

  ngOnInit(): void {
    this.carregar();
  }

  protected valorDe(ev: Event): string {
    return (ev.target as HTMLInputElement).value;
  }

  protected brl(v: string): string {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v));
  }

  protected dataBr(iso: string): string {
    const [a, m, d] = iso.split('-');
    return `${d}/${m}/${a}`;
  }

  protected statusRotulo(s: string): string {
    return { p: 'Pendente', i: 'Em curso', f: 'Finalizada', c: 'Cancelada' }[s] ?? s;
  }

  private hoje(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private mesPassado(): string {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    return d.toISOString().slice(0, 10);
  }

  private carregar(): void {
    this.operadorasApi.listarOperadoras().subscribe({
      next: (l) => {
        this.operadoras.set(l);
        this.carregando.set(false);
      },
      error: () => {
        this.carregando.set(false);
        this.notify.erroMsg('Falha ao carregar operadoras.');
      },
    });
  }

  protected abrirForm(o: M.Operadora | null): void {
    this.editando.set(o);
    this.cnpjMsg.set(null);
    this.ultimoCnpj = '';
    this.form.reset({
      nome: o?.nome ?? '',
      cnpj: o?.cnpj ?? '',
      comissao_pct: Number(o?.comissao_pct ?? 15),
      contato: o?.contato ?? '',
      email: o?.email ?? '',
      telefone: o?.telefone ?? '',
      notas: o?.notas ?? '',
    });
    this.modalForm.set(true);
  }

  protected salvar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const input: M.OperadoraInput = {
      nome: v.nome.trim(),
      cnpj: v.cnpj.trim() || null,
      comissao_pct: v.comissao_pct,
      contato: v.contato.trim() || null,
      email: v.email.trim() || null,
      telefone: v.telefone.trim() || null,
      notas: v.notas.trim() || null,
    };
    this.salvando.set(true);
    const op = this.editando();
    if (op) {
      this.operadorasApi.atualizarOperadora(op.id, input).subscribe({
        next: (salva) => this.posSalvamento(salva, null),
        error: (e) => this.falhaSalvamento(e),
      });
    } else {
      this.operadorasApi.criarOperadora(input).subscribe({
        next: (resp) => this.posSalvamento(resp.operadora, resp.token),
        error: (e) => this.falhaSalvamento(e),
      });
    }
  }

  /** Máscara 00.000.000/0000-00; CNPJ completo consulta a BrasilAPI. */
  protected mascaraCnpj(e: Event): void {
    const el = e.target as HTMLInputElement;
    const d = el.value.replace(/\D/g, '').slice(0, 14);
    const v = d
      .replace(/(\d{2})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1/$2')
      .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
    this.form.controls.cnpj.setValue(v, { emitEvent: false });
    if (d.length === 14) this.buscarCnpj(d);
    else this.ultimoCnpj = '';
  }

  /** CNPJ completo -> BrasilAPI preenche campos vazios; falhas ficam manuais. */
  private buscarCnpj(digitos: string): void {
    if (digitos === this.ultimoCnpj) return;
    this.ultimoCnpj = digitos;
    const req = ++this.cnpjReq;
    this.cnpjBuscando.set(true);
    this.cnpjMsg.set(null);
    this.geo.buscarCnpj(digitos).subscribe({
      next: (r) => {
        if (req !== this.cnpjReq) return;
        this.cnpjBuscando.set(false);
        if (!r?.cnpj) {
          this.cnpjMsg.set('CNPJ não encontrado — preencha manualmente.');
          return;
        }
        const f = this.form.controls;
        if (!f.nome.value) f.nome.setValue(r.nome_fantasia || r.razao_social || '');
        const fone = r.ddd_telefone_1 || r.ddd_telefone_2;
        if (!f.telefone.value && fone) {
          const d = fone.replace(/\D/g, '');
          f.telefone.setValue(
            d.length === 11
              ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
              : d.length === 10
                ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
                : d,
          );
        }
        const socio = r.qsa?.[0]?.nome_socio?.trim();
        if (!f.contato.value && socio) {
          f.contato.setValue(socio.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()));
        }
      },
      error: (e) => {
        if (req === this.cnpjReq) {
          this.cnpjBuscando.set(false);
          this.cnpjMsg.set(M.msgErroCnpj(e));
        }
      },
    });
  }

  // Aplica a entidade retornada direto na lista — evita o refetch de 1 RTT.
  private upsert(salva: M.Operadora): void {
    this.operadoras.update((l) => {
      const i = l.findIndex((o) => o.id === salva.id);
      const nl = i >= 0 ? l.map((o) => (o.id === salva.id ? salva : o)) : [...l, salva];
      return [...nl].sort((a, b) => a.nome.localeCompare(b.nome));
    });
  }

  private posSalvamento(salva: M.Operadora, token: string | null): void {
    this.salvando.set(false);
    this.modalForm.set(false);
    this.upsert(salva);
    if (token) {
      this.modalToken.set({ id: salva.id, nome: salva.nome, token });
      this.notify.ok('Operadora criada — copie o token da extranet.');
    } else {
      this.notify.ok('Operadora salva.');
    }
  }

  private falhaSalvamento(e: unknown): void {
    this.salvando.set(false);
    const erro = (e as { error?: { erro?: string } })?.error?.erro;
    this.notify.erroMsg(erro ?? 'Falha ao salvar.');
  }

  protected alternar(o: M.Operadora): void {
    this.operadorasApi.definirOperadoraAtiva(o.id, !o.ativa).subscribe({
      next: (salva) => this.upsert(salva),
      error: () => this.notify.erroMsg('Falha ao alterar o status.'),
    });
  }

  protected verToken(o: M.Operadora): void {
    this.operadorasApi.tokenOperadora(o.id).subscribe({
      next: (t) => this.modalToken.set({ id: o.id, nome: o.nome, token: t.token }),
      error: () => this.notify.erroMsg('Falha ao obter o token.'),
    });
  }

  protected rotacionar(id: number): void {
    if (!confirm('Rotacionar o token? A credencial atual para de funcionar imediatamente.')) return;
    this.operadorasApi.rotacionarTokenOperadora(id).subscribe({
      next: (t) => {
        const cur = this.modalToken();
        if (cur) this.modalToken.set({ ...cur, token: t.token });
        this.notify.ok('Token rotacionado.');
      },
      error: () => this.notify.erroMsg('Falha ao rotacionar.'),
    });
  }

  protected abrirFaturamento(o: M.Operadora): void {
    this.buscarFaturamento(o.id);
  }

  protected buscarFaturamento(id: number): void {
    this.operadorasApi.faturamentoOperadora(id, this.fatDe(), this.fatAte()).subscribe({
      next: (f) => this.modalFat.set(f),
      error: () => this.notify.erroMsg('Falha ao carregar o faturamento.'),
    });
  }

  protected copiar(texto: string): void {
    navigator.clipboard
      .writeText(texto)
      .then(() => this.notify.ok('Token copiado.'))
      .catch(() => this.notify.erroMsg('Não foi possível copiar.'));
  }

  iniciarTour(): void {
    this.tour.iniciar([
      {
        popover: {
          title: 'Operadoras B2B',
          description:
            'Parceiros que vendem sua pousada: cada um tem <b>tarifa net</b>, ' +
            'uma <b>extranet por token</b> e faturamento separado.',
        },
      },
      {
        element: '#tour-nova',
        popover: {
          title: 'Cadastro',
          description:
            'Cadastre a operadora e o sistema gera a <b>credencial de ' +
            'extranet</b> — o token aparece uma vez; copie e envie ao parceiro.',
          side: 'bottom',
        },
      },
      {
        element: '#tour-lista',
        popover: {
          title: 'Parceiros ativos',
          description:
            'Reservas, faturamento e status por operadora. O faturamento ' +
            'segregado facilita o acerto no fim do mês.',
          side: 'top',
        },
      },
    ]);
  }
}
