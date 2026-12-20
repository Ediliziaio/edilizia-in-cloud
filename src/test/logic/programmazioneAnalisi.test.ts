import { leggiAppunti } from "@/lib/programmazione/letturaAppunti";
import type {
  Giornata,
  CommessaGiorno,
  PersonaGiorno,
} from "@/lib/programmazione/giornata";
import { it, expect } from "vitest";
import {
  analizza,
  prepara,
  type Catalogo,
} from "@/lib/programmazione/analisiNota";
const g: Giornata = { giorno: "2026-12-14", interventi: [] };
const c: Catalogo = {
  commesse: ["Milano", "Monza"].map((id): CommessaGiorno => ({
    id,
    cliente: id,
    codice: null,
    descrizione: null,
    indirizzo: null,
    inizio: null,
  })),
  squadre: [],
  persone: ["Mario", "Marco", "Marco"].map((nome, i): PersonaGiorno => ({
    nome,
    cognome: ["Neri", "Rossi", "Bianchi"][i],
    id: String(i),
    colore: null,
    mansione: null,
    operaio: true,
    ruolo: "operaio",
    squadraId: null,
    previstoOrderId: null,
    assenza: null,
  })),
  mezzi: [{ id: "m", nome: "Iveco Daily", targa: null, orderId: null }],
};
it("interpreta due cantieri, ammette fasce consecutive e non duplica", () => {
  const r = analizza(
    "Cantiere Milano\nMario 08:00-10:00 con il camion\n\nCantiere Monza\nMario 10:00-12:00",
    c,
    g.giorno,
    "camion = Iveco Daily",
  );
  expect(r[0].mezzi).toEqual(["m"]);
  const a = prepara(g, r, c);
  expect(a.giornata.interventi).toHaveLength(2);
  expect(prepara(a.giornata, r, c).giornata).toBe(a.giornata);
  r[1].inizio = "09:00";
  expect(prepara(g, r, c).giornata).toBe(g);
});
it("blocca assenze e richiede scelta esplicita per omonimi e date", () => {
  expect(analizza("Domani Marco a Monza", c, g.giorno)[0]).toMatchObject({
    includi: false,
    persone: [],
  });
  const r = analizza("Marco Bianchi a Monza", c, g.giorno);
  expect(r[0].persone).toEqual(["2"]);
  expect(
    prepara(g, r, {
      ...c,
      persone: c.persone.map((p) => ({ ...p, assenza: "Ferie" })),
    }).giornata,
  ).toBe(g);
});
it("permette attività interne esplicite e non crea una commessa", () => {
  const r = analizza("Carico Mario", c, g.giorno);
  expect(r[0].includi).toBe(false);
  Object.assign(r[0], {
    cantiere: "libero",
    attivita: "Carico materiali",
    includi: true,
  });
  const a = prepara(g, r, c);
  expect(a.giornata.interventi[0]).toMatchObject({
    tipo: "altro",
    orderId: null,
    persone: ["0"],
  });
  expect(prepara(a.giornata, r, c).giornata).toBe(a.giornata);
});

import { modificaNota } from "@/lib/programmazione/modificheNota";
it("sposta, sostituisce e rimuove solo con riferimenti univoci", () => {
  const giorno = prepara(
    g,
    analizza("Milano Mario\n\nMonza Marco Bianchi", c, g.giorno),
    c,
  ).giornata;
  const azione = (t: string) => modificaNota(t, giorno, c)!;
  expect(azione("Sposta Marco al cantiere Milano").errore).toMatch(/ambiguo/);
  expect(
    azione("Sposta Mario al cantiere Monza").giornata.interventi.map(
      (i) => i.persone,
    ),
  ).toEqual([[], ["2", "0"]]);
  expect(
    azione("Sostituisci Mario con Marco Rossi").giornata.interventi[0].persone,
  ).toEqual(["1"]);
  expect(
    azione("Togli Mario dal cantiere Milano").giornata.interventi[0].persone,
  ).toEqual([]);
  expect(
    azione("Annulla il cantiere di Monza").giornata.interventi,
  ).toHaveLength(1);
  expect(
    azione("Inverti le squadre").giornata.interventi.map((i) => i.persone),
  ).toEqual([["2"], ["0"]]);
  expect(azione("Svuota giornata").giornata.interventi).toHaveLength(0);
  expect(azione("Non annulla il cantiere di Monza").giornata).toBe(giorno);
  expect(azione("Annulla il cantiere di Monza domani").giornata).toBe(giorno);
  expect(giorno.interventi[0].persone).toEqual(["0"]);
});
it("collega le fasi soltanto alla commessa corretta", () => {
  const catalogo = {
    ...c,
    fasi: [{ id: "f", nome: "Demolizione", orderId: "Milano" }],
  };
  const r = analizza("Milano Mario demolizione", catalogo, g.giorno);
  expect(prepara(g, r, catalogo).giornata.interventi[0].faseId).toBe("f");
  r[0].cantiere = "Monza";
  expect(prepara(g, r, catalogo).giornata).toBe(g);
});
it("risolve lunedì prossimo anche a cavallo del cambio d'ora e richiede conferma", () => {
  const proposta = analizza("Lunedì prossimo Milano Mario", c, "2026-03-28")[0];
  expect(proposta.includi).toBe(false);
  expect(proposta.dubbi.join(" ")).toContain("2026-03-30");
});
it("soprannomi e omonimi indicati per esteso nella stessa squadra", () => {
  const [r] = analizza(
    "Milano Pino e Marco Bianchi",
    c,
    g.giorno,
    "Pino = Marco Rossi",
  );
  expect(r.persone.sort()).toEqual(["1", "2"]);
  expect(analizza("Milano Pino", c, g.giorno)[0].persone).toEqual([]);
});
it.each(["Maroi", "Mariio", "Marjo"])(
  "il refuso %s non assegna Mario",
  (nome) => {
    const [r] = analizza("Milano " + nome, c, g.giorno);
    expect(r.includi).toBe(false);
    expect(r.persone).toEqual([]);
    expect(r.dubbi.join(" ")).toMatch(/mario/i);
  },
);
it("un nome esatto non viene confuso con un nome simile", () => {
  const [r] = analizza("Milano Mario", c, g.giorno);
  expect(r.persone).toEqual(["0"]);
  expect(r.includi).toBe(true);
});

import { ripetiNota } from "@/lib/programmazione/ripetiNota";
import { deltaNota } from "@/lib/programmazione/deltaNota";
import { differenzaOre } from "@/lib/programmazione/cruscotto";
import { controlliPubblicazione } from "@/lib/programmazione/controlliPubblicazione";
import { avvisi } from "@/lib/programmazione/giornata";
it("due comandi o nessuno anche con un secondo nome ambiguo", () => {
  const base = prepara(
    g,
    analizza("Milano Mario\n\nMonza Marco Bianchi", c, g.giorno),
    c,
  ).giornata;
  const ok = modificaNota(
    "Sostituisci Mario con Marco Rossi e poi sposta Marco Rossi a Monza",
    base,
    c,
  )!;
  expect(ok.errore).toBeUndefined();
  expect(ok.giornata.interventi.map((i) => i.persone)).toEqual([
    [],
    ["2", "1"],
  ]);
  const ko = modificaNota(
    "Sostituisci Mario con Marco Rossi\nSposta Marco a Milano",
    base,
    c,
  )!;
  expect(ko.errore).toMatch(/Passaggio 2/);
  expect(ko.giornata).toBe(base);
  expect(
    modificaNota("Svuota giornata; annulla il cantiere Milano", base, c)
      ?.giornata,
  ).toBe(base);
});
it("separa frasi con siti distinti, lascia eccezioni e assenze da verificare", () => {
  const righe = analizza(
    "Milano Mario dalle 8 alle 12. Monza Marco Rossi nel pomeriggio",
    c,
    g.giorno,
  );
  expect(righe).toHaveLength(2);
  expect(righe[0]).toMatchObject({
    inizio: "08:00",
    fine: "12:00",
    includi: false,
  });
  expect(righe[1].includi).toBe(false);
  expect(analizza("Milano Mario in ferie", c, g.giorno)[0].includi).toBe(false);
});
it("esclude il venerdì e il fine settimana anche se la data di fine è venerdì", () => {
  const base = prepara(g, analizza("Milano Mario", c, g.giorno), c).giornata;
  expect(
    ripetiNota(
      "Ripeti giornata fino al 18/12/2026 feriali tranne venerdì",
      base,
    ).map((x) => x.giorno),
  ).toEqual(["2026-12-15", "2026-12-16", "2026-12-17"]);
});
it("segnala il tragitto stretto e blocca le assenze", () => {
  const base = prepara(
    g,
    analizza(
      "Milano Mario 08:00-10:00\n\nMonza Mario 10:05-12:00",
      c,
      g.giorno,
    ),
    c,
  ).giornata;
  const controlli = controlliPubblicazione(
    base,
    avvisi(base, new Set(["0"])),
    new Map(c.persone.map((p) => [p.id, p])),
    new Map(),
    (i) => ({ lat: i.orderId === "Milano" ? 45.46 : 45.58, lng: 9.19 }),
    {},
  );
  expect(controlli.some((x) => x.blocco && x.testo.includes("assente"))).toBe(
    true,
  );
  expect(controlli.some((x) => !x.blocco && x.testo.includes("5 min"))).toBe(
    true,
  );
});
it("distingue gli scostamenti positivi, negativi e le rilevazioni mancanti", () => {
  expect(differenzaOre(24, 28)).toBe("+4 h");
  expect(differenzaOre(16, 12)).toBe("-4 h");
  expect(differenzaOre(7, null)).toBe("Dati incompleti");
  expect(differenzaOre(7, 0)).toBe("-7 h");
  expect(differenzaOre(7, 8, true)).toBe("Dati incompleti");
});
it("il delta della nota non spezza le emoji e non invia il testo invariato", () => {
  const s = "🏠" + "x".repeat(900);
  expect(deltaNota(s + "🏗️", s + "🧱")).toEqual({
    p_inizio: 901,
    p_elimina: 2,
    p_inserisci: "🧱",
  });
  expect(deltaNota(s, s)).toBeNull();
});

import { proiezioneOre } from "@/lib/programmazione/cruscotto";
import { proponiRiempimento } from "@/lib/programmazione/giornata";
it("stima solo le ore future con almeno tre giornate confrontabili",()=>{
 const giorno=(n:number,effettive:number|null)=>({giorno:"2026-12-"+n,previste:8,effettive});
 const dati=[giorno(10,10),giorno(11,10),giorno(12,null),giorno(14,null),giorno(15,null)];
 expect(proiezioneOre(dati,g.giorno)).toBeNull();
 expect(proiezioneOre([...dati,giorno(13,10)],g.giorno)).toEqual({campione:3,pianificate:8,stima:10});
});
it("evita suggerimenti con trasferimento irrealistico e blocca il mezzo in officina",()=>{
 const giornata=prepara(g,analizza("Milano Mario 08:00-10:00\n\nMonza Mario 10:05-12:00",c,g.giorno),c).giornata;
 giornata.interventi[1].persone=[];
 giornata.interventi[0].mezzi=["m"];
 const input={giornata,persone:c.persone.slice(0,1),squadraDi:new Map<string,string>(),senzaDocumenti:new Set<string>(),puntoDi:(i:Giornata["interventi"][number])=>({lat:i.orderId==="Milano"?45.46:45.58,lng:9.19})};
 expect(proponiRiempimento(input)).toHaveLength(1);
 expect(proponiRiempimento({...input,verificaTrasferimenti:true})).toHaveLength(0);
 expect(controlliPubblicazione(giornata,[],new Map(),new Map([["m",{...c.mezzi[0],stato:"in_officina"}]]),input.puntoDi,{}).some(x=>x.blocco&&x.testo.includes("officina"))).toBe(true);
});

it("anteprima locale distingue orari consecutivi, sovrapposizioni e mezzi", () => {
  const nota="Milano 08:00–12:00 Mario con Iveco Daily\nMonza 11:00–14:00 Mario con Iveco Daily";
  const lettura=leggiAppunti(nota,c,g);
  expect(lettura.righe).toHaveLength(2);
  expect(lettura.avvisi.join()).toContain("Mario Neri, Iveco Daily · Sovrapposizione");
  expect(lettura.evidenze.map(e=>nota.slice(e.da,e.a))).toEqual(["Milano","08:00","12:00","Mario","Iveco Daily","Monza","11:00","14:00","Mario","Iveco Daily"]);
  expect(leggiAppunti(nota.replace("11:00","12:00"),c,g).avvisi).toHaveLength(0);
  expect(g.interventi).toEqual([]);
});
it("non include in automatico ore incomplete, omonimi o ferie", () => {
  const nota="Ore 8 Milano Marco\nMario in ferie";
  const righe=analizza(nota,c,g.giorno);
  expect(righe[0]).toMatchObject({inizio:"08:00",fine:"",persone:[],includi:false});
  expect(righe[1].includi).toBe(false);
  expect(leggiAppunti(nota,c,g).avvisi.join()).toContain("Nessuna modifica alle presenze");
});
it("controlla gli impegni già salvati senza modificare la giornata", () => {
  const giornata=prepara(g,analizza("Milano 08:00–11:00 Mario",c,g.giorno),c).giornata;
  const prima=JSON.stringify(giornata);
  expect(leggiAppunti("Monza 09:00–12:00 Mario",c,giornata).avvisi.join()).toContain("Sovrapposizione");
  expect(leggiAppunti("Monza ore 9 Mario",c,giornata).avvisi.join()).toContain("Verifica gli orari");
  expect(JSON.stringify(giornata)).toEqual(prima);
});

it("indica i minuti in comune e la posizione esatta della seconda fascia", () => {
  const nota="Milano 08:00–12:00 Mario\n\nMonza 11:15 alle 14:30 Mario";
  const l=leggiAppunti(nota,c,g);
  expect(l.conflitti).toEqual([{riga:1,risorse:"Mario Neri",altro:"Milano",da:"11:15",a:"12:00"}]);
  const fascia=l.righe[1].fascia!;
  expect(nota.slice(fascia.da,fascia.a)).toBe("11:15 alle 14:30");
  const corretta=nota.slice(0,fascia.da)+"12:00–14:30"+nota.slice(fascia.a);
  expect(leggiAppunti(corretta,c,g).conflitti).toEqual([]);
});
it("individua le righe ripetute e non propone la modifica su fasce ambigue", () => {
  const frase="Milano Mario 8:00-11:00";
  const nota=frase+"\n\n"+frase;
  const righe=leggiAppunti(nota,c,g).righe;
  expect(righe[1].da).toBe(frase.length+2);
  expect(leggiAppunti("Milano 08:00–12:00 e 14:00–17:00 Mario",c,g).righe[0].fascia).toBeUndefined();
});

it("riprende la squadra soltanto su richiesta e chiede conferma per le fasce indicative",()=>{
 const r=analizza("Milano Mario e Marco Rossi dalle 8 alle 12. Nel pomeriggio passano a Monza",c,g.giorno);
 expect(r[1]).toMatchObject({persone:["0","1"],inizio:"13:00",fine:"17:00",includi:false});
 expect(analizza("Milano Marco. Poi passano a Monza",c,g.giorno)[1].persone).toEqual([]);
 expect(analizza("Milano Mario mattina",c,g.giorno)[0]).toMatchObject({inizio:"08:00",fine:"12:00",includi:false});
 expect(analizza("Milano 22:00-06:00 Mario",c,g.giorno)[0].includi).toBe(false);
 expect(analizza("Milano Mario tranne Mario",c,g.giorno)[0].persone).toEqual([]);
});

it("separa magazzino e assenze dalle due tappe senza registrarle automaticamente",()=>{
 const r=analizza("Milano Mario dalle 8 alle 12. Nel pomeriggio passano a Monza. Marco Rossi rimane in magazzino. Marco Bianchi è in ferie.",c,g.giorno);
 expect(r).toHaveLength(4);
 expect(r[1].persone).toEqual(["0"]);
 expect(r[2]).toMatchObject({attivita:"Magazzino",cantiere:"libero",persone:["1"],includi:false});
 expect(r[3].includi).toBe(false);
});

it("distingue gli omonimi esclusi dalla squadra e il mezzo escluso",()=>{
 const catalogo:Catalogo={...c,squadre:[{id:"s",nome:"Blu",componenti:["0","1","2"],colore:null,responsabileId:null}]};
 const r=analizza("Milano Blu tranne Marco Rossi senza Iveco Daily",catalogo,g.giorno)[0];
 expect(r.persone.sort()).toEqual(["0","2"]);
 expect(r.mezzi).toEqual([]);
 expect(r.includi).toBe(false);
});
it.each([["dalle 22 alle 6:30","22:00","06:30"],["dalle 21.30 alle 5","21:30","05:00"]])("legge %s senza assegnare automaticamente", (frase,inizio,fine)=>{
 expect(analizza("Milano Mario "+frase,c,g.giorno)[0]).toMatchObject({inizio,fine,includi:false});
});
