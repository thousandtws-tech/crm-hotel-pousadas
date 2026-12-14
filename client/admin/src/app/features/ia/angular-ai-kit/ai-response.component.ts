// Adapted from Angular AI Kit AiResponseComponent, MIT, Hassan Tayyab.
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MarkdownRendererComponent, ResponseActionsComponent } from './message-rendering';

@Component({
  selector:'ai-response',
  imports:[MarkdownRendererComponent,ResponseActionsComponent],
  changeDetection:ChangeDetectionStrategy.OnPush,
  template:`<ai-markdown-renderer [content]="content()" (codeBlockCopy)="copy.emit($event)"/>
    @if(showActions()){
      <ai-response-actions [canRetry]="canRetry()" (copy)="copy.emit(content())" (retry)="retry.emit()"><ng-content/></ai-response-actions>
    }`,
  styles:':host{display:block;min-width:0}',
})
export class AiResponseComponent {
  readonly content=input.required<string>();readonly showActions=input(true);readonly canRetry=input(false);
  readonly copy=output<string>();readonly retry=output<void>();
}
