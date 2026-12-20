import { beforeEach, expect, it, vi } from "vitest";
const mock=vi.hoisted(()=>({from:vi.fn(),storage:vi.fn(),download:vi.fn(),generate:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:mock.from,storage:{from:()=>({download:mock.storage})},functions:{invoke:mock.download}}}));
vi.mock('@/lib/fatturazione/generateXML',()=>({generateFatturaPAXML:mock.generate}));
import {leggiXmlFattura} from '@/lib/fatturazione/scaricaXml';

// Ogni XML generato in questo file passa dallo schema XSD ufficiale FatturaPA 1.2.2.
vi.mock("../../../supabase/functions/_shared/generateXML", async (originale) =>
  (await import("../helpers/xsdSuOgniXml")).conRegistro(await originale()));
import { ogniXmlNelloSchema } from "../helpers/xsdSuOgniXml";
ogniXmlNelloSchema();
beforeEach(()=>vi.clearAllMocks());
it('per una consegnata usa il contenuto originale e non rigenera dalle note attuali',async()=>{
 mock.download.mockResolvedValue({response:{headers:new Headers({'Content-Disposition':'attachment; filename="IT01234567890_X123.xml"'})},data:{size:12,text:async()=>'<originale/>'},error:null});
 const r=await leggiXmlFattura({id:'doc',company_id:'az',stato:'consegnata',sdi_file_xml_url:'azienda/originale.xml',note_documento:'Nota aggiunta dopo'} as never,null);
 expect(mock.download).toHaveBeenCalledWith("originale-sdi",{body:{id:"doc",company_id:"az"}});expect(r).toEqual({xml:'<originale/>',partito:true});expect(mock.generate).not.toHaveBeenCalled();
});
it('non inventa un originale se il file trasmesso manca o lo storage non risponde',async()=>{
 await expect(leggiXmlFattura({stato:'consegnata',sdi_id_trasmissione:'id'} as never,null)).rejects.toThrow(/originale/);
 mock.download.mockResolvedValue({data:null,error:new Error('storage non disponibile')});
 await expect(leggiXmlFattura({id:'doc',company_id:'az',stato:'consegnata',sdi_file_xml_url:'originale.xml'} as never,{} as never)).rejects.toThrow(/originale/);
 expect(mock.generate).not.toHaveBeenCalled();
});
it('per una bozza genera soltanto una anteprima dichiarata come non trasmessa',async()=>{
 mock.generate.mockReturnValue('<anteprima/>');expect(await leggiXmlFattura({stato:'bozza',tipo:'fattura'} as never,{} as never)).toEqual({xml:'<anteprima/>',partito:false});
});

it('uno scarto NS senza originale può avere una nuova anteprima corretta con lo stesso numero',async()=>{
 mock.generate.mockReturnValue('<correzione dopo scarto/>');expect(await leggiXmlFattura({stato:'rifiutata',sdi_stato:'NS',sdi_id_trasmissione:'scartato',tipo:'fattura'} as never,{} as never)).toEqual({xml:'<correzione dopo scarto/>',partito:false});
});

it("lo ZIP conserva nome e byte e rifiuta duplicati e archivi incompleti",async()=>{
 const {zipOriginaliSdi}=await import("@/lib/fatturazione/scaricaXml");
 const {default:JSZip}=await import("jszip");
 const bytes=new Uint8Array([239,187,191,60,97,47,62,13,10]);
 const nome="IT01234567890_X123.xml";
 const doc={id:"doc",numero:"1/42"};
 mock.download.mockResolvedValue({response:{headers:new Headers({"Content-Disposition":'attachment; filename="'+nome+'"'})},data:{size:bytes.length,arrayBuffer:async()=>bytes.buffer}});
 const blob=await zipOriginaliSdi([doc],"az");
 const zip=await JSZip.loadAsync(blob);
 expect(Object.keys(zip.files)).toEqual([nome]);
 expect(Array.from(await zip.file(nome)!.async("uint8array"))).toEqual(Array.from(bytes));
 await expect(zipOriginaliSdi([doc,doc],"az")).rejects.toThrow(/duplicato/);
 mock.download.mockResolvedValueOnce({data:null});
 await expect(zipOriginaliSdi([doc],"az")).rejects.toThrow(/annullato/);
});

it("ZIP misto separa importate e native e blocca un riferimento incrociato",async()=>{
 const {zipOriginaliSdi}=await import("@/lib/fatturazione/scaricaXml");
 const {default:JSZip}=await import("jszip");
 const xml='<FatturaElettronica><FatturaElettronicaHeader><CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdCodice>01234567890</IdCodice></IdFiscaleIVA></DatiAnagrafici></CedentePrestatore><CessionarioCommittente/></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><Numero>42</Numero><Data>2026-10-31</Data></DatiGeneraliDocumento></DatiGenerali></FatturaElettronicaBody></FatturaElettronica>';
 const source={invoice_number:"42",issue_date:"2026-10-31",external_xml_url:"fatture-xml/az/emesse-importate/vecchia.xml"};
 const q={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),is:vi.fn().mockReturnThis(),single:vi.fn().mockResolvedValue({data:source})};
 mock.from.mockReturnValue(q);
 const bytes=new TextEncoder().encode(xml);
 const data={size:bytes.length,arrayBuffer:async()=>bytes.buffer};
 mock.storage.mockResolvedValue({data});
 mock.download.mockResolvedValue({data,response:{headers:new Headers({"Content-Disposition":'attachment; filename="IT01234567890_X123.xml"'})}});
 const imported={id:"old",numero:"42",origine:"importata",data_emissione:source.issue_date};
 const zip=await JSZip.loadAsync(await zipOriginaliSdi([imported,{id:"new",numero:"43"}],"az"));
 expect(Object.keys(zip.files)).toEqual(["vecchia.xml","IT01234567890_X123.xml"]);
 expect(mock.download).toHaveBeenCalledTimes(1);
 expect(q.eq).toHaveBeenCalledWith("company_id","az");
 source.invoice_number="99";
 await expect(zipOriginaliSdi([{...imported,numero:"99"}],"az")).rejects.toThrow(/annullato/);
});

it("elenca gli originali assenti nello ZIP completo senza inventare file",async()=>{
 const {zipOriginaliSdi}=await import("@/lib/fatturazione/scaricaXml");
 const {default:JSZip}=await import("jszip");
 const bytes=new Uint8Array([60,97,47,62]);
 mock.download.mockResolvedValue({response:{headers:new Headers({"Content-Disposition":'attachment; filename="IT01234567890_X123.xml"'})},data:{size:4,arrayBuffer:async()=>bytes.buffer}});
 const progress=vi.fn();
 const zip=await JSZip.loadAsync(await zipOriginaliSdi([{id:"a",numero:"42"},{id:"b",numero:"1/45",origine:"importata",senzaFile:true}],"az",progress));
 expect(progress).toHaveBeenLastCalledWith(2,1);
 expect(await zip.file("Documenti-senza-originale.txt")!.async("string")).toContain("1/45");
 expect(Object.keys(zip.files)).toHaveLength(2);
});


it("preserva byte e nome di un lotto importato con due corpi",async()=>{
 const {zipOriginaliSdi}=await import("@/lib/fatturazione/scaricaXml");
 const {default:JSZip}=await import("jszip");
 const singolo='<FatturaElettronica><FatturaElettronicaHeader><CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdCodice>01234567890</IdCodice></IdFiscaleIVA></DatiAnagrafici></CedentePrestatore><CessionarioCommittente/></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><Numero>42</Numero><Data>2026-10-31</Data></DatiGeneraliDocumento></DatiGenerali></FatturaElettronicaBody></FatturaElettronica>';
 const corpo=singolo.slice(singolo.indexOf("<FatturaElettronicaBody>"),singolo.indexOf("</FatturaElettronica>"));
 const xml=singolo.replace("</FatturaElettronica>",corpo.replace(">42<",">43<")+"</FatturaElettronica>");
 const source={invoice_number:"42",issue_date:"2026-10-31",external_xml_url:"fatture-xml/az/emesse-importate/vecchia.xml"};
 const q={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),is:vi.fn().mockReturnThis(),single:vi.fn().mockResolvedValue({data:source})};
 mock.from.mockReturnValue(q);
 const bytes=new TextEncoder().encode(xml);
 const data={size:bytes.length,arrayBuffer:async()=>bytes.buffer};
 mock.storage.mockResolvedValue({data});
 mock.download.mockResolvedValue({data,response:{headers:new Headers({"Content-Disposition":'attachment; filename="IT01234567890_X123.xml"'})}});
 const imported={id:"old",numero:"42",origine:"importata",data_emissione:source.issue_date};
 q.single.mockResolvedValueOnce({data:{...source,external_xml_body_index:0}})
   .mockResolvedValueOnce({data:{...source,invoice_number:"43",external_xml_body_index:1}});
 const zip=await JSZip.loadAsync(await zipOriginaliSdi([imported,{...imported,id:"secondo",numero:"43"}],"az"),{checkCRC32:true});
 expect(Object.keys(zip.files)).toEqual(["vecchia.xml","Lotti.txt"]);
 expect(Array.from(await zip.file("vecchia.xml")!.async("uint8array"))).toEqual(Array.from(bytes));
 expect(await zip.file("Lotti.txt")!.async("string")).toContain("43");
});
