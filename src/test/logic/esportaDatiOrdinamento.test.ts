/**
 * L'archivio «Esporta i dati» scarica le tabelle a blocchi di 1.000 righe.
 * Senza `.order()` Postgres non garantisce lo stesso ordine fra una richiesta e
 * l'altra: una riga poteva comparire due volte o mancare, in un archivio che si
 * chiama backup (136 mila contatti in produzione), e il riepilogo contava le
 * righe ricevute senza accorgersene (10/10/2026).
 *
 * Qui un finto database che, se non gli si chiede l'ordine, serve ogni blocco in
 * un ordine diverso (come può fare Postgres), e se glielo si chiede lo rispetta.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

interface Richiesta { tabella: string; ordine: string | null; dopo: string | null; limite: number; colonne: string; filtri: string[] }

const stato = vi.hoisted(() => ({
  righe: [] as Array<Record<string, unknown> & { id: string; company_id: string }>,
  richieste: [] as Richiesta[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string) => {
    const r: Richiesta = { tabella, ordine: null, dopo: null, limite: 0, colonne: "", filtri: [] };
    let companyId: string | null = null;
    const b: Record<string, unknown> = {};
    b.select = (colonne: string) => { r.colonne = colonne; return b; };
    b.eq = (_colonna: string, valore: string) => { companyId = valore; return b; };
    b.is = (colonna: string) => { r.filtri.push(`${colonna} vuota`); return b; };
    b.or = (condizione: string) => { r.filtri.push(condizione); return b; };
    let fra: { colonna: string; ids: string[] } | null = null;
    b.in = (colonna: string, ids: string[]) => { fra = { colonna, ids }; return b; };
    b.gt = (_colonna: string, valore: string) => { r.dopo = valore; return b; };
    b.order = (colonna: string) => { r.ordine = colonna; return b; };
    b.limit = (n: number) => {
      r.limite = n;
      stato.richieste.push(r);
      let tutte = stato.righe.filter((x) => x.company_id === companyId && (!r.dopo || x.id > r.dopo)
        && (!x.tabella || x.tabella === tabella) && (!fra || fra.ids.includes(String(x[fra.colonna]))));
      if (r.ordine === "id") {
        tutte = [...tutte].sort((x, y) => x.id.localeCompare(y.id));
      } else {
        // Senza ordine: ogni richiesta vede le righe in un ordine diverso.
        const salto = (stato.richieste.length * 397) % Math.max(tutte.length, 1);
        tutte = [...tutte.slice(salto), ...tutte.slice(0, salto)];
      }
      return Promise.resolve({ data: tutte.slice(0, n).map((x) => ({ ...x })), error: null as unknown });
    };
    return b;
  };
  return { supabase: { from: (tabella: string) => catena(tabella) } };
});

import { condizionePeriodo, NON_INCLUSI_TESTO, riepilogoTestuale, scaricaTabella, TABELLE_EXPORT } from "@/lib/export/esportaDatiAzienda";

const id = (n: number) => `id-${String(n).padStart(6, "0")}`;

beforeEach(() => {
  stato.righe = Array.from({ length: 2_500 }, (_, i) => ({ id: id(i), company_id: "c1" }));
  stato.richieste = [];
});

describe("scaricaTabella", () => {
  it("2.500 righe in tre blocchi: nessuna doppia, nessuna mancante", async () => {
    const righe = await scaricaTabella("marketing_contacts", "c1");
    const ids = righe.map((r) => String(r.id));
    expect(ids).toHaveLength(2_500);
    expect(new Set(ids).size).toBe(2_500);
    expect(stato.richieste.map((r) => r.dopo)).toEqual([null, id(999), id(1999)]);
  });

  it("chiede ogni blocco ordinato per id", async () => {
    await scaricaTabella("orders", "c1");
    expect(stato.richieste.every((r) => r.ordine === "id")).toBe(true);
  });

  it("prende solo le righe dell'azienda richiesta", async () => {
    stato.righe = [...stato.righe, ...Array.from({ length: 50 }, (_, i) => ({ id: `altra-${i}`, company_id: "c2" }))];
    const righe = await scaricaTabella("orders", "c1");
    expect(righe).toHaveLength(2_500);
    expect(righe.some((r) => String(r.id).startsWith("altra-"))).toBe(false);
  });

  it("un blocco pieno esatto non si ferma troppo presto", async () => {
    stato.righe = Array.from({ length: 1_000 }, (_, i) => ({ id: id(i), company_id: "c1" }));
    const righe = await scaricaTabella("orders", "c1");
    expect(righe).toHaveLength(1_000);
    expect(stato.richieste).toHaveLength(2);
  });
});

describe("periodo e cestino", () => {
  const periodo = { dal: "2026-01-01", al: "2026-03-31" };

  it("il cestino resta fuori, finché non lo si chiede", async () => {
    await scaricaTabella("orders", "c1");
    expect(stato.richieste[0].filtri).toEqual(["deleted_at vuota"]);
    stato.richieste = [];
    await scaricaTabella("orders", "c1", { conCestino: true });
    expect(stato.richieste[0].filtri).toEqual([]);
  });

  it("i costi annullati valgono come cestino", async () => {
    await scaricaTabella("company_costs", "c1");
    expect(stato.richieste[0].filtri).toEqual(["annullato_il vuota"]);
  });

  it("le righe si leggono dai loro documenti: stesso periodo, stesso cestino, nell'ordine del documento", async () => {
    stato.righe = [
      { id: "q1", tabella: "quotes", company_id: "c1", created_at: "2026-02-02" },
      { id: "q2", tabella: "quotes", company_id: "c1", created_at: "2026-01-01" },
      { id: "r1", tabella: "quote_items", company_id: "c1", quote_id: "q1", sort_order: 2 },
      { id: "r2", tabella: "quote_items", company_id: "c1", quote_id: "q1", sort_order: 1 },
      { id: "r3", tabella: "quote_items", company_id: "c1", quote_id: "q2", sort_order: 1 },
      { id: "r4", tabella: "quote_items", company_id: "c1", quote_id: "non-letto", sort_order: 1 },
    ];
    const righe = await scaricaTabella("quote_items", "c1", { periodo });
    expect(stato.richieste.map((r) => r.tabella)).toEqual(["quotes", "quote_items"]);
    expect(stato.richieste[0].filtri[0]).toBe("deleted_at vuota");
    expect(stato.richieste[0].filtri[1]).toMatch(/^and\(created_at\.gte\./);
    expect(righe.map((r) => r.id)).toEqual(["r3", "r2", "r1"]);
  });

  it("molti documenti: le righe si chiedono a gruppi, nessuna persa", async () => {
    stato.righe = Array.from({ length: 120 }, (_, i) => [
      { id: `q${i}`, tabella: "purchase_orders", company_id: "c1" },
      { id: `r${i}`, tabella: "purchase_order_items", company_id: "c1", purchase_order_id: `q${i}` },
    ]).flat();
    const righe = await scaricaTabella("purchase_order_items", "c1");
    expect(new Set(righe.map((r) => r.id)).size).toBe(120);
    expect(stato.richieste.filter((r) => r.tabella === "purchase_order_items")).toHaveLength(3);
  });

  it("l'elenco esce in ordine di data", async () => {
    stato.righe = [
      { id: "a", company_id: "c1", due_date: "2026-03-01" },
      { id: "b", company_id: "c1", due_date: "2026-01-01" },
    ];
    expect((await scaricaTabella("scadenze", "c1")).map((r) => r.id)).toEqual(["b", "a"]);
  });

  it("chi non ha la sua data si conta per quando è stato inserito, non sparisce", () => {
    const c = condizionePeriodo({ colonna: "data_fattura", giorno: true }, periodo);
    expect(c).toContain("and(data_fattura.gte.2026-01-01,data_fattura.lte.2026-03-31)");
    expect(c).toContain("and(data_fattura.is.null,created_at.gte.");
    // L'ultimo giorno è compreso per intero.
    expect(c).toContain(`created_at.lt.${new Date(2026, 3, 1).toISOString()}`);
  });

  it("un elenco senza data non si taglia col periodo", async () => {
    await scaricaTabella("suppliers", "c1", { periodo });
    expect(stato.richieste[0].filtri).toEqual([]);
  });
});

describe("cosa non c'è nell'archivio", () => {
  const commesse = { tabella: "orders", etichetta: "Commesse", righe: 3 };

  it("il LEGGIMI dice cosa manca sempre e cosa non è stato scelto", () => {
    expect(NON_INCLUSI_TESTO).toBe("prima nota, movimenti bancari, dipendenti e file allegati");
    const testo = riepilogoTestuale([commesse], "Demo");
    expect(testo).toContain(`NON COMPRESI (per ora): ${NON_INCLUSI_TESTO}.`);
    expect(testo).toMatch(/NON SCELTI: .*Fatture ricevute/);
  });

  it("e lo dice anche quando qualche elenco non si è potuto scaricare", () => {
    const testo = riepilogoTestuale([{ tabella: "tickets", etichetta: "Ticket di assistenza", righe: 0, errore: "permesso negato" }], "Demo");
    expect(testo).toContain("NON ESPORTATO");
    expect(testo).toContain("NON COMPRESI (per ora)");
  });

  it("dice periodo, cestino, elenchi interi e se chi scarica vede solo una parte", () => {
    const testo = riepilogoTestuale(
      [commesse, { tabella: "suppliers", etichetta: "Fornitori", righe: 1 }],
      "Demo", new Date(),
      { periodo: { dal: "2026-01-01", al: "2026-12-31" }, soloVisibile: true },
    );
    expect(testo).toContain("Periodo: dal 01/01/2026 al 31/12/2026");
    expect(testo).toContain("Cestino e annullati: esclusi");
    expect(testo).toContain("Il periodo non si applica a: Fornitori.");
    expect(testo).toContain("non è amministratore");
    expect(riepilogoTestuale([commesse], "Demo")).not.toContain("non è amministratore");
  });

  it("stipendi, prima nota e banca non sono fra gli elenchi", () => {
    const tabelle = TABELLE_EXPORT.map((t) => t.tabella);
    for (const non of ["employees", "prima_nota_entries", "bank_transactions", "bank_accounts"]) {
      expect(tabelle).not.toContain(non);
    }
  });
});
