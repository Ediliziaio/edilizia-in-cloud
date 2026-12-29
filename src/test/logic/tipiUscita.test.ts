/** Le uscite piccole e ripetute, viste per tipo (22/12/2026). Causali vere di banca, senza nomi veri. */
import { describe, expect, it } from "vitest";
import { chiaveTipo, creaProposte, tipoUscita } from "@/lib/costi/tipiUscita";
import { FILTRI_VUOTI, filtraUscite, filtriAttivi, opzioniUscite, type RigaUscitaFiltrabile } from "@/lib/costi/filtriUscite";

const BANCA = "[BANCA:e4369482-b849-4099-b156-fdd0a95778a6]";
type R = RigaUscitaFiltrabile & { id: string };
const riga = (id: string, name: string, extra: Partial<R> = {}): R => ({
  id, name, amount: 1, category: "altro", documento_data: "2026-12-10", due_date: "2026-12-10", is_paid: true,
  notes: null, order_id: null, allocations: null, documento_riferimento: null, ...extra,
});
const tipo = (name: string, notes: string | null = null) => tipoUscita({ name, notes })?.etichetta ?? null;

describe("tipoUscita", () => {
  it.each([
    ["Commissioni su bonifico tramite internet", "Commissioni su bonifici"],
    ["Commissioni disposizione bonifico SCT rif. VT77", "Commissioni su bonifici"],
    ["Comm. bonifico istantaneo", "Commissioni su bonifici"],
    ["Comm. richiesta incasso SEPA B2C · e4369482", "Commissioni su incassi"],
    ["Commissioni incasso Ri.Ba. presentazione n. 12", "Commissioni su incassi"],
    ["Commissioni su distinta", "Commissioni su incassi"],
    ["Commissioni del 12.10.26 14:30 -ENTE PUBBLICO", "Commissioni su pagamenti"],
    ["Commissioni commissione PagoPA 1 ente", "Commissioni su pagamenti"],
    ["Commissioni rilascio assegni", "Altre commissioni bancarie"],
    ["Canone mensile tenuta conto", "Canone e spese del conto"],
    ["Competenze spese ed oneri", "Canone e spese del conto"],
    ["Imposta di bollo al 31/10/26", "Imposta di bollo"],
  ])("%s → %s", (nome, atteso) => expect(tipo(nome)).toBe(atteso));

  it("non scambia per spese di banca quello che non lo è", () => {
    for (const n of ["Commissioni agente Rossi", "Commissioni mediazione immobiliare", "Bonifico per commissioni vendita", "Canone leasing furgone", "Bollo furgone", "Commissioni varie"]) expect(tipo(n)).toBeNull();
    expect(tipo("Commissioni agente", BANCA)).toBeNull();
    // Un nome generico vale solo se il costo nasce da un movimento della banca.
    expect(tipo("Commissioni", BANCA)).toBe("Altre commissioni bancarie");
  });
});

describe("creaProposte", () => {
  it("segue l'uso dell'azienda anche quando la causale cambia, poi quello che dice il nome", () => {
    const tutte = [riga("1", "Commissioni del 01.10.26 10:00 -ENTE A", { category: "oneri_banca" }), riga("2", "Commissioni del 02.10.26 11:00 -ENTE B")];
    const proponi = creaProposte(tutte, null, ["spese_bancarie", "tasse_imposte"]);
    expect(proponi(tutte[1])).toEqual({ conto: "oneri_banca", volte: 1 });
    expect(proponi(riga("3", "Commissioni bonifico"))).toEqual({ conto: "spese_bancarie", volte: 0 });
    expect(proponi(riga("4", "Imposta di bollo"))).toEqual({ conto: "tasse_imposte", volte: 0 });
    expect(proponi(riga("5", "Permesso comunale"))).toBeNull();
    // Vince il conto più usato dalle simili, anche per le uscite che non sono di banca.
    const affitti = [riga("a", "Affitto box", { category: "sede" }), riga("b", "Affitto box", { category: "sede" }), riga("c", "Affitto box", { category: "varie" })];
    expect(creaProposte(affitti, null, [])(riga("d", "Affitto box"))).toEqual({ conto: "sede", volte: 2 });
  });

  it("«spese bancarie» e «spese_bancarie» sono lo stesso conto: propone quello dell'elenco", () => {
    const righe = [riga("1", "Commissioni bonifico", { category: "spese bancarie" }), riga("2", "Commissioni bonifico", { category: "spese_bancarie" }), riga("3", "Commissioni bonifico")];
    expect(creaProposte(righe, null, ["spese_bancarie"])(righe[2])).toEqual({ conto: "spese_bancarie", volte: 2 });
  });

  it("col piano dei conti propone solo un conto che c'è; mentre il piano si carica niente", () => {
    const piano = [{ id: "b", codice: "40.02", descrizione: "Oneri della banca" }] as never;
    const storia = [riga("1", "Commissioni bonifico", { category: "Conto tolto" })];
    expect(creaProposte(storia, piano, [])(riga("2", "Commissioni bonifico"))).toEqual({ conto: "40.02 · Oneri della banca", volte: 0 });
    expect(creaProposte(storia, piano, [])(riga("2", "Imposta di bollo"))).toBeNull();
    expect(creaProposte(storia, undefined, ["spese_bancarie"])(riga("2", "Commissioni bonifico"))).toBeNull();
  });
});

it("il filtro per tipo conta e isola le spese dello stesso tipo, senza toccare le altre", () => {
  const righe = [riga("a", "Affitto magazzino"), riga("b", "Commissioni bonifico rif. A1"), riga("c", "Comm. bonifico istantaneo"), riga("d", "Imposta di bollo")];
  expect(opzioniUscite(righe).tipi.map(x => [x.etichetta, x.n])).toEqual([["Commissioni su bonifici", 2], ["Imposta di bollo", 1]]);
  const f = { ...FILTRI_VUOTI, tipo: "tipo:bonifici" };
  expect(filtraUscite(righe, f).map(r => r.id).sort()).toEqual(["b", "c"]);
  expect(filtriAttivi(f)).toBe(1);
  expect(filtraUscite(righe, FILTRI_VUOTI)).toHaveLength(4);
});

it("un nome fatto solo di numeri non somiglia a niente", () => expect(chiaveTipo(riga("1", "123"))).toBe(""));

it("«Solo fino a 5 €» tiene anche i 5 euro esatti e conta come filtro", () => {
  const f = { ...FILTRI_VUOTI, piccole: "solo" as const };
  expect(filtraUscite([riga("a", "x", { amount: 5 }), riga("b", "y", { amount: 5.01 }), riga("c", "z", { amount: 0.1 })], f).map(r => r.id)).toEqual(["a", "c"]);
  expect(filtriAttivi(f)).toBe(1);
});
