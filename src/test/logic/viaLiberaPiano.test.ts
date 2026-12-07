// «Ok procedi» dopo il piano si applica senza modello (07/12/2026, prova simulata:
// il modello aveva ripreso l'attività per Giulia e il piano non era stato applicato).
import { describe, expect, it } from "vitest";
import { confermaVersoSilvio, eViaLiberaBreve, pianoDaApplicareSubito } from "../../../supabase/functions/whatsapp-ai-processor/pianoGiaMostrato";

const adesso = Date.parse("2026-12-07T11:20:00Z");
const msg = { id: "m-ok", company_id: "co", wa_number_id: "n", from_phone: "393483467567" };

function db(opz: { domanda?: { content_text: string; created_at: string } | null; calcoli?: Array<{ args_json: unknown; ts: string }>; inbound?: Array<{ id: string }> }) {
  const q = (tabella: string) => {
    let uscita = false;
    const o: any = {
      select: () => o, gte: () => o, in: () => o, limit: () => o, order: () => o, neq: () => o,
      eq: (c: string, v: string) => { if (c === "direction" && v === "outbound") uscita = true; return o; },
      then: (ok: (v: unknown) => unknown) => Promise.resolve({
        data: tabella === "wa_tool_calls" ? (opz.calcoli ?? [])
          : uscita ? (opz.domanda ? [opz.domanda] : []) : (opz.inbound ?? [{ id: "m-piano" }]),
        error: null,
      }).then(ok),
    };
    return o;
  };
  return { from: (t: string) => q(t) };
}
const piano = { content_text: "*Piano ORD-2026-001*\n• Massetti — Dal: 7/12\n\nApplico il piano?", created_at: "2026-12-07T11:17:47+00:00" };
const calcolo = { args_json: { commessa_codice: "ORD-2026-001" }, ts: "2026-12-07T11:17:40+00:00" };

describe("via libera breve", () => {
  it("«ok procedi», «sì», «ok», «procedi pure» valgono", () => {
    for (const t of ["ok procedi", "Sì", "si", "ok", "va bene!", "procedi pure", "sì applica"]) expect(eViaLiberaBreve(t)).toBe(true);
  });
  it("una richiesta nuova no", () => {
    for (const t of ["Crea un'attività per Giulia", "come va ORD-2026-001?", "no", "ok ma prima dimmi i costi della commessa e chi ci lavora domani"]) {
      expect(eViaLiberaBreve(t)).toBe(false);
    }
  });
});

describe("piano da applicare subito", () => {
  it("l'ultimo messaggio del bot è il piano con «Applico il piano?»: si applica quella commessa", async () => {
    expect(await pianoDaApplicareSubito(db({ domanda: piano, calcoli: [calcolo] }), msg, adesso)).toEqual({ commessa_codice: "ORD-2026-001" });
  });
  it("vale anche il piano calcolato per id", async () => {
    expect(await pianoDaApplicareSubito(db({ domanda: piano, calcoli: [{ ...calcolo, args_json: { order_id: "id-001" } }] }), msg, adesso))
      .toEqual({ order_id: "id-001" });
  });
  it("se l'ultimo messaggio del bot non chiede di applicare, niente", async () => {
    expect(await pianoDaApplicareSubito(db({ domanda: { ...piano, content_text: "Il cantiere è al 60%." }, calcoli: [calcolo] }), msg, adesso)).toBeNull();
  });
  it("se la domanda è di prima del calcolo (un altro piano), niente", async () => {
    expect(await pianoDaApplicareSubito(db({ domanda: { ...piano, created_at: "2026-12-07T11:00:00+00:00" }, calcoli: [calcolo] }), msg, adesso)).toBeNull();
  });
  it("senza piano calcolato, niente", async () => {
    expect(await pianoDaApplicareSubito(db({ domanda: piano, calcoli: [] }), msg, adesso)).toBeNull();
    expect(await pianoDaApplicareSubito(db({ domanda: null, calcoli: [calcolo] }), msg, adesso)).toBeNull();
  });
});

describe("chiedi_conferma verso uno strumento di Silvio", () => {
  const silvio = new Set(["applica_piano_cantiere"]);
  const bot = new Set(["chiedi_conferma", "crea_attivita_ufficio"]);
  const tc = (args: unknown) => ({ id: "c1", type: "function", function: { name: "chiedi_conferma", arguments: JSON.stringify(args) } });
  it("azione di Silvio: si chiama lo strumento, coi parametri, stesso id", () => {
    const r = confermaVersoSilvio(tc({ azione: "applica_piano_cantiere", domanda: "Applico?", parametri: { commessa_codice: "ORD-2026-001" } }), silvio, bot);
    expect(r).toEqual({ id: "c1", type: "function", function: { name: "applica_piano_cantiere", arguments: '{"commessa_codice":"ORD-2026-001"}' } });
  });
  it("azione del bot: resta chiedi_conferma", () => {
    const t = tc({ azione: "crea_attivita_ufficio", parametri: {} });
    expect(confermaVersoSilvio(t, silvio, bot)).toBe(t);
  });
  it("senza Silvio o con argomenti rotti: invariata", () => {
    const t = tc({ azione: "applica_piano_cantiere" });
    expect(confermaVersoSilvio(t, undefined, bot)).toBe(t);
    const rotta = { id: "c2", function: { name: "chiedi_conferma", arguments: "{non json" } };
    expect(confermaVersoSilvio(rotta, silvio, bot)).toBe(rotta);
  });
});
