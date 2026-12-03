import type { NativeComputoModule, NativeComputoRow } from './wizardAiDraft';

export type NativePayload = { progetto: object; computo: NativeComputoRow[]; template?: object | null; media: object[] };
/** Dispatch to the existing module's renderer, with its model snapshot resolver.
 * No generic template, PDF upload, signature or save operation is introduced here. */
export async function nativeComputoPreview(module: NativeComputoModule, payload: NativePayload): Promise<string> {
  switch (module) {
    case 'bagni': { const m = await import('@/hooks/useBagniPDF'); return m.renderBgnPreviewBlobUrl(payload as Parameters<typeof m.renderBgnPreviewBlobUrl>[0]); }
    case 'climatizzazione': { const m = await import('@/hooks/useClimatizzazionePDF'); return m.renderClmPreviewBlobUrl(payload as Parameters<typeof m.renderClmPreviewBlobUrl>[0]); }
    case 'elettrico': { const m = await import('@/hooks/useElettricoPDF'); return m.renderElePreviewBlobUrl(payload as Parameters<typeof m.renderElePreviewBlobUrl>[0]); }
    case 'termoidraulico': { const m = await import('@/hooks/useTermoidraulicoPDF'); return m.renderIdrPreviewBlobUrl(payload as Parameters<typeof m.renderIdrPreviewBlobUrl>[0]); }
    case 'pavimenti': { const m = await import('@/hooks/usePavimentiPDF'); return m.renderPavPreviewBlobUrl(payload as Parameters<typeof m.renderPavPreviewBlobUrl>[0]); }
    case 'piscine': { const m = await import('@/hooks/usePiscinePDF'); return m.renderPisPreviewBlobUrl(payload as Parameters<typeof m.renderPisPreviewBlobUrl>[0]); }
    case 'ristrutturazione': { const m = await import('@/hooks/useRistrutturazionePDF'); return m.renderRstPreviewBlobUrl(payload as Parameters<typeof m.renderRstPreviewBlobUrl>[0]); }
    case 'tetti': { const m = await import('@/hooks/useTettiPDF'); return m.renderTetPreviewBlobUrl(payload as Parameters<typeof m.renderTetPreviewBlobUrl>[0]); }
  }
}

