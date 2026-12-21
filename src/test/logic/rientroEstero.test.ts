import {it,expect,vi,afterEach} from "vitest";
import {salvaFatturaRicevuta, type FatturaDaSalvare} from "../../../supabase/functions/_shared/salvaFatturaRicevuta";
afterEach(()=>vi.unstubAllGlobals());
const tipi=["integrazione_servizi_estero","integrazione_beni_ue","integrazione_beni_extra_ue"];
async function prova(n:number, id="123",iva=220,vat="ABC"){
 vi.stubGlobal("Deno",{env:{get:(k:string)=>k==="SUPABASE_URL"?"http://localhost:54321":"demo"}});
 const db={from:(table:string)=>{
 const row:Record<string,unknown>=table==="documenti_fiscali"?
 {company_id:"demo",sdi_identificativo:"123",tipo:tipi[n],numero:"1",data_emissione:"2026-01-01",deleted_at:null,fattura_ricevuta_id:"orig",imponibile_totale:1000,iva_totale:220,totale_documento:1220}:
 {company_id:"demo",id:"orig",cedente_piva:"ABC"};
 let ok=true;
 return {select(){return this},eq(k:string,v:unknown){ok &&=row[k]===v;return this},is(k:string,v:unknown){return this.eq(k,v)},maybeSingle(){return {data:ok?row:null}}}
 }};
 return salvaFatturaRicevuta(db,{companyId:"demo",identificativoSdi:id,xml:"",letta:{tipo_documento:"TD"+(17+n),cedente_piva:vat,numero_fattura:"1",data_fattura:"2026-01-01",imponibile_totale:1000,iva_totale:iva,totale_documento:1220}} as FatturaDaSalvare)
}
it.each([0,1,2])("riusa l'originale senza scritture, caso %i",async n=>expect(await prova(n)).toEqual({id:"orig",doppione:true}));
it.each([["",220,"ABC"],["124",220,"ABC"],["123",219,"ABC"],["123",220,"DEF"]] as const)("sospende il rientro discordante %s %i %s",async(id,iva,vat)=>expect((await prova(0,id,iva,vat)).id).toBeNull());
