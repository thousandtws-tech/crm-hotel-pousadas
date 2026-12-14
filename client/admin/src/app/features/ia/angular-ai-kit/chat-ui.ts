// UI adapted from Angular AI Kit (MIT, Hassan Tayyab), using the CRM theme and Material icons.
import { ChangeDetectionStrategy as CD, Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { AutoResizeDirective } from './auto-resize.directive';

@Component({selector:'ai-chat-container',host:{role:'region'},template:'<ng-content />',changeDetection:CD.OnPush})
export class ChatContainerComponent {}
@Component({selector:'ai-message-list',host:{role:'log','aria-live':'polite'},template:'<ng-content />',changeDetection:CD.OnPush})
export class MessageListComponent {}
@Component({selector:'ai-conversation-list',template:'<ng-content />',styles:':host{display:flex;flex-direction:column;min-height:0;gap:inherit}',changeDetection:CD.OnPush})
export class ConversationListComponent {}

@Component({
  selector:'ai-icon-button', imports:[MatIconModule], changeDetection:CD.OnPush,
  template:`<button type="button" [disabled]="disabled()" [attr.aria-label]="label()" [attr.title]="label()"
    [attr.aria-pressed]="pressed()" (click)="pressedAction.emit()">@if(icon()==="attach_file"){<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m20.5 11.5-8.9 9a5 5 0 0 1-7.1-7.1l9.3-9.3a3.5 3.5 0 0 1 5 5l-9.3 9.3a2 2 0 0 1-2.8-2.8l8.5-8.5"/></svg>}@else{<mat-icon aria-hidden="true">{{icon()}}</mat-icon>}</button>`,
  styles:`:host{display:inline-flex}button{display:grid;place-items:center;min-width:36px;height:36px;padding:0 6px;border:0;border-radius:9px;color:var(--tx-sec,#475467);background:transparent}
  button:hover:not(:disabled),button[aria-pressed=true]{background:var(--brand-50,#eef4ff);color:var(--brand-700,#3538cd)}
  button:focus-visible{outline:2px solid var(--brand-600,#444ce7)}button:disabled{opacity:.5}mat-icon{font-size:18px;width:18px;height:18px}`,
})
export class IconButtonComponent {
  readonly icon=input.required<string>(); readonly label=input.required<string>();
  readonly disabled=input(false); readonly pressed=input<boolean|null>(null);
  readonly pressedAction=output<void>();
}

@Component({
  selector:'ai-message-actions',imports:[IconButtonComponent],changeDetection:CD.OnPush,
  template:`<ai-icon-button icon="content_copy" label="Copiar mensagem" (pressedAction)="copy.emit()"/>
    <ai-icon-button icon="edit" label="Editar como novo rascunho" [disabled]="editDisabled()" (pressedAction)="edit.emit()"/>`,
})
export class MessageActionsComponent {
  readonly editDisabled=input(false); readonly copy=output<void>(); readonly edit=output<void>();
}

@Component({
  selector:'ai-user-message',imports:[MessageActionsComponent],changeDetection:CD.OnPush,
  template:`<p>{{content()}}</p><footer><ng-content/>
    <ai-message-actions [editDisabled]="editDisabled()" (copy)="copy.emit(content())" (edit)="edit.emit(content())"/></footer>`,
  styles:`p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}footer{display:flex;align-items:center;justify-content:flex-end;gap:6px}
  :host ::ng-deep time{font-size:.72rem;color:var(--tx-sec,#475467)}`,
})
export class UserMessageComponent {
  readonly content=input.required<string>(); readonly editDisabled=input(false);
  readonly copy=output<string>(); readonly edit=output<string>();
}

@Component({
  selector:'ai-prompt-suggestions',imports:[MatIconModule],changeDetection:CD.OnPush,
  template:`<div role="group" aria-label="Sugestões de mensagem">@for (suggestion of suggestions(); track suggestion.text) {
    <button type="button" [disabled]="disabled()" (click)="select.emit(suggestion.text)">
      <mat-icon aria-hidden="true">{{ suggestion.icon }}</mat-icon>
      <span>{{ suggestion.text }}</span>
    </button>
  }</div>`,
  styles:`
    :host { display: block; flex: none; width: min(100%, calc(var(--chat-width, 720px) + 32px)); margin-inline: auto; padding: 8px 16px 16px; }
    div { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
    button { display: grid; align-content: start; justify-items: start; gap: 8px; min-height: 88px; border: 1px solid transparent; border-radius: 12px; padding: 12px; text-align: start; font: inherit; font-size: .8125rem; background: var(--chat-subtle, #f3f6f6); color: inherit; }
    button:hover:not(:disabled) { border-color: var(--chat-border, #dfe5e7); background: var(--brand-hover, #e9eef0); }
    button:focus-visible { outline: 2px solid var(--brand-focus, #17647c); outline-offset: 2px; }
    button:disabled { opacity: .55; }
    mat-icon { width: 18px; height: 18px; font-size: 18px; color: var(--chat-accent, #14303c); }
    @container (max-width: 620px) {
      div { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      button { grid-template-columns: auto minmax(0, 1fr); align-content: center; align-items: start; min-height: 64px; padding: 8px; }
    }
  `,
})
export class PromptSuggestionsComponent {
  readonly suggestions=input.required<readonly {icon:string;text:string}[]>(); readonly disabled=input(false); readonly select=output<string>();
}

@Component({
  selector:'ai-streaming-text',changeDetection:CD.OnPush,
  template:`{{content()}}@if(active()){<span class="cursor" aria-hidden="true"></span>}`,
  styles:`.cursor{display:inline-block;width:.45em;height:.9em;vertical-align:-.1em;margin-inline-start:4px;background:currentColor;opacity:.42}`,
})
export class StreamingTextComponent {
  readonly content=input.required<string>(); readonly active=input(false);
}

@Component({
  selector:'ai-typing-indicator',imports:[StreamingTextComponent],changeDetection:CD.OnPush,
  host:{role:'status'},
  template:`<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><ai-streaming-text [content]="text()" />`,
  styles:`:host{display:inline-flex;align-items:center;gap:8px;color:var(--tx-sec,#475467);font-size:.83rem;min-height:34px}
  .dots{display:inline-flex;gap:4px}.dots i{width:5px;height:5px;border-radius:50%;background:currentColor;animation:pulse 1.2s ease-in-out infinite}
  .dots i:nth-child(2){animation-delay:.16s}.dots i:nth-child(3){animation-delay:.32s}
  @keyframes pulse{50%{transform:translateY(-3px);opacity:.48}}@media(prefers-reduced-motion:reduce){.dots i{animation:none}}`,
})
export class TypingIndicatorComponent { readonly text=input('Carregando…'); }

@Component({
  selector:'ai-attachment-card',imports:[IconButtonComponent],changeDetection:CD.OnPush,
  template:`<strong>{{name()}}</strong><small>Texto local. Revise antes de enviar ao assistente.</small>
    <div><button type="button" (click)="insert.emit()">Inserir no rascunho</button>
    <ai-icon-button icon="close" label="Remover arquivo" (pressedAction)="remove.emit()" /></div>`,
  styles:`:host{display:grid;gap:4px;padding:8px 12px;border:1px solid var(--bd,#e4e7ec);border-radius:12px;overflow-wrap:anywhere}
  small{color:var(--tx-sec,#475467)}div{display:flex;align-items:center;justify-content:space-between;gap:8px}
  div>button{font:inherit;color:var(--brand-700,#3538cd);border:0;background:transparent;text-decoration:underline;padding:3px 0}`,
})
export class AttachmentCardComponent {
  readonly name=input.required<string>();readonly remove=output<void>();readonly insert=output<void>();
}

@Component({
  selector:'ai-chat-input',imports:[ReactiveFormsModule,AutoResizeDirective,MatIconModule,IconButtonComponent,AttachmentCardComponent],
  changeDetection:CD.OnPush,styleUrl:'./chat-input.css',
  template:`<form aria-label="Escrever mensagem" (submit)="submit($event)">
    @if(arquivo(); as a){<ai-attachment-card [name]="a.name" (remove)="clearFile()" (insert)="insertFile()"/>}
    @if(aviso()){<span role="status" class="hint">{{aviso()}}</span>}
    <div class="composer-caixa">
      <input type="file" #arquivos hidden accept=".txt,.md" (change)="readFile(arquivos)" />
      <textarea #editor [formControl]="control()" aiAutoResize [content]="control().value"
        [minHeight]="40" [maxHeight]="148" rows="1" [readOnly]="readOnly()" [placeholder]="placeholder()"
        aria-label="Mensagem para o agente" aria-description="Enter envia. Shift + Enter quebra a linha."
        (keydown.enter)="keyboard($event)"></textarea>
      <div class="composer-acoes">
        <ai-icon-button icon="attach_file" label="Adicionar arquivo de texto ao rascunho" [disabled]="readOnly() || busy()" (pressedAction)="arquivos.click()"/>
        <button type="submit" class="send" aria-label="Enviar mensagem" [disabled]="blocked() || !control().value.trim()">
          <mat-icon aria-hidden="true">{{busy() ? 'hourglass_top' : 'arrow_upward'}}</mat-icon>
        </button>
      </div>
    </div>
    <p class="hint tips">Revise dados importantes antes de agir.</p>
  </form>`,
})
export class ChatInputComponent {
  readonly control=input.required<FormControl<string>>(); readonly readOnly=input(false);
  readonly blocked=input(false); readonly busy=input(false); readonly placeholder=input('Escreva sua mensagem…');
  readonly messageSubmit=output<void>(); readonly arquivo=signal<{name:string;text:string}|null>(null);
  readonly aviso=signal(''); private revision=0;
  private readonly editor=viewChild<ElementRef<HTMLTextAreaElement>>('editor');
  focus(){this.editor()?.nativeElement.focus();}
  submit(event:Event){event.preventDefault();if(!this.blocked() && this.control().value.trim())this.messageSubmit.emit();}
  keyboard(event:Event){if(event instanceof KeyboardEvent && !event.shiftKey && !event.isComposing){this.submit(event);}}
  clearFile(){this.revision++;this.arquivo.set(null);this.aviso.set('');}
  async readFile(input:HTMLInputElement){
    const file=input.files?.[0];input.value='';this.clearFile();const req=this.revision;
    if(!file || this.readOnly() || this.busy())return;
    if(!/\.(txt|md)$/i.test(file.name) || file.size>4096 || !file.size){this.aviso.set('Use um arquivo TXT ou MD de até 4 KB.');return;}
    try{const text=(await file.text()).trim();if(req!==this.revision)return;
      if(!text || /[\x00-\x08\x0e-\x1f\ufffd]/.test(text)){this.aviso.set('O arquivo não contém texto UTF-8 válido.');return;}
      this.arquivo.set({name:file.name,text});}
    catch{if(req===this.revision)this.aviso.set('Não foi possível ler esse arquivo.');}
  }
  insertFile(){
    const a=this.arquivo();if(!a||this.readOnly()||this.busy())return;
    const atual=this.control().value.trimEnd();
    this.control().setValue([atual,a.text].filter(Boolean).join('\n\n'));
    this.clearFile();
  }
}
