import { describe, expect, it } from "vitest";
import { personeSimili } from "@/lib/programmazione/personaVeloce";
import { avvisi, type Intervento, type PersonaGiorno } from "@/lib/programmazione/giornata";
import { righeRiepilogoGiornata, testoGruppoWhatsApp } from "@/lib/programmazione/riepilogoGiornata";

const p = (id: string, nome: string, cognome: string, telefono: string | null = null, extra: Partial<PersonaGiorno> = {}) =>
  ({ id, nome, cognome, telefono, colore: null, mansione: null, operaio: true, ruolo: "operaio", squadraId: null, previstoOrderId: null, assenza: null, ...extra }) as PersonaGiorno;
const persone = [p("1", "Mario", "Bianchi", "+39 333 1234567"), p("2", "Luca", "Bìanchi"), p("3", "Giulia", "Rossi")];

describe("persona non in elenco", () => {
  it("trova chi c'è già: stesso cognome e nome simile, accenti e maiuscole ignorati", () => {
    expect(personeSimili(persone, "mario", "BIANCHI", "").map((x) => x.id)).toEqual(["1"]);
    expect(personeSimili(persone, "Luca", "Bianchi", "").map((x) => x.id)).toEqual(["2"]);
  });
  it("trova lo stesso telefono anche scritto in un altro modo, e il nome scritto al contrario", () => {
    expect(personeSimili(persone, "Pippo", "Nuovo", "3331234567").map((x) => x.id)).toEqual(["1"]);
    expect(personeSimili(persone, "Rossi", "Giulia", "").map((x) => x.id)).toEqual(["3"]);
  });
  it("non segnala persone diverse e non cerca su campi vuoti", () => {
    expect(personeSimili(persone, "Antonio", "Verdi", "")).toEqual([]);
    expect(personeSimili(persone, "", "", "12")).toEqual([]);
  });
  it("chi ha la scheda da completare produce l'avviso di sicurezza nella giornata e nel riepilogo, non nei messaggi", () => {
    const nuovo = p("n", "Mario", "Occasionale", null, { daCompletare: true });
    const i = { id: "a", tipo: "commessa", orderId: "a", codice: "C", titolo: "Cantiere", indirizzo: "Via Roma 1", faseId: null, inizio: "07:30", fine: null, persone: ["n"], capoId: null, mezzi: [], note: null } as Intervento;
    const g = { giorno: "2026-12-14", interventi: [i] };
    expect(avvisi(g, new Set(), new Set(), undefined, new Set(["n"]))).toContainEqual({ tipo: "da_completare", personaId: "n", interventoId: "a" });
    expect(avvisi(g, new Set())).not.toContainEqual(expect.objectContaining({ tipo: "da_completare" }));
    const dati = { giornata: g, titolo: "Lunedì", personaDi: new Map([["n", nuovo]]), mezzoDi: new Map() };
    expect(righeRiepilogoGiornata(dati)[0].daVerificare).toEqual(["Mario Occasionale"]);
    expect(testoGruppoWhatsApp(dati)).not.toContain("completare");
  });
});
