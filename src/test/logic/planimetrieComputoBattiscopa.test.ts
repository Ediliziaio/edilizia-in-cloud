import { describe, expect, it } from "vitest";
import { battiscopaEffettivo, profiloBattiscopa, segmentiBattiscopa } from "../../../shared/planimetrie/battiscopa";
import { fabbisognoMateriali } from "../../../shared/planimetrie/fabbisogno";
import { calcolaQuantita } from "../../../shared/planimetrie/quantita";
import { misuraPosaBattiscopa } from "../../../shared/planimetrie/misureBattiscopa";
import { piantaCollaudoConVariante } from "../fixtures/piantaCollaudo";
import { eLavorazioneIndotta, studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { csvComputoPlanimetria, preparaComputoPlanimetria } from "@/lib/planimetrie/computoPlanimetriaExport";
import type { Elemento } from "../../../shared/planimetrie/modello";

function prepara() {
  const doc = piantaCollaudoConVariante(), piano = doc.livelli[0], p = piano.proposte[0];
  const [sx, dx] = p.locali;
  const righe = () => studioVariante(doc, "A").righe;
  const riga = (id: string) => righe().find(r => r.id === id);
  return { doc, piano, p, sx, dx, righe, riga };
}

describe("battiscopa del locale nel computo", () => {
  it("conteggia la posa sulla stanza rifatta e conserva solo la faccia opposta sulla parete nuova", () => {
    const { p, sx, dx, riga } = prepara();
    expect(riga("n1-battiscopa")?.quantita).toBe(6.2);
    sx.finiture = { pavimento: "Parquet", battiscopa: profiloBattiscopa("rovere") };
    const voce = riga("locale-l1-battiscopa")!;
    expect(eLavorazioneIndotta(voce)).toBe(false);
    expect(voce.quantita).toBe(16.2);
    expect(voce.descrizione).toContain("Rovere");
    const geometria = segmentiBattiscopa(sx, p.muri, p.aperture);
    expect(geometria.reduce((n,s) => n + Math.hypot(s.a.x-s.b.x,s.a.y-s.b.y)/100, 0)).toBeCloseTo(voce.quantita!);
    expect(riga("n1-battiscopa")?.quantita).toBe(3.1);
    dx.finiture = { pavimento: "Rovere" };
    expect(riga("n1-battiscopa")).toBeUndefined();
    expect(riga("locale-l2-battiscopa")?.quantita).toBe(14.3);
  });

  it("esclude rivestimenti, assenze esplicite ed esterni e rispetta un battiscopa scelto nel locale rivestito", () => {
    const {doc, sx, dx, riga} = prepara();
    sx.finiture = { pavimento: "Gres", rivestimento: { materiale: "Gres", altezza: 120 } };
    dx.finiture = { pavimento: "Rovere", battiscopa: null };
    expect(riga("n1-battiscopa")).toBeUndefined();
    expect(riga("locale-l1-battiscopa")).toBeUndefined();
    expect(calcolaQuantita(doc)["progetto:A:locale:l1.battiscopa_ml"].valore).toBe(0);
    expect(calcolaQuantita(doc)["progetto:A:locale:l2.battiscopa_ml"].valore).toBe(0);
    sx.finiture.battiscopa = profiloBattiscopa("gres");
    expect(riga("locale-l1-battiscopa")?.quantita).toBe(16.2);
    sx.destinazione = "terrazzo";
    expect(battiscopaEffettivo(sx)).toBeNull();
    expect(riga("locale-l1-battiscopa")).toBeUndefined();
  });

  it("separa in acquisto materiale e sezione anche a parità di stanza di posa", () => {
    const { doc, sx, dx } = prepara();
    sx.finiture = { battiscopa: profiloBattiscopa("rovere") };
    dx.finiture = { battiscopa: profiloBattiscopa("pietra") };
    const confezioni = fabbisognoMateriali(doc, "progetto:A").filter(r => r.id.startsWith("battiscopa-"));
    const legno = confezioni.find(r => r.id.includes("rovere"))!;
    const pietra = confezioni.find(r => r.id.includes("pietra"))!;
    expect(legno.stanze.map(s => s.nome)).toEqual(["Soggiorno"]);
    expect(legno.confezioni?.numero).toBe(Math.ceil(16.2 * 1.1 / 2.4));
    expect(pietra.stanze.map(s => s.nome)).toEqual(["Camera"]);
  });

  it("considera solo la porzione della faccia relativa alla stanza rifatta", () => {
    const {sx, p, riga} = prepara();
    const nuova = structuredClone(sx);
    sx.contorno = [{x:0,y:0},{x:540,y:0},{x:540,y:100},{x:0,y:100}];
    nuova.id = "altra"; nuova.contorno = [{x:0,y:100},{x:540,y:100},{x:540,y:400},{x:0,y:400}];
    p.locali.push(nuova);
    sx.finiture = { pavimento: "Rovere" };
    expect(riga("n1-battiscopa")?.quantita).toBe(5.2);
  });

  it("non aggiunge una faccia di posa su un cavedio senza locale interno", () => {
    const { sx, p, riga } = prepara();
    sx.finiture = { pavimento: "Rovere" };
    p.locali = [sx];
    expect(riga("locale-l1-battiscopa")?.quantita).toBe(16.2);
    expect(riga("n1-battiscopa")).toBeUndefined();
  });

  it("separa i metri indicativi e le voci da valorizzare nei download", () => {
    const {doc, piano, sx, riga} = prepara();
    sx.finiture = { battiscopa: profiloBattiscopa("pietra") };
    piano.riscontroScala = { stato: "da_verificare" };
    expect(riga("locale-l1-battiscopa")).toMatchObject({ quantita: null, quantitaIndicativa: 16.2, quantificazioneSospesa: true });
    expect(riga("n1-battiscopa")).toMatchObject({ quantita: null, quantitaIndicativa: 3.1 });
    const csv = csvComputoPlanimetria(preparaComputoPlanimetria(doc, { varianteId: "A", versione: 1, includiPrezzi: true }));
    expect(csv).toContain("Pietra naturale");
  });

  it("mantiene una misura dichiaratamente da verificare per vecchi locali senza pareti e nessuna misura su un confine virtuale", () => {
    const { p, sx } = prepara();
    sx.finiture = { pavimento: "Rovere" };
    p.muri = []; p.aperture = [];
    expect(misuraPosaBattiscopa(sx, p)).toEqual({ metri: 18.8, daContorno: true });
    sx.aperto = true;
    expect(misuraPosaBattiscopa(sx, p).metri).toBe(0);
  });

  it("conta solo accessori disegnati nuovi, anche con scala incerta", () => {
    const { piano, p, righe } = prepara();
    piano.riscontroScala = { stato: "da_verificare" };
    const tipi = ["portarotolo","portasciugamani","appendino","cestello_doccia","cappa"] as const;
    p.elementi = tipi.map((tipo,i) => ({ id: `e${i}`, tipo, stato: "nuovo", etichetta: tipo, posizione: {x:100,y:50+i*20},
      larghezza: 30, profondita: 10, rotazione: 0, origine: "stimata" } as Elemento));
    p.elementi.push({ ...p.elementi[2], id:"doppio" }, { ...p.elementi[2], id:"vecchio", stato:"esistente" });
    const dotazioni = righe().filter(r => r.fase === "Accessori e dotazioni");
    expect(dotazioni).toHaveLength(5);
    expect(dotazioni.find(r => r.id.includes("appendino"))?.quantita).toBe(2);
    expect(dotazioni.every(r => r.unita === "cad" && r.riferimento?.id === "l1")).toBe(true);
  });
});
