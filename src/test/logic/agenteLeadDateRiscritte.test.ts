/**
 * Il 27 e 28/12/2026 otto risposte dell'assistente non sono partite, tutte a lead che stavano
 * fissando la chiamata: da «ultima data 2027-01-11» il modello scriveva «sabato 11 gennaio»
 * (è lunedì) e il controllo delle date fermava il messaggio. E lo strumento cercava solo 7
 * giorni: agenda chiusa fino al 7 gennaio, libera l'8, «non c'è posto».
 */
import type { ShowroomAgenteLead } from "../../../supabase/functions/_shared/agenteLeadConfig";
import { describe, expect, it, vi } from "vitest";
import { conDateGiuste, richiestaDiCorrezione } from "../../../supabase/functions/lead-agente-whatsapp/giroStrumenti";
import { controllaDateRisposta } from "../../../supabase/functions/_shared/controlloDateRisposta";
import { senzaToken } from "../../../supabase/functions/_shared/senzaToken";

const slot = vi.hoisted(() => ({ liberi: {} as Record<string, string[]>, chiesti: [] as string[] }));
vi.mock("../../../supabase/functions/_shared/calendarioPrenotazione.ts", async (originale) => ({
  ...(await originale<Record<string, unknown>>()),
  slotLiberiCalendario: async (_a: unknown, _id: string, giorno: string) => {
    slot.chiesti.push(giorno);
    return { calendario: { name: "Calendario Giusy" }, slot: slot.liberi[giorno] ?? [] };
  },
}));
vi.mock("../../../supabase/functions/_shared/sendEmailUnified.ts", () => ({ sendEmailUnified: vi.fn() }));
const { trovaStrumento } = await import("../../../supabase/functions/lead-agente-whatsapp/strumenti");

function orari(liberi: Record<string, string[]>, args: Record<string, unknown> = {}) {
  slot.liberi = liberi;
  slot.chiesti = [];
  const righe: Record<string, unknown[]> = { marketing_calendar_availability: [{ calendar_id: "k" }], hr_festivita: [{ data: "2026-01-06", ricorrente: true }] };
  const from = (tab: string) => {
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => ok({ data: righe[tab] ?? [], error: null }) };
    for (const m of ["select", "eq", "in", "limit"]) q[m] = () => q;
    return q;
  };
  const config = { calendarioId: "k", giorniProposta: 7, soloFeriali: true, showroom: [] as ShowroomAgenteLead[] };
  const ctx = { admin: { from }, companyId: "c", contactId: "x", config, adesso: new Date("2026-12-28T09:00:00Z"), prenotazioniNelGiro: 0 };
  // deno-lint-ignore no-explicit-any
  return trovaStrumento("orari_liberi", config as any)!.handler(ctx as any, args);
}

const controlla = (t: string) => controllaDateRisposta(t, "2026-12-28", null);

describe("una data sbagliata si riscrive, non si tace", () => {
  it("il messaggio corretto parte", async () => {
    const riscrivi = vi.fn(async () => "Ho posto venerdì 8 gennaio alle 14:30, ti va bene?");
    const e = await conDateGiuste({ testo: "Ho posto fino a sabato 11 gennaio", controlla, riscrivi });
    expect(e).toEqual({ testo: "Ho posto venerdì 8 gennaio alle 14:30, ti va bene?", motivo: null, riscritto: true });
    expect(riscrivi.mock.calls[0]).toEqual(["Ho posto fino a sabato 11 gennaio", expect.stringContaining("lunedì")]);
  });

  it("un messaggio giusto non si tocca", async () => {
    const riscrivi = vi.fn();
    expect((await conDateGiuste({ testo: "Ci vediamo lunedì 11 gennaio", controlla, riscrivi })).motivo).toBeNull();
    expect(riscrivi).not.toHaveBeenCalled();
  });

  it("se è ancora sbagliato, vuoto o l'AI non risponde: non parte, e una volta sola", async () => {
    for (const r of [async () => "Allora domenica 11 gennaio", async () => "", async () => { throw new Error("402"); }]) {
      const riscrivi = vi.fn(r);
      expect((await conDateGiuste({ testo: "sabato 11 gennaio", controlla, riscrivi })).motivo).toBeTruthy();
      expect(riscrivi).toHaveBeenCalledTimes(1);
    }
  });

  it("la richiesta porta il motivo", () => expect(richiestaDiCorrezione("l'11 è lunedì")).toContain("l'11 è lunedì"));
});

it("il token di Meta non resta nel testo dell'errore", () => {
  const t = senzaToken(new TypeError("error sending request for url (https://graph.facebook.com/v1/1?access_token=EAAsegreto123&fields=id)"));
  expect(t).not.toContain("segreto");
  expect(t).toContain("access_token=***&fields=id");
});

describe("orari_liberi arriva fino all'ultima data prenotabile", () => {
  it("il caso del 28/12: chiuso fino al 7 gennaio, trova l'8", async () => {
    const r = await orari({ "2027-01-08": ["13:30", "14:00"] }, { fascia: "pomeriggio" });
    expect(r.giorni).toEqual([{ data: "2027-01-08", giorno: "venerdì 8 gennaio 2027", orari: ["13:30", "14:00"], orari_totali: 2 }]);
    expect(slot.chiesti).not.toContain("2027-01-06"); // festa
  });
  it("con posto nella prima settimana non cerca oltre", async () => {
    await orari({ "2026-12-29": ["10:00"] });
    expect(slot.chiesti.at(-1)! <= "2027-01-03").toBe(true);
  });
  it("tutto pieno: si ferma al limite e dice la data col giorno giusto", async () => {
    const r = await orari({});
    expect(slot.chiesti.at(-1)).toBe("2027-01-11");
    expect(r.ultima_data_prenotabile).toBe("lunedì 11 gennaio 2027");
    expect(r.nota).toContain("passa_a_operatore");
  });
  it("partendo da una data lontana non propone giorni che poi non si prenotano", async () => {
    const r = await orari({ "2027-01-12": ["10:00"] }, { giorno: "2027-01-08" });
    expect(r.giorni).toEqual([]);
  });
});
