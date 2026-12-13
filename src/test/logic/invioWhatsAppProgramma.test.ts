import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
import { chiaveInvio, inviaProgramma, numeroWhatsApp, testoPerModello } from "@/lib/programmazione/invioWhatsApp";
import { messaggiPersonali } from "@/lib/programmazione/riepilogoGiornata";
import type { Intervento, MezzoGiorno, PersonaGiorno } from "@/lib/programmazione/giornata";

const C = "d2000000-0000-4000-a000-000000000002";
const erroreHttp = (corpo: Record<string, unknown>) => Object.assign(new Error("Edge Function returned a non-2xx status code"), { context: { json: async () => corpo } });
const destinatario = { personaId: "p1", nome: "Marco Rossi", telefono: "333 1234567", testo: "Ciao Marco,\ndomani alle 7:30\n  in via Roma" };
const meta = { id: "n1", canale: "meta" as const, etichetta: "WhatsApp Business" };

beforeEach(() => invoke.mockReset());

describe("invio del programma su WhatsApp", () => {
  it("manda il testo dal numero scelto, al numero della scheda in forma internazionale, con una chiave per non duplicare", async () => {
    invoke.mockResolvedValue({ data: { success: true }, error: null });
    const esito = await inviaProgramma({ companyId: C, giorno: "2026-12-14", numero: meta, modello: null, destinatario });
    expect(esito).toEqual({ stato: "inviato", conModello: false });
    const [nome, { body }] = invoke.mock.calls[0];
    expect(nome).toBe("whatsapp-send");
    expect(body).toMatchObject({ company_id: C, wa_number_id: "n1", to: "393331234567", type: "text", text: destinatario.testo });
    expect(body.idempotency_key).toBe(await chiaveInvio(C, "2026-12-14", "p1", destinatario.testo));
  });
  it("fuori dalle 24 ore senza modello: nessun secondo invio, resta da mandare a mano", async () => {
    invoke.mockResolvedValue({ data: null, error: erroreHttp({ code: "window_closed", error: "Finestra 24h chiusa" }) });
    const esito = await inviaProgramma({ companyId: C, giorno: "2026-12-14", numero: meta, modello: null, destinatario });
    expect(esito.stato).toBe("da_mandare_a_mano");
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it("fuori dalle 24 ore con un modello approvato: riprova col modello e il testo su una riga", async () => {
    invoke.mockResolvedValueOnce({ data: null, error: erroreHttp({ code: "window_closed" }) }).mockResolvedValueOnce({ data: { success: true }, error: null });
    const esito = await inviaProgramma({ companyId: C, giorno: "2026-12-14", numero: meta, modello: { nome: "programma_giornata", lingua: "it" }, destinatario });
    expect(esito).toEqual({ stato: "inviato", conModello: true });
    const body = invoke.mock.calls[1][1].body;
    expect(body).toMatchObject({ type: "template", template: { name: "programma_giornata", language: "it", variables: { "1": "Ciao Marco, · domani alle 7:30 · in via Roma" } } });
  });
  it("senza telefono non chiama nessuno; un altro errore si riporta con il suo motivo", async () => {
    expect(await inviaProgramma({ companyId: C, giorno: "2026-12-14", numero: meta, modello: null, destinatario: { ...destinatario, telefono: null } })).toEqual({ stato: "senza_numero" });
    expect(invoke).not.toHaveBeenCalled();
    invoke.mockResolvedValue({ data: null, error: erroreHttp({ error: "Numero WhatsApp Locale non collegato" }) });
    expect(await inviaProgramma({ companyId: C, giorno: "2026-12-14", numero: { id: "l1", canale: "openwa", etichetta: "Locale" }, modello: null, destinatario }))
      .toEqual({ stato: "errore", motivo: "Numero WhatsApp Locale non collegato" });
  });
  it("la chiave cambia se cambia il programma, non se si preme due volte", async () => {
    const a = await chiaveInvio(C, "2026-12-14", "p1", "testo");
    expect(await chiaveInvio(C, "2026-12-14", "p1", "testo")).toBe(a);
    expect(await chiaveInvio(C, "2026-12-14", "p1", "testo cambiato")).not.toBe(a);
    expect(a.length).toBeLessThanOrEqual(200);
  });
  it("numeri e testo per il modello", () => {
    expect(numeroWhatsApp("+39 333 1234567")).toBe("393331234567");
    expect(numeroWhatsApp("0039 333 1234567")).toBe("393331234567");
    expect(numeroWhatsApp("123")).toBeNull();
    expect(testoPerModello("a\n\nb\tc    d")).toBe("a · b c d");
  });
  it("il programma di ciascuno porta il suo telefono e dice se ha l'app", () => {
    const persone = new Map([["m", { id: "m", nome: "Marco", cognome: "Rossi", telefono: "3331234567", haApp: false } as unknown as PersonaGiorno]]);
    const i = { id: "a", tipo: "commessa", orderId: "a", codice: "C-1", titolo: "Famiglia Colombo", indirizzo: "Via Roma 1", faseId: null, inizio: "07:30", fine: null, persone: ["m"], capoId: "m", mezzi: [], note: null } as Intervento;
    const [m] = messaggiPersonali({ giornata: { giorno: "2026-12-14", interventi: [i] }, titolo: "Lunedì 14 dicembre", personaDi: persone, mezzoDi: new Map<string, MezzoGiorno>() });
    expect(m).toMatchObject({ personaId: "m", nome: "Marco Rossi", telefono: "3331234567", haApp: false });
    expect(m.testo).toContain("Famiglia Colombo");
  });
});
