import type { VoceSal } from "@/lib/orders/generali/contratto";
import { expect, it } from "vitest";
import { dossier0033 } from "@/test/fixtures/generaleRendiconto";
import { agendaAppalto, confrontoSal, marginiLavori, simulaRitardo } from "@/lib/orders/generali/verificaAppalto";

it("DEMO2-0033 · budget comune e attribuzione diretta",()=>{
 const d=dossier0033(), c=d.piano!.confronto;
 const righe=marginiLavori(c,d.riepilogo.figlie);
 expect(righe.map(r=>r.margine)).toEqual([null,null,null,8500]);
 c.ricavi[0].voce!.figliaId="0";
 c.costi[0].voce!.figliaId="0";
 const assegnate=marginiLavori(c,d.riepilogo.figlie);
 expect(assegnate[0].margine).toBe(48000);
 expect(assegnate.reduce((s,r)=>s+r.costo,0)).toBe(48500);
});
it("DEMO2-0033 · mese, progressivo, contestazioni e bozze",()=>{
 const sal=dossier0033().contratto!.sal;
 const s={id:"p",numero:1,data:"2026-11-25",lordo:500,netto:490,ritenuta:10,stato:"approvato",pagato:100};
 const sub=[{sal:[s,{...s,id:"c",stato:"contestato"}]}];
 expect(confrontoSal([...sal,{...sal[0],stato:"bozza"}],sub,"2026-11")).toMatchObject({differenza:419.09,passivi:{contestati:1,daPagare:390}});
 expect(confrontoSal(sal,sub,"2026-12").differenza).toBe(0);
 expect(confrontoSal(sal,[]).lordo).toBe(919.09);
});
it("DEMO2-0033 · ritenute, garanzie e anticipazioni",()=>{
 const d=dossier0033().contratto!;
 expect(agendaAppalto(d)).toEqual([{nome:"Svincolo ritenuta SAL 1",data:null,importo:4.6}]);
 d.contratto!.anticipazioneImporto=1000;
 d.sal[0].recupero=250;
 d.garanzie.push({id:"g",tipo:"cauzione_definitiva",garante:"Demo",numero:null,importo:500,dataEmissione:null,scadenza:"2027-01-02",svincolataIl:null,note:null,allegato:null});
 expect(agendaAppalto(d).map(x=>x.importo)).toEqual([500,4.6,750]);
 d.garanzie[0].svincolataIl="2026-12-01";
 d.sal[0].registro={id:"r",stato:"svincolata",svincolataIl:"2026-12-01"};
 expect(agendaAppalto(d)).toHaveLength(1);
});
it("DEMO2-0033 · ritardi da zero a dodici mesi",()=>{
 const serie=dossier0033().piano!.cassa.stima;
 const picchi=[0,1,2,3,6,9,12].map(m=>simulaRitardo(serie,"2026-12",m).scenario.importo);

 expect(picchi[0]).toBe(4991.69);
 expect(picchi[3]).toBe(16366.76);
 expect(picchi).toEqual([...picchi].sort((a,b)=>a-b));
 expect(simulaRitardo(serie,"2026-12",0).extra).toBe(0);
});

it("DEMO2-0033 · riparto ipotetico sull'ultimo SAL senza doppio conteggio",async()=>{
 const {ipotesiRiparto}=await import("@/lib/orders/generali/verificaAppalto");
 const d=dossier0033(), sal=d.contratto!.sal;
 const righe=marginiLavori(d.piano!.confronto,d.riepilogo.figlie);
 expect(ipotesiRiparto(righe,sal)).toBeNull();
 sal[0].voci=d.riepilogo.figlie.map((f):VoceSal=>({id:f.id,descrizione:f.nome,figliaId:f.id,importo:f.eseguito!,importoContrattuale:0,percentuale:100,tipo:null,voceId:null,quantita:null,prezzo:null,unita:null}));
 const ipotesi=ipotesiRiparto(righe,sal)!;
 expect(ipotesi.reduce((n,x)=>n+Math.round(x.margine!*100),0)).toBe(850000);
 expect(righe[3].costo).toBe(48500);
});
