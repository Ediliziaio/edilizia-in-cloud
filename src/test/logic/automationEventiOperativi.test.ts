/**
 * Eventi operativi delle automazioni (18/12/2026).
 *
 * Due cose diverse, tenute separate di proposito:
 *  - ciò che è GIÀ nel codice (scadenze di azienda e sicurezza, filtro ferie senza
 *    malattia, filtro «prima era» sui ticket);
 *  - ciò che aspetta la migrazione in bozza: le voci stanno in
 *    docs/automazioni/bozze-migrazioni e qui si controlla che bozza SQL, mappa e
 *    voci di catalogo si incastrino, così il giorno che si accendono non manca un pezzo.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TRIGGER_CATALOG } from "@/lib/flow-node-catalog";
import { matchesAutomationTriggerConfig } from "../../../supabase/functions/_shared/automationFilters";
import { AUTOMATION_NATIVE_FIELDS, automationNativeField } from "../../../supabase/functions/_shared/automationFieldContract";
import {
  eventoScadenzaDocumentoAzienda, eventoScadenzaMezzo, eventoScadenzaSicurezza,
} from "../../../supabase/functions/hr-check-scadenze/eventiScadenze";

const ROOT = join(__dirname, "../../..");
const leggi = (p: string) => readFileSync(join(ROOT, p), "utf8");
const AZ = "d2000000-0000-4000-a000-000000000002";
const voce = (id: string) => TRIGGER_CATALOG.find((t) => t.id === id);

describe("scadenze → eventi per le automazioni", () => {
  const doc = { id: "doc-1", company_id: AZ, titolo: "Attestazione SOA", categoria: "appalti_pubblici", ente: "SOA Nord", numero: "123", data_scadenza: "2026-11-28", giorni_mancanti: 26, stato: "in_scadenza" };

  it("documento dell'azienda: parte sull'azienda, con le variabili del catalogo", () => {
    const e = eventoScadenzaDocumentoAzienda(doc, "Appalti pubblici");
    expect(e).toMatchObject({ company_id: AZ, trigger_event: "company_document_expiring", entity_type: "company", entity_id: AZ });
    expect(e.payload["documento.scadenza"]).toBe("28/11/2026");
    for (const v of voce("documento_azienda_in_scadenza")!.outputVariables) expect(e.payload, v.id).toHaveProperty([v.id]);
  });

  it("il filtro «Categoria» lascia passare solo la categoria scelta", () => {
    const p = eventoScadenzaDocumentoAzienda(doc, "Appalti pubblici").payload;
    expect(matchesAutomationTriggerConfig({ categoria_documento: "tutte" }, p)).toBe(true);
    expect(matchesAutomationTriggerConfig({ categoria_documento: "appalti_pubblici" }, p)).toBe(true);
    expect(matchesAutomationTriggerConfig({ categoria_documento: "assicurazioni" }, p)).toBe(false);
    expect(matchesAutomationTriggerConfig({}, p)).toBe(true);
  });

  const sic = { company_id: AZ, order_id: "ord-1", order_code: "ORD-12", client_name: "Rossi", origine: "durc_ditta", riferimento_id: "rif-1", tipo: "durc", subappaltatore_id: "sub-1", subappaltatore: "Edil Rossi", data_scadenza: "2026-12-20", giorni_mancanti: 2, stato: "in_scadenza" };

  it("sicurezza con cantiere: parte sulla commessa; senza cantiere: sull'azienda", () => {
    const conCantiere = eventoScadenzaSicurezza(sic, "DURC · Edil Rossi");
    expect(conCantiere).toMatchObject({ trigger_event: "safety_deadline_expiring", entity_type: "order", entity_id: "ord-1" });
    const senza = eventoScadenzaSicurezza({ ...sic, order_id: null, order_code: null, client_name: null }, "DVR");
    expect(senza).toMatchObject({ entity_type: "company", entity_id: AZ });
    expect(senza.payload["cantiere.codice"]).toBe("");
    for (const v of voce("scadenza_sicurezza")!.outputVariables) expect(conCantiere.payload, v.id).toHaveProperty([v.id]);
  });

  it("il filtro «Tipo» della sicurezza legge il tipo della scadenza", () => {
    const p = eventoScadenzaSicurezza(sic, "DURC · Edil Rossi").payload;
    expect(matchesAutomationTriggerConfig({ categoria_documento: "durc" }, p)).toBe(true);
    expect(matchesAutomationTriggerConfig({ categoria_documento: "formazione" }, p)).toBe(false);
    const senzaTipo = eventoScadenzaSicurezza({ ...sic, tipo: null }, "Documento").payload;
    expect(matchesAutomationTriggerConfig({ categoria_documento: "altro" }, senzaTipo)).toBe(true);
  });

  it("mezzo: parte sul mezzo, anche quando la scadenza è a contatore e non a data", () => {
    const e = eventoScadenzaMezzo({ company_id: AZ, mezzo_id: "mz-1", mezzo_nome: "Furgone Ducato", targa: null, riferimento_id: "rif-9", categoria: "tagliando", titolo: null, data_scadenza: null, contatore_scadenza: 90000, contatore_attuale: 89500, contatore_unita: "km", stato: "in_scadenza" }, "Tagliando");
    expect(e).toMatchObject({ trigger_event: "vehicle_deadline_expiring", entity_type: "mezzo", entity_id: "mz-1" });
    expect(e.payload).toMatchObject({ "mezzo.targa": "", "scadenza.data": "", "scadenza.contatore": 90000, categoria: "tagliando" });
  });

  it("gli eventi delle scadenze escono davvero dal controllo giornaliero, dopo gli avvisi", () => {
    const sorgente = leggi("supabase/functions/hr-check-scadenze/index.ts");
    for (const pezzo of ["eventoScadenzaMezzo(s,", "eventoScadenzaDocumentoAzienda(s,", "eventoScadenzaSicurezza(s,"]) expect(sorgente).toContain(pezzo);
    // una sola via di scrittura, che non lancia: un errore qui non deve fermare avvisi ed email
    expect(sorgente.match(/from\("automation_trigger_events"\)\.insert\(/g)?.length).toBe(2);
    expect(sorgente).toMatch(/async function emettiEventiScadenza[\s\S]*?try \{[\s\S]*?\} catch/);
  });
});

describe("ferie: il tipo di assenza resta un dato personale", () => {
  it("il filtro dell'editor non offre più «malattia»", () => {
    const valori = voce("ferie_richiesta")!.configSchema.find((f) => f.id === "tipo_richiesta_filtro")!.options!.map((o) => o.value);
    expect(valori).toEqual(["", "ferie", "permesso"]);
  });

  it("un flusso «solo ferie» non parte per una richiesta che esce come «altro»", () => {
    expect(matchesAutomationTriggerConfig({ tipo_richiesta_filtro: "ferie" }, { tipo: "ferie" })).toBe(true);
    expect(matchesAutomationTriggerConfig({ tipo_richiesta_filtro: "ferie" }, { tipo: "altro" })).toBe(false);
    expect(matchesAutomationTriggerConfig({ tipo_richiesta_filtro: "" }, { tipo: "altro" })).toBe(true);
  });
});

describe("ticket e opportunità (correzioni del 18/12)", () => {
  it("«Solo se prima era» riconosce il ticket riaperto", () => {
    const riaperto = { status: "in_lavorazione", old_status: "risolto" };
    expect(matchesAutomationTriggerConfig({ stato_da: "risolto" }, riaperto)).toBe(true);
    expect(matchesAutomationTriggerConfig({ stato_da: "chiuso" }, riaperto)).toBe(false);
    expect(matchesAutomationTriggerConfig({ stato_da: "" }, riaperto)).toBe(true);
    expect(matchesAutomationTriggerConfig({ stato_a: "in_lavorazione", stato_da: "risolto" }, riaperto)).toBe(true);
  });

  it("«Aggiorna campo» sulla descrizione del ticket scrive nella colonna vera", () => {
    expect(AUTOMATION_NATIVE_FIELDS.tickets).toContain("descrizione");
    expect(AUTOMATION_NATIVE_FIELDS.tickets).not.toContain("description");
    // i flussi salvati prima usavano «description»
    expect(automationNativeField("tickets", "description")).toBe("descrizione");
    expect(automationNativeField("tickets", "subject")).toBe("subject");
    expect(automationNativeField("orders", "description")).toBe("description");
  });

  it("il catalogo offre il filtro e la scelta su cosa contare per l'opportunità ferma", () => {
    expect(voce("ticket_stato_cambiato")!.configSchema.some((f) => f.id === "stato_da")).toBe(true);
    expect(voce("opportunita_stale")!.configSchema.some((f) => f.id === "conta_da")).toBe(true);
  });
});

const PACCO = "docs/automazioni/bozze-migrazioni/voci-catalogo-dopo-migrazione.ts";
const BOZZA = "docs/automazioni/bozze-migrazioni/20291219100000_automazioni_eventi_operativi.sql";

describe.skipIf(!existsSync(join(ROOT, PACCO)))("voci in attesa della migrazione", async () => {
  const { VOCI_DOPO_MIGRAZIONE, MAPPA_DOPO_MIGRAZIONE } = existsSync(join(ROOT, PACCO))
    ? await import("../../../docs/automazioni/bozze-migrazioni/voci-catalogo-dopo-migrazione")
    : { VOCI_DOPO_MIGRAZIONE: [], MAPPA_DOPO_MIGRAZIONE: {} as Record<string, string> };
  const sql = existsSync(join(ROOT, BOZZA)) ? leggi(BOZZA) : "";
  const edge = leggi("supabase/functions/hr-check-scadenze/index.ts");

  it("ogni voce ha il suo evento e ogni evento la sua voce", () => {
    expect(VOCI_DOPO_MIGRAZIONE.map((v) => v.id).sort()).toEqual(Object.keys(MAPPA_DOPO_MIGRAZIONE).sort());
  });

  it("ogni evento è emesso dalla bozza SQL o dal controllo scadenze", () => {
    const orfani = Object.values(MAPPA_DOPO_MIGRAZIONE).filter((ev) => !sql.includes(`'${ev}'`) && !edge.includes(`"${ev}"`));
    expect(orfani).toEqual([]);
  });

  it("ogni variabile promessa è una chiave che la bozza scrive nel dato dell'evento", () => {
    const sorgenti = sql + leggi("supabase/functions/hr-check-scadenze/eventiScadenze.ts");
    const mancanti: string[] = [];
    for (const v of VOCI_DOPO_MIGRAZIONE) for (const out of v.outputVariables) {
      // cantiere.id è il record stesso del flusso (la commessa), non una chiave del dato
      if (out.id === "cantiere.id") continue;
      if (!sorgenti.includes(`'${out.id}'`) && !sorgenti.includes(`"${out.id}"`)) mancanti.push(`${v.id} → ${out.id}`);
    }
    expect(mancanti).toEqual([]);
  });

  it("le voci NON sono ancora nel catalogo vero né nel motore (si accendono con la migrazione)", () => {
    const motore = leggi("supabase/functions/process-automation/index.ts");
    const giaAccese = VOCI_DOPO_MIGRAZIONE.map((v) => v.id).filter((id) => voce(id) || motore.includes(`    ${id}: "`));
    expect(giaAccese, "voci accese: cancellare il file delle bozze").toEqual([]);
  });

  it("la bozza resta fuori da supabase/migrations finché non è applicata", () => {
    expect(existsSync(join(ROOT, "supabase/migrations/20291219100000_automazioni_eventi_operativi.sql"))).toBe(false);
  });

  it("i filtri delle voci usano chiavi che il motore sa leggere", () => {
    const lette = leggi("supabase/functions/_shared/automationFilters.ts");
    for (const v of VOCI_DOPO_MIGRAZIONE) for (const f of v.configSchema) expect(lette, `${v.id}.${f.id}`).toContain(`tcfg.${f.id}`);
    expect(matchesAutomationTriggerConfig({ stato_a: "approvato" }, { status: "approvato", old_status: "in_attesa" })).toBe(true);
    expect(matchesAutomationTriggerConfig({ stato_a: "approvato" }, { status: "rifiutato", old_status: "in_attesa" })).toBe(false);
    expect(matchesAutomationTriggerConfig({ stato_a: "rifiutata" }, { status: "rifiutata", stato: "rifiutata" })).toBe(true);
    expect(matchesAutomationTriggerConfig({ categoria_documento: "bollo" }, { categoria: "bollo" })).toBe(true);
  });
});
