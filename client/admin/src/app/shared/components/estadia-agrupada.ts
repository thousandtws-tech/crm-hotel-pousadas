import { Component, DestroyRef, OnChanges, inject, input, output, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { from, mergeMap, map, switchMap, toArray, Subscription } from 'rxjs';
import {
  ReservaResumo,
  VoucherEstadia as Voucher,
  STATUS_RESERVA,
} from '@core/models/reservas.models';
import { ReservasApi } from '@core/api/reservas.api';

export function agruparEstadias(lista: ReservaResumo[]) {
  const grupos = new Map<string, ReservaResumo[]>();
  for (const r of lista) {
    const chave =
      r.idcliente && r.entradaprevista && r.saidaprevista && r.status !== 'c'
        ? [r.idcliente, r.entradaprevista, r.saidaprevista].join('/')
        : 'reserva/' + r.id;
    const quartos = grupos.get(chave) ?? [];
    if (!quartos.some((q) => q.id === r.id)) quartos.push(r);
    grupos.set(chave, quartos);
  }
  return [...grupos.values()];
}

type Valor = number | string;
export function consolidar(valores: Voucher['valores'][]) {
  const somar = (campo: keyof Voucher['valores']) =>
    valores.reduce((acc, v) => {
      const centavos = Math.round(Number(v[campo]) * 100);
      if (v[campo] == null || !Number.isSafeInteger(centavos)) throw Error('Valor indisponível');
      return acc + centavos;
    }, 0) / 100;
  return { total: somar('total_reserva'), pago: somar('total_pago'), saldo: somar('saldo') };
}
@Component({
  selector: 'app-estadia-agrupada',
  imports: [DatePipe, CurrencyPipe],
  templateUrl: './estadia-agrupada.html',
  styleUrl: './estadia-agrupada.css',
})
export class EstadiaAgrupadaComponent implements OnChanges {
  private api = inject(ReservasApi);
  private destroy = inject(DestroyRef);
  quartos = input.required<ReservaResumo[]>();
  compacto = input(false);
  abrir = output<number>();
  status = STATUS_RESERVA;
  aberta = signal(false);
  erro = signal(false);
  dados = signal<{ vouchers: Voucher[]; soma: ReturnType<typeof consolidar> } | null>(null);
  private leitura?: Subscription;

  ngOnChanges() {
    this.leitura?.unsubscribe();
    this.dados.set(null);
    if (this.aberta()) this.consultar();
  }
  rotulo() {
    const s = this.quartos()[0].status;
    return this.quartos().every((q) => q.status === s) ? this.status[s].rotulo : 'Status variados';
  }
  noites() {
    const q = this.quartos()[0];
    return (Date.parse(q.saidaprevista) - Date.parse(q.entradaprevista)) / 86400000;
  }
  alternar() {
    this.aberta.update((v) => !v);
    if (this.aberta()) this.consultar();
    else this.leitura?.unsubscribe();
  }

  consultar(imprimir = false) {
    this.leitura?.unsubscribe();
    this.erro.set(false);
    this.dados.set(null);
    const janela = imprimir ? window.open('', '_blank') : null;
    if (imprimir && !janela) {
      this.erro.set(true);
      return;
    }
    if (janela) {
      janela.opener = null;
      janela.document.body.textContent = 'Conferindo valores…';
    }
    const quartos = this.quartos();
    this.leitura = from(quartos)
      .pipe(
        mergeMap(
          (q) =>
            this.api.buscarReserva(q.id).pipe(
              switchMap((r) => {
                if (
                  !r.token_publico ||
                  r.idcliente !== q.idcliente ||
                  r.status === 'c' ||
                  r.idacomodacao !== q.idacomodacao
                )
                  throw Error('Reserva alterada');
                return this.api.valoresVoucher(r.token_publico).pipe(
                  map((v) => {
                    if (
                      v.reserva.id !== q.id ||
                      v.reserva.entrada !== q.entradaprevista ||
                      v.reserva.saida !== q.saidaprevista ||
                      v.reserva.status === 'Cancelada'
                    )
                      throw Error('Estadia alterada');
                    return v;
                  }),
                );
              }),
            ),
          3,
        ),
        toArray(),
        map((vouchers) => {
          if (vouchers.length !== quartos.length) throw Error('Grupo incompleto');
          vouchers.sort((a, b) => b.reserva.id - a.reserva.id);
          return { vouchers, soma: consolidar(vouchers.map((v) => v.valores)) };
        }),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe({
        next: (resultado) => {
          this.dados.set(resultado);
          if (janela) this.imprimir(janela, resultado.vouchers, resultado.soma);
        },
        error: () => {
          janela?.close();
          this.erro.set(true);
        },
      });
    if (janela)
      this.leitura.add(() => {
        if (!this.dados()) janela.close();
      });
  }

  private imprimir(janela: Window, vouchers: Voucher[], soma: ReturnType<typeof consolidar>) {
    const d = janela.document;
    d.documentElement.lang = 'pt-BR';
    d.title = 'Voucher de hospedagem - ' + vouchers.map((v) => v.reserva.id).join('-');
    d.body.replaceChildren();
    const style = d.createElement('style');
    style.textContent =
      '@page{size:A4;margin:16mm}body{font:16px/1.5 Arial;color:#123842;margin:0 auto;max-width:760px}h1{font-size:25px;margin:8px 0}h2{font-size:18px;margin:0 0 6px}p{margin:4px 0}section,footer{break-inside:avoid;padding:14px 0;border-top:1px solid #aec5ca}footer{font-size:18px;border-top:3px solid #065369}header{padding-bottom:20px}button{padding:10px;margin-bottom:15px}@media print{button{display:none}}';
    d.head.append(style);
    const botao = d.createElement('button');
    botao.textContent = 'Imprimir ou salvar em PDF';
    botao.onclick = () => janela.print();
    d.body.append(botao);
    const bloco = (tipo: string) => d.body.appendChild(d.createElement(tipo));
    const linha = (el: HTMLElement, tag: string, valor: string) => {
      el.appendChild(d.createElement(tag)).textContent = valor;
    };
    const moeda = (n: Valor) =>
      Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const data = (s: string) => s.split('-').reverse().join('/');
    const v = vouchers[0];
    const h = bloco('header');
    linha(h, 'strong', v.estabelecimento.nome ?? 'Pousada Espírito do Mar');
    linha(
      h,
      'p',
      [v.estabelecimento.cnpj && 'CNPJ ' + v.estabelecimento.cnpj,
        v.estabelecimento.endereco || 'Rua Anequim, Bairro Peró - Cabo Frio, RJ · CEP 28923-420',
        v.estabelecimento.telefone || '(22) 2644-3077', v.estabelecimento.email,
        v.estabelecimento.celular || 'WhatsApp +55 22 98187-4553'].filter(Boolean).join(' · '),
    );
    linha(h, 'h1', 'Voucher de hospedagem · ' + vouchers.length + ' quartos');
    linha(h, 'h2', 'Titular: ' + v.hospede.nome);
    linha(
      h,
      'p',
      'Entrada: ' +
        data(v.reserva.entrada) +
        ' ' +
        (v.condicoes.checkin ?? '') +
        ' · Saída: ' +
        data(v.reserva.saida) +
        ' ' +
        (v.condicoes.checkout ?? ''),
    );
    for (const item of vouchers) {
      const sec = bloco('section');
      linha(
        sec,
        'h2',
        'Quarto ' +
          (item.acomodacao.quarto ?? 'a definir') +
          ' · ' +
          (item.acomodacao.nome ?? '') +
          ' · Reserva #' +
          item.reserva.id,
      );
      linha(sec, 'p', item.reserva.status + ' · Pessoas: ' + item.reserva.hospedes);
      for (const aviso of item.condicoes.pagamento ?? []) linha(sec,'p',aviso);
      linha(
        sec,
        'p',
        'Total ' +
          moeda(item.valores.total_reserva) +
          ' · Pago ' +
          moeda(item.valores.total_pago) +
          ' · Saldo ' +
          moeda(item.valores.saldo),
      );
    }
    const f = bloco('footer');
    linha(
      f,
      'strong',
      'Total ' +
        moeda(soma.total) +
        ' · Pago ' +
        moeda(soma.pago) +
        ' · Saldo ' +
        moeda(soma.saldo),
    );
    linha(f, 'p', 'Valores das reservas acima em ' + new Date().toLocaleString('pt-BR'));
    const termos = bloco('article');
    linha(termos,'h2','Condições da hospedagem');
    if (v.condicoes.cafe) linha(termos,'p','Café da manhã: '+v.condicoes.cafe);
    for (const texto of v.condicoes.orientacoes ?? []) linha(termos,'p',texto);
    janela.focus();
    janela.print();
  }
}
