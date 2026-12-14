// UI de shell — template, estilos e bindings. A lógica vive em shell.store.ts.
import { Component } from '@angular/core';
import { DatePipe, NgOptimizedImage } from '@angular/common';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ShellStore } from './shell.store';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, CdkTrapFocus, MatIconModule, MatTooltipModule, NgOptimizedImage, DatePipe],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css',
})
export class ShellComponent extends ShellStore {}
