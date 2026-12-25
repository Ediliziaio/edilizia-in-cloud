import { describe, expect, it } from "vitest";
import { canonicalJson, confirmationHash, confirmationPreview, confirmationReplyMatches, freezeConfirmation, frozenConfirmationValid } from "../../../supabase/functions/whatsapp-ai-processor/frozenConfirmation";
import { validateToolArguments } from "../../../supabase/functions/whatsapp-ai-processor/toolArguments";
import { leggiStatoSessione, statoDaSalvare } from "../../../supabase/functions/_shared/botOperativoConferme";
import type { ToolCtx } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/types";

import { DbMinimo } from "../helpers/edgeFinto";
const ctx = { supabase: new DbMinimo(), company_id: "company", waNumberId: "number", mediaCorrente: { storagePath: "fixture/receipt.jpg", url: "https://invalid.test/receipt.jpg", tipo: "image" } } as unknown as ToolCtx;
describe("Frozen approval payload", () => {
  it("hash ignores key ordering but detects amount, recipient or attachment changes", async () => {
    expect(canonicalJson({ b: 2, a: 1 })).toBe(canonicalJson({ a: 1, b: 2 }));
    const frozen = await freezeConfirmation(ctx, "carica_scontrino", { importo: 25, esercente: "Fornitore demo" }, "message", new Date("2026-10-07T21:59:00Z"));
    expect(frozen.pending.parametri?.data).toBe("2026-10-07");
    expect(await frozenConfirmationValid(frozen.pending)).toBe(true);
    const changed = { ...frozen.pending, parametri: { ...frozen.pending.parametri, importo: 250 } };
    expect(await frozenConfirmationValid(changed)).toBe(false);
    expect(await confirmationHash("send", { to: "one" }, null)).not.toBe(await confirmationHash("send", { to: "two" }, null));
    expect(await frozenConfirmationValid({ ...frozen.pending, media: { ...ctx.mediaCorrente!, storagePath: "other.jpg" } })).toBe(false);
  });
  it("freezes local date/hour before midnight and retains payload through persisted session", async () => {
    const { pending } = await freezeConfirmation(ctx, "registra_presenza", { tipo: "uscita" }, "message", new Date("2026-10-07T21:59:00Z"));
    expect(pending.parametri).toEqual({ tipo: "uscita", ora: "23:59", data_evento: "2026-10-07" });
    const stored = statoDaSalvare({}, { conferma: pending }, new Date(pending.chiesta_il));
    expect(leggiStatoSessione(stored, new Date("2026-10-07T22:01:00Z")).conferma).toEqual(pending);
  });
  it("rejects a previous button rather than authorizing the latest request", async () => {
    const { pending } = await freezeConfirmation(ctx, "registra_presenza", { tipo: "entrata" }, "message");
    expect(confirmationReplyMatches(pending, { interactive: { button_reply: { id: `approve:${pending.id}` } } }, "interactive")).toBe(true);
    expect(confirmationReplyMatches(pending, { interactive: { button_reply: { id: "approve:old" } } }, "interactive")).toBe(false);
    expect(confirmationReplyMatches(pending, {}, "text")).toBe(true);
    expect(confirmationReplyMatches(null, {}, "interactive")).toBe(false);
  });
  it("never truncates long approval texts or accepts unserializable data", () => {
    expect(() => confirmationPreview("send", { body: "x".repeat(1100) })).toThrow("too_long");
    expect(() => canonicalJson({ amount: NaN })).toThrow();
    expect(() => canonicalJson({ amount: undefined })).toThrow();
  });
  it("validates actual typed, required and nested tool input before authorization", () => {
    const schema = { type: "object", required: ["amount"], additionalProperties: false,
      properties: { amount: { type: "number", minimum: 1 }, rows: { type: "array", items: { type: "object", required: ["quantity"], properties: { quantity: { type: "number" } } } } } };
    validateToolArguments(schema, { amount: 5, rows: [{ quantity: 2 }] });
    for (const args of [{}, { amount: "5" }, { amount: -2 }, { amount: 5, unknown: true }, { amount: 5, rows: [{}] }]) {
      expect(() => validateToolArguments(schema, args)).toThrow();
    }
  });
  it("requires the declared review constant, not merely a boolean", () => {
    const schema = { type: "object", required: ["reviewed"], properties: { reviewed: { type: "boolean", const: true } } };
    validateToolArguments(schema, { reviewed: true });
    for (const reviewed of [false, "true", 1, null]) expect(() => validateToolArguments(schema, { reviewed })).toThrow();
  });
  it.each(["constructor", "prototype", "__proto__"])("rejects inherited/dangerous argument %s", key => {
    const args = JSON.parse(`{"${key}":{}}`);
    expect(() => validateToolArguments({ type: "object", properties: {}, additionalProperties: false }, args)).toThrow();
  });
  it("enforces text constraints and typed additional fields", () => {
    const schema = { type: "object", properties: { code: { type: "string", minLength: 2, maxLength: 4, pattern: "^[A-Z]+$" } }, additionalProperties: { type: "number" } };
    validateToolArguments(schema, { code: "AB", amount: 3 });
    for (const args of [{ code: "A" }, { code: "ABCDE" }, { code: "ab" }, { code: "AB", amount: "3" }]) expect(() => validateToolArguments(schema, args)).toThrow();
  });
  it("shows explicit recipient/review labels in the PDF approval", () => {
    const preview = confirmationPreview("invia_pdf_modello_bagno", { artifact_id: "receipt", modello: "doccia", documento_verificato: true });
    expect(preview).toContain("al tuo WhatsApp (non al cliente)");
    expect(preview).toContain("Ricevuta PDF: receipt"); expect(preview).toContain("PDF controllato da te: Sì");
  });
});

describe("riepilogo del materiale aggiunto al rapportino", () => {
  it("parla in italiano, senza JSON né unità ripetute", () => {
    const testo = confirmationPreview("aggiungi_attivita_rapportino", {
      data_lavoro: "2026-12-07", cantiere_hint: "Marchetti",
      materiali_usati: [{ descrizione: "scatole di viti", quantita: 2, unita_misura: "scatole" },
        { descrizione: "battiscopa", quantita: 10, unita_misura: "metri" }],
    }, "ORD-2026-037");
    expect(testo).toContain("Aggiungo al rapportino del 07/12/2026 — ORD-2026-037:");
    expect(testo).toContain("• 2 scatole di viti");
    expect(testo).toContain("• 10 metri battiscopa");
    expect(testo).not.toMatch(/cantiere hint|\{|scatole scatole/);
  });
});

describe("il cantiere lo nomina la persona, non il modello", async () => {
  const { hintNelMessaggio, hintNelTesto, NON_RICORDA_CANTIERE } = await import("../../../supabase/functions/whatsapp-ai-processor/frozenConfirmation");
  it("scarta un nome che nel messaggio non c'è", () => {
    expect(hintNelMessaggio("Nicola Marchetti", "Oggi 4 ore di intonaco, una casa in zona stazione")).toBe(false);
  });
  it("accetta il nome detto, anche con iniziale o plurale diversi", () => {
    expect(hintNelMessaggio("Marchetti", "ho lavorato dai marchetti in viale Europa")).toBe(true);
    expect(hintNelMessaggio("viale Europa 22", "cantiere di viale europa")).toBe(true);
  });
  it("una risposta breve a un elenco del bot vale (07/12/2026: «2» → Marchetti)", () => {
    expect(hintNelMessaggio("Marchetti", "2")).toBe(true);
    expect(hintNelMessaggio("Marchetti", "il secondo")).toBe(true);
  });
  it("senza testo (bottone, foto) non decide lui", () => {
    expect(hintNelMessaggio("Marchetti", undefined)).toBe(true);
    expect(hintNelMessaggio(null, "qualsiasi")).toBe(true);
  });
  it("il nome detto in un messaggio di poco prima vale (08/12/2026: magazzino per Marchetti, poi «6 ore, stuccatura»)", () => {
    expect(hintNelMessaggio("Marchetti", "6 ore, stuccatura pareti e rasatura")).toBe(false);
    expect(hintNelTesto("Marchetti", "ho preso dal magazzino 4 sacchi di stucco per il cantiere Marchetti")).toBe(true);
    expect(hintNelTesto("Marchetti", "ho preso dal magazzino 4 sacchi di stucco")).toBe(false);
    expect(hintNelTesto("Marchetti", undefined)).toBe(false);
  });
  it("riconosce chi non ricorda il cantiere", () => {
    expect(NON_RICORDA_CANTIERE.test("Oggi 4 ore di intonaco ma non mi ricordo il cantiere")).toBe(true);
    expect(NON_RICORDA_CANTIERE.test("non so in quale cantiere ero")).toBe(true);
    expect(NON_RICORDA_CANTIERE.test("non mi ricordo la via, era in zona stazione")).toBe(true);
    expect(NON_RICORDA_CANTIERE.test("Rapportino Marchetti 3 ore")).toBe(false);
  });
});

describe("righe di materiale scritte come le dice una persona", async () => {
  const { rigaMateriale } = await import("../../../supabase/functions/whatsapp-ai-processor/tools/shared/quantitaMateriale");
  it("non ripete l'unità e non aggiunge pz a un contenitore", () => {
    expect(rigaMateriale({ descrizione: "scatole di viti", quantita: 2, unita_misura: "scatole" })).toBe("2 scatole di viti");
    expect(rigaMateriale({ descrizione: "scatole di tasselli", quantita: 3, unita_misura: "pz" })).toBe("3 scatole di tasselli");
    expect(rigaMateriale({ descrizione: "battiscopa", quantita: 10, unita_misura: "metri" })).toBe("10 metri battiscopa");
    expect(rigaMateriale({ descrizione: "tasselli", quantita: 12, unita_misura: "pz" })).toBe("12 pz tasselli");
    expect(rigaMateriale({ descrizione: "silicone", quantita: 1.5 })).toBe("1,5 silicone");
  });
  it("il rapportino nuovo mostra i materiali allo stesso modo", () => {
    const testo = confirmationPreview("crea_rapportino", { data_lavoro: "2026-12-06", ore_lavorate: 6, attivita: ["rasatura"],
      materiali_usati: [{ descrizione: "sacchi di rasante", quantita: 3, unita_misura: "pz" }] }, "ORD-2026-001");
    expect(testo).toContain("• 3 sacchi di rasante");
    expect(testo).not.toContain("pz");
  });
});

describe("giorni ammessi per il rapportino, detti prima della conferma", async () => {
  const { controllaGiorniRapportino } = await import("../../../supabase/functions/whatsapp-ai-processor/frozenConfirmation");
  const adesso = new Date("2026-12-07T20:00:00Z");
  it("oggi e ieri passano, l'altro ieri no se l'azienda dice un giorno", () => {
    expect(() => controllaGiorniRapportino("2026-12-07", 1, adesso)).not.toThrow();
    expect(() => controllaGiorniRapportino("2026-12-06", 1, adesso)).not.toThrow();
    expect(() => controllaGiorniRapportino("2026-12-05", 1, adesso)).toThrow("oggi o per ieri. Per il 05/12/2026");
    expect(() => controllaGiorniRapportino("2026-12-08", 7, adesso)).toThrow();
    expect(() => controllaGiorniRapportino("2026-12-06", 0, adesso)).toThrow("solo per oggi");
  });
});

describe("ore in più nel riepilogo dell'aggiunta", () => {
  it("si vedono, con chi le registra", () => {
    const testo = confirmationPreview("aggiungi_attivita_rapportino", { data_lavoro: "2026-12-07", attivita: ["pulizia corridoio"], ore_in_piu: 2 }, "ORD-2026-037");
    expect(testo).toContain("• pulizia corridoio");
    expect(testo).toContain("Ore in più: 2 h (le registra l’ufficio");
  });
});

describe("un ritardo o un'assenza non diventano una timbratura (07/12/2026)", async () => {
  const { AVVISO_NON_TIMBRATURA } = await import("../../../supabase/functions/whatsapp-ai-processor/frozenConfirmation");
  it("riconosce gli avvisi", () => {
    for (const t of ["Domani arrivo in ritardo di mezz'ora al cantiere Rossi, ho la visita medica", "arrivo tardi stamattina",
      "oggi non vengo, sono malato", "Lunedì entro alle 10", "farò tardi"]) expect(AVVISO_NON_TIMBRATURA.test(t)).toBe(true);
  });
  it("non blocca le timbrature vere", () => {
    for (const t of ["Sono arrivato al cantiere", "entrata", "Ho finito, esco adesso", "sono in cantiere Rossi"]) {
      expect(AVVISO_NON_TIMBRATURA.test(t)).toBe(false);
    }
  });
});

describe("aggiunta al rapportino: il rapportino si cerca prima del Sì (08/12/2026)", () => {
  const prepara = (rapportini: unknown[]) => {
    const db = new DbMinimo();
    db.tabelle.orders = [{ id: "o1", company_id: "company", order_code: "ORD-1", client_name: "Marchetti", description: "Cartongesso", deleted_at: null, status: "in_corso" }];
    db.tabelle.campo_rapportini = rapportini as never[];
    db.rpcs.whatsapp_contesto_rapportino = () => ({ giorni_indietro: 1, solo_ore: false, solo_timbratura: false, persone: [] });
    return { supabase: db, company_id: "company", user_id: "u1", kind: "admin", waNumberId: "number", mediaCorrente: null } as unknown as ToolCtx;
  };
  const args = { order_id: "o1", data_lavoro: "2026-12-08", materiali_usati: [{ descrizione: "cemento", quantita: 5, unita_misura: "sacchi" }] };
  it("senza rapportino chiede le ore invece di proporre un'aggiunta impossibile", async () => {
    await expect(freezeConfirmation(prepara([]), "aggiungi_attivita_rapportino", args, "m", new Date("2026-12-08T08:00:00Z")))
      .rejects.toMatchObject({ code: "rapportino_non_trovato" });
  });
  it("dopo mezzanotte mantiene giorno e versione della bozza nel riepilogo firmato", async () => {
    const r = { id: "r1", company_id: "company", user_id: "u1", order_id: "o1", data_lavoro: "2026-12-08", stato: "bozza", updated_at: "2026-12-08T22:00:00Z" };
    const frozen = await freezeConfirmation({ ...prepara([r]), sentAt: "2026-12-08T22:59:00Z" }, "aggiungi_attivita_rapportino",
      { ...args, data_lavoro: "oggi" }, "m", new Date("2026-12-08T23:01:00Z"));
    expect(frozen.pending.parametri).toMatchObject({ data_lavoro: r.data_lavoro, versione_rapportino: { id: r.id, updated_at: r.updated_at } });
    expect(await frozenConfirmationValid(frozen.pending)).toBe(true);
  });
  it("anche chi non ha l'account riceve il riepilogo sul suo rapportino, con la versione fissata", async () => {
    const r = { id: "r1", company_id: "company", user_id: null as string | null, order_id: "o1", data_lavoro: "2026-12-08", stato: "inviato", source: "whatsapp",
      presenze: [{ employee_id: "emp", nome: "Mario", ore: 8 }], updated_at: "2026-12-08T07:00:00Z" };
    const operaio = (righe: unknown[]) => {
      const c = { ...prepara(righe), user_id: null, employee_id: "emp", kind: "operaio" } as unknown as ToolCtx;
      (c.supabase as unknown as DbMinimo).tabelle.order_employees = [{ order_id: "o1", employee_id: "emp" }];
      return c;
    };
    const frozen = await freezeConfirmation(operaio([r]), "aggiungi_attivita_rapportino", args, "m", new Date("2026-12-08T08:00:00Z"));
    expect(frozen.pending.parametri).toMatchObject({ versione_rapportino: { id: "r1", updated_at: r.updated_at } });
    await expect(freezeConfirmation(operaio([]), "aggiungi_attivita_rapportino", args, "m", new Date("2026-12-08T08:00:00Z")))
      .rejects.toMatchObject({ code: "rapportino_non_trovato" });
  });
  it("con il rapportino in bozza prepara la conferma", async () => {
    const r = { id: "r1", company_id: "company", user_id: "u1", order_id: "o1", data_lavoro: "2026-12-08", stato: "bozza", updated_at: null as string | null };
    const frozen = await freezeConfirmation(prepara([r]), "aggiungi_attivita_rapportino", args, "m", new Date("2026-12-08T08:00:00Z"));
    expect(frozen.interactive.body.text).toContain("5 sacchi cemento");
  });
});
