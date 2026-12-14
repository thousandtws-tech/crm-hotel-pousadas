import { HttpErrorResponse } from '@angular/common/http';
import { FormControl } from '@angular/forms';
import { marcarCpfJaCadastrado } from './cpf-cadastro-erro';

const erro = (codigo: string, status = 409) =>
  new HttpErrorResponse({ status, error: { erro: { codigo } } });

describe('Erro de CPF no cadastro', () => {
  it('marca o campo se o mesmo CPF voltar duplicado, mesmo com máscara diferente', () => {
    const campo = new FormControl('529.982.247-25', { nonNullable: true });
    expect(marcarCpfJaCadastrado(erro('CPF_JA_CADASTRADO'), campo, '52998224725')).toBe(true);
    expect(campo.hasError('cpfJaCadastrado')).toBe(true);
    expect(campo.touched).toBe(true);
    campo.setValue('000.111.222-33');
    expect(campo.hasError('cpfJaCadastrado')).toBe(false);
  });

  it('não atribui ao campo um conflito diferente, um HTTP incorreto ou uma resposta antiga', () => {
    const campo = new FormControl('529.982.247-25', { nonNullable: true });
    expect(marcarCpfJaCadastrado(erro('CONFLITO'), campo, campo.value)).toBe(false);
    expect(marcarCpfJaCadastrado(erro('CPF_JA_CADASTRADO', 500), campo, campo.value)).toBe(false);
    expect(marcarCpfJaCadastrado(erro('CPF_JA_CADASTRADO'), campo, '00011122233')).toBe(false);
    expect(campo.errors).toBeNull();
  });
});
