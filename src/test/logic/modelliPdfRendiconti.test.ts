/**
 * I rendiconti nei Modelli PDF (lotto 2 del piano personalizzazione, 08/12/2026).
 *
 * Le tre cose che non devono tornare indietro:
 *  1. il rendiconto giornaliero e quello di periodo leggono il PROPRIO modello, non più «Lavori in
 *     economia» (M3) — e il giorno di soli viaggi resta sui «Rapporti trasporti»;
 *  2. il raggruppamento del periodo (M7) fa quello che dice, e senza il giorno la data della riga
 *     non si perde;
 *  3. la migrazione allarga il vincolo e copia la configurazione di `economia` nei due tipi nuovi:
 *     chi aveva personalizzato «Lavori in economia» non vede cambiare il rendiconto da solo.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { tipoModelloDocumento } from "@/lib/documentiOperativi/modello";
import { documentoDaRendiconto } from "@/lib/documentiOperativi/preparaRendicontoGiornaliero";
import { righeDelPeriodo } from "@/lib/documentiOperativi/preparaRendicontoPeriodo";
import { modelloPdfStandard } from "@/lib/modelliPdf/catalogo";
import { rendicontoEsempio } from "@/lib/modelliPdf/anteprima";
import { creaPdfOperativo } from "@/lib/documentiOperativi/pdf";
import type { DettaglioRendiconto, RigaRendiconto } from "@/lib/rendiconti/rendicontiGiornalieri";

const azienda = { id: "a", name: "Impresa di prova" };
const destinatario = { nome: "Committente di esempio S.r.l." };

const riga = (p: Partial<RigaRendiconto>): RigaRendiconto => ({
  chiave: `${p.descrizione}-${p.categoria}`,
  categoria: "manodopera",
  descrizione: "Mario Rossi",
  unita: "ora",
  quantita: 8,
  prezzo_unitario: 30,
  prezzo_a_mano: false,
  prezzo_fonte: "generale",
  listino_voce_id: null,
  appalto_tariffa_id: null,
  employee_id: null,
  subappaltatore_id: null,
  mezzo_id: null,
  fase_id: null,
  da_rapportino_id: null,
  maggiorazione_pct: 0,
  note: null,
  voce_computo_id: null,
  extra_contratto: false,
  viaggio: null,
  ...p,
} as RigaRendiconto);

const dettaglio = (data: string, numero: number, righe: RigaRendiconto[]): DettaglioRendiconto => ({
  testata: {
    id: `r${numero}`, order_id: "o1", data, numero, stato: "confermato",
    descrizione_lavori: null, note: null, rapportino_id: null,
  },
  righe,
} as unknown as DettaglioRendiconto);

const GIORNI = [
  dettaglio("2026-11-06", 12, [
    riga({ descrizione: "Mario Rossi" }),
    riga({ descrizione: "Luca Bianchi", quantita: 6 }),
    riga({ descrizione: "Miniescavatore", categoria: "mezzo", quantita: 4, prezzo_unitario: 45 }),
  ]),
  dettaglio("2026-11-07", 13, [
    riga({ descrizione: "Mario Rossi" }),
    riga({ descrizione: "Miniescavatore", categoria: "mezzo", quantita: 2, prezzo_unitario: 45 }),
  ]),
];

describe("quale modello PDF legge un rendiconto", () => {
  it("il giornaliero punta a «Rendiconto giornaliero», non a «Lavori in economia»", () => {
    const d = documentoDaRendiconto(GIORNI[0], destinatario, "C-001");
    expect(d.tipo).toBe("economia");
    expect(d.modelloPdf).toBe("rendiconto_giorno");
    expect(tipoModelloDocumento(d)).toBe("rendiconto_giorno");
  });

  it("il giorno di soli viaggi resta sul modello dei rapporti trasporti", () => {
    const viaggi = dettaglio("2026-11-06", 12, [
      riga({ categoria: "trasporto", descrizione: "Trasporto", unita: "viaggio", quantita: 2, prezzo_unitario: 85,
        viaggio: { carico: "Cava", scarico: "Cantiere", mezzo: "AB123CD" } }),
    ]);
    const d = documentoDaRendiconto(viaggi, destinatario, "C-001");
    expect(d.tipo).toBe("trasporti");
    expect(d.modelloPdf).toBeUndefined();
    expect(tipoModelloDocumento(d)).toBe("trasporti");
  });

  it("senza indicazione il documento resta sul modello del proprio tipo", () => {
    expect(tipoModelloDocumento({ tipo: "materiali" })).toBe("materiali");
    expect(tipoModelloDocumento({ tipo: "economia" })).toBe("economia");
  });
});

describe("il raggruppamento del rendiconto di periodo (M7)", () => {
  const gruppi = (r: Parameters<typeof righeDelPeriodo>[1]) =>
    righeDelPeriodo(GIORNI, r).map((x) => x.gruppo);

  it("per giorno: un blocco per giornata, col numero del rendiconto (come prima del lotto 2)", () => {
    expect(gruppi("giorno")).toEqual([
      "06/11/2026 · n. 12", "06/11/2026 · n. 12", "06/11/2026 · n. 12",
      "07/11/2026 · n. 13", "07/11/2026 · n. 13",
    ]);
    // Il raggruppamento di serie non tocca la nota: la data è già nel titolo del blocco.
    expect(righeDelPeriodo(GIORNI).every((r) => r.nota === null)).toBe(true);
    expect(gruppi("giorno")).toEqual(righeDelPeriodo(GIORNI).map((x) => x.gruppo));
  });

  it("per persona: le righe di ciascuno insieme, i mezzi sotto la loro categoria", () => {
    const righe = righeDelPeriodo(GIORNI, "persona");
    expect(righe.map((r) => r.gruppo)).toEqual([
      "Luca Bianchi", "Mario Rossi", "Mario Rossi", "Mezzi", "Mezzi",
    ]);
    // La data non si perde: la tabella dell'economia non ha la colonna, e allora apre la nota.
    expect(righe.map((r) => r.nota)).toEqual([
      "06/11/2026", "06/11/2026", "07/11/2026", "06/11/2026", "07/11/2026",
    ]);
  });

  it("per voce: le righe con la stessa descrizione insieme, mezzi compresi", () => {
    expect(gruppi("voce")).toEqual([
      "Luca Bianchi", "Mario Rossi", "Mario Rossi", "Miniescavatore", "Miniescavatore",
    ]);
  });

  it("ogni gruppo resta contiguo: il PDF chiude il blocco quando il gruppo cambia", () => {
    for (const r of ["giorno", "persona", "voce"] as const) {
      const visti = new Set<string>();
      let precedente = "";
      for (const g of gruppi(r)) {
        if (g !== precedente) {
          expect(visti.has(g ?? ""), `gruppo ripreso dopo esserne uscito: ${g}`).toBe(false);
          visti.add(g ?? "");
          precedente = g ?? "";
        }
      }
    }
  });

  it("nessun raggruppamento perde o duplica righe o importi", () => {
    const atteso = GIORNI.flatMap((d) => d.righe).reduce((s, r) => s + (r.prezzo_unitario ?? 0) * r.quantita, 0);
    for (const r of ["giorno", "persona", "voce"] as const) {
      const righe = righeDelPeriodo(GIORNI, r);
      expect(righe).toHaveLength(5);
      expect(righe.reduce((s, x) => s + (x.importo ?? 0), 0)).toBeCloseTo(atteso, 2);
    }
  });
});

describe("il PDF del rendiconto prende i testi dal modello del rendiconto", () => {
  it("titolo, introduzione, conclusione e condizioni del modello finiscono sulla carta", () => {
    const m = {
      ...modelloPdfStandard("rendiconto_periodo"),
      titolo: "RENDICONTO DEL PERIODO",
      introduzione: "Trasmettiamo il rendiconto del periodo.",
      conclusione: "Restiamo a disposizione.",
      condizioni: "La firma vale come conferma delle quantità.",
    };
    const p = creaPdfOperativo(rendicontoEsempio("rendiconto_periodo"), azienda, undefined, m).output();
    for (const v of [m.titolo, m.introduzione, m.conclusione, m.condizioni]) expect(p).toContain(v);
  });

  it("senza titolo nel modello resta il titolo di sempre", () => {
    const p = creaPdfOperativo(rendicontoEsempio("rendiconto_giorno"), azienda, undefined,
      modelloPdfStandard("rendiconto_giorno")).output();
    expect(p).toContain("Rendiconto giornaliero");
  });
});

describe("la migrazione dei modelli dei rendiconti", () => {
  const sql = readFileSync("supabase/migrations/20290825110000_modelli_pdf_rendiconti.sql", "utf8");

  it("allarga il vincolo ai tre tipi nuovi, senza togliere i sette di prima", () => {
    for (const tipo of ["materiali", "richiesta", "servizi", "trasporti", "economia", "rapportino", "fine_lavori",
      "rendiconto_giorno", "rendiconto_periodo", "rendiconto_appalto"])
      expect(sql).toContain(`'${tipo}'`);
    expect(sql).toContain("drop constraint if exists company_document_templates_document_type_check");
  });

  it("copia la configurazione di «Lavori in economia» nei due rendiconti, e non nel rendiconto d'appalto", () => {
    expect(sql).toContain("where e.document_type = 'economia'");
    expect(sql).toContain("on conflict (company_id, document_type) do nothing");
    const copia = sql.slice(sql.indexOf("insert into public.company_document_templates"));
    expect(copia).toContain("'rendiconto_giorno'");
    expect(copia).toContain("'rendiconto_periodo'");
    // Il rendiconto d'appalto non ha mai avuto l'aspetto dell'economia: copiarcelo lo cambierebbe.
    expect(copia).not.toContain("'rendiconto_appalto'");
  });
});
