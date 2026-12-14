// Impressão da FNRH — Ficha Nacional de Registro de Hóspedes.
// Renderiza o snapshot imutável `Fnrh.dados` em um iframe oculto
// (não depende de window.open, que pode ser bloqueado).
//
// Separação: fnrh-print.view-model.ts monta os dados escapados,
// fnrh-print.template.ts renderiza o documento, este arquivo só
// cuida da mecânica de impressão.

import { Fnrh } from '@core/models/reservas.models';
import type { IdentidadePousadaStore } from '@core/services/identidade-pousada.store';
import { montarFnrhView } from './fnrh-print.view-model';
import { fnrhHtml } from './fnrh-print.template';

/** Abre a ficha em iframe oculto e dispara a impressão do navegador. */
export function imprimirFnrh(f: Fnrh, identidade: IdentidadePousadaStore): void {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText =
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  if (!win) {
    iframe.remove();
    return;
  }
  const doc = win.document;
  doc.open();
  doc.write(fnrhHtml(montarFnrhView(f)));
  doc.close();
  const marca = identidade.configuracao();
  for (const [variavel, cor] of [
    ['--ficha-primaria', marca?.primaria],
    ['--ficha-destaque', marca?.destaque],
    ['--ficha-fundo', marca?.aparencia?.fundo_cartoes],
    ['--ficha-borda', marca?.aparencia?.borda_cartoes],
  ] as const) {
    if (cor) doc.documentElement.style.setProperty(variavel, cor);
  }
  const faixa = doc.createElement('div');
  faixa.className = 'marca-ficha';
  const logo = doc.createElement('img');
  logo.alt = '';
  const logoOficial = new URL('icons/icon-192-v2.png', document.baseURI).href;
  logo.src = new URL(identidade.logoMenu(), document.baseURI).href;
  const nome = doc.createElement('strong');
  nome.textContent = identidade.nome();
  faixa.append(logo, nome);
  doc.body.prepend(faixa);

  win.addEventListener('afterprint', () => iframe.remove());
  const carregarLogo = logo.decode().catch(async () => {
    if (logo.src !== logoOficial) {
      logo.src = logoOficial;
      await logo.decode();
    } else {
      logo.remove();
    }
  }).catch(() => logo.remove());
  let limite: ReturnType<typeof setTimeout> | undefined;
  const esperarLayout = new Promise<void>((resolve) => {
    limite = setTimeout(() => {
      logo.remove();
      resolve();
    }, 1600);
  });
  void Promise.race([carregarLogo, esperarLayout]).then(() => {
    clearTimeout(limite);
    win.focus();
    win.print();
    setTimeout(() => iframe.remove(), 60_000);
  });
}
