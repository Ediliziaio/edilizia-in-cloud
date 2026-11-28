import { expect, it } from "vitest";
import { chiaveTratto, percorsiDaElementi, percorsiImpianti } from "../../../shared/planimetrie/impianti";
import { impiantoIdrico } from "@/components/planimetrie/editor/arreda";
import { aPlanimetria, daPlanimetria } from "@/components/planimetrie/editor/adattatore";
import { previsioneLavori } from "@/lib/planimetrie/previsioneLavori";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import { calcolaQuantita } from "../../../shared/planimetrie/quantita";
import { nuovaPlanimetria, validaPlanimetria, type Elemento, type Planimetria } from "../../../shared/planimetrie/modello";
import { idComputoStudio, studioDaFonte, studioVariante, type AmbitoComputoImpianti, type RigaStudio } from "@/lib/planimetrie/studioImmobiliare";

it("stima cinque alimentazioni separate per la cucina anche senza arredi singoli", () => {
  const { percorsi } = percorsiDaElementi([
    { id: "q", tipo: "quadro_elettrico", posizione: { x: 0, y: 0 } },
    { id: "k", tipo: "cucina", posizione: { x: 300, y: 0 } },
  ]);
  const elettrico = percorsi.filter(p => p.linea === "elettrica");
  expect(elettrico).toHaveLength(5);
  expect(elettrico.every(p => p.daId === "q" && p.aId === "k")).toBe(true);
});

it("include corrugato e punti elettrici prima e dopo gli intonaci senza duplicarne il costo", () => {
  const riga = (id: string, descrizione: string, unita: RigaStudio["unita"], quantita: number): RigaStudio => ({
    id, descrizione, unita, quantita, prezzo: { unita, importo: 10, fonte: "manuale", tariffa: "TEST" },
    livelloId: "piano", piano: "Piano", fase: "", gruppo: "", criterio: "", stimata: true,
  });
  const p = previsioneLavori([
    riga("impianto-piano-impianti:elettrico.corrugato_ml", "Corrugato elettrico", "m", 174.1),
    riga("impianto-piano-elementi:nuovo:presa.numero", "Punto presa", "cad", 10),
    riga("locale-intonaco", "Intonaco", "m²", 25),
  ], []);
  expect(p.fuori.nonStimate).toBe(0);
  expect(p.fasi.map(f => f.fase)).toEqual([
    "Tracce impianti", "Posa impianti", "Chiusura tracce", "Intonaci", "Finiture impianti", "Collaudo impianti",
  ]);
  expect(p.lavori).toBe(2091);
});

it("distingue integrazione e rifacimento, preservando l'identità delle bozze esistenti", async () => {
  const doc = nuovaPlanimetria();
  const piano = doc.livelli[0];
  const elemento = (id: string, tipo: string, x: number): Elemento => ({
    id, tipo, posizione: { x, y: 0 }, rotazione: 0, origine: "rilevata", larghezza: 20, profondita: 20, stato: "esistente",
  });
  piano.fatto.elementi = [elemento("q", "quadro_elettrico", 0), elemento("p", "presa", 300)];
  piano.proposte = [{ ...piano.fatto, id: "A", nome: "Variante", elementi: [
    ...piano.fatto.elementi, { ...elemento("p2", "presa", 600), stato: "nuovo" },
  ] }];
  const corrugato = (modo?: AmbitoComputoImpianti) => studioVariante(doc, "A", modo).righe.find(r => r.descrizione === "Corrugato elettrico");
  expect(corrugato()?.quantita).toBe(8.7);
  expect(corrugato("rifacimento")?.quantita).toBe(14.1);
  expect(studioVariante(doc, "A", "rifacimento").righe.find(r => r.descrizione === "Punto presa")?.quantita).toBe(2);
  const fonte = { planimetriaId: "00000000-0000-4000-8000-000000000001", versione: 3, varianteId: "A" };
  expect(await idComputoStudio(fonte)).toBe(await idComputoStudio({ ...fonte, modoImpianti: "integrazione" }));
  expect(await idComputoStudio(fonte)).not.toBe(await idComputoStudio({ ...fonte, modoImpianti: "rifacimento" }));
});

it("genera un computo di sola posa pavimenti dalle superfici dello stato di fatto senza creare una variante", () => {
  const doc = structuredClone(bilocale) as Planimetria;
  doc.livelli.forEach(p => { p.proposte = []; });
  const righe = studioDaFonte(doc, { planimetriaId: "00000000-0000-4000-8000-000000000001", versione: 3, varianteId: "fatto", lavoroFatto: "pavimenti" }).righe;
  expect(righe.length).toBeGreaterThan(0);
  expect(righe.every(r => r.descrizione.startsWith("Posa pavimento") && r.riferimento?.fatto)).toBe(true);
  expect(doc.livelli.every(p => p.proposte.length === 0)).toBe(true);
});

it("aggiunge solo gli attacchi mancanti e un secondo clic evita doppioni", () => {
  const doc = structuredClone(bilocale) as Planimetria;
  const piano = doc.livelli[0];
  const pianta = daPlanimetria(doc, piano.id);
  const locale = pianta.locali.find(l => l.destinazione === "bagno")!;
  pianta.elementi = [];
  const primo = impiantoIdrico(pianta, locale.id, "fatto");
  expect(primo.aggiunti).toHaveLength(2);
  expect(primo.pianta.elementi?.map(e => e.tipo)).toEqual(["punto_acqua", "scarico"]);
  const secondo = impiantoIdrico(primo.pianta, locale.id, "fatto");
  expect(secondo.aggiunti).toEqual([]);
  expect(secondo.giaPresenti).toHaveLength(2);
});

it("salva due percorsi distinti tra quadro e cucina", () => {
  const doc = nuovaPlanimetria();
  const piano = doc.livelli[0];
  const elemento = (id: string, tipo: string, x: number): Elemento => ({
    id, tipo, posizione: { x, y: 0 }, rotazione: 0, origine: "rilevata", larghezza: 20, profondita: 20, stato: "nuovo",
  });
  piano.proposte = [{ ...piano.fatto, id: "A", nome: "Variante", elementi: [elemento("q", "quadro_elettrico", 0), elemento("c", "cucina", 400)] }];
  const pianta = daPlanimetria(doc, piano.id, "A");
  pianta.tracciatiImpianti = [
    { linea: "elettrica", daId: "q", aId: "c", circuito: "forno", vertici: [{ x: 80, y: 50 }] },
    { linea: "elettrica", daId: "q", aId: "c", circuito: "induzione", vertici: [{ x: 80, y: 100 }] },
  ];
  const salvata = aPlanimetria(pianta, doc, piano.id, "A");
  expect(validaPlanimetria(salvata).ok).toBe(true);
  const { percorsi, tracciatiDaRicollegare } = percorsiImpianti(salvata.livelli[0].proposte[0]);
  expect(percorsi.filter(p => p.vertici).map(chiaveTratto)).toEqual(["elettrica:q:c:induzione", "elettrica:q:c:forno"]);
  expect(tracciatiDaRicollegare).toEqual([]);
});

it.each(["lavatrice", "frigorifero"] as const)("conserva il percorso precedente della %s", tipo => {
  const elementi = [
    { id: "q", tipo: "quadro_elettrico", posizione: { x: 0, y: 0 } },
    { id: "l", tipo, posizione: { x: 300, y: 0 } },
  ];
  const legacy = { linea: "elettrica" as const, daId: "q", aId: "l", vertici: [{ x: 0, y: 800 }, { x: 300, y: 800 }] };
  const risultato = percorsiDaElementi(elementi, [], [legacy]);
  expect(risultato.tracciatiDaRicollegare).toEqual([]);
  expect(risultato.percorsi).toMatchObject([{ circuito: tipo, vertici: legacy.vertici, lunghezzaCm: tipo === "lavatrice" ? 2120 : 2060 }]);
  const doc = nuovaPlanimetria();
  const piano = doc.livelli[0];
  piano.proposte = [{ ...piano.fatto, id: "A", nome: "Progetto",
    elementi: elementi.map(e => ({ ...e, rotazione: 0, larghezza: 20, profondita: 20, origine: "rilevata", stato: "nuovo" })),
    tracciatiImpianti: [legacy],
  }];
  expect(calcolaQuantita(doc)["progetto:A:impianti:elettrico.corrugato_ml"].valore).toBe(tipo === "lavatrice" ? 23.3 : 22.7);
  const esplicito = percorsiDaElementi(elementi, [], [legacy, { ...legacy, circuito: tipo, vertici: [] }]);
  expect(esplicito.percorsi[0].vertici).toEqual([]);
  expect(esplicito.tracciatiDaRicollegare).toEqual([]);
});

it("non copia la chiave precedente sui cinque circuiti stimati della cucina", () => {
  const elementi = [
    { id: "q", tipo: "quadro_elettrico", posizione: { x: 0, y: 0 } },
    { id: "c", tipo: "cucina", posizione: { x: 300, y: 0 } },
  ];
  const legacy = { linea: "elettrica" as const, daId: "q", aId: "c", vertici: [{ x: 0, y: 800 }] };
  const r = percorsiDaElementi(elementi, [], [legacy]);
  expect(r.percorsi).toHaveLength(5);
  expect(r.percorsi.every(p => !p.vertici)).toBe(true);
  expect(r.tracciatiDaRicollegare).toEqual([legacy]);
});

it("collega le utenze reali di una cucina a moduli senza duplicare prese e tubi", () => {
  const voce = (id: string, tipo: string, modello?: string) => ({ id, tipo, modello, posizione: { x: 2, y: 2 } });
  const cucina = [
    voce("lavello", "cucina", "kenney-kitchen-sink"),
    voce("cottura", "cucina", "kenney-kitchen-stove-electric"),
    voce("mobile", "cucina", "kenney-kitchen-cabinet-drawer"),
    voce("lavapiatti", "lavastoviglie"), voce("frigo", "frigorifero"),
  ];
  const sorgenti = [voce("qe", "quadro_elettrico"), voce("cs", "collettore"), voce("ss", "colonna_scarico")];
  const stanza = [[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }]];
  const { percorsi } = percorsiDaElementi([...sorgenti, ...cucina], stanza);
  for (const linea of ["acqua", "scarico"]) {
    expect(percorsi.filter(p => p.linea === linea).map(p => p.aId).sort()).toEqual(["lavapiatti", "lavello"]);
  }
  expect(percorsi.filter(p => p.circuito).map(p => p.circuito).sort()).toEqual(["forno", "frigorifero", "induzione", "lavastoviglie"]);
  const singoli = percorsiDaElementi([...sorgenti, voce("cucina", "cucina"), voce("lavapiatti", "lavastoviglie")], stanza);
  expect(singoli.percorsi.filter(p => p.circuito === "lavastoviglie").map(p => p.aId)).toEqual(["lavapiatti"]);
});
