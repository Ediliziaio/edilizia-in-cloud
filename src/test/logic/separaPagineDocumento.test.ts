/// <reference types="node" />
import { File as NodeFile } from "node:buffer";
import { webcrypto } from "node:crypto";
import { PDFDocument, PDFName } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { preparaDocumentiSeparati } from "@/lib/documenti/separaPagineDocumento";
import { valutaSegmentazioneDocumento, type SegmentazioneDocumento } from "../../../shared/documenti/segmentazione";

let file: File;
let contract: SegmentazioneDocumento;
const group = (start_page: number, end_page: number) => ({start_page,end_page,doc_type:"ddt",confidence:.95,label:"DDT"});
async function pdf(protectedFile = false) {
  const doc = await PDFDocument.create();
  for (let n=1; n<=4; n++) doc.addPage([100+n,200+n]).drawText(`Pagina fisica ${n}`);
  if (protectedFile) doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({Filter:PDFName.of("Standard"),V:1,R:2}));
  return new NodeFile([new Uint8Array(await doc.save())], "fascicolo.pdf", {type:"application/pdf"}) as unknown as File;
}
beforeEach(async () => {
  vi.stubGlobal("File", NodeFile); vi.stubGlobal("crypto", webcrypto);
  file = await pdf();
  const hash = Buffer.from(await webcrypto.subtle.digest("SHA-256",await file.arrayBuffer())).toString("hex");
  contract = valutaSegmentazioneDocumento({proposta:{multiple_documents:true,uncertain:false,segments:[group(1,2),group(3,4)]},
    originale:{storage_bucket:"documenti-smart",storage_path:"company/original.pdf",file_name:file.name,sha256:hash,page_count:4},tipiConsentiti:["ddt"],tipoClassificato:"ddt"});
});
afterEach(() => vi.unstubAllGlobals());

describe("Separazione PDF locale dopo conferma", () => {
  it("prepara due file con pagine esatte, provenienza e nessuna modifica all'originale", async () => {
    const original = Buffer.from(await file.arrayBuffer());
    const out = await preparaDocumentiSeparati({file,segmentazione:contract,confermaUtente:true,originalAnalysisId:"analysis-123"});
    expect(out).toHaveLength(2);
    expect(out[0].provenienza).toMatchObject({original_sha256:contract.original.sha256,original_analysis_id:"analysis-123",pages:[1,2]});
    expect(out[1].provenienza.pages).toEqual([3,4]);
    for (let i=0; i<out.length; i++) {
      expect(out[i].file.type).toBe("application/pdf");
      const result = await PDFDocument.load(new Uint8Array(await out[i].file.arrayBuffer()));
      expect(result.getPageCount()).toBe(2);
      expect(result.getPages().map(page => page.getWidth())).toEqual(i === 0 ? [101,102] : [103,104]);
      expect(result.getSubject()).toContain(contract.original.sha256);
      expect(result.getSubject()).toContain("analysis-123");
    }
    expect(Buffer.from(await file.arrayBuffer())).toEqual(original);
    expect(file.name).toBe("fascicolo.pdf");
  });
  it("consente il solo documento completo senza creare analisi o inventare id provenienza", async () => {
    contract.segments = [group(1,4)];
    const [out] = await preparaDocumentiSeparati({file,segmentazione:contract,confermaUtente:true});
    expect((await PDFDocument.load(new Uint8Array(await out.file.arrayBuffer()))).getPageCount()).toBe(4);
    expect(out.provenienza.original_analysis_id).toBeUndefined();
  });
  it("non genera niente senza conferma esplicita", async () => {
    await expect(preparaDocumentiSeparati({file,segmentazione:contract,confermaUtente:false})).rejects.toThrow("Conferma");
  });
  it.each([
    [], [group(1,2)], [group(2,4)], [group(1,3),group(3,4)], [group(3,4),group(1,2)],
    [group(0,4)], [group(1,5)], [group(1.5,4)], [group(2,1)],
    [group(1,1),group(3,4)], [{...group(1,4),confidence:.2}], [{...group(1,4),doc_type:"unknown"}],
  ].map(segments => ({segments})))("rifiuta confini manipolati o incompleti %j", async ({segments}) => {
    contract.segments = segments;
    await expect(preparaDocumentiSeparati({file,segmentazione:contract,confermaUtente:true})).rejects.toThrow("Gruppi");
  });
  it("rifiuta hash di un'altra revisione invece di applicare vecchi confini", async () => {
    contract.original.sha256 = "hash-diverso";
    await expect(preparaDocumentiSeparati({file,segmentazione:contract,confermaUtente:true})).rejects.toThrow("diverso");
  });
  it("ricontrolla il numero di pagine reale anche se il client presenta un contratto differente", async () => {
    contract.original.page_count = 5;
    await expect(preparaDocumentiSeparati({file,segmentazione:contract,confermaUtente:true})).rejects.toThrow("numero di pagine");
  });
  it("rifiuta PDF con protezione password senza ignorare la cifratura", async () => {
    const encrypted = await pdf(true); contract.original.sha256 = "";
    await expect(preparaDocumentiSeparati({file:encrypted,segmentazione:contract,confermaUtente:true})).rejects.toThrow("password");
  });
  it.each(["", "non è un PDF", "%PDF-1.7 contenuto troncato"])("rifiuta contenuto illeggibile %j", async content => {
    contract.original.sha256 = "";
    const bad = new NodeFile([content],"fake.pdf",{type:"application/pdf"}) as unknown as File;
    await expect(preparaDocumentiSeparati({file:bad,segmentazione:contract,confermaUtente:true})).rejects.toThrow();
  });
});
