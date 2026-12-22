import {expect, it} from "vitest";
import {avvisoScadenza} from "../../../supabase/functions/_shared/avvisoScadenza";
import {creaPdfOperativo} from "@/lib/documentiOperativi/pdf";
import {righeDelPeriodo} from "@/lib/documentiOperativi/preparaRendicontoPeriodo";
import type {DettaglioRendiconto} from "@/lib/rendiconti/rendicontiGiornalieri";
import {writeFileSync} from "node:fs";

const f={status:"sent",due_date:"2026-12-01",total:390,paid_amount:100,client_company_name:"Demo",invoice_number:"244"};
it.each(["paid","pagata","annullata","draft","credited","cancelled"])("non sollecita %s",status=>{
  expect(avvisoScadenza({...f,status},"2026-12-17")).toBeNull();
});
it.each([{paid_amount:390},{paid_amount:400},{document_type:"TD04"},{total:0},{due_date:"2026-12-17"},{due_date:null}])("esclude %j",patch=>{
  expect(avvisoScadenza({...f,...patch},"2026-12-17")).toBeNull();
});
it("distingue importo e residuo",()=>{
  const a=avvisoScadenza(f,"2026-12-17");
  expect(a?.riepilogo).toContain("290,00");
  expect(a?.cliente).toBe("Demo");
});
it.each([1,5,15,30,100])("stampa %i interventi con lavorazioni e un solo riepilogo",n=>{
  const dettagli=Array.from({length:n},(_,i)=>({
    testata:{numero:i+1,data:"2026-11-"+String(1+Math.floor(i*30/n)).padStart(2,"0"),stato:"confermato",descrizione_lavori:"Lavorazione numero "+(i+1)},
    righe:[{categoria:"manodopera",descrizione:"Mario Rossi",unita:"ora",quantita:8,prezzo_unitario:34,maggiorazione_pct:0},
    {categoria:"mezzo",descrizione:"Miniescavatore",unita:"ora",quantita:2,prezzo_unitario:45,maggiorazione_pct:0}]
  })) as unknown as DettaglioRendiconto[];
  const righe=righeDelPeriodo(dettagli);
  expect(righe).toHaveLength(n*2);
  expect(righe[0].categoriaRendiconto).toBe("manodopera");
  expect(righe[1].categoriaRendiconto).toBe("mezzo");
  const pdf=creaPdfOperativo({tipo:"economia",rendicontoGiornaliero:true,modelloPdf:"rendiconto_periodo",numero:"1-"+n,periodo:"Novembre 2026",commessa:"C001",destinatario:{nome:"Committente demo"},righe},{id:"test",name:"Impresa demo"});
  const raw=pdf.output();
  expect(raw).toContain(String(n*8)+" ore");
  expect(raw.match(/Totale intervento/g)).toHaveLength(n);
  expect(raw.match(/Lavorazione numero/g)).toHaveLength(n);
  if(process.env.EIC_PROVA_PDF) writeFileSync("/tmp/vul-riepilogo-"+n+".pdf",new Uint8Array(pdf.output("arraybuffer")));
});

it("considera soltanto le rate scadute e gli storni non duplicati",()=>{
 const oggi="2026-12-17";
 const rata={status:"aperta",due_date:"2026-12-10",amount:140,paid_amount:100};
 const futura={...rata,due_date:"2027-01-03"};
 expect(avvisoScadenza(f,oggi,[rata,futura],[50])?.riepilogo).toContain("Di cui scaduto 40,00");
 expect(avvisoScadenza(f,oggi,[futura])).toBeNull();
 expect(avvisoScadenza(f,oggi,[{...rata,status:"pagata"}])).toBeNull();
 expect(avvisoScadenza(f,oggi,[],[-290])).toBeNull();
 expect(avvisoScadenza(f,oggi,[{...rata,piano_nc_da_verificare:true}])).toBeNull();
});
