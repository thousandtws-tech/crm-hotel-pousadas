// UI de login — template, estilos e bindings. A lógica vive em login.store.ts.
import { Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ButtonLoadingDirective } from '@shared/loaders';
import { LoginStore } from './login.store';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, MatIconModule, ButtonLoadingDirective],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent extends LoginStore {}
