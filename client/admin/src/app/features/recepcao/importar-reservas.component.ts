import { Component, inject, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ClientesApi } from '@core/api/clientes.api';
import { IntegracoesApi } from '@core/api/integracoes.api';
import { ReservasApi } from '@core/api/reservas.api';
import { AuthStore } from '@core/services/auth.store';
import { ReservaInput } from '@core/models/reservas.models';
import { campos, chaves, identificar, ler, normal, Mapa, Campo } from './planilha-reservas';

interface Linha {
  numero: number;
  detalhe: string;
  estado: string;
  input?: ReservaInput;
  marcada: boolean;
}

@Component({
  selector: 'app-importar-reservas',
  templateUrl: './importar-reservas.html',
  styleUrl: './importar-reservas.css',
})
export class ImportarReservasComponent {
  private clientes = inject(ClientesApi);
  private reservas = inject(ReservasApi);
  private google = inject(IntegracoesApi);
  admin = inject(AuthStore).isAdmin();
  atualizado = output<void>();
  campos = campos;
  chaves = chaves;
  ocupado = signal('');
  erro = signal('');
  linhas = signal<Linha[]>([]);
  tabela: string[][] = [];
  mapa: Mapa = {};
  indice = 0;
  finalizado = false;

  limpar() {
    this.erro.set('');
    this.linhas.set([]);
    this.tabela = [];
    this.finalizado = false;
  }

  async analisar(texto: string, link: string, aba: string) {
    this.limpar();
    this.ocupado.set('Lendo planilha…');
    try {
      let tabela: string[][];
      if (texto.trim()) {
        tabela = texto
          .replace(/\r/g, '')
          .split('\n')
          .map((l) => l.split('\t'));
      } else {
        const id = link
          .trim()
          .match(
            /^(?:https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/)?([\w-]{15,})(?:[/?#].*)?$/,
          )?.[1];
        if (!id || !this.admin) throw Error('Cole as células ou informe o link do Google Sheets.');
        if (/[?#&]gid=[1-9]/.test(link) && !aba.trim())
          throw Error('Informe o nome da aba selecionada no link.');
        const range = (aba.trim() ? "'" + aba.trim().replace(/'/g, "''") + "'!" : '') + 'A:AZ';
        const res = await firstValueFrom(this.google.googleValores(id, range));
        tabela = res.values ?? [];
      }
      const { indice, mapa, pontos } = identificar(tabela);
      if (!pontos) throw Error('Inclua uma linha de títulos com os dados das reservas.');
      this.tabela = tabela;
      this.indice = indice;
      this.mapa = mapa;
    } catch (e) {
      this.erro.set(
        e instanceof Error && e.name === 'Error'
          ? e.message
          : 'Confira a conexão do Google, a aba e o acesso à planilha. Você também pode colar as células.',
      );
    } finally {
      this.ocupado.set('');
    }
  }

  mapear(k: Campo, coluna: string) {
    this.mapa[k] = coluna === '' ? undefined : Number(coluna);
    this.linhas.set([]);
  }

  async revisar() {
    this.erro.set('');
    const m = this.mapa;
    const usados = Object.values(m).filter((i) => i != null);
    if (
      (m.nome == null && m.cpf == null) ||
      m.quarto == null ||
      m.entrada == null ||
      m.saida == null ||
      m.pax == null ||
      new Set(usados).size !== usados.length
    ) {
      this.erro.set(
        'Selecione colunas distintas para nome ou CPF, quarto, entrada, saída e hóspedes.',
      );
      return;
    }
    const dados = this.tabela
      .map((r, i) => ({ r, i }))
      .filter(({ r, i }) => i > this.indice && r.some((c) => c.trim()));
    if (!dados.length || dados.length > 100) {
      this.erro.set(
        'Use de 1 a 100 reservas por vez. Para dividir a planilha, cole blocos com o cabeçalho.',
      );
      return;
    }
    const lista: Linha[] = [];
    try {
      for (const { r, i } of dados) {
        this.ocupado.set('Conferindo ' + (lista.length + 1) + ' de ' + dados.length);
        const item: Linha = {
          numero: i + 1,
          detalhe: [r[m.nome ?? -1], r[m.quarto!], r[m.entrada!], r[m.saida!]]
            .filter(Boolean)
            .join(' · '),
          estado: '',
          marcada: false,
        };
        lista.push(item);
        try {
          const v = ler(r, m);
          const pagina = await firstValueFrom(
            this.clientes.listarClientes(v.cpf || v.nome, 1, 50, true),
          );
          const clientes = pagina.items.filter(
            (c) =>
              (!v.cpf || c.cpf?.replace(/\D/g, '') === v.cpf) &&
              (!v.nome || normal(c.nome) === normal(v.nome)),
          );
          if (clientes.length !== 1 || pagina.total > pagina.items.length)
            throw Error('Confira o cadastro do hóspede ou informe o CPF.');
          const disp = await firstValueFrom(
            this.reservas.disponibilidade(v.entrada, v.saida, undefined, v.pax),
          );
          const numero = normal(v.quarto).replace(/^(quarto|uh|apto|suite) /, '');
          const quartos = disp.acomodacoes.filter(
            (a) =>
              normal(a.nome) === normal(v.quarto) ||
              (/^\d+$/.test(numero) && a.numero === Number(numero)),
          );
          if (quartos.length !== 1)
            throw Error('Quarto indisponível ou não identificado. Confira se já existe reserva.');
          const q = quartos[0];
          if (
            lista.some(
              (l) =>
                l.input?.idacomodacao === q.id &&
                l.input.entradaprevista < v.saida &&
                l.input.saidaprevista > v.entrada,
            )
          )
            throw Error('Datas sobrepostas no mesmo quarto nesta planilha.');
          item.input = {
            idcliente: clientes[0].id,
            idacomodacao: q.id,
            entradaprevista: v.entrada,
            saidaprevista: v.saida,
            quantidade_hospedes: v.pax,
            valordiaria: v.pacote ? null : v.diaria,
            ...(v.pacote ? { valor_pacote: v.pacote } : {}),
            obs: v.obs,
          };
          item.detalhe = [
            clientes[0].nome + ' (#' + clientes[0].id + ')',
            q.nome + ' Nº ' + q.numero,
            v.entrada + ' a ' + v.saida,
            v.pax + ' hóspede(s)',
            v.pacote ? 'R$ ' + v.pacote + ' no total' : v.diaria ? 'R$ ' + v.diaria + '/noite' : 'Tarifa do sistema',
            v.obs,
          ]
            .filter(Boolean)
            .join(' · ');
          item.estado = 'Pronta';
          item.marcada = true;
        } catch (e) {
          item.estado =
            e instanceof Error && e.name === 'Error' ? e.message : 'Falha na consulta ao CRM.';
        }
      }
      this.linhas.set(lista);
    } finally {
      this.ocupado.set('');
    }
  }

  selecionadas() {
    return this.linhas().filter((l) => l.input && l.marcada);
  }

  async confirmar() {
    if (this.ocupado() || this.finalizado) return;
    let total = 0;
    this.ocupado.set('Importando reservas…');
    for (const l of this.selecionadas()) {
      try {
        const reserva = await firstValueFrom(this.reservas.criarReserva(l.input!));
        l.estado = 'Importada #' + reserva.id;
        total++;
      } catch {
        l.estado = 'Não confirmada. Confira o CRM antes de repetir.';
      }
      l.marcada = false;
    }
    this.finalizado = true;
    this.ocupado.set('');
    if (total) this.atualizado.emit();
  }
}
