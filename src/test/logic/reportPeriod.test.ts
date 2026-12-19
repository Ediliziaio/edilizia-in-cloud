import { preventiviInAttesa } from "@/lib/reporting/commercialPerformanceReport";
import { expect, it } from "vitest";
import { type RigaPipeline, ordinaPriorita, schedaReport, gruppiPipeline, leggiReport, perContatti, punteggiReport } from "@/lib/reporting/reportRows";
import { percorsoLead, gruppiVolumi, gruppiPercorso } from "@/lib/reporting/commercialAnalytics";
import { reportRange } from "@/components/reporting/ReportPeriod";

it("conserva il mese storico e valida gli estremi", () => {
  const oggi = new Date(2026,11,15);
  expect(reportRange("mese_prec","","",oggi)?.label).toBe("01/11/2026 – 30/11/2026");
  expect(reportRange("custom","2024-02-29","2024-02-29",oggi)?.fine.getHours()).toBe(23);
  expect(reportRange("custom","2026-02-29","2026-03-01",oggi)).toBeNull();
  expect(reportRange("custom","2026-03-02","2026-03-01",oggi)).toBeNull();
});
it("legge 5001 righe e scarta risposte parziali", async () => {
  const all = Array.from({length:5001},(_,i)=>i);
  expect(await leggiReport(async (a,b)=>({data:all.slice(a,b+1),error:null}))).toEqual(all);
  await expect(leggiReport(async a=>({data:all.slice(0,500),error:a ? Error("interrotta") : null}))).rejects.toThrow("interrotta");
  expect(await perContatti([...all.slice(0,151).map(String),"0"], async ids=>[ids.length])).toEqual([75,75,1]);
});
it("non penalizza punteggi predefiniti e conserva lo zero configurato",()=>{
  const c={lead_score:0,icp_score:0,ai_score:82};
  expect(punteggiReport(c,false)).toEqual({lead_score:null,icp_score:null,ai_score:82});
  expect(punteggiReport(c,true)).toEqual(c);
  expect(punteggiReport({...c,last_score_update:"2026-01-02"},false).lead_score).toBe(0);
});
it("distingue team, altri e senza venditore, deduplicando le priorità",()=>{
  const rows=Array.from({length:81},(_,i): RigaPipeline =>({id:String(i),assigned_to:i<42?"a":i<60?"b":null,
    next_action:i?"chiama":null,next_action_date:i<2?null:"2026-12-10",expected_close_date:null,
    last_activity_at:null,created_at:"2026-10-01",value:1}));
  const p=gruppiPipeline([...rows,rows[0]],"2026-12-15","2026-12-01",new Set(["a"]));
  expect([p.tutte.length,p.gruppi.Aperte.length,p.senza.length,p.fuori.length]).toEqual([81,42,21,18]);
  const priorita=ordinaPriorita([rows[0],rows[2],{...rows[3],value:9}],"2026-12-15");
  expect(priorita.map(r=>r.id)).toEqual(["3","2","0"]);
  expect(p.gruppi["Azioni scadute"]).toHaveLength(40);
  expect(p.gruppi["Priorità"]).toHaveLength(42);
});
it("esclude storici, annullati, salti di fase e ordini anteriori",()=>{
  const created_at="2026-11-03";
  const contacts=["a","b","c"].map(id=>({id,created_at}));
  const appointments=["a","a","b","c","storico"].map((contact_id,i)=>({id:String(i),contact_id,calendar_id:"cal",appointment_date:created_at,status:i===2?"cancelled":"ok"}));
  const quotes=["a","a","b","c","storico"].map((contact_id,i)=>({id:String(i),contact_id,created_at}));
  const orders=quotes.map(q=>({id:q.id,quote_id:q.id,created_at:q.contact_id==="c"?"2026-11-01":created_at}));
  expect(gruppiPercorso({contacts,appointments,quotes,orders}).ids[3]).toEqual(["a"]);
  expect(gruppiVolumi({contacts,appointments,quotes,orders})[1]).toEqual(["a","b","c","storico"]);
  expect(percorsoLead({contacts,appointments,quotes,orders})).toMatchObject({lead:3,appuntamenti:2,appuntamentiTotali:3,preventivi:2,vinti:1,convQuoteWon:50});
});

it("mantiene filtri comuni e separa periodo e viste interne di Oggi",()=>{
  const crm=schedaReport("tab=oggi&vista=analisi&periodo=12m&pipeline=p&intervallo=custom&da=2026-11-01&a=2026-11-30","oggi","crm-vendite");
  expect(crm.has("vista")).toBe(false);
  expect(crm.has("periodo")).toBe(false);
  const agenti=schedaReport(crm.toString(),"crm-vendite","venditori");
  expect(Object.fromEntries(agenti)).toMatchObject({pipeline:"p",intervallo:"custom",da:"2026-11-01",a:"2026-11-30"});
  expect(schedaReport(agenti.toString(),"venditori","oggi").get("periodo")).toBe("12m");
  expect(schedaReport("oggiPeriodo=12m","oggi","calls").get("oggiPeriodo")).toBe("30d");
});

it("mostra prima i preventivi più vecchi e salta ordini, firme, rifiuti e trattative perse",()=>{
  const base={status:"sent",sent_at:"2026-11-12"};
  const quotes=[{...base,id:"a"},{...base,id:"b",sent_at:"2026-10-10"},{...base,id:"c",signed_at:"2026-11-13"},
    {...base,id:"d",refused_at:"2026-11-14"},{...base,id:"e"},{...base,id:"f",opportunity_id:"persa"}];
  expect(preventiviInAttesa(quotes,[{id:"ordine",quote_id:"e"}],[{id:"persa",status:"lost"}]).map(q=>q.id)).toEqual(["b","a"]);
});
