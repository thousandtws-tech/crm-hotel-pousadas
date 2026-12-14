// Components adapted from Angular AI Kit (MIT, Hassan Tayyab) for Angular 22 / Material.
import { ChangeDetectionStrategy as CD, Component, computed, input, output, signal } from '@angular/core';
import { Marked, type Tokens } from 'marked';
import { IconButtonComponent } from './chat-ui';

const marked = new Marked({
  breaks:true,gfm:true,async:false,
  renderer:{html:()=>'',image:()=>'[imagem omitida]'},
});
type Piece = {type:'html';html:string} | {type:'code';code:string;language:string};
function blocks(source:string):Piece[]{
  const result:Piece[]=[];
  const tokens=marked.lexer(source);
  let chunk:typeof tokens[number][]=[];
  const flush=()=>{if(chunk.length){result.push({type:'html',html:marked.parser(chunk)});chunk=[];}};
  for(const token of tokens){
    if(token.type==='code'){
      flush(); const code=token as Tokens.Code;
      result.push({type:'code',code:code.text,language:(code.lang??'').trim().split(/\s+/)[0]||'texto'});
    }else chunk.push(token);
  }
  flush();return result;
}
@Component({
  selector:'ai-code-block',imports:[IconButtonComponent],changeDetection:CD.OnPush,
  template:`<div class="code-title"><span>{{language()}}</span><ai-icon-button icon="content_copy" label="Copiar código" (pressedAction)="copy.emit(code())"/></div>
    <pre tabindex="0" aria-label="Bloco de código"><code>@for(line of lines();track $index){<span>{{line || ' '}}</span>}</code></pre>`,
  styles:`:host{display:block;border:1px solid var(--bd,#e4e7ec);border-radius:12px;overflow:hidden;margin-bottom:.75em}
  .code-title{display:flex;justify-content:space-between;align-items:center;padding-inline:10px;font-size:.76rem;color:var(--tx-sec,#475467);background:var(--bg-alt,#f2f4f7)}
  pre{margin:0;padding:10px 12px;overflow:auto}code{counter-reset:line;display:block;font-family:monospace}code span{display:block;counter-increment:line}
  code span::before{content:counter(line);display:inline-block;width:2.8em;user-select:none;opacity:.55}`,
})
export class CodeBlockComponent {
  readonly code=input.required<string>();readonly language=input('texto');readonly copy=output<string>();
  protected readonly lines=computed(()=>this.code().split('\n'));
}
@Component({
  selector:'ai-markdown-renderer',imports:[CodeBlockComponent],changeDetection:CD.OnPush,
  template:`@for(piece of rendered();track $index){@if(piece.type==='code'){
    <ai-code-block [code]="piece.code" [language]="piece.language" (copy)="codeBlockCopy.emit($event)" />
  }@else{<div class="prose" [innerHTML]="piece.html"></div>}}`,
  styleUrl:'./ai-response.component.css',
})
export class MarkdownRendererComponent {
  readonly content=input.required<string>(); readonly codeBlockCopy=output<string>();
  protected readonly rendered=computed(()=>blocks(this.content()));
}
@Component({
  selector:'ai-feedback-buttons',imports:[IconButtonComponent],changeDetection:CD.OnPush,
  host:{role:'group','aria-label':'Avaliação local da resposta'},
  template:`<ai-icon-button icon="thumb_up" label="Resposta útil" [pressed]="value()==='up'" (pressedAction)="toggle('up')"/>
    <ai-icon-button icon="thumb_down" label="Resposta não útil" [pressed]="value()==='down'" (pressedAction)="toggle('down')"/>`,
})
export class FeedbackButtonsComponent {
  protected readonly value=signal<'up'|'down'|null>(null);
  protected toggle(v:'up'|'down'){this.value.update(cur=>cur===v?null:v);}
}
@Component({
  selector:'ai-response-actions',imports:[IconButtonComponent,FeedbackButtonsComponent],changeDetection:CD.OnPush,
  template:`<ng-content/><ai-icon-button icon="content_copy" label="Copiar resposta" (pressedAction)="copy.emit()"/>
    <ai-icon-button icon="refresh" label="Preparar nova tentativa" [disabled]="!canRetry()" (pressedAction)="retry.emit()"/>
    <ai-feedback-buttons/>`,
  styles:`:host{display:flex;align-items:center;flex-wrap:wrap;gap:4px;color:var(--tx-sec,#475467)}`,
})
export class ResponseActionsComponent {
  readonly canRetry=input(false); readonly copy=output<void>();readonly retry=output<void>();
}
