// Chat IA: mantém a conversa montada enquanto os painéis auxiliares estão abertos.
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, TemplateRef, computed, inject, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { Dialog, DialogModule, DialogRef } from '@angular/cdk/dialog';
import { Overlay } from '@angular/cdk/overlay';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { IaStore } from './ia.store';
import { IaSheetComponent } from './ia-sheet.component';
import { AiResponseComponent } from './angular-ai-kit/ai-response.component';
import {
  ChatContainerComponent, ChatInputComponent, ConversationListComponent, MessageListComponent,
  PromptSuggestionsComponent, TypingIndicatorComponent, UserMessageComponent,
} from './angular-ai-kit/chat-ui';

import { AutoResizeDirective } from './angular-ai-kit/auto-resize.directive';
import { IaAgentCardComponent, IaManageNavComponent, type IaManageSection as SecaoGestao } from './ia-management.components';

@Component({
  selector: 'app-ia',
  imports: [ReactiveFormsModule, MatIconModule, MatButtonModule, DialogModule, DatePipe, DecimalPipe, NgTemplateOutlet, IaSheetComponent, AiResponseComponent, ChatContainerComponent, ChatInputComponent, ConversationListComponent, MessageListComponent, PromptSuggestionsComponent, TypingIndicatorComponent, UserMessageComponent, IaAgentCardComponent, IaManageNavComponent, AutoResizeDirective],
  templateUrl: './ia.component.html',
  styleUrls: ['./ia.component.css', './ia-chat-workspace.css'],
})
export class IaComponent extends IaStore {
  protected readonly historicoExpandido = signal(true);
  protected readonly sugestoes = [
    { icon: 'calendar_today', text: 'Quais são as chegadas e saídas de hoje?' },
    { icon: 'meeting_room', text: 'Tem quarto livre para amanhã?' },
    { icon: 'fact_check', text: 'Mostre as tarefas de governança pendentes' },
    { icon: 'receipt_long', text: 'Qual é a nossa política de cancelamento?' },
  ];
  private readonly dialog = inject(Dialog);
  private readonly overlay = inject(Overlay);
  private painel?: DialogRef<unknown>;
  protected readonly perguntasPorResposta = computed(() => {
    const pares = new Map<number, string>();
    let anterior = "";
    for (const item of this.mensagens()) {
      if (item.papel === "user") anterior = item.conteudo;
      if (item.papel === "assistant" && anterior) pares.set(item.id, anterior);
    }
    return pares;
  });
  protected podeReusarTexto() {
    return !!this.agenteSel()?.ativo && !this.enviando() && !this.erroAgentes() && !this.fMsg.value.trim();
  }
  protected reusarTexto(texto: string | undefined) {
    if (texto && this.podeReusarTexto()) this.fMsg.setValue(texto);
  }
  protected readonly provedores: Record<string, string> = { openai: 'OpenAI', anthropic: 'Anthropic', xai: 'xAI', muse: 'Muse AI (Meta)' };

  constructor() {
    super();
    inject(DestroyRef).onDestroy(() => this.painel?.close());
  }

  protected secaoGestaoAtiva(): SecaoGestao {
    const aba = this.aba();
    return aba === 'chat' ? 'agentes' : aba;
  }

  protected politicaAgente(valor: string): string {
    return this.politicas.find(p => p.v === valor)?.r ?? '';
  }

  protected abrirPainel(template: TemplateRef<unknown>, nome: string, amplo = false) {
    if (this.painel) return;
    const ref = this.dialog.open(template, {
      ariaLabel: nome,
      ariaModal: true,
      autoFocus: 'first-heading',
      restoreFocus: true,
      closeOnNavigation: true,
      width: amplo ? 'min(860px, 100vw)' : 'min(520px, 100vw)',
      maxWidth: '100vw',
      panelClass: 'ia-sheet-overlay',
      positionStrategy: this.overlay.position().global().centerHorizontally().bottom('0'),
    });
    this.painel = ref;
    ref.closed.subscribe(() => {
      if (this.painel === ref) this.painel = undefined;
    });
  }

  protected fecharPainel() {
    this.painel?.close();
  }

  protected abrirGestao(template: TemplateRef<unknown>, secao?: SecaoGestao, novo = false) {
    if (this.painel) return;
    this.irParaSecao(secao ?? (this.aprovacoes().length ? 'aprovacoes' : 'agentes'));
    if (novo) this.novoAgente();
    this.abrirPainel(template, 'Gerenciar IA', true);
  }

  protected irParaSecao(secao: SecaoGestao) {
    this.aba.set(secao);
    if (secao === 'aprovacoes') this.recarregarAprovacoes();
  }
}
