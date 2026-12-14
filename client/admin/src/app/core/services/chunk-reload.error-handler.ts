import { DOCUMENT } from '@angular/common';
import { ErrorHandler, inject } from '@angular/core';
import { requiresManualRecovery } from './app-update.service';

const CHUNK_FAILURE =
  /Failed to fetch dynamically imported module|ChunkLoadError|Importing a module script failed|error loading dynamically imported module/i;

export class ChunkReloadErrorHandler implements ErrorHandler {
  private readonly doc = inject(DOCUMENT);

  handleError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    if (CHUNK_FAILURE.test(message)) requiresManualRecovery(this.doc);
    // Não recarrega enquanto a recepção estiver preenchendo uma operação.
    console.error(error);
  }
}
