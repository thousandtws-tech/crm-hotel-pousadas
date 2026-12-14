import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import { interpretarPassaporte, type DadosPassaporte } from './passaporte-mrz';

// Proporções idênticas à mira de foto-capture; object-fit: cover centralizado.
function recortarFaixa(video: HTMLVideoElement): Promise<Blob | null> {
  const { videoWidth, videoHeight, clientWidth, clientHeight } = video;
  if (!videoWidth || !videoHeight || !clientWidth || !clientHeight || video.readyState < 2) {
    return Promise.resolve(null);
  }
  const escala = Math.max(clientWidth / videoWidth, clientHeight / videoHeight);
  const largura = Math.round((clientWidth / escala) * .92);
  const altura = Math.round((clientHeight / escala) * .36);
  if (largura < 240 || altura < 32) return Promise.resolve(null);
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(largura, 1400);
  canvas.height = Math.round(altura * canvas.width / largura);
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(video, (videoWidth - largura) / 2, (videoHeight - altura) / 2,
    largura, altura, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', .9));
}

export async function lerPassaporteNaFaixa(video: HTMLVideoElement, cancelamento: AbortSignal): Promise<DadosPassaporte | null> {
  const sinal = AbortSignal.any([cancelamento, AbortSignal.timeout(20_000)]);
  sinal.throwIfAborted();
  const assets = new URL('assets/passaporte-ocr-v1/', document.baseURI).href;
  let worker: Worker | undefined;
  let cancelar: () => void = () => undefined;
  const interrupcao = new Promise<never>((_, reject) => {
    cancelar = () => reject(sinal.reason);
    sinal.addEventListener('abort', cancelar, { once: true });
  });
  try {
    const inicializacao = new Promise<Worker>((resolve, reject) => {
      void createWorker('ocrb_int', OEM.LSTM_ONLY, {
        workerPath: assets + 'worker.min.js',
        corePath: assets + 'tesseract-core-lstm.wasm.js',
        langPath: assets,
        workerBlobURL: false,
        gzip: false,
        errorHandler: reject,
      }).then((iniciado) => {
        if (sinal.aborted) void iniciado.terminate();
        else resolve(iniciado);
      }, reject);
    });
    worker = await Promise.race([inicializacao, interrupcao]);
    await Promise.race([
      worker.setParameters({
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      }),
      interrupcao,
    ]);
    let anterior = '';
    while (!sinal.aborted) {
      const imagem = await Promise.race([recortarFaixa(video), interrupcao]);
      if (imagem) {
        const { data } = await Promise.race([worker.recognize(imagem), interrupcao]);
        const dados = interpretarPassaporte(data.text);
        const chave = dados ? JSON.stringify(dados) : '';
        // Dois quadros consecutivos reduzem oscilações nos campos sem dígito verificador.
        if (dados && chave === anterior) return dados;
        anterior = chave;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 650));
    }
    return null;
  } finally {
    sinal.removeEventListener('abort', cancelar);
    await worker?.terminate();
  }
}
