import {expect,it} from "vitest";
import {ritardoBanca,raggruppaBanche,intervalliVuoti} from "@/lib/banking/diagnostica";
import {punteggioCandidato} from "@/lib/finance/collegamentiFinanza";
const ora=Date.parse("2026-12-17T10:00Z");
const bpm={institution_name:"Banco BPM",status:"pending",created_at:"2026-12-14T10:00Z"};
it("conserva attivi e tentativi precedenti separati",()=>{
 const attiva={...bpm,status:"linked"};
 const gruppi=raggruppaBanche([attiva,bpm,bpm,{...bpm,institution_name:"Banca da scegliere"}],ora);
 expect(gruppi.principali).toEqual([attiva,bpm]);expect(gruppi.storico).toHaveLength(2);
 expect(ritardoBanca(attiva,ora)).toBe(true);
 expect(ritardoBanca({...attiva,last_sync_at:"2026-12-17T09:00Z"},ora)).toBe(false);
 expect(ritardoBanca(bpm,ora)).toBe(false);
});
it("considera solo giorni interni interi e deduplica le date",()=>{
 expect(intervalliVuoti(["2026-12-16","2026-12-01","2026-12-16","2026-12-30"])).toEqual(["02/12/2026 – 15/12/2026"]);
});
it("non estrae fatture da numeri più lunghi, date o importi",()=>{
 const motivi=(causale:string,num:string)=>punteggioCandidato({causale,importo:120,controparte:"Rossi Edilizia"},{titolo:"Fattura "+num,sottotitolo:"Rossi Edilizia",residuo:120.01}).motivi;
 expect(motivi("saldo ft. 35","35")).toContain("Numero citato nella causale");
 for(const [test,n] of [["12345","234"],["12 345","12345"],["2026","2026"]]){
 expect(motivi(test,n)).not.toContain("Numero citato nella causale");
 expect(motivi(test,n)).not.toContain("Stesso importo");
 }
});
