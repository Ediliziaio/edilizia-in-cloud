import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FLOW_TEMPLATES } from "@/lib/flow-templates";
import { TRIGGER_MAP } from "@/lib/flow-node-catalog";
import {
  MOTIVO_FATTURA_CHIUSA, MOTIVO_PREVENTIVO_CHIUSO, preventivoInAttesa, sollecitoDaFermare,
} from "../../../supabase/functions/_shared/automationGuards";

const leggi = (f: string) => readFileSync(resolve(__dirname, "../../../supabase/functions", f), "utf8");

// Nomi corti che il controllo a tempo mette nell'evento (non sono nell'elenco delle variabili).
const NELL_EVENTO: Record<string, string[]> = {
  commessa_data_installazione: ["order_code", "expected_date"],
  costo_in_scadenza: ["name", "amount", "due_date"],
  carico_magazzino: ["quantity"],
};

describe("i modelli pronti mantengono quello che promettono", () => {
  it("usano solo informazioni che esistono: niente numeri di «report» che nessuno calcola", () => {
    const inventate: string[] = [];
    for (const t of FLOW_TEMPLATES) {
      const note = new Set([...TRIGGER_MAP[t.triggerTipo].outputVariables.map((v) => v.id), ...(NELL_EVENTO[t.triggerTipo] ?? [])]);
      const radici = new Set([...note].map((v) => v.split(".")[0]));
      for (const [, v] of JSON.stringify(t.nodes).matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)) {
        // contatto.* lo ricava il motore; le situazioni che durano leggono il record fermo.
        const ok = note.has(v) || v.startsWith("contatto.")
          || (t.triggerTipo === "situazione_che_dura" && /^(ordine|preventivo)\./.test(v))
          || (radici.has("dipendente") && v === "dipendente.email");
        if (!ok) inventate.push(`${t.id}: ${v}`);
      }
    }
    expect(inventate).toEqual([]);
  });

  it("nomi e descrizioni sono in italiano semplice", () => {
    for (const t of FLOW_TEMPLATES) {
      expect(`${t.nome} ${t.descrizione}`, t.id).not.toMatch(/\b(task|deal|lead|escalation|alert|onboarding|reminder|follow-up|feedback|management|trigger|workflow|pipeline|KPI|no-show|churned|form|ticket)\b/i);
    }
  });

  it("un'attività scaduta non ne crea un'altra che scadrà a sua volta", () => {
    for (const t of FLOW_TEMPLATES.filter((x) => x.triggerTipo === "task_scaduto")) {
      expect(JSON.stringify(t.nodes), t.id).not.toContain("crea_task");
    }
  });

  it("nessun messaggio al cliente inventa scadenze o tempi di risposta", () => {
    expect(JSON.stringify(FLOW_TEMPLATES)).not.toMatch(/valido ancora per 48 ore|entro 1 ora|conferma entro domani/);
  });
});

describe("solleciti: prima di ogni passo si ricontrolla il documento", () => {
  // Finto database: ogni tabella risponde col suo risultato, qualunque filtro si usi.
  const db = (r: Record<string, unknown>) => ({
    from: (tabella: string) => {
      const letture: string[] = [];
      const q: Record<string, unknown> = {};
      for (const m of ["eq", "is", "in", "not"]) q[m] = () => q;
      q.select = (c: string) => { letture.push(c); return q; };
      const esito = () => Promise.resolve(r[tabella + (letture[0] === "total" ? ":note" : "")] ?? { data: [], error: null });
      q.maybeSingle = esito;
      q.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => esito().then(ok, ko);
      return q;
    },
  });
  const fattura = { invoice_number: "12", status: "sent", document_type: "invoice", due_date: "2026-12-01", total: 1000, paid_amount: 0, client_company_name: "Rossi", client_email: null as string | null };
  const passo = { entity_type: "invoice", entity_id: "f", company_id: "c", context_json: { payload: { giorni_scaduta: 3 } } };
  const oggi = "2026-12-18";

  it("fattura ancora aperta → prosegue; pagata, stornata o sparita → si ferma; non leggibile → riprova", async () => {
    expect(await sollecitoDaFermare(db({ invoices: { data: fattura } }), passo, oggi)).toEqual({ esito: "prosegui" });
    for (const data of [{ ...fattura, paid_amount: 1000 }, { ...fattura, status: "paid" }, null]) {
      expect(await sollecitoDaFermare(db({ invoices: { data } }), passo, oggi)).toEqual({ esito: "fermo", motivo: MOTIVO_FATTURA_CHIUSA });
    }
    expect((await sollecitoDaFermare(db({ invoices: { data: fattura }, "invoices:note": { data: [{ total: 1000 }] } }), passo, oggi)).esito).toBe("fermo");
    expect((await sollecitoDaFermare(db({ invoices: { data: null, error: { message: "giù" } } }), passo, oggi)).esito).toBe("illeggibile");
  });

  it("preventivo accettato, rifiutato o cestinato → si ferma", async () => {
    const q = { entity_type: "quote", entity_id: "q", company_id: "c", context_json: { payload: { giorni_da_invio: 4 } } };
    expect((await sollecitoDaFermare(db({ quotes: { data: { status: "inviata" } } }), q, oggi)).esito).toBe("prosegui");
    expect(await sollecitoDaFermare(db({ quotes: { data: { status: "accettata" } } }), q, oggi)).toEqual({ esito: "fermo", motivo: MOTIVO_PREVENTIVO_CHIUSO });
    expect(preventivoInAttesa({ status: "inviata", signed_at: "2026-12-10" })).toBe(false);
    expect(preventivoInAttesa({ status: "inviata", deleted_at: "2026-12-10" })).toBe(false);
  });

  it("le automazioni nate da altri eventi (fattura emessa, preventivo accettato) non vengono toccate", async () => {
    const rotto = { from: () => { throw new Error("non deve leggere"); } };
    expect(await sollecitoDaFermare(rotto, { ...passo, context_json: { payload: {} } }, oggi)).toEqual({ esito: "prosegui" });
    expect(await sollecitoDaFermare(rotto, { entity_type: "quote", context_json: { payload: {} } }, oggi)).toEqual({ esito: "prosegui" });
    expect(await sollecitoDaFermare(rotto, { entity_type: "contact" }, oggi)).toEqual({ esito: "prosegui" });
  });

  it("il motore lo chiede prima di scrivere alla persona, e il promemoria di scadenza salta bozze e cestinati", () => {
    const motore = leggi("process-automation/index.ts");
    expect(motore.indexOf("await sollecitoDaFermare(")).toBeGreaterThan(0);
    expect(motore.indexOf("await sollecitoDaFermare(")).toBeLessThan(motore.indexOf("canaleVersoPersona(node.config_json)"));
    const controllo = leggi("check-scheduled-triggers/index.ts");
    const scadenza = controllo.slice(controllo.indexOf('case "quote_expiring"'), controllo.indexOf('case "quote_unanswered"'));
    expect(scadenza).toContain('.eq("status", "inviata")');
    expect(scadenza).toContain('.is("deleted_at", null)');
  });
});
