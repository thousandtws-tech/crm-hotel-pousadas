import { HttpErrorResponse } from '@angular/common/http';
import type { FormControl } from '@angular/forms';
import type { ApiErro } from '@core/models/comum.models';

export function marcarCpfJaCadastrado(
  erro: unknown, campo: FormControl<string>, cpfEnviado: string,
): boolean {
  if (!(erro instanceof HttpErrorResponse) || erro.status !== 409) return false;
  if ((erro.error as Partial<ApiErro> | null)?.erro?.codigo !== 'CPF_JA_CADASTRADO') return false;
  // Uma resposta atrasada sobre outro CPF não invalida o campo atual.
  if (campo.value.replace(/\D/g, '') !== cpfEnviado.replace(/\D/g, '')) return false;
  campo.setErrors({ ...campo.errors, cpfJaCadastrado: true });
  campo.markAsTouched();
  return true;
}
