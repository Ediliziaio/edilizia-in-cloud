import { describe, expect, it } from "vitest";
import type { AttivitaAgenzia } from "@/lib/agenzia/lavoro";
import type { Segnalazione } from "@/lib/agenzia/segnalazioni";
import { giornoVerifica, inCarico, linkSeguito, noteSeguito, ordinaPerSeguito, seguitoAperto, tipoProblema, titoloSeguito } from "@/lib/agenzia/seguito";

const oggi = new Date(2026, 11, 17);
const seg = (x: Partial<Segnalazione> = {}): Segnalazione => ({
  id: "az1:senza-risposta", company_id: "az1", cliente: "Tetti Rossi", tipo: "operativo", grave: true, priorita: 600,
  titolo: "12 lead senza risposta", osservato: "12 lead su 40 senza un tentativo registrato", confronto: null,
  spiegazione: "Nessuno li ha presi in carico", escludere: "chiamate fatte fuori dal CRM", responsabile: "Call center",
  azione: "Assegnare i lead e richiamare oggi", pagina: "/agenzia/lead", casi: 12, ...x,
});
const att = (x: Partial<AttivitaAgenzia> = {}): AttivitaAgenzia => ({
  id: "t1", company_id: "az1", azienda: "Tetti Rossi", titolo: "Far richiamare i lead senza risposta", note: null, scadenza: "2026-12-18",
  ripete: "mai", assegnata_a: null, persona: "Giulia", creata_il: "2026-12-17T08:00:00Z", fatta_il: null, ...x,
});

describe("dalla segnalazione all'attività", () => {
  it("titolo fisso per tipo di problema, anche se i numeri cambiano", () => {
    expect(tipoProblema(seg())).toBe("senza-risposta");
    expect(titoloSeguito(seg({ titolo: "3 lead senza risposta" }))).toBe(titoloSeguito(seg({ titolo: "12 lead senza risposta" })));
    expect(titoloSeguito(seg({ id: "az1:obiettivo:budget", titolo: "Obiettivo spesa del mese" }))).toBe("Obiettivo spesa del mese");
  });

  it("ricontrollo domani se urgente, fra tre giorni se no, anche a fine mese", () => {
    expect(giornoVerifica(seg(), oggi)).toBe("2026-12-18");
    expect(giornoVerifica(seg({ grave: false }), new Date(2026, 11, 30))).toBe("2027-01-02");
  });

  it("gli appunti portano valore iniziale, cosa escludere, chi e quando ricontrollare", () => {
    const n = noteSeguito(seg(), oggi);
    expect(n).toContain("12 lead su 40 senza un tentativo registrato");
    expect(n).toContain("Prima escludere: chiamate fatte fuori dal CRM");
    expect(n).toContain("Chi: il referente del cliente (intervento: Call center)");
    expect(noteSeguito(seg(), oggi, "Marta Rossi")).toContain("Chi: Marta Rossi (intervento: Call center)");
    expect(n).toMatch(/ricontrollare lo stesso numero/);
  });

  it("il link apre il modulo compilato", () => {
    const p = new URLSearchParams(linkSeguito(seg(), oggi).split("?")[1]);
    expect(p.get("nuova")).toBe("1");
    expect(p.get("per")).toBe("az1");
    expect(p.get("titolo")).toBe("Far richiamare i lead senza risposta");
    expect(p.get("entro")).toBe("2026-12-18");
    expect(p.get("note")).toContain("Call center");
  });

  it("riconosce l'attività già aperta: stessa azienda, stesso tipo, non fatta", () => {
    expect(seguitoAperto(seg(), [att()])?.id).toBe("t1");
    expect(seguitoAperto(seg(), [att({ company_id: "az2" })])).toBeNull();
    expect(seguitoAperto(seg(), [att({ fatta_il: "2026-12-17T10:00:00Z" })])).toBeNull();
    expect(seguitoAperto(seg(), [att({ titolo: "  far richiamare i lead SENZA risposta " })])?.id).toBe("t1");
  });

  it("un'attività scaduta non copre la segnalazione", () => {
    expect(inCarico(seg(), [att()], oggi)).toBe(true);
    expect(inCarico(seg(), [att({ scadenza: null })], oggi)).toBe(true);
    expect(inCarico(seg(), [att({ scadenza: "2026-12-16" })], oggi)).toBe(false);
  });

  it("quelle in carico scendono in fondo, le altre tengono l'ordine", () => {
    const a = seg(), b = seg({ id: "az1:lenti", titolo: "Primo contatto lento" }), c = seg({ id: "az2:meta", company_id: "az2", titolo: "Collegamento Meta da rifare" });
    expect(ordinaPerSeguito([a, b, c], [att()], oggi).map((s) => s.id)).toEqual(["az1:lenti", "az2:meta", "az1:senza-risposta"]);
    expect(ordinaPerSeguito([a, b, c], [], oggi).map((s) => s.id)).toEqual([a.id, b.id, c.id]);
  });
});

import { tipoDaAttivita, valoreIniziale, verificaAttivita } from "@/lib/agenzia/seguito";

describe("valore iniziale, valore di oggi e risultato", () => {
  const visti = new Set(["az1"]);
  const nata = att({ note: noteSeguito(seg(), oggi) });

  it("riconosce le attività nate da una segnalazione, non quelle scritte a mano", () => {
    expect(tipoDaAttivita(nata)).toBe("senza-risposta");
    expect(tipoDaAttivita(att({ titolo: "Report mensile" }))).toBeNull();
  });

  it("il valore di allora viene dalla prima riga degli appunti", () => {
    expect(valoreIniziale(nata.note)).toBe("il 17/12/2026: 12 lead su 40 senza un tentativo registrato");
    expect(valoreIniziale("Appunti miei")).toBeNull();
  });

  it("se la segnalazione c'è ancora, mostra il valore di oggi", () => {
    const v = verificaAttivita(nata, [seg({ osservato: "3 lead su 45 senza un tentativo registrato" })], visti);
    expect(v).toMatchObject({ risolto: false, oggi: "3 lead su 45 senza un tentativo registrato" });
  });

  it("se non scatta più, dice che sembra risolto; un cliente non visto non si giudica", () => {
    expect(verificaAttivita(nata, [], visti)?.risolto).toBe(true);
    expect(verificaAttivita(nata, [], new Set())).toBeNull();
    expect(verificaAttivita({ ...nata, fatta_il: "2026-12-18T09:00:00Z" }, [], visti)).toBeNull();
    // Stesso tipo ma altro cliente: non conta.
    expect(verificaAttivita(nata, [seg({ id: "az2:senza-risposta", company_id: "az2" })], visti)?.risolto).toBe(true);
  });
});
