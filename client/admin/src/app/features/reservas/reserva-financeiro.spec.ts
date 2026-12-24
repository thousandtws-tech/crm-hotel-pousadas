import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { AuthStore } from '@core/services/auth.store';
import { NotifyService } from '@core/services/notify.service';
import { RealtimeService } from '@core/services/realtime.service';
import { TourService } from '@core/services/tour.service';
import { IdentidadePousadaStore } from '@core/services/identidade-pousada.store';
import { ReservaDetailStore } from './reserva-detail.store';

class Detalhe extends ReservaDetailStore {
  override hoje() {
    return '2026-12-10';
  }
}

describe('Detalhe da reserva e recebimentos', () => {
  const user = signal<{ nivel: number; id: number } | null>(null);
  const erro = vi.fn();
  const quarto = {
    status: 'p',
    id: 1,
    idacomodacao: 42,
    valordiaria: '350.00',
    entradaprevista: '2026-12-12',
    saidaprevista: '2026-12-14',
  };
  const consumo = {
    status: 'pendente',
    valor_estadia: '700.00',
    valor_itens: '20.00',
    valor_adicional: '5.10',
  };
  // Harness para os sinais e comandos protegidos que o template utiliza.
  let s: any;
  beforeEach(() => {
    user.set({ nivel: 1, id: 7 });
    erro.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthStore, useValue: { user, isAdmin: () => user()?.nivel === 1 } },
        {
          provide: RealtimeService,
          useValue: {
            mudanca: () => 0,
            presentes: () => [
              { id: '7', tela: '/', nome: 'Eu' },
              { id: '8', tela: '/', nome: 'Equipe' },
              { id: '9', tela: '/outro', nome: 'Outro' },
            ],
          },
        },
        { provide: TourService, useValue: {} },
        { provide: IdentidadePousadaStore, useValue: {} },
        { provide: NotifyService, useValue: { erro } },
      ],
    });
    s = TestBed.runInInjectionContext(() => new Detalhe());
  });
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('edita apenas pendentes e descarta as alterações ao cancelar', () => {
    s.r.set({...quarto, status:'i'});
    s.abrirEdicao();
    expect(s.editando()).toBe(false);
    s.r.set({...quarto, quantidade_hospedes:2, obs:'Original'});
    s.abrirEdicao();
    expect(s.editando()).toBe(true);
    s.edicao.patchValue({obs:'Teste', saidaprevista: quarto.entradaprevista});
    expect(s.periodoInvalido()).toBe(true);
    s.salvarEdicao();
    s.editando.set(false);
    s.salvarEdicao();
    s.abrirEdicao();
    expect(s.edicao.getRawValue().obs).toBe('Original');
  });

  it('salva os campos na mesma reserva e recarrega o detalhe', () => {
    s.id.set(1);
    s.r.set({...quarto, quantidade_hospedes:2, obs:'Original'});
    s.notify.ok = vi.fn();
    const recarregar = vi.spyOn(s, 'recarregar').mockImplementation(() => {});
    s.abrirEdicao();
    s.edicao.patchValue({idacomodacao:11, obs:'', quantidade_hospedes:3, saidaprevista:'2026-12-15'});
    s.salvarEdicao();
    const req = TestBed.inject(HttpTestingController).expectOne(r=>r.url.endsWith('/reservas/1/remanejar'));
    expect(req.request.body).toEqual({idacomodacao:11, entradaprevista:quarto.entradaprevista, saidaprevista:'2026-12-15', quantidade_hospedes:3, obs:''});
    req.flush({id:1,...req.request.body});
    expect(s.editando()).toBe(false);
    expect(recarregar).toHaveBeenCalledOnce();
  });

  it('calcula diárias, extras, desconto e saldo sem deixar valores negativos', () => {
    expect(s.diarias()).toBe(0);
    expect(s.totalFinal()).toBe(0);
    s.r.set({ ...quarto, consumo });
    expect(s.diarias()).toBe(2);
    expect(s.totalFinal()).toBe(725.1);
    s.toggleCustos();
    s.addAdicional();
    s.editAdMotivo(0, { target: { value: 'Lavanderia' } });
    s.editAdValor(0, { target: { value: '8.90' } });
    s.editAdValor(1, { target: { value: 'inválido' } });
    expect(s.totalFinal()).toBe(734);
    s.recebimentos.set([{ valor: '300.10' }, { valor: '100.90' }]);
    s.checkoutForm.patchValue({ desconto: 33 });
    expect(s.saldoCheckout()).toBe(300);
    s.removerAdicional(0);
    expect(s.totalFinal()).toBe(692.1);
    s.toggleCustos();
    expect(s.adicionaisCheckout()).toEqual([]);
    s.checkoutForm.patchValue({ desconto: 800 });
    expect(s.totalFinal()).toBe(0);
    expect(s.saldoCheckout()).toBe(0);
  });

  it('reconhece consumo explícito e histórico, exceto em cancelamentos', () => {
    expect(s.comConsumo()).toBe(false);
    for (const [dados, esperado] of [
      [{ consumo }, true],
      [{ consumo_lancado: false, consumo }, false],
      [{ consumo_lancado: true }, true],
      [{ status: 'c', consumo }, false],
      [{ consumo: { ...consumo, status: 'concluido', valor_itens: 0 } }, true],
      [{ consumo: { ...consumo, status: 'cancelado' } }, false],
      [{ consumo: { ...consumo, valor_itens: 0, valor_adicional: 0 } }, false],
      [{}, false],
    ] as const) {
      s.r.set({ ...quarto, ...dados });
      expect(s.comConsumo()).toBe(esperado);
    }
  });

  it('bloqueia checkout sem forma, durante envio e sem conta ou saldo', () => {
    s.r.set({ ...quarto, consumo });
    expect(s.checkoutBloqueado()).toBe(true);
    s.checkoutForm.patchValue({ idforma_pagamento: 1 });
    expect(s.checkoutBloqueado()).toBe(false);
    for (const flag of [s.enviando, s.atualizandoReserva, s.erroReserva]) {
      flag.set(true);
      expect(s.checkoutBloqueado()).toBe(true);
      flag.set(false);
    }
    s.checkoutForm.patchValue({ registrar_saldo: true });
    expect(s.checkoutBloqueado()).toBe(true);
    s.recebimentosProntos.set(true);
    expect(s.checkoutBloqueado()).toBe(true);
    s.checkoutForm.patchValue({ idconta_financeira: 1 });
    expect(s.checkoutBloqueado()).toBe(false);
    s.recebimentos.set([{ valor: 726 }]);
    expect(s.checkoutBloqueado()).toBe(true);
  });

  it('exige contas, recebimentos e formas disponíveis e perfil autorizado', () => {
    for (const nivel of [1, 2, 3, 0]) {
      user.set(nivel ? { nivel, id: 7 } : null);
      expect(s.podeReceberNoCheckout()).toBe(nivel === 1 || nivel === 2);
    }
    s.registrarRecebimento();
    expect(s.formularioRecebimentoPronto()).toBe(false);
    s.recebimentosProntos.set(true);
    for (const estado of [s.estadoContas, s.estadoFormas]) {
      estado.set('erro');
      expect(s.erroOpcoesRecebimento()).toBe(true);
      expect(s.formularioRecebimentoPronto()).toBe(false);
      estado.set('pronto');
    }
    expect(s.erroOpcoesRecebimento()).toBe(false);
    expect(s.formularioRecebimentoPronto()).toBe(false);
    s.contas.set([{ id: 1 }]);
    expect(s.formularioRecebimentoPronto()).toBe(true);
    s.erroReserva.set(true);
    expect(s.formularioRecebimentoPronto()).toBe(false);
  });

  it('restringe antecipação e calcula duas diárias extras de R$350', () => {
    s.abrirModal('checkin');
    expect(s.modal()).toBeNull();
    for (const status of ['c', 'p']) {
      user.set({ nivel: 3, id: 7 });
      s.r.set({ ...quarto, status });
      s.abrirModal('checkin');
      expect(s.modal()).toBeNull();
    }
    user.set({ nivel: 1, id: 7 });
    s.abrirModal('checkin');
    expect(s.propostaAntecipacao()).toMatchObject({
      acrescimo: '700.00',
      noites: 2,
      idacomodacao: 42,
    });
    for (const motivo of ['', 'ab', 'x'.repeat(201)]) {
      s.checkinForm.patchValue({ motivoAntecipacao: motivo });
      s.confirmarCheckin();
    }
    expect(erro).toHaveBeenCalledTimes(3);
    s.enviando.set(true);
    s.fecharModal();
    expect(s.modal()).toBe('checkin');
    s.enviando.set(false);
    s.fecharModal();
    expect(s.modal()).toBeNull();
  });

  it('recusa data manual incompleta ou distante e limpa credenciais de cancelamento', () => {
    s.r.set({ ...quarto, entradaprevista: s.hoje() });
    expect(s.hojeMenosUm()).toBe('2026-12-09');
    s.abrirModal('checkin');
    expect(s.propostaAntecipacao()).toBeNull();
    for (const [data, hora] of [
      ['', ''],
      [s.hoje(), ''],
      ['2026-12-01', '14:00'],
    ]) {
      s.checkinForm.patchValue({ modo: 'manual', data, hora });
      s.confirmarCheckin();
    }
    expect(erro).toHaveBeenCalledTimes(3);
    s.fecharModal();
    s.adminForm.patchValue({ login_admin: 'teste' });
    s.abrirModal('cancelar');
    expect(s.adminForm.value.login_admin).toBe('');
  });

  it('mantém link, QR e valor unitário vazios até ter dados', () => {
    expect(s.colegasVendo()).toEqual(['Equipe']);
    expect(s.emPainelEfetivo()).toBe(false);
    for (const getter of [s.linkVoucher, s.linkPag, s.qrSrc, s.pixSrc]) expect(getter()).toBe('');
    s.r.set({ ...quarto, token_publico: 'token-sintetico' });
    expect(s.linkVoucher()).toContain('token-sintetico');
    expect(s.linkPag()).toContain('token-sintetico');
    for (const [dados, url] of [
      [s.qrFnrh, s.qrSrc],
      [s.pixDados, s.pixSrc],
    ]) {
      dados.set({ qr_svg: '<svg/>' });
      expect(url()).toContain('%3Csvg');
    }
    expect(s.valorItem()).toBe(0);
    s.itensFrigobar.set([{ id: 5, valor_unitario: '3.50' }]);
    s.itemForm.patchValue({ iditem_frigobar: 5 });
    expect(s.valorItem()).toBe(3.5);
  });

  it('aceita entrada manual em reais sem substituir o pagamento pela metade', () => {
    s.valoresVoucher.set({total_reserva: '3699.99', total_pago: '0'});
    s.informarManual('R$ 2.000,00');
    s.preencherValorSugerido();
    expect(s.recebForm.controls.valor.value).toBe(2000);
    s.valoresVoucher.set({total_reserva: '3699.99', total_pago: '2000'});
    expect(s.resumoPagamento()).toMatchObject({saldo: 1699.99, metade: 0});
    s.informarManual('1,999');
    expect(s.recebForm.controls.valor.invalid).toBe(true);
  });

  it('calcula sinal e quitação pelo total do voucher, sem duplicar baixas', () => {
    s.r.set({ ...quarto, valordiaria: '200', entradaprevista: '2027-01-01', saidaprevista: '2027-01-04' });
    expect(s.resumoPagamento().metade).toBe(300);
    s.recebimentos.set([{ valor: '300' }]);
    s.valoresVoucher.set({total_reserva: '600', total_pago: '300'});
    s.preencherValorSugerido();
    expect(s.recebForm.controls.valor.value).toBe(300);
    expect(s.resumoPagamento()).toMatchObject({percentual: 50, saldo: 300, metade: 0});
    s.valoresVoucher.set({total_reserva: '600', total_pago: '600'});
    s.preencherValorSugerido();
    expect(s.recebForm.controls.valor.value).toBeNull();
    expect(s.resumoPagamento()).toMatchObject({percentual: 100, saldo: 0});
    s.valoresVoucher.set({total_reserva: '100.01', total_pago: '0'});
    expect(s.resumoPagamento().metade).toBe(50.01);
  });

  it('sugere apenas o saldo e preserva edições do caixa', () => {
    const valor = s.recebForm.controls.valor;
    s.preencherValorSugerido();
    expect(valor.value).toBeNull();
    s.r.set({ ...quarto, acomodacao_valor: '700' });
    s.preencherValorSugerido();
    expect(valor.value).toBe(700);
    s.r.set({ ...quarto, consumo });
    s.recebimentos.set([{ valor: '25.10' }]);
    s.preencherValorSugerido();
    expect(valor.value).toBe(700);
    s.r.set({ ...quarto, consumo: { ...consumo, valor_final: '25.10' } });
    s.preencherValorSugerido();
    expect(valor.value).toBeNull();
    valor.setValue(15);
    valor.markAsDirty();
    s.preencherValorSugerido();
    expect(valor.value).toBe(15);
    const file = new File(['teste'], 'teste.txt');
    s.recebArquivoSelecionado({ target: { files: [file] } });
    expect(s.recebArquivo()).toBe(file);
    s.recebArquivoSelecionado({ target: {} });
    expect(s.recebArquivo()).toBeNull();
  });

  it('Pix manual só consulta a API com reserva e converte reais em centavos', () => {
    const http = TestBed.inject(HttpTestingController);
    s.carregarPix();
    http.expectNone(() => true);
    s.r.set(quarto);
    s.recebForm.patchValue({ valor: 700 });
    s.carregarPix();
    const req = http.expectOne((r) => r.url.includes('pix'));
    expect(req.request.urlWithParams).toContain('70000');
    req.flush({ qr_svg: '<svg/>' });
    expect(s.pixSrc()).toContain('svg');
    s.recebForm.patchValue({ valor: null });
    s.carregarPix();
    const empty = http.expectOne((r) => r.url.includes('pix'));
    expect(empty.request.urlWithParams).not.toContain('70000');
    empty.flush({}, { status: 503, statusText: 'Indisponível' });
    expect(s.pixDados()).toBeNull();
    s.copiarPixCopiaCola();
    expect(s.pixCopiado()).toBe(false);
  });

  it('exige autorização ao cancelar hospedagem em curso e trata recusas', () => {
    const http = TestBed.inject(HttpTestingController);
    user.set({ nivel: 3, id: 7 });
    s.r.set({ ...quarto, checkin_em: s.hoje() });
    s.abrirModal('cancelar');
    s.simCancelar();
    expect(s.cancelarAdmin()).toBe(true);
    http.expectNone(() => true);
    s.adminForm.patchValue({ login_admin: 'operador' });
    s.confirmarCancelar();
    const req = http.expectOne(() => true);
    expect(req.request.body.login_admin).toBe('operador');
    req.flush({}, { status: 403, statusText: 'Negado' });
    expect(s.enviando()).toBe(false);
    expect(erro).toHaveBeenCalledOnce();
    s.abrirModal('cancelar');
    s.r.set(quarto);
    s.simCancelar();
    const normal = http.expectOne(() => true);
    expect(normal.request.body.login_admin).toBeNull();
    normal.flush({}, { status: 409, statusText: 'Conflito' });
    expect(erro).toHaveBeenCalledTimes(2);
  });

  it('não envia ações incompletas ou mensagens sem token de reserva', async () => {
    for (const dados of [null, quarto]) {
      s.r.set(dados);
      await s.copiarLinkVoucher();
      s.whatsappPagamento();
      s.whatsappVoucher();
    }
    s.registrarItem();
    s.exportarSne();
    s.sneIni = '2026-12-01';
    s.exportarSne();
    s.confirmarCheckin();
    expect(s.enviando()).toBe(false);
    expect(s.rotuloDoc('outro-tipo')).toBe('outro-tipo');
    expect(s.rotuloCanal('whatsapp')).toBe('WhatsApp');
    expect(s.progressoDesc({})).toContain('lido —');
  });

  it('apresenta progresso e erros de entrega sem presumir leitura', () => {
    const dados: Record<string, string> = {};
    expect(s.marcoFinal(dados)).toBe('—');
    for (const [campo, rotulo] of [
      ['enviado', 'Enviado'],
      ['entregue', 'Entregue'],
      ['lido', 'Lido'],
    ]) {
      dados[campo + '_em'] = '2026-12-01T12:00:00Z';
      expect(s.marcoFinal(dados)).toContain(rotulo);
    }
    for (const [status, tom] of Object.entries({
      enviado: 'ok',
      pendente: 'warn',
      enviando: 'warn',
      falhou: 'erro',
      desconhecido: 'erro',
      cancelado: 'erro',
      suprimido: 'mut',
    })) {
      expect(s.statusTone(status)).toBe(tom);
      expect(s.rotuloStatus(status)).toBeTruthy();
    }
    expect(s.rotuloTemplate('cobranca')).toBe('Cobrança');
    expect(s.rotuloTemplate('novo')).toBe('novo');
    expect(s.rotulo('p')).not.toBe('p');
    expect(s.rotulo('outro')).toBe('outro');
  });
});
