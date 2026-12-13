import { expect, it, vi } from 'vitest';
import { nativeComputoPreview, type NativePayload } from '@/lib/preventivi/nativeComputoPreview';
const m=vi.hoisted(()=>({bagni:vi.fn(),climatizzazione:vi.fn(),elettrico:vi.fn(),termoidraulico:vi.fn(),pavimenti:vi.fn(),piscine:vi.fn(),ristrutturazione:vi.fn(),tetti:vi.fn()}));
vi.mock('@/hooks/useBagniPDF',()=>({renderBgnPreviewBlobUrl:m.bagni}));
vi.mock('@/hooks/useClimatizzazionePDF',()=>({renderClmPreviewBlobUrl:m.climatizzazione}));
vi.mock('@/hooks/useElettricoPDF',()=>({renderElePreviewBlobUrl:m.elettrico}));
vi.mock('@/hooks/useTermoidraulicoPDF',()=>({renderIdrPreviewBlobUrl:m.termoidraulico}));
vi.mock('@/hooks/usePavimentiPDF',()=>({renderPavPreviewBlobUrl:m.pavimenti}));
vi.mock('@/hooks/usePiscinePDF',()=>({renderPisPreviewBlobUrl:m.piscine}));
vi.mock('@/hooks/useRistrutturazionePDF',()=>({renderRstPreviewBlobUrl:m.ristrutturazione}));
vi.mock('@/hooks/useTettiPDF',()=>({renderTetPreviewBlobUrl:m.tetti}));
it('usa il renderer nativo scelto conservando progetto, modello, righe e foto, senza chiamare gli altri motori',async()=>{
 const payload:NativePayload={progetto:{id:'progetto-sintetico',company_id:'azienda-sintetica'},computo:[],template:{id:'modello-scelto'},media:[{id:'foto-sintetica'}]};
 for(const module of ['bagni','climatizzazione','elettrico','termoidraulico','pavimenti','piscine','ristrutturazione','tetti'] as const){
  vi.clearAllMocks();m[module].mockResolvedValueOnce(`blob:${module}`);
  expect(await nativeComputoPreview(module,payload)).toBe(`blob:${module}`);
  expect(m[module]).toHaveBeenCalledExactlyOnceWith(payload);
  for(const other of Object.keys(m) as Array<keyof typeof m>) if(other!==module) expect(m[other]).not.toHaveBeenCalled();
 }
});
