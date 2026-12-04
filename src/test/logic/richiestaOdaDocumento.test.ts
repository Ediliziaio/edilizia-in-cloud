import { beforeEach,expect,it,vi } from "vitest";
vi.mock("@/lib/orders/leggiPdfTabellareOda", () => ({ leggiPdfTabellareOda: () => Promise.resolve(null) }));
vi.mock("@/lib/files/qualitaDocumento",()=>({copiaLeggibileDocumento:async(file:File)=>file}));
const invoke=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{functions:{invoke}}}));
import { conservaRichiestaOda,leggiRichiestaOda,completaRichiestaOda,type RichiestaOdaDocumento } from "@/lib/orders/creaOdaDocumentoAtomica";
import { leggiDocumentoOda } from "@/lib/orders/letturaOdaDocumento";
const request:RichiestaOdaDocumento={p_company_id:"c",p_order_id:"o",p_supplier_id:"s",p_request_id:"r",p_testata:{origine:"email"},p_righe:[{description:"Tubi"}],p_source_sha256:null};
beforeEach(()=>{sessionStorage.clear();invoke.mockReset();vi.useRealTimers();});
it("conserva il payload prima dell'invio, rifiuta modifiche e completa solo lo stesso request",()=>{conservaRichiestaOda(sessionStorage,"k",request);expect(leggiRichiestaOda(sessionStorage,"k")).toEqual(request);expect(()=>conservaRichiestaOda(sessionStorage,"k",{...request,p_supplier_id:"altro"})).toThrow('Recupera');completaRichiestaOda(sessionStorage,"k","altro");expect(leggiRichiestaOda(sessionStorage,"k")).toEqual(request);completaRichiestaOda(sessionStorage,"k","r");expect(leggiRichiestaOda(sessionStorage,"k")).toBeNull();});
it("storage corrotto o non persistibile non autorizza una nuova scrittura",()=>{sessionStorage.setItem("k","garbage");expect(()=>leggiRichiestaOda(sessionStorage,"k")).toThrow('non leggibile');const broken={getItem:():null=>null,setItem:()=>{throw new Error('quota');}} as unknown as Storage;expect(()=>conservaRichiestaOda(broken,"k",request)).toThrow('quota');});
it("lettura già annullata non avvia il servizio",async()=>{const c=new AbortController();c.abort(new Error('chiuso'));await expect(leggiDocumentoOda(new File(['x'],'a.pdf',{type:'application/pdf'}),'c',c.signal)).rejects.toThrow('chiuso');expect(invoke).not.toHaveBeenCalled();});
it("chiudere la lettura interrompe il fetch e non attende la risposta remota",async()=>{let entered:(()=>void)|undefined;const started=new Promise<void>(resolve=>{entered=resolve;});let received:AbortSignal|undefined;invoke.mockImplementation((_n,{signal})=>{received=signal;entered?.();return new Promise(()=>{});});const c=new AbortController();const read=leggiDocumentoOda(new File(['%PDF'],'a.pdf',{type:'application/pdf'}),'c',c.signal);await started;c.abort(new Error('chiuso'));await expect(read).rejects.toThrow('chiuso');expect(received?.aborted).toBe(true);});
it("non presenta come completo un risultato OCR arrivato al limite storico",async()=>{invoke.mockResolvedValue({data:{success:true,ordine:{righe:Array.from({length:1000},()=>({descrizione:'Tubi'})),lettura:{incompleta:true}}},error:null});await expect(leggiDocumentoOda(new File(['%PDF'],'a.pdf',{type:'application/pdf'}),'c')).rejects.toThrow('incompleta');});
it("timeout della lettura interrompe realmente il fetch senza chiamare modelli a pagamento",async()=>{
  vi.useFakeTimers();
  class Reader {result:string|null=null;error:Error|null=null;onload:(()=>void)|null=null;onerror:(()=>void)|null=null;readAsDataURL(){this.result='data:application/pdf;base64,JVBERg==';this.onload?.();}}
  vi.stubGlobal('FileReader',Reader);
  let received:AbortSignal|undefined;
  invoke.mockImplementation((_n,{signal})=>{received=signal;return new Promise(()=>{});});
  try {const read=leggiDocumentoOda(new File(['%PDF'],'a.pdf',{type:'application/pdf'}),'c');const failed=expect(read).rejects.toThrow('timeout');await vi.advanceTimersByTimeAsync(145_001);await failed;expect(received?.aborted).toBe(true);expect(invoke).toHaveBeenCalledOnce();}
  finally {vi.unstubAllGlobals();vi.useRealTimers();}
});
it("una foto con errore del lettore e una risposta non valida restano errori visibili",async()=>{
  invoke.mockResolvedValueOnce({data:{success:false,error:'Foto illeggibile'},error:null});
  const photo=new File(['BM'],'foto.bmp',{type:'image/bmp'});
  await expect(leggiDocumentoOda(photo,'c')).rejects.toThrow('Foto illeggibile');
  expect(invoke.mock.calls[0][1].body.mime_type).toBe('image/bmp');
  const pdf=new File(['%PDF'],'a.pdf',{type:'application/pdf'});
  invoke.mockResolvedValueOnce({data:{success:true,ordine:{righe:'non valide'}},error:null});
  await expect(leggiDocumentoOda(pdf,'c')).rejects.toThrow('incompleta');
});
