import {expect, it} from "vitest";
import {calcolaSal, type Registro} from "@/lib/computo/contabilitaLavori";
import {impostaSuImponibile} from "@/lib/fatturazione/calcoli";
import {totaliIva, type RigaIva} from "@/lib/contabilita/registroIva";
import {quoteLordeInNette, problemaRipartizione} from "@/lib/fatturazione/ripartizioneFattura";
import {mastrino,partitario} from "@/lib/contabilita/mastrini";
import {costruisciGiornale, type Scrittura, type ContoContabile} from "@/lib/contabilita/libroGiornale";
import {bilancioDiVerifica,saldiPerConto} from "@/lib/contabilita/bilancioCee";
import {proiezioneSaldoDocumento} from "@/lib/fatturazione/saldoDocumento";

it("SAL progressivo, incasso parziale e due svincoli di garanzia", () => {
  const registro:Registro = {righe:[],lavori_lordo:100000,ribasso_percentuale:0,ribasso:0,lavori_netti:100000,
    sicurezza:0,sicurezza_modo:"a_misura" as const,totale:100000};
  const parametri = {importo_contrattuale:100000,ritenuta_percentuale:5,sal_precedenti:0};
  const sal=calcolaSal(registro,parametri);
  expect([sal.ritenuta,sal.importo_sal]).toEqual([5000,95000]);
  expect(calcolaSal(registro,{...parametri,sal_precedenti:sal.importo_sal}).importo_sal).toBe(0);
  expect(proiezioneSaldoDocumento(sal.importo_sal,30000)?.residuo).toBe(65000);
  expect(proiezioneSaldoDocumento(sal.ritenuta,2000)?.residuo).toBe(3000);
  expect(proiezioneSaldoDocumento(sal.ritenuta,2000+3000)?.residuo).toBe(0);
});

it("150 documenti sintetici, riparto su tre cantieri, IVA, giornale, partitari e bilancio di verifica", () => {
  const quote=quoteLordeInNette([6100,3660,2440].map((importo,i)=>({order_id:String(i),importo})),12200,10000);
  expect(quote.map(q=>q.importo)).toEqual([5000,3000,2000]);
  expect(problemaRipartizione(quote,10000)).toBeNull();
  const data="2026-10-01";
  const documenti:RigaIva[]=Array.from({length:150},(_,i)=>{
    const attiva=i%3===2;
    const base=i===0?quote.reduce((acc,q)=>acc+q.importo,0):i===2?95000:1000;
    return {documentId:String(i),side:attiva?"vendite":"acquisti",counterparty:attiva?"C"+(i%10):"F"+(i%20),
      base:base*100,tax:impostaSuImponibile(base,22)*100,rate:"22",nature:"",number:String(i+1),date:data,periodDate:data};
  });
  const vendite=totaliIva(documenti.filter(d=>d.side==="vendite"));
  const acquisti=totaliIva(documenti.filter(d=>d.side==="acquisti"));
  expect(vendite).toEqual({documenti:50,imponibile:144000,imposta:31680});
  expect(acquisti).toEqual({documenti:100,imponibile:109000,imposta:23980});
  const scritture:Scrittura[]=documenti.map((d,i): Scrittura =>{
    const b=d.base!, iva=d.tax!;
    const righe:[string,number][]=d.side==="vendite"?
      [["clienti",b+iva],["ricavi",-b],["debito",-iva]]:
      [["costi",b],["credito",iva],["fornitori",-b-iva]];
    return {id:String(i),numero:i+1,esercizio:2026,data_registrazione:data,causale:d.side,descrizione:null,
      documento_numero:d.number,documento_data:data,origine:d.side==="vendite"?"fattura_emessa":"fattura_ricevuta",
      origine_id:d.documentId,soggetto_id:d.counterparty,storno_di:null,
      contabilita_righe:righe.map(([conto_id,v],j)=>({riga:j+1,conto_id,descrizione:d.counterparty,
        dare:Math.max(v,0)/100,avere:Math.max(-v,0)/100}))};
  });
  const conti:ContoContabile[]=["clienti","ricavi","debito","costi","credito","fornitori"].map((id): ContoContabile =>({
    id,codice:id,descrizione:id,natura:id==="ricavi"?"ricavo":id==="costi"?"costo":["debito","fornitori"].includes(id)?"passivo":"attivo",
    sezione_cee:null,voce_cee:null,mastro_id:null,movimentabile:true,attivo:true}));
  const g=costruisciGiornale(scritture,conti);
  const b=bilancioDiVerifica(saldiPerConto(scritture,conti));
  expect([g.totaleDare,g.totaleAvere,b.totaleDare,b.quadra]).toEqual([308660,308660,308660,true]);
  expect(mastrino(scritture,"costi").saldo).toBe(acquisti.imponibile);
  expect(mastrino(scritture,"credito").saldo+mastrino(scritture,"debito").saldo).toBe(-7700);
  for(const conto of ["clienti","fornitori"]){
    const partite=partitario(scritture,conto);
    expect(partite).toHaveLength(conto==="clienti"?10:20);
    expect(partite.reduce((sum,p)=>sum+p.saldo,0)).toBe(mastrino(scritture,conto).saldo);
  }
});
