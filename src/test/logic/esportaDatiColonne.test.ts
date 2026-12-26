/**
 * «Esporta i dati», 22/12/2026: Excel leggibile, dati riservati, periodi.
 *
 * Una colonna scritta male in COLONNE_LEGGIBILI fa rifiutare al database la
 * lettura dell'intero elenco: qui ogni nome si confronta coi tipi generati.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({
  chieste: [] as Array<{ tabella: string; ids: number; azienda: string }>,
  rotta: null as string | null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      let azienda = "";
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (_c: string, v: string) => { azienda = v; return b; };
      b.in = async (_c: string, ids: string[]) => {
        stato.chieste.push({ tabella, ids: ids.length, azienda });
        if (tabella === stato.rotta) return { data: null as unknown, error: { message: "no" } };
        return { data: ids.filter((i) => i !== "sparito").map((id) => ({ id, name: `Nome ${id}`, order_code: `C-${id}` })), error: null };
      };
      return b;
    },
  },
}));

import { COLONNE_LEGGIBILI, RIFERIMENTI, colonneDaLeggere, voceLeggibile } from "@/lib/export/colonneEsportazione";
import { COLONNE_FATTURE_RICEVUTE, ELENCHI_COMMERCIALISTA, ELENCHI_GESTIONALE, TABELLE_EXPORT, eRiservata, nomeArchivio, senzaRiservati } from "@/lib/export/esportaDatiAzienda";
import { NOME_NON_TROVATO, creaExcel, foglioLeggibile, nomeFoglio, risolviNomi } from "@/lib/export/excelEsportazione";
import { periodoScelto } from "@/lib/export/periodoEsportazione";
import { inFila } from "@/lib/export/inFila";

const TIPI = readFileSync("src/integrations/supabase/types.ts", "utf8");
/** Esistono nel database (verificato il 22/12/2026) ma i tipi generati sono più vecchi: si tolgono quando si rigenerano. */
const NON_ANCORA_NEI_TIPI: Record<string, string[]> = {
  fatture_ricevute: ["data_competenza_iva", "data_registrazione_iva", "competenza_iva_confermata_da", "competenza_iva_confermata_at"],
  scadenze: ["fattura_ricevuta_id"],
};
function colonneVere(tabella: string): string[] {
  const inizio = TIPI.indexOf(`\n      ${tabella}: {\n        Row: {`);
  expect(inizio, `tabella ${tabella}`).toBeGreaterThan(0);
  const riga = TIPI.indexOf("Row: {", inizio);
  const neiTipi = [...TIPI.slice(riga, TIPI.indexOf("\n        }", riga)).matchAll(/\n {10}(\w+):/g)].map((m) => m[1]);
  return [...new Set([...neiTipi, ...(NON_ANCORA_NEI_TIPI[tabella] ?? [])])];
}

describe("le colonne esistono davvero", () => {
  for (const t of TABELLE_EXPORT) {
    it(t.tabella, () => {
      const vere = colonneVere(t.tabella);
      expect(vere).toEqual(expect.arrayContaining(["id", "company_id"]));
      expect(colonneDaLeggere(t.tabella).split(",").filter((c) => !vere.includes(c))).toEqual([]);
      if (t.periodo) expect(vere).toEqual(expect.arrayContaining([t.periodo.colonna, "created_at"]));
      if (t.cestino) expect(vere).toContain(t.cestino);
      else expect(vere, "ha un cestino ma l'elenco non lo dichiara").not.toContain("deleted_at");
      if (t.madre) {
        expect(TABELLE_EXPORT.map((x) => x.tabella)).toContain(t.madre.tabella);
        expect(vere).toEqual(expect.arrayContaining([t.madre.colonna, "sort_order"]));
        // Senza queste due nell'Excel le righe non si potrebbero rimettere in ordine.
        expect(colonneDaLeggere(t.tabella).split(",")).toEqual(expect.arrayContaining([t.madre.colonna, "sort_order"]));
      }
      expect(COLONNE_LEGGIBILI[t.tabella].filter((c) => eRiservata(c.da))).toEqual([]);
      for (const c of COLONNE_LEGGIBILI[t.tabella]) if (c.rif) expect(RIFERIMENTI[c.rif], c.rif).toBeDefined();
      const titoli = COLONNE_LEGGIBILI[t.tabella].map((c) => c.titolo);
      expect(new Set(titoli).size, "due colonne con lo stesso titolo").toBe(titoli.length);
    });
  }

  it("anche quelle da cui si prende il nome", () => {
    for (const [tabella, r] of Object.entries(RIFERIMENTI)) {
      const vere = colonneVere(tabella);
      expect([...r.colonne.split(","), "company_id"].filter((c) => !vere.includes(c)), tabella).toEqual([]);
    }
  });

  it("il CSV delle fatture ricevute ha tutto tranne il file XML", () => {
    expect(COLONNE_FATTURE_RICEVUTE.split(",").sort()).toEqual(colonneVere("fatture_ricevute").filter((c) => c !== "xml_raw").sort());
  });
});

describe("dati riservati", () => {
  it("link di firma, link dell'appuntamento, IP e accessi non escono, nemmeno annidati", () => {
    expect(senzaRiservati({
      id: "1", signature_token: "a", manage_token: "b", signed_by_ip: "1.2.3.4", ip_address: "x", password_changed_at: "y",
      changes: { prima: [{ signature_token: "c", total: 5 }] },
    })).toEqual({ id: "1", changes: { prima: [{ total: 5 }] } });
  });

  it("nessuna colonna con un token, un segreto o un IP resta in un elenco", () => {
    for (const t of TABELLE_EXPORT) {
      const sospette = colonneVere(t.tabella).filter((c) => /token|secret|password|otp|(^|_)ip(_|$)/.test(c));
      expect(sospette.filter((c) => !eRiservata(c)), t.tabella).toEqual([]);
    }
  });

  it("le colonne normali restano", () => {
    for (const c of ["description", "iban", "recipient", "zip", "tipo", "sdi_file_xml_url"]) expect(eRiservata(c), c).toBe(false);
  });
});

describe("Excel leggibile", () => {
  it("nomi al posto dei codici, numeri e date veri, colonne vuote via", async () => {
    const righe: Record<string, unknown>[] = [
      { id: "1", name: "Affitto", cost_type: "fixed", amount: "1200.5", due_date: "2026-03-01", is_paid: false, order_id: "o1", supplier_id: "sparito" },
      { id: "2", name: "=1+1", cost_type: "variable", amount: -3, due_date: null, is_paid: true, order_id: null, supplier_id: null },
    ];
    const nomi = new Map();
    expect(await risolviNomi("company_costs", righe, "c1", nomi)).toEqual([]);
    expect(stato.chieste.every((c) => c.azienda === "c1")).toBe(true);
    const f = foglioLeggibile("Costi", "company_costs", righe, nomi);
    expect(f.titoli).toEqual(["Descrizione", "Tipo", "Fornitore", "Importo", "Scadenza", "Pagato", "Commessa"]);
    expect(f.righe[0]).toEqual(["Affitto", "Fisso", NOME_NON_TROVATO, 1200.5, new Date(Date.UTC(2026, 2, 1)), "No", "C-o1"]);
    expect(f.righe[1]).toEqual(["'=1+1", "Variabile", null, -3, null, "Sì", null]);
  });

  it("i nomi si chiedono a pezzi e una volta sola; se non si leggono lo si dice", async () => {
    stato.chieste = [];
    const righe = Array.from({ length: 250 }, (_, i) => ({ id: String(i), purchase_order_id: `p${i}` }));
    const nomi = new Map();
    await risolviNomi("purchase_order_items", righe, "c1", nomi);
    expect(stato.chieste.map((c) => c.ids).sort((a, b) => b - a)).toEqual([100, 100, 50]);
    stato.rotta = "purchase_orders";
    expect(await risolviNomi("purchase_order_items", righe, "c1", new Map())).toEqual(["purchase_orders"]);
    stato.rotta = null;
  });

  it("il cliente del documento viene dal suo riquadro, in tutte le forme salvate", () => {
    const f = foglioLeggibile("D", "documenti_fiscali", [
      { cliente_snapshot: { ragione_sociale: "Alfa srl", partita_iva: "01" } },
      { cliente_snapshot: { nome: "Anna", cognome: "Prova" } },
      { cliente_snapshot: { name: "Beta", vat_number: "02" } },
    ], new Map());
    expect(f.righe).toEqual([["Alfa srl", "01"], ["Anna Prova", null], ["Beta", "02"]]);
  });

  it("un testo oltre il limite di Excel si accorcia e si conta", () => {
    const f = foglioLeggibile("F", "suppliers", [{ name: "x".repeat(40_000) }], new Map());
    expect(String(f.righe[0][0])).toHaveLength(32_767);
    expect(f.accorciati).toBe(1);
  });

  it("nomi dei fogli validi e tutti diversi", () => {
    const nomi = TABELLE_EXPORT.map((t) => nomeFoglio(t.etichetta));
    expect(new Set(nomi).size).toBe(nomi.length);
    for (const n of nomi) expect(n).toMatch(/^[^:\\/?*[\]]{1,31}$/);
  });

  it("il file si riapre: Leggimi per primo, elenchi vuoti senza foglio", async () => {
    const pieno = foglioLeggibile("Fornitori", "suppliers", [{ name: "Alfa" }], new Map());
    const blob = await creaExcel("Titolo\n- Fornitori: 1 riga", [pieno, { ...pieno, nome: "Vuoto", righe: [] }]);
    const buffer = await new Promise<ArrayBuffer>((ok, no) => {
      const lettore = new FileReader();
      lettore.onload = () => ok(lettore.result as ArrayBuffer);
      lettore.onerror = () => no(lettore.error);
      lettore.readAsArrayBuffer(blob);
    });
    const libro = new (await import("exceljs")).default.Workbook();
    await libro.xlsx.load(buffer);
    expect(libro.worksheets.map((w) => w.name)).toEqual(["Leggimi", "Fornitori"]);
    expect(libro.getWorksheet("Leggimi")!.getCell("A2").value).toBe("• Fornitori: 1 riga");
    expect(libro.getWorksheet("Fornitori")!.getCell("A2").value).toBe("Alfa");
  });

  it("stati in italiano", () => {
    expect(voceLeggibile("in_attesa_merce")).toBe("In attesa merce");
    expect(voceLeggibile("won")).toBe("Vinta");
    expect(voceLeggibile("ddt")).toBe("Bolla");
  });
});

describe("scelte pronte e periodi", () => {
  it("le scelte pronte citano elenchi veri; il registro attività solo a richiesta", () => {
    const tutte = TABELLE_EXPORT.map((t) => t.tabella);
    for (const t of [...ELENCHI_COMMERCIALISTA, ...ELENCHI_GESTIONALE]) expect(tutte).toContain(t);
    expect(ELENCHI_GESTIONALE).not.toContain("company_activity_log");
    expect(ELENCHI_GESTIONALE).toHaveLength(tutte.length - 1);
  });

  it("anno, trimestre scorso (anche a cavallo d'anno), date a mano", () => {
    const oggi = new Date(2026, 1, 10);
    expect(periodoScelto("tutto", "", "", oggi)).toBeNull();
    expect(periodoScelto("anno", "", "", oggi)).toEqual({ dal: "2026-01-01", al: "2026-12-31" });
    expect(periodoScelto("anno_scorso", "", "", oggi)).toEqual({ dal: "2025-01-01", al: "2025-12-31" });
    expect(periodoScelto("trimestre_scorso", "", "", oggi)).toEqual({ dal: "2025-10-01", al: "2025-12-31" });
    expect(periodoScelto("date", "2026-02-01", "2026-01-01")).toBeUndefined();
    expect(periodoScelto("date", "2026-02-01", "")).toBeUndefined();
    expect(periodoScelto("date", "2026-02-01", "2026-02-01")).toEqual({ dal: "2026-02-01", al: "2026-02-01" });
  });

  it("il file Excel ha la sua estensione", () => {
    expect(nomeArchivio("Demo", new Date("2026-09-03T10:00:00Z"), "xlsx")).toBe("dati-demo-2026-09-03.xlsx");
  });

  it("al massimo tre conteggi insieme, e un errore non blocca la fila", async () => {
    let ora = 0; let massimo = 0;
    const esiti = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => inFila(async () => {
      ora += 1; massimo = Math.max(massimo, ora);
      await new Promise((r) => setTimeout(r, 2));
      ora -= 1;
      if (i === 1) throw new Error("no");
      return i;
    })));
    expect(massimo).toBe(3);
    expect(esiti.filter((e) => e.status === "fulfilled")).toHaveLength(9);
  });
});
