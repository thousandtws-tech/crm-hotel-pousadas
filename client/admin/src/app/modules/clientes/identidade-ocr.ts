import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import { interpretarIdentidade, type DadosIdentidade } from './identidade-parser';

// A região de OCR acompanha a moldura central de identidade (92% × 88%).
function fotoDaMoldura(video: HTMLVideoElement): Promise<Blob | null> {
  const { videoWidth: w, videoHeight: h, clientWidth: cw, clientHeight: ch } = video;
  if (!w || !h || !cw || !ch || video.readyState < 2) return Promise.resolve(null);
  const escala = Math.max(cw / w, ch / h);
  const largura = Math.round(cw / escala * .92);
  const altura = Math.round(ch / escala * .88);
  if (largura < 320 || altura < 160) return Promise.resolve(null);
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(largura, 1400);
  canvas.height = Math.round(altura * canvas.width / largura);
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(video, (w - largura) / 2, (h - altura) / 2, largura, altura, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', .9));
}

export async function lerIdentidade(imagem: Blob | HTMLVideoElement, cancelamento: AbortSignal): Promise<DadosIdentidade> {
  const sinal = AbortSignal.any([cancelamento, AbortSignal.timeout(25_000)]);
  sinal.throwIfAborted();
  const base = new URL('assets/', document.baseURI).href;
  let worker: Worker | undefined;
  let cancelar = () => {};
  const interrupcao = new Promise<never>((_, reject) => {
    cancelar = () => reject(sinal.reason);
    sinal.addEventListener('abort', cancelar, { once: true });
  });
  try {
    const pronto = new Promise<Worker>((resolve, reject) => {
      void createWorker('por', OEM.LSTM_ONLY, {
        workerPath: base + 'passaporte-ocr-v1/worker.min.js',
        corePath: base + 'passaporte-ocr-v1/tesseract-core-lstm.wasm.js',
        langPath: base + 'identidade-ocr-v1/',
        workerBlobURL: false,
        errorHandler: reject,
      }).then((w) => {
        if (sinal.aborted) void w.terminate();
        else resolve(w);
      }, reject);
    });
    worker = await Promise.race([pronto, interrupcao]);
    await Promise.race([worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT }), interrupcao]);
    const reconhecer = async (foto: Blob) => {
      const { data } = await Promise.race([worker!.recognize(foto), interrupcao]);
      return interpretarIdentidade(data.text);
    };
    if (imagem instanceof Blob) return await reconhecer(imagem);
    let anterior = '';
    while (!sinal.aborted) {
      const foto = await Promise.race([fotoDaMoldura(imagem), interrupcao]);
      const dados = foto ? await reconhecer(foto) : {};
      const temIdentificador = dados.cpf || dados.documento;
      const suficiente = (dados.nome && temIdentificador) || (temIdentificador && dados.data_nascimento);
      const atual = suficiente ? JSON.stringify(dados) : '';
      if (atual && atual === anterior) return dados;
      anterior = atual;
      await new Promise<void>((resolve) => setTimeout(resolve, 700));
    }
    return {};
  } finally {
    sinal.removeEventListener('abort', cancelar);
    await worker?.terminate();
  }
}
