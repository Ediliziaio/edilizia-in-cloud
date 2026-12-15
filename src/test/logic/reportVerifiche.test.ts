import {simulaObiettivo} from "@/lib/reporting/commercialAnalytics";
import {it,expect} from "vitest";
import {minutiUfficio,tempiContatto,fasceRisposte} from "@/lib/reporting/tempiContatto";
import {buildCommercialPerformanceReport,previsioneMensile} from "@/lib/reporting/commercialPerformanceReport";
import {buildAdsSalesReportRows} from "@/lib/reporting/adsSalesReport";
const orario={inizio:"09:00",fine:"18:00",sabato:false};
it("esclude il fine settimana anche al cambio di ora legale",()=>{
  expect(minutiUfficio("2026-03-27T17:55:00+01:00","2026-03-30T09:10:00+02:00",orario)).toBe(15);
  expect(minutiUfficio("2026-03-27T17:55:00+01:00","2026-03-30T09:10:00+02:00",{...orario,sabato:true})).toBe(555);
});
it("conta solo eventi distinti dopo l'ingresso e conserva lo zero reale",()=>{
  const lead={id:"a",created_at:"2026-12-10T06:00:00Z",first_name:"A",last_name:"B"};
  const e={id:"e",contact_id:"a",started_at:"2026-12-10T07:30:00Z"};
  const r=tempiContatto([lead,{...lead,id:"b"}],[e,e,{...e,id:"old",started_at:"2026-12-01T10:00:00Z"}],orario);
  expect(r[0]).toMatchObject({tentativi:1,lavoro:0,solari:90});
  expect(r[1]).toMatchObject({tentativi:0,lavoro:null,solari:null});
});
it("non trasferisce le chiusure scadute nel mese corrente o nei prossimi 30 giorni",()=>{
  const now=new Date(2026,11,15,12);
  const opportunities=["2026-12-14","2026-12-15","2027-01-14","2027-01-15",null].map((expected_close_date,i)=>({id:String(i),expected_close_date,status:"open",value:100,probability:80}));
  const r=buildCommercialPerformanceReport({now,monthlyTargetCents:30000,opportunities,quotes:[],appointments:[],contacts:[],orders:[]});
  expect(r.forecast).toMatchObject({weighted30Cents:16000,weighted60Cents:8000,monthlyTargetGapCents:22000});
  expect(previsioneMensile(opportunities,now).map(m=>m.weighted_revenue)).toEqual([80,160,0]);
  expect(previsioneMensile([{...opportunities[1],value_visible:false}],now)[0].expected_revenue).toBeNull();
});
it("non assegna la spesa alla prima campagna della piattaforma",()=>{
  const rows=buildAdsSalesReportRows({contacts:["Tetti","Tetti nord"].map((n,i)=>({id:String(i),source:"facebook",attr_campaign:n,meta_campaign_id:String(i+123)})),opportunities:[],appointments:[],costs:[{source:"facebook",campaign_name:"Tetti nord",spend_amount:123}]});
  expect(rows.find(r=>r.campaignName==="Tetti nord")?.metrics.spendCents).toBe(12300);
  expect(rows.find(r=>r.campaignName==="Tetti")?.metrics.spendCents).toBe(0);
});

it("simula il fabbisogno aggiuntivo arrotondando ogni fase",()=>{
  expect(simulaObiettivo(1500000,499999,500000,40,25)).toEqual({gap:1000001,clienti:3,appuntamenti:8,lead:32});
  expect(simulaObiettivo(100,120,0,0,0)).toEqual({gap:0,clienti:0,appuntamenti:0,lead:0});
  expect(simulaObiettivo(100,0,0,0,0)?.clienti).toBeNull();
  expect(simulaObiettivo(100,0,50,101,20)?.lead).toBeNull();
});
it("raggruppa in ora italiana senza duplicati o tentativi anteriori",()=>{
  const e={id:"a",contact_id:"c",started_at:"2026-12-15T08:00:00Z",outcome:"answered"};
  const celle=fasceRisposte([{id:"c",created_at:e.started_at}],[e,e,{...e,id:"b",outcome:null},{...e,id:"p",started_at:"2026-12-15T07:59:00Z"}]);
  expect(celle[1][1]).toEqual({totale:2,risposte:1});
  expect(celle[1][0].totale).toBe(0);
});
