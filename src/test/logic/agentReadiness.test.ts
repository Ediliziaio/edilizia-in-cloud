import { periodoVoce, previsioneVoce, riepilogaVoce, csvVoce } from "../../lib/agentVoiceCosts";
import {it,expect} from "vitest";
import {settori,istruzioniSettore,verificaScenari} from "@/lib/agentReadiness";
it("non considera pronta una prenotazione senza calendario",()=>{
  const righe=verificaScenari({tools_config:{edilizia_tools:{get_availability:{enabled:true},create_appointment:{enabled:true}}}});
  expect(righe.find(r=>r.id==="appointment")?.mancanti).toEqual(["Calendario"]);
  expect(righe.find(r=>r.id==="sales_ambiguous")?.mancanti).toContain("Aggiornamento opportunità");
});
it("prepara le prove senza esporre la destinazione e senza modificare la configurazione",()=>{
  const agente={tools_config:{fish:{calendar_id:"demo"},trasferimento:{numero:"+390000000123"},edilizia_tools:{get_availability:{enabled:true},create_appointment:{enabled:true}}}};
  const prima=JSON.stringify(agente);
  const esito=verificaScenari(agente);
  expect(esito.find(x=>x.id==="appointment")?.mancanti).toEqual([]);
  expect(esito).toEqual(verificaScenari(agente));
  expect(JSON.stringify(esito)).not.toContain("+390000000123");
  expect(JSON.stringify(agente)).toEqual(prima);
});
it.each(Object.keys(settori))("prepara una bozza per %s",s=>{
 const testo=istruzioniSettore(s as keyof typeof settori,"Richiama");
 expect(testo).toContain(s);
 expect(testo).toContain("Richiama");
 expect(testo).toContain("senza crearne altri");
});

describe("Consumi degli agenti", () => {
  it("applica il cambio mese italiano anche con ora legale", () => {
    expect(periodoVoce(new Date("2026-03-31T22:15:00Z"))).toEqual({oggi:"2026-04-01",inizio:"2026-03-31T22:00:00.000Z"});
    expect(previsioneVoce(15, "2026-04-15")).toBe(30);
  });
  it("conteggia una volta ogni chiamata, privilegia il nuovo agente e protegge le celle CSV", () => {
    const riga = {agent_id:"old",agent_v2_id:"new",duration_min:2,cost_billed_total:0.5,llm_model:"m",tts_model:"t",created_at:"2026-04-01T22:15:00Z"};
    const dati = riepilogaVoce([...Array(1000).fill(riga), {...riga,created_at:"2026-04-01T20:00:00Z"}], [{id:"old", name:"A"}], [{id:"new",nome:'=B"C'}], "2026-04-02");
    expect(dati).toHaveLength(1);
    expect(dati[0]).toMatchObject({agent_id:"new",calls:1001,minutes:2002,cost:500.5,oggi:500});
    expect(csvVoce(dati)).toContain(`"'=B""C";1001;`);
  });
});
