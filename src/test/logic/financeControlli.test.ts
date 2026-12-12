import {it,expect} from "vitest";
import {confrontaRicevute} from "@/lib/contabilita/confrontaRicevute";
import {coperturaClassificazione,commessaFinale} from "../../../supabase/functions/_shared/regolePrimaDellAi";
const doc={id:"a",origin:"acquisti",xml_sha256:"a".repeat(64)};
const r={documento:"a",origine:"acquisti",data:"2026-11-30",pacchetto:"p",ricevuta:"r",sha256:doc.xml_sha256,esito:"accettato"};
it("nessun esito promuove automaticamente la conservazione",()=>{
 expect(confrontaRicevute([r],[doc])[0].stato).toMatch(/firma da verificare/);
 expect(confrontaRicevute([{...r,sha256:"b".repeat(64)}],[doc])[0].stato).toBe("Impronta diversa");
 expect(confrontaRicevute([{...r,esito:"rifiutato"}],[doc])[0].stato).toBe("Rifiutato");
 expect(confrontaRicevute([r],[])[0].stato).toBe("Documento non trovato");
 expect(()=>confrontaRicevute([r,r],[doc])).toThrow();
 expect(()=>confrontaRicevute([{...r,data:"2026-02-31"}],[doc])).toThrow();
});
it("oltre i limiti il modello non decide da solo",()=>{
 for(let i=0;i<200;i++){
  const n=i%32,m=i%57;
  const c=coperturaClassificazione(Array(n),Array(m));
  expect(!!c.avviso).toBe(n>15||m>25);
  const decisione=commessaFinale(null,{orderId:"proposta",confidenza:1},c.avviso?{conflitto:c.avviso,richiedeScelta:true}:null);
  expect(decisione.orderId).toBe(c.avviso?null:"proposta");
 }
});
