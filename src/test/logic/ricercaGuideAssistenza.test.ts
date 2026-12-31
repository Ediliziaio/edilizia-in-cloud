import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { creaRicerca, eVaga, perAccesso, type EsitoRicerca, type GuidaIndicizzata } from "@/lib/guide/ricerca";
import prove from "../fixtures/guideDomandeAssistenza.json";

/**
 * `domande`: le domande dell'assistenza che hanno già una guida. Sono anche fra i modi di dire, quindi devono riuscire.
 * `campione`: frasi scritte da chi non conosceva né i modi di dire né le guide. NON vanno copiate in modi-di-dire.json:
 * servono a misurare come va con chi scrive a modo suo. Le soglie sono poco sotto la misura del 29/12/2026.
 */
const { guide } = JSON.parse(readFileSync("public/guide/indice.json", "utf8")) as { guide: GuidaIndicizzata[] };
const { cerca } = creaRicerca(guide);
const mostrate = (e: EsitoRicerca) => (e.tipo === "trovata" ? [e.guida, ...e.altre] : e.tipo === "nessuna" ? [] : e.guide).map(g => g.id);
const dirette = (casi: [string, string[]][]) => casi.filter(([, ids]) => ids.length > 0);
const domande = dirette(prove.domande as [string, string[]][]), campione = dirette(prove.campione as [string, string[]][]);

it("sull’abbinamento bancario sbagliato avverte prima e propone solo la guida per staccarlo", () => {
  const sospese = [...prove.domande, ...prove.campione].filter(([, ids]) => !ids.length);
  expect(sospese).toHaveLength(4);
  for (const [q] of sospese) expect(cerca(String(q))).toMatchObject({ tipo: "nessuna", vicine: [{ id: "guida-406" }], chiedi: expect.stringContaining("Fermati") });
});

// Centinaia di ricerche su 2.000 guide: su una macchina carica cinque secondi non bastano.
describe("domande dell'assistenza", { timeout: 60_000 }, () => {
  it("quasi tutte hanno la guida giusta fra le prime tre", () => {
    const perse = domande.filter(([d, attese]) => !mostrate(cerca(d)).slice(0, 3).some(id => attese.includes(id))).map(([d]) => d);
    expect(perse.length, perse.join("\n")).toBeLessThanOrEqual(5);
  });
  it("con parole mai viste la guida giusta è fra le prime tre due volte su tre", () => {
    const giuste = campione.filter(([d, attese]) => mostrate(cerca(d)).slice(0, 3).some(id => attese.includes(id)));
    expect(giuste.length / campione.length).toBeGreaterThanOrEqual(0.67);
  });
  it("con parole mai viste afferma di rado la guida sbagliata", () => {
    const sbagliate = campione.filter(([d, attese]) => { const e = cerca(d); return e.tipo === "trovata" && !attese.includes(e.guida.id); });
    expect(sbagliate.length / campione.length).toBeLessThanOrEqual(0.02);
  });
  it("il campione non è finito fra i modi di dire", () => {
    const scritti = new Set(guide.flatMap(g => g.domande ?? []).map(d => d.toLowerCase()));
    expect(campione.filter(([d]) => scritti.has(d.toLowerCase()))).toEqual([]);
  });
});

it("se non si sa che cosa non funziona non indovina", () => {
  for (const d of ["Non me lo fa fare", "Ho premuto invia ma non è successo niente", "non funziona niente", "è tutto bloccato", "aiuto", "non va"]) {
    expect(cerca(d), d).toMatchObject({ tipo: "nessuna", vicine: [], chiedi: expect.stringContaining("Che cosa stavi facendo?") });
  }
  for (const d of ["la fattura non parte", "non mi fa entrare", "non riesco a inviare il rapportino", "non trovo più un cantiere"]) expect(eVaga(d), d).toBe(false);
});

it("fa una sola domanda quando le cause possibili sono diverse", () => {
  expect(cerca("Non vedo più un cantiere")).toMatchObject({ tipo: "nessuna", chiedi: expect.stringContaining("computer o dal telefono") });
  expect(cerca("Il costo della commessa è sbagliato")).toMatchObject({ tipo: "nessuna", chiedi: expect.stringContaining("Quale numero non torna") });
});

it("i dati di un altro visti da un cliente non diventano una guida: ci si ferma e si avvisa", () => {
  for (const d of ["Un cliente vede i dati di un altro", "vedo le fatture di un'altra azienda", "mi compaiono clienti che non sono miei"]) {
    expect(cerca(d), d).toMatchObject({ tipo: "nessuna", vicine: [], chiedi: expect.stringContaining("Fermati") });
  }
  for (const d of ["vedo i dati del cliente sbagliati", "come vedo le fatture di un cliente"]) expect(cerca(d), d).not.toHaveProperty("chiedi");
});

it("a chi non apre la pagina giusta non viene data con sicurezza un'altra guida", () => {
  const soloCommesse = (g: { percorso: string }) => g.percorso === "/azienda/ordini";
  expect(perAccesso(cerca("come registro un incasso"), soloCommesse)).toMatchObject({ tipo: "nessuna", vicine: [], chiedi: expect.stringContaining("il tuo accesso non apre") });
  expect(perAccesso(cerca("come registro un incasso"), () => true)).not.toHaveProperty("chiedi");
});
