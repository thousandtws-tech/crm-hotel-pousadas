import { Component, inject } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { HOTEL_CONFIG } from '../../core/config/hotel-config';
import { IconComponent } from '../../shared/components/icons/icon.component';

export type TipoLegal = 'privacidade' | 'termos';

/** Exibe Política de Privacidade ou Termos de Reserva em sheet/modal
 *  para o hóspede consultar sem sair do formulário de reserva. */
@Component({
  selector: 'app-legal-sheet',
  imports: [IconComponent],
  host: {
    class: 'flex flex-col max-h-[88dvh] w-full',
    'data-lenis-prevent': '',
  },
  template: `
    <!-- alça -->
    <div class="flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
      <span class="w-9 h-1 rounded-full bg-[#DCE6EA]"></span>
    </div>

    <!-- cabeçalho fixo -->
    <div class="px-5 sm:px-7 py-3.5 border-b border-[#DCE6EA] flex items-center justify-between gap-4 shrink-0">
      <div>
        <span class="type-eyebrow text-[#8A5A1E] block text-[10px]">
          {{ tipo === 'privacidade' ? 'LGPD · Lei nº 13.709/2018' : 'Condições de Hospedagem' }}
        </span>
        <h3 class="font-serif text-xl sm:text-2xl text-[var(--color-ocean-deep)]">
          {{ tipo === 'privacidade' ? 'Política de Privacidade' : 'Termos de Reserva' }}
        </h3>
      </div>
      <button
        type="button"
        class="w-9 h-9 p-0 leading-none rounded-full bg-[#EEF3F5] text-[var(--color-ocean-deep)] inline-flex items-center justify-center hover:bg-[#DCE6EA] cursor-pointer"
        aria-label="Fechar"
        (click)="fechar()"
      >
        <app-icon name="x" [size]="16"></app-icon>
      </button>
    </div>

    <!-- conteúdo rolável -->
    <div
      class="qt-corpo flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-7 space-y-5 text-sm text-[#536B73] leading-relaxed"
      data-lenis-prevent
      tabindex="0"
    >
      @if (tipo === 'privacidade') {
        <div class="p-4 rounded-xl bg-[#FAF8F5] border border-[#DCE6EA] text-[var(--color-ocean-deep)]">
          <p class="font-medium mb-1">Compromisso de Sigilo — {{ hotel.businessName }}</p>
          <p class="text-xs text-[#536B73]">
            Não comercializamos nem compartilhamos indevidamente seus dados pessoais. As informações
            coletadas destinam-se exclusivamente à formalização da reserva, preenchimento da FNRH e
            atendimento durante a hospedagem.
          </p>
        </div>

        <div>
          <h4 class="font-serif text-base text-[var(--color-ocean-deep)] mb-1.5">1. Dados Coletados e Finalidade</h4>
          <p>
            Coletamos nome completo, CPF, data de nascimento, e-mail e telefone para identificação do
            hóspede titular, emissão de comprovantes/voucher, comunicação transacional sobre a estadia
            e cumprimento da Ficha Nacional de Registro de Hóspedes (FNRH — Ministério do Turismo).
          </p>
        </div>

        <div>
          <h4 class="font-serif text-base text-[var(--color-ocean-deep)] mb-1.5">2. Compartilhamento e Segurança</h4>
          <p>
            Os pagamentos online são processados diretamente por gateway certificado PCI-DSS, sem
            armazenamento de dados de cartão pela pousada. Seus dados são mantidos sob controle de
            acesso restrito à equipe de recepção e administração.
          </p>
        </div>

        <div>
          <h4 class="font-serif text-base text-[var(--color-ocean-deep)] mb-1.5">3. Direitos do Titular (LGPD)</h4>
          <p>
            Você pode solicitar confirmação de tratamento, correção, atualização ou revogação de
            consentimentos opcionais a qualquer momento pelos canais oficiais da {{ hotel.businessName }}
            ({{ hotel.phone }}).
          </p>
        </div>
      } @else {
        <div class="p-4 rounded-xl bg-[#FAF8F5] border border-[#DCE6EA] text-[var(--color-ocean-deep)]">
          <p class="font-medium mb-1">Transparência na Reserva — {{ hotel.businessName }}</p>
          <p class="text-xs text-[#536B73]">
            Condições aplicáveis às reservas realizadas pelo motor oficial da pousada, em conformidade
            com o Código de Defesa do Consumidor (Lei nº 8.078/1990).
          </p>
        </div>

        <div>
          <h4 class="font-serif text-base text-[var(--color-ocean-deep)] mb-1.5">1. Check-in, Check-out e Documentação</h4>
          <p>
            O check-in inicia a partir das {{ hotel.checkInLabel }} e o check-out encerra até as {{ hotel.checkOutLabel }}. No momento da entrada é
            obrigatória a apresentação de documento oficial com foto de todos os hóspedes (e autorização
            legal no caso de menores desacompanhados dos pais).
          </p>
        </div>

        <div>
          <h4 class="font-serif text-base text-[var(--color-ocean-deep)] mb-1.5">2. Pagamento e Confirmação</h4>
          <p>
            As tarifas exibidas correspondem ao período e ao número de hóspedes informados. A confirmação
            definitiva da reserva ocorre mediante validação do pagamento pelo sistema ou confirmação com
            a recepção.
          </p>
        </div>

        <div>
          <h4 class="font-serif text-base text-[var(--color-ocean-deep)] mb-1.5">3. Cancelamento e Alterações</h4>
          <p>
            Valem as condições apresentadas e aceitas na contratação. Em contratações à distância, o art. 49 do CDC garante sete dias da assinatura ou do recebimento do serviço para desistir, com devolução integral, imediata e monetariamente atualizada. Solicite pelo canal da compra ou pelo voucher online e guarde a confirmação.
          </p>
        </div>

        <div>
          <h4 class="font-serif text-base text-[var(--color-ocean-deep)] mb-1.5">4. Convivência e Capacidade</h4>
          <p>
            A ocupação máxima da acomodação deve respeitar a capacidade contratada. Dúvidas ou pedidos
            especiais podem ser tratados diretamente pelo telefone/WhatsApp {{ hotel.phone }}.
          </p>
        </div>
      }
    </div>

    <!-- rodapé fixo -->
    <div class="shrink-0 border-t border-[#DCE6EA] bg-white px-5 sm:px-7 py-3.5 flex justify-end">
      <button
        type="button"
        class="btn-primary px-6 py-2 text-sm cursor-pointer"
        (click)="fechar()"
      >
        Entendi
      </button>
    </div>
  `,
})
export class LegalSheetComponent {
  private readonly ref = inject(MatBottomSheetRef<LegalSheetComponent>);
  protected readonly tipo = inject<TipoLegal>(MAT_BOTTOM_SHEET_DATA);
  protected readonly hotel = HOTEL_CONFIG;

  protected fechar(): void {
    this.ref.dismiss();
  }
}
