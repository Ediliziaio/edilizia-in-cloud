import { describe, expect, it } from "vitest";
import { inputSviluppo, unitaSviluppo } from "@/test/fixtures/generaleRendiconto";
import { calcolaPianoEconomico, type InputPiano, type VocePiano } from "@/lib/orders/generali/pianoConti";
import { numeriOperazione } from "@/lib/orders/generali/numeriOperazione";
import { ritmoVendite, venditeConfermate } from "@/lib/orders/generali/unitaConti";
import { componiDossier } from "@/lib/orders/generali/rendiconto";
import { extraFuoriPiano, riferimentoVariante } from "@/lib/orders/generali/collegamentiVarianti";
import { leggiVarianti } from "@/lib/orders/generali/varianti";

const costo: VocePiano = { id:"a", tipo:"costo", categoria:"costruzione", descrizione:"Cantiere",
  importo:800000, mese:"2027-01", durataMesi:1, figliaId:null, categorieCosto:[], aFinire:null, nota:null, ordine:0, origineId:null };
const vendita: VocePiano = { ...costo, id:"b", tipo:"ricavo", categoria:"vendite", mese:"2027-12", importo:1000000 };
const piano: InputPiano = { oggi:"2026-12-30", generaleId:"G", immobiliare:true, figlie:[], voci:[costo,vendita], righe:[], incassi:[], pagamenti:[] };
const varianti = { ricavo:50000, costo:30000 };
const dati = leggiVarianti({ permessi:{importi:true,costi:true}, varianti:[
  { id:"v1", order_id:"u1", stato:"approvato", importo:50000, costo_previsto:"30000" },
] });

describe("Sviluppo immobiliare", () => {
  it("una sola vendita non genera un margine sull'intero cantiere", () => {
    const n = numeriOperazione({ venditaPrevista:1000000, costiPrevisti:800000, venduto:250000, speso:400000,
      superficie:{mq:400,fonte:"unita"}, sviluppo:{mqConfermati:100,pianoCompleto:true} });
    expect(n.reale).toMatchObject({ venditaMq:2500, costiMq:1000, margine:null, marginePct:null });
    expect(n.previsionale.margine).toBe(200000);
  });
  it("aggiunge gli extra, esclude le frazionate e sospende il prezzo al m² senza superfici", () => {
    const [prima,libera] = unitaSviluppo().unita;
    const u = {...prima, trattato:250000, variantiAccettate:10000};
    expect(venditeConfermate([u,libera,{...prima,divisaIl:"2026-12-01"}])).toEqual({totale:260000,mq:90});
    expect(venditeConfermate([{...u,mq:null}]).mq).toBeNull();
    expect(venditeConfermate([{...u,trattato:null}]).totale).toBeNull();
  });
  it("misura il ritmo per tipo e non riconta il rogito", () => {
    const [prima,libera] = unitaSviluppo().unita;
    const righe = ritmoVendite([{...prima,dataCompromesso:"2026-12-03"},libera,{...libera,tipologia:"Box"}],"2026-12-30");
    expect(righe[0]).toMatchObject({residue:1,recenti:1,mesi:3});
    expect(righe[1]).toMatchObject({residue:1,recenti:0,mesi:null});
  });
  it("non presenta come completo un calendario con extra privi di date", () => {
    const p = calcolaPianoEconomico({...piano,varianti});
    expect(p.confronto.totali.margine.stima).toBe(220000);
    expect(p.calendarioCompleto).toBe(false);
    expect(p.avvisi.join(" ")).toContain("Varianti fuori calendario");
  });
  it("riconcilia incasso e costo separati una sola volta", () => {
    const nota = riferimentoVariante("v1");
    const voci = [...piano.voci,{...vendita,id:"c",nota,importo:50000},{...costo,id:"d",nota,importo:30000,mese:"2027-02"}];
    expect(extraFuoriPiano(dati,voci.slice(0,3))).toMatchObject({costo:30000,ricavo:0});
    const p = calcolaPianoEconomico({...piano,voci,varianti:extraFuoriPiano(dati,voci)});
    expect(p.calendarioCompleto).toBe(true);
    expect(p.capitale.massimoStima).toBe(830000);
    expect(p.cassa.stima.at(-1)?.cumulato).toBe(220000);
    expect(p.confronto.totali.margine.stima).toBe(220000);
    expect(extraFuoriPiano(dati,[...voci,voci[3]])?.importiMancanti).toBe(true);
  });
  it("una simulazione dopo la chiusura non riapre gli extra", () => {
    const p = calcolaPianoEconomico({...piano,varianti,chiusa:true,scenario:{ritardoMesi:1,prezzoPct:0,costiPct:0}});
    expect(p.confrontoScenario?.totali.margine.stima).toBe(0);
  });
  it("il rendiconto di sola cassa distingue calendario incompleto e fabbisogno zero", () => {
    const dossier = (voci: VocePiano[]) => componiDossier(inputSviluppo({sezioni:["cassa"],piano:calcolaPianoEconomico({...piano,voci})}));
    const d = dossier([{...costo,mese:null},vendita]);
    expect(d.cassa).toBeNull();
    expect(d.avvisoCassa).toContain("Cassa non calcolabile");
    expect(dossier([vendita]).cassa?.capitaleMassimo).toBe(0);
  });
});

import { riconciliaExtra } from "@/lib/orders/generali/collegamentiVarianti";
import { leggiScadenzeIncasso } from "@/lib/orders/generali/pianoLettura";
import { mesiPagati, usciteCalendario } from "@/lib/orders/generali/usciteCalendario";

describe("Residenza · variante riscaldamento a pavimento", () => {
  const titolo = "Riscaldamento a pavimento";
  const variante = {...dati.varianti[0], titolo};
  const elenco = {...dati, varianti:[variante]};
  const voce = {...costo,figliaId:"u1",descrizione:titolo,importo:30000};
  const riga: InputPiano["righe"][number] = {id:"f",rifId:"f",tipo:"costo" as const,fonte:"spesa",chiave:"f",orderId:"u1",categoria:null,
    data:"2027-01-03",descrizione:titolo,importo:20000,voceId:null};
  it("riconcilia fattura e acconto conservando il residuo della voce", () => {
    const x = riconciliaExtra(elenco,[voce],[riga]);
    expect(x.automatiche.get(voce.id)).toBe("v1");
    expect(x.extra).toMatchObject({ricavo:50000,costo:0});
    const p = calcolaPianoEconomico({...piano,voci:[voce],righe:x.righe,varianti:x.extra,
      pagamenti:[{rigaId:"f",tipo:"costo",fonte:"spesa",data:"2027-02-01",importo:8000}]});
    expect(p.confronto.costi.find(c => c.voce?.id === voce.id)).toMatchObject({reale:20000,pagato:8000,aFinire:10000});
    expect(riga.voceId).toBeNull();
  });
  it("fuori piano somma solo il residuo, anche con due fatture", () => {
    expect(riconciliaExtra(elenco,[],[riga]).extra?.costo).toBe(10000);
    expect(riconciliaExtra(elenco,[],[riga,{...riga,id:"f2",importo:10000}]).extra?.costo).toBe(0);
    expect(riconciliaExtra(elenco,[],[riga,{...riga,id:"f2"}]).dubbi).toContain(titolo);
  });
  it("non sposta attribuzioni, non confonde unità o titoli duplicati", () => {
    expect(riconciliaExtra(elenco,[voce],[{...riga,voceId:"gia"}]).righe[0].voceId).toBe("gia");
    expect(riconciliaExtra(elenco,[voce],[{...riga,orderId:"u2"}]).righe[0].voceId).toBeNull();
    const doppio = {...elenco,varianti:[variante,{...variante,id:"v2"}]};
    expect(riconciliaExtra(doppio,[voce],[riga]).dubbi).toContain(titolo);
    expect(riconciliaExtra(doppio,[],[{...riga,descrizione:"[EIC:VARIANTE:v1] [EIC:VARIANTE:v2]"}]).diretti.size).toBe(0);
  });
  it("distribuisce il netto sui movimenti validi e il residuo sulle rate", () => {
    const m: Parameters<typeof mesiPagati>[0][number] = {id:"1",cost_id:"f",direction:"uscita",amount:4880,entry_date:"2027-02-01",reversal_of:null};
    const movimenti = mesiPagati([m,m,{...m,id:"2",entry_date:"2027-03-01"},{...m,id:"3"},{...m,id:"4",reversal_of:"3"}]);
    const scadenze = new Map([["f",[{mese:"2027-04",peso:1},{mese:"2027-06",peso:2}]]]);
    const x = usciteCalendario([{...riga,pagato:8000}],{scadenze,movimenti},"2027-05-01");
    expect(x.flussi.map(r=>[r.data,r.importo])).toEqual([["2027-02-01",4000],["2027-03-01",4000],["2027-05-01",4000],["2027-06-01",8000]]);
    expect(x.avvisi).toHaveLength(0);
  });
  it("ignora la data convenzionale di fine anno 9999 senza creare mesi fittizi", () => {
    const scadenze = leggiScadenzeIncasso([{id:"f",due_date:"9999-12-31"}],[]);
    expect(scadenze.size).toBe(0);
    const x = usciteCalendario([{...riga,pagato:20000,pagatoIl:"9999-12-31"}],{scadenze,movimenti:new Map()},"2026-12-30");
    expect(x.avvisi).toHaveLength(1);
    expect(x.flussi[0].data).toBe("2026-12-01");
  });
  it("blocca gli incassi senza scadenza e riattiva la previsione con la data", () => {
    const input: InputPiano = {...piano,righe:[{...riga,tipo:"ricavo",fonte:"fattura"}],
      dateUscite:{movimenti:new Map(),scadenze:new Map()}};
    expect(calcolaPianoEconomico(input).calendarioCompleto).toBe(false);
    expect(calcolaPianoEconomico({...input,scadenzeIncasso:new Map([["f",[{mese:"2027-03",peso:1}]]])}).calendarioCompleto).toBe(true);
  });
  it("sospende il fabbisogno quando la scadenza manca", () => {
    const p = calcolaPianoEconomico({...piano,righe:[riga],dateUscite:{movimenti:new Map(),scadenze:new Map()}});
    expect(p.calendarioCompleto).toBe(false);
    expect(p.avvisiDate.join(" ")).toContain("scadenza");
  });
});

import { controlliFonti, controlliPiano, controlliUnita, provaCopertura } from "@/lib/orders/generali/controlliSviluppo";
import { leggiFonti, leggiMovimenti } from "@/lib/orders/generali/investitoriLettura";
import { MOVIMENTO_PREVISTO } from "@/lib/orders/generali/movimentiFonti";

describe("Controlli incrociati di sviluppo", () => {
  const oggi = "2027-02-28";
  const voci = [costo, {...vendita,figliaId:"A",mese:"2027-03",durataMesi:4,importo:500000},
    {...vendita,id:"c",figliaId:"B",mese:"2027-03",durataMesi:4,importo:500000}];
  const p = calcolaPianoEconomico({...piano,voci});
  const fonti = leggiFonti([{id:"f",tipo:"prestito",nome:"Prestito",impegno:600000,data_inizio:"2027-01-03",scadenza:"2027-04-15"}]);
  const mov = leggiMovimenti([{id:"a",fonte_id:"f",tipo:"versamento",importo:250000,data:"2027-01-10"},
    {id:"b",fonte_id:"f",tipo:"versamento",importo:350000,data:"2027-02-10",nota:MOVIMENTO_PREVISTO}]);
  it("distingue impegni, movimenti ancora da confermare e rientro del prestito",()=>{
    const reale=provaCopertura(p,fonti,mov,oggi,false,0)!;
    expect(reale.minimo.saldo).toBe(-550000);
    const simulato=provaCopertura(p,fonti,mov,oggi,true,0)!;
    expect(simulato.mesi.find(m=>m.mese==="2027-01")?.capitale).toBe(600000);
    expect(simulato.minimo).toMatchObject({mese:"2027-04",capitale:-600000,saldo:-300000});
    expect(simulato.mesi.at(-1)?.saldo).toBe(200000);
    expect(provaCopertura(p,fonti,mov,oggi,true,3)?.minimo.saldo).toBe(-800000);
    expect(controlliFonti(p,fonti,mov,oggi)).toHaveLength(1);
    expect(controlliFonti(p,fonti,[],oggi)).toHaveLength(2);
  });
  it("esclude i rimborsi già effettuati e calcola le quote di capitale residue",()=>{
    const rimborso=leggiMovimenti([{id:"r",fonte_id:"f",tipo:"rimborso",importo:100000,data:"2027-02-01"}]);
    expect(provaCopertura(p,fonti,[...mov,...rimborso],oggi,false,0)?.mesi.find(m=>m.mese==="2027-04")?.capitale).toBe(-150000);
    const rate=provaCopertura(p,[{...fonti[0],rimborso:"rate"}],mov,oggi,true,0)!;
    expect(rate.mesi.filter(x=>x.rata).map(x=>x.rata)).toEqual([150000,150000,150000,150000]);
    expect(provaCopertura({...p,calendarioCompleto:false},fonti,mov,oggi,true,0)).toBeNull();
    expect(provaCopertura({...p,chiusa:true},fonti,mov,oggi,true,0)).toBeNull();
  });
  it("segnala distribuzioni identiche, zeri da confermare e aliquote mancanti, distinguendo IVA zero",()=>{
    const x=controlliPiano([...voci,{...costo,importo:0}],p);
    expect(x.map(c=>c.titolo)).toEqual(["Verifica la distribuzione degli incassi","Conferma gli importi a zero","Verifica le aliquote IVA"]);
    expect(controlliPiano([{...costo,aliquotaIva:0},{...vendita,importo:0,stato:"definitiva"}],p)).toHaveLength(0);
  });
  it("sostituisce il saldo della vendita con il debito assunto senza doppio pagamento",()=>{
    const [ac]=leggiMovimenti([{id:"ac",fonte_id:"f",unita_id:"A",tipo:"accollo",importo:100000,data:"2027-04-01"}]);
    const prova=(m:typeof ac)=>provaCopertura(p,fonti,[mov[0],m],oggi,false,0,true)!;
    const esito=prova(ac);
    expect(esito.blocchi).toEqual([]);
    expect(esito.mesi.find(m=>m.mese==="2027-04")).toMatchObject({rata:150000,capitale:-150000});
    expect(esito.mesi.at(-1)).toMatchObject({accollo:100000,saldo:200000});
    expect(prova({...ac,unitaId:null}).blocchi.length).toBeGreaterThan(0);
    expect(prova({...ac,importo:510000}).blocchi.join(" ")).toContain("valore di vendita");
  });
  it("sostituisce solo gli interessi scelti e conserva commissioni e garanzie",()=>{
    const costi=[90000,5000,15000].map((importo,i)=>({...costo,categoria:"finanziari" as const,id:"c"+i,importo,mese:"2026-09",durataMesi:20}));
    const budget=calcolaPianoEconomico({...piano,voci:[...voci,...costi]});
    const debito={...fonti[0],impegno:900000,tassoPct:10,dataInizio:"2026-09-15",scadenza:"2027-10-30"};
    const base=provaCopertura(budget,[debito],[],oggi,true,0)!;
    for(const pagamento of ["scadenza","mensile","trimestrale"] as const){
      const x=provaCopertura(budget,[debito],[],oggi,true,0,false,{pagamento,sostituisci:["c0"]})!;
      expect(x.blocchi).toEqual([]);
      expect(x.oneri).toEqual({interessi:101095.89,spese:0,sostituito:90000,differenza:11095.89});
      expect(x.mesi.at(-1)!.saldo).toBeCloseTo(base.mesi.at(-1)!.saldo-11095.89);
      expect(x.mesi.filter(m=>m.interessi>0)).toHaveLength(pagamento==="scadenza"?1:pagamento==="mensile"?14:6);
    }
  });
  it("mantiene pagamenti e spese esplicite alle rispettive date senza duplicarli",()=>{
    const pagati=leggiMovimenti([{id:"i",fonte_id:"f",tipo:"interessi",importo:500,data:"2027-02-01"},
      {id:"s",fonte_id:"f",tipo:"spese",importo:200,data:"2027-02-10"}]);
    const x=provaCopertura(p,[{...fonti[0],tassoPct:10,speseIniziali:1000}],[mov[0],...pagati],oggi,false,0,false,{pagamento:"scadenza",sostituisci:[]})!;
    expect(x.oneri.interessi).toBeCloseTo(250000*0.1*95/365);
    expect(x.oneri.spese).toBe(1000);
    expect(x.mesi.find(m=>m.mese==="2027-02")).toMatchObject({spese:200,interessi:500});
  });
  it("sospende il calcolo senza tasso e accetta un tasso esplicitamente nullo",()=>{
    const prova=(tassoPct:number|null)=>provaCopertura(p,[{...fonti[0],tassoPct}],[],oggi,true,0,false,{pagamento:"mensile",sostituisci:[]})!;
    expect(prova(null).blocchi.join(" ")).toContain("tasso");
    expect(prova(0).blocchi).toEqual([]);
  });
  it("esclude dal valore libero le unità divise e quelle con preliminare",()=>{
    const [prima,seconda]=unitaSviluppo().unita;
    const esito=controlliUnita([{...prima,orderId:"A",stato:"compromesso"},{...seconda,orderId:"B",stato:"libera",affitto:undefined},
      {...seconda,orderId:"C",divisaIl:"2027-02-01"}],voci);
    expect(esito[0].motivo).toContain("500.000");
  });
});
