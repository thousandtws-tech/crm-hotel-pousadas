import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { IdentidadeVisualStore } from './identidade-visual.store';

@Component({
  selector: 'app-identidade-visual',
  imports: [ReactiveFormsModule, MatIconModule],
  templateUrl: './identidade-visual.component.html',
  styleUrl: './identidade-visual.component.css',
})
export class IdentidadeVisualComponent extends IdentidadeVisualStore {}
