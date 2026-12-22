import { describe, expect, it } from "vitest";
import { bozzaVuota, voceVuota, bozzaComputoSchema, type BozzaComputo } from "@/lib/computo/editorNativo";
import { testoPianoPagamenti } from "@/lib/computo/pianoPagamentiPdf";
import { analizzaEconomia, eventoPerCommessa, giornoIncasso, pianiPredefiniti, pianoConAcconto, rataVuota, rateDaModelloPagamento } from "@/lib/computo/economiaComputo";
import { calcolaSconto } from "@/lib/computo/scontoComputo";
import { generaComputoPdf } from "@/lib/computo/esportaComputo";
import { vociDaBozza } from "@/lib/computo/editorNativo";

/**
 * Il passo «Economia» del preventivo con computo (29/10/2026): sconto prima
 * dell'IVA, piano dei pagamenti con SAL, margini sul costo stimato e flusso
 * di cassa sul cronoprogramma.
 */
const senzaRitenuta = { percentuale: "", su: "sal" as const, svincolo: "collaudo" as const, mesi: 12 };
const voce = (capitolo: string, quantita: string, prezzo: string, costo = "") => ({ ...voceVuota(), capitolo, descrizione: capitolo, unita: "mq", quantita, prezzo, costo });
const base = () => ({ ...bozzaVuota(), titolo: "Campo", voci: [voce("Scavi", "100", "10", "7"), voce("Manto", "100", "30", "20")] });

describe("sconto", () => {
  it("in percentuale e in euro, mai oltre il totale", () => {
    expect(calcolaSconto(4000, { tipo: "percentuale", valore: "5", descrizione: "" }).importo).toBe(200);
    expect(calcolaSconto(4000, { tipo: "importo", valore: "500", descrizione: "" })).toMatchObject({ importo: 500, percentuale: 12.5 });
    expect(calcolaSconto(4000, { tipo: "importo", valore: "5000", descrizione: "" }).errore).toMatch(/supera/);
    expect(calcolaSconto(4000, { tipo: "percentuale", valore: "abc", descrizione: "" }).errore).toMatch(/numero/);
  });
  it("gli oneri della sicurezza non si scontano", () => {
    expect(calcolaSconto(4000, { tipo: "percentuale", valore: "10", descrizione: "" }, 1000).importo).toBe(300);
    expect(calcolaSconto(4000, { tipo: "importo", valore: "3500", descrizione: "" }, 1000).errore).toMatch(/soggetti a ribasso/);
    const b = { ...base(), sconto: { tipo: "percentuale" as const, valore: "10", descrizione: "" }, voci: [...base().voci, { ...voce("Sicurezza", "1", "500"), sicurezza: true }] };
    expect(analizzaEconomia(b).sconto).toBe(400); // il 10% di 4.000, non di 4.500
  });
});

describe("margini", () => {
  it("sul netto dello sconto, per capitolo, con le voci senza costo segnalate", () => {
    const b = { ...base(), sconto: { tipo: "percentuale" as const, valore: "10", descrizione: "" }, voci: [...base().voci, voce("Extra", "1", "100")] };
    const a = analizzaEconomia(b);
    expect(a.totaleLavori).toBe(4100); expect(a.netto).toBe(3690); expect(a.costo).toBe(2700);
    expect(a.margine).toBeNull(); expect(a.vociSenzaCosto).toBe(1);
    expect(a.progressivo.margineParziale).toBe(900); // solo Scavi e Manto, non Extra senza costo
    expect(a.perCapitolo.get("Manto")).toMatchObject({ costo: 2000, ricavo: 2700 });
    expect(a.rischi.map(r => r.testo).join(" ")).toMatch(/senza costo stimato/);
  });
});

describe("il momento della rata verso la commessa", () => {
  const rate = pianiPredefiniti(20)[0].rate(); // acconto alla firma, SAL al 50%, saldo a fine lavori
  it("porta l'evento del cantiere, e la soglia anche quando l'evento è tradotto", () => {
    expect(eventoPerCommessa(rate[0], rate)).toMatchObject({ evento: "firma_contratto" });
    expect(eventoPerCommessa(rate[2], rate)).toMatchObject({ evento: "fine_lavori" });
    // «Al 50% dei lavori» arriva col suo evento e la sua soglia: matura al SAL che la raggiunge.
    expect(eventoPerCommessa(rate[1], rate)).toMatchObject({ evento: "sal_percentuale", soglia: 50 });
  });
  it("una fase e il collaudo arrivano con la loro condizione", () => {
    const fase = { ...rate[1], evento: "fase_completata" as const, fasi: ["Strutture"] };
    expect(eventoPerCommessa(fase, [fase])).toMatchObject({ evento: "fase_completata", fase: "Strutture" });
    const collaudo = { ...rate[2], evento: "collaudo" as const };
    expect(eventoPerCommessa(collaudo, [collaudo])).toMatchObject({ evento: "collaudo" });
  });
});

/** L'acconto consigliato deve davvero azzerare gli anticipi, e quello del 5% più basso no. */
function verificaAcconto(b: BozzaComputo, acconto: number) {
  const conAcconto = (n: number) => {
    const rate = pianoConAcconto(b.pianoPagamenti.rate, n, analizzaEconomia(b).quotaAMisura);
    return analizzaEconomia({ ...b, pianoPagamenti: { ...b.pianoPagamenti, rate } });
  };
  expect(conAcconto(acconto).errorePiano).toBe("");
  expect(conAcconto(acconto).esposizioneMassima).toBeGreaterThan(-0.05);
  expect(conAcconto(acconto - 5).esposizioneMassima).toBeLessThan(-0.05);
}

describe("piano dei pagamenti e cassa", () => {
  it("con un acconto già scritto il consiglio lo alza, non lo abbassa mai", () => {
    const fasi = [{ id: "1", nome: "Scavi", inizio: 1, durata: 5, nota: "" }, { id: "2", nome: "Manto", inizio: 6, durata: 15, nota: "" }];
    for (const ritenuta of [senzaRitenuta, { percentuale: "10", su: "tutte" as const, svincolo: "collaudo" as const, mesi: 12 }]) {
      const b = { ...base(), cronoprogramma: { dataInizio: "", nota: "", fasi }, pianoPagamenti: { ritenuta, rate: [
        { ...rataVuota("Caparra concordata"), percentuale: "20", evento: "firma_contratto" as const },
        { ...rataVuota("Metà"), percentuale: "20", evento: "sal_numero" as const, numero: 1 },
        { ...rataVuota("Saldo"), percentuale: "60", evento: "fine_lavori" as const }] } };
      const a = analizzaEconomia(b);
      expect(a.esposizioneMassima).toBeLessThan(0);
      expect(a.accontoConsigliato).toBeGreaterThan(20);
      verificaAcconto(b, a.accontoConsigliato!);
      const rate = pianoConAcconto(b.pianoPagamenti.rate, 50);
      expect(rate.map(r => [r.descrizione, r.percentuale])).toEqual([["Caparra concordata", "50"], ["Metà", "12,5"], ["Saldo", "37,5"]]);
    }
    const conZero = [["Acconto", "40"], ["A", "20"], ["B", "20"], ["C", "20"], ["Omaggio", "0"]].map(([nome, p], i) =>
      ({ ...rataVuota(nome), percentuale: p, evento: i ? "fine_lavori" as const : "firma_contratto" as const }));
    expect(pianoConAcconto(conZero, 35).map(r => r.percentuale)).toEqual(["35", "21,67", "21,67", "21,66", "0"]);
  });
  it("le rate devono fare 100%", () => {
    const b = { ...base(), pianoPagamenti: { rate: pianiPredefiniti(20)[0].rate().map((r, k) => k === 2 ? { ...r, percentuale: "20" } : r), ritenuta: senzaRitenuta } };
    expect(analizzaEconomia(b).errorePiano).toMatch(/90%/);
  });
  it("tutto a fine lavori su un cantiere di 20 giorni: l'impresa anticipa tutti i costi e Silvio consiglia l'acconto", () => {
    const b = { ...base(), cronoprogramma: { dataInizio: "", nota: "", fasi: [{ id: "1", nome: "Scavi", inizio: 1, durata: 5, nota: "" }, { id: "2", nome: "Manto", inizio: 6, durata: 15, nota: "" }] },
      pianoPagamenti: { rate: pianiPredefiniti(20)[3].rate(), ritenuta: senzaRitenuta } };
    const a = analizzaEconomia(b);
    expect(a.esposizioneMassima).toBeCloseTo(-2566.67, 1); // il giorno 19: il saldo entra il giorno 20
    expect(a.accontoConsigliato).toBe(65);
    verificaAcconto(b, 65);
    expect(a.rischi.some(r => r.livello === "alto" && /Anticipi/.test(r.testo))).toBe(true);
  });
  it("con l'acconto alla firma la cassa parte in positivo", () => {
    const b = { ...base(), cronoprogramma: { dataInizio: "", nota: "", fasi: [{ id: "1", nome: "Scavi", inizio: 1, durata: 20, nota: "" }] }, pianoPagamenti: { rate: pianiPredefiniti(20)[0].rate(), ritenuta: senzaRitenuta } };
    expect(analizzaEconomia(b).cassa![0].saldo).toBe(1200);
  });
  it("i termini di pagamento spostano l'incasso, e i momenti nuovi sanno dove cadono", () => {
    const [acconto, mezzo] = pianiPredefiniti(20)[0].rate();
    expect(giornoIncasso({ ...acconto, termineGiorni: 30 }, 20)).toBe(21);
    // «Al 50% dei lavori» su un cantiere di 20 giorni: il giorno 10, senza che nessuno lo scriva a mano.
    expect(giornoIncasso(mezzo, 20)).toBe(10);
    const fasi = [{ nome: "Strutture", inizio: 1, durata: 8 }, { nome: "Finiture", inizio: 9, durata: 12 }];
    expect(giornoIncasso({ ...acconto, evento: "fase_completata", fasi: ["Strutture"] }, 20, fasi)).toBe(8);
  });
  it("le rate si leggono sul totale IVA inclusa, e senza IVA decisa restano le percentuali", () => {
    const conIva = { ...base(), ivaModalita: "applicata" as const, ivaAliquota: "10",
      pianoPagamenti: { rate: pianiPredefiniti(20)[0].rate(), ritenuta: senzaRitenuta } };
    const a = analizzaEconomia(conIva);
    expect(a.totaleCliente).toBe(4400); // 4.000 di lavori + 10%
    expect(a.rate[0].importo).toBe(1320); // il 30% di quello che paga il cliente
    expect(a.rate[0].importoNetto).toBe(1200); // in cassa entra il netto
    const daDefinire = analizzaEconomia({ ...conIva, ivaModalita: "da-definire" as const });
    expect(daDefinire.totaleCliente).toBeNull();
    expect(daDefinire.rate[0].importo).toBeNull();
    expect(daDefinire.errorePiano).toBe("");
  });
  it("una rata a misura non ha percentuale e il piano non deve fare 100%", () => {
    const rate = pianiPredefiniti(20)[1].rate(); // acconto 20, due SAL a misura, saldo 20
    const b = { ...base(), pianoPagamenti: { rate, ritenuta: { ...senzaRitenuta, percentuale: "5" } } };
    const a = analizzaEconomia(b);
    expect(a.errorePiano).toBe("");
    expect(a.sommaPercentuali).toBe(40);
    expect(a.quotaAMisura).toBe(60);
    expect(a.rate[1].importo).toBeNull();
    // La previsione esiste (serve alla cassa e alla commessa), ma non è un importo del contratto.
    // Senza IVA decisa non c'è totale cliente, quindi nemmeno previsione.
    expect(a.rate[1].stima).toBeNull();
    expect(analizzaEconomia({ ...b, ivaModalita: "non-applicabile" as const }).rate[1].stima).toBe(1200); // il 60% di 4.000 sui due SAL
    // I SAL si spalmano sul cantiere invece di cadere tutti a metà lavori.
    expect(analizzaEconomia({ ...b, cronoprogramma: { dataInizio: "", nota: "", fasi: [{ id: "1", nome: "Scavi", inizio: 1, durata: 30, nota: "" }] } })
      .rate.map(r => r.giorno)).toEqual([0, 10, 20, 30]);
    // La ritenuta del 5% si trattiene sui SAL: il 60% di 4.000 euro di lavori.
    expect(a.ritenuta?.totale).toBe(120);
  });
  it("le rate fisse non possono superare il contratto", () => {
    const rate = [...pianiPredefiniti(20)[1].rate()];
    rate[0] = { ...rate[0], percentuale: "90" };
    const b = { ...base(), pianoPagamenti: { rate, ritenuta: senzaRitenuta } };
    expect(analizzaEconomia(b).errorePiano).toMatch(/non possono superare/);
  });
  it("il piano e lo sconto escono nel PDF", async () => {
    const b = base();
    const pdf = (await generaComputoPdf(vociDaBozza(b), { ...b, presentazione: "preventivo", stato: "", sconto: { tipo: "percentuale", valore: "5", descrizione: "Sconto commerciale" },
      ratePagamento: [{ descrizione: "Acconto", quando: "Alla firma del contratto", percentuale: 30, importo: 1140, termine: "" }] })).output();
    expect(pdf).toContain("Piano dei pagamenti");
    expect(pdf).toContain("Sconto commerciale 5%");
    expect(pdf).toContain("1.140,00");
  }, 30_000);
});

describe("pagamenti concordati senza acconto obbligatorio", () => {
  it("conserva cifre e condizioni nel salvataggio e le riporta nel PDF senza imporre percentuali", () => {
    const rate=pianiPredefiniti(20)[0].rate().slice(0,2).map((r,i)=>({...r,base:"importo" as const,importo:i ? "2880" : "2000",evento:"accordo" as const,condizione:"45 giorni dopo la consegna"}));
    const salvata=bozzaComputoSchema.parse(JSON.parse(JSON.stringify({...base(),ivaModalita:"applicata",ivaAliquota:"22",pagamenti:"Nessun acconto alla firma",pianoPagamenti:{rate,ritenuta:senzaRitenuta}})));
    expect(salvata.pianoPagamenti.rate).toEqual(rate);
    const a=analizzaEconomia(salvata);
    expect(a.errorePiano).toBe("");
    const testo=testoPianoPagamenti(a.rate.map(r=>({descrizione:r.rata.descrizione,quando:r.rata.condizione!,termine:"",percentuale:r.percentuale,importo:r.importo,importoConcordato:true})),true);
    expect(testo).toContain("45 giorni dopo la consegna");
    expect(testo).toContain("2.000,00 € IVA inclusa");
    expect(testo).not.toContain("% =");
    expect(salvata.pagamenti).toBe("Nessun acconto alla firma");
  });
  it.each([0,4,10,22])("conserva importi concordati e IVA %s senza spostare i centesimi", (iva) => {
    const b={...base(),ivaModalita:"applicata" as const,ivaAliquota:String(iva)};
    const totale=4000*(1+iva/100);
    const rate=pianiPredefiniti(20)[0].rate().slice(0,2).map((r,i)=>({...r,base:"importo" as const,importo:String(i===0?1234.56:totale-1234.56),evento:"accordo" as const,condizione:i===0?"Dopo la consegna":"Come concordato",termineGiorni:45}));
    const a=analizzaEconomia({...b,pianoPagamenti:{rate,ritenuta:senzaRitenuta}});
    expect(a.errorePiano).toBe("");
    expect(a.rate.map(r=>r.importo)).toEqual([1234.56,Math.round((totale-1234.56)*100)/100]);
    expect(Math.round(a.rate.reduce((s,r)=>s+r.importoNetto,0)*100)/100).toBeCloseTo(4000,2);
    expect(eventoPerCommessa(rate[0],rate).evento).toBe("data_fissa");
  });
  it("combina una cifra libera e una percentuale senza imporre la firma",()=>{
    const rate=pianiPredefiniti(20)[0].rate().slice(0,2);
    rate[0]={...rate[0],base:"importo",importo:"2928",evento:"inizio_lavori"};
    rate[1]={...rate[1],percentuale:"40",evento:"fine_lavori",termineGiorni:60};
    const a=analizzaEconomia({...base(),ivaModalita:"applicata",ivaAliquota:"22",pianoPagamenti:{rate,ritenuta:senzaRitenuta}});
    expect(a.errorePiano).toBe("");expect(a.rate.map(r=>r.importo)).toEqual([2928,1952]);
  });
  it("segnala importi incoerenti senza correggere le cifre concordate",()=>{
    const rate=pianiPredefiniti(20)[0].rate().slice(0,2).map(r=>({...r,base:"importo" as const,importo:"3000"}));
    const a=analizzaEconomia({...base(),ivaModalita:"applicata",ivaAliquota:"22",pianoPagamenti:{rate,ritenuta:senzaRitenuta}});
    expect(a.errorePiano).toMatch(/importi del piano/);expect(a.rate.map(r=>r.importo)).toEqual([3000,3000]);
  });
  it("consente solo condizioni libere senza rate o anticipo",()=>{
    const b={...base(),pagamenti:"Nessun acconto. Importi e termini concordati prima del SAL."};
    expect(analizzaEconomia(b).errorePiano).toBe("");expect(analizzaEconomia(b).rate).toEqual([]);
  });
});

describe("dal modello di pagamento dell'azienda al computo (18/12/2026)", () => {
  it("arrivano interi: importo fisso, a misura, al X% dei lavori, la fase, il collaudo", () => {
    const rate = rateDaModelloPagamento([
      { nome: "Acconto", percent: 0, base: "importo", importo: 5000, evento: "firma_contratto" },
      { nome: "SAL 1", percent: 0, base: "misura", evento: "sal_numero", numero: 1 },
      { nome: "Metà", percent: 0, base: "misura", evento: "sal_percentuale", soglia: 50 },
      { nome: "Strutture", percent: 10, evento: "fase_completata", fase: "Strutture" },
      { nome: "Saldo", percent: 10, evento: "collaudo" },
    ]);
    expect(rate.map(r => [r.base, r.evento])).toEqual([
      ["importo", "firma_contratto"], ["avanzamento", "sal_numero"], ["avanzamento", "sal_percentuale"],
      ["percentuale", "fase_completata"], ["percentuale", "collaudo"],
    ]);
    expect(rate[0].importo).toBe("5000");
    expect(rate[1].numero).toBe(1);
    expect(rate[2].soglia).toBe(50);
    expect(rate[3].fasi).toEqual(["Strutture"]);
  });

  it("il saldo «il resto» diventa la percentuale che manca, contando gli importi se il totale si sa", () => {
    const righe = [
      { nome: "Acconto", percent: 20, evento: "firma_contratto" },
      { nome: "Rata", percent: 0, base: "importo", importo: 3000, evento: "inizio_lavori" },
      { nome: "Saldo", percent: 0, base: "resto", evento: "fine_lavori" },
    ];
    expect(rateDaModelloPagamento(righe).at(-1)!.percentuale).toBe("80");
    expect(rateDaModelloPagamento(righe, 30000).at(-1)!.percentuale).toBe("70");
  });
});
