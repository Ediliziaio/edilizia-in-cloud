import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const {GlobalWorkerOptions:actualWorkerOptions}=await vi.importActual<typeof import('pdfjs-dist')>('pdfjs-dist/legacy/build/pdf.mjs');
const actualWorkerModule=await vi.importActual<{WorkerMessageHandler:unknown}>('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
const state=vi.hoisted(()=>({worker:undefined as unknown,getDocument:vi.fn(),destroy:vi.fn(),render:vi.fn()}));
vi.mock('pdfjs-dist',async()=>{
 const actual=await vi.importActual<typeof import('pdfjs-dist')>('pdfjs-dist/legacy/build/pdf.mjs');
 return {...actual,getDocument:state.getDocument};
});
// Reproduce Vite's actual namespace-instead-of-URL failure with the real worker
// module and PDF.js's real setter; only canvas rendering is simulated.
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url',()=>({get default(){return state.worker;}}));
import {prepareQuoteVision} from '@/lib/preventivi/quoteVision';
import {readPlanInBrowser} from '@/lib/preventivi/quoteBrowserPlan';
const jpeg='data:image/jpeg;base64,'+btoa('\xff\xd8\xff'+'0'.repeat(100));
const file=()=>new Blob(['%PDF-1.7 synthetic bytes'],{type:'application/pdf'});
beforeEach(()=>{
 vi.clearAllMocks();vi.stubEnv('DEV',true);state.worker=actualWorkerModule;actualWorkerOptions.workerSrc='';
 state.destroy.mockResolvedValue(undefined);state.render.mockReturnValue({promise:Promise.resolve(),cancel:vi.fn()});
 state.getDocument.mockReturnValue({destroy:state.destroy,promise:Promise.resolve({numPages:1,getPage:async()=>({
  getViewport:({scale}:{scale:number})=>({width:600*scale,height:900*scale}),render:state.render,
  streamTextContent:()=>new ReadableStream({start(controller){controller.enqueue({items:[]});controller.close();}}),
 })})});
 vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({} as CanvasRenderingContext2D);
 vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue(jpeg);
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();actualWorkerOptions.workerSrc='';});
describe('Binding PDF.js reale nei percorsi AI locali',()=>{
 it('riproduce il rifiuto del vero namespace worker da parte del setter reale',()=>{
  expect(typeof actualWorkerModule.WorkerMessageHandler).toBe('function');
  expect(()=>{actualWorkerOptions.workerSrc=actualWorkerModule as unknown as string;}).toThrow(/workerSrc.*type/);
 });
 it('prepara il JPEG locale con il ripiego stringa quando Vite consegna il namespace',async()=>{
  const result=await prepareQuoteVision(file(),'a'.repeat(64),1,new AbortController().signal);
  expect(result).toEqual({attachmentId:'a'.repeat(64),page:1,dataUrl:jpeg});
  expect(actualWorkerOptions.workerSrc).toBe('/node_modules/pdfjs-dist/build/pdf.worker.min.mjs');
  expect(state.getDocument).toHaveBeenCalledOnce();expect(state.render).toHaveBeenCalledOnce();expect(state.destroy).toHaveBeenCalledOnce();
  expect(state.getDocument.mock.calls[0][0].data).toBeInstanceOf(Uint8Array);
 });
 it('applica lo stesso binding all’estrazione locale dei testi del PDF',async()=>{
  const reading=await readPlanInBrowser(file(),1,new AbortController().signal);
  expect(reading).toMatchObject({engine:'Testo PDF nel browser',page:1,pages:1,lines:[]});
  expect(actualWorkerOptions.workerSrc).toBe('/node_modules/pdfjs-dist/build/pdf.worker.min.mjs');
  expect(state.getDocument).toHaveBeenCalledOnce();expect(state.destroy).toHaveBeenCalledOnce();
 });
 it('in produzione usa l’asset emesso e non il percorso node_modules',async()=>{
  vi.stubEnv('DEV',false);state.worker='/assets/pdf.worker-local.mjs';
  await prepareQuoteVision(file(),'a'.repeat(64),1,new AbortController().signal);
  expect(actualWorkerOptions.workerSrc).toBe('/assets/pdf.worker-local.mjs');
 });
 it('in produzione un namespace non valido resta errore prima del motore PDF',async()=>{
  vi.stubEnv('DEV',false);
  await expect(prepareQuoteVision(file(),'a'.repeat(64),1,new AbortController().signal)).rejects.toThrow('Il lettore PDF non si è caricato');
  expect(state.getDocument).not.toHaveBeenCalled();expect(state.render).not.toHaveBeenCalled();
 });
});
