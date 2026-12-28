/**
 * appuntamenti-promemoria, gestore vero con database finto (28/12/2026): conferma e «spostato» partono subito anche
 * per un appuntamento lontano. Prima aspettavano gli ultimi due giorni: un cliente confermato per oggi e poi spostato
 * al 12 gennaio restava due settimane con la data sbagliata.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DbFinto, denoFinto, type Riga } from "../helpers/dbFinto";

const condiviso = vi.hoisted(() => ({ client: null as unknown, email: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => condiviso.client }));
vi.mock("../../../supabase/functions/_shared/sendEmailUnified.ts", () => ({ sendEmailUnified: condiviso.email }));
vi.mock("../../../supabase/functions/_shared/openwaSend.ts", () => ({ sendOpenWaMessage: vi.fn(), OPENWA_PLATFORM_COMPANY_ID: "piattaforma" }));
vi.mock("../../../supabase/functions/_shared/centralinoWa.ts", () => ({ centralinoWhatsApp: async (): Promise<{ sent: number; review: number }> => ({ sent: 0, review: 0 }) }));
vi.mock("../../../supabase/functions/_shared/mittenteCalendario.ts", () => ({ opzioniMittenteCalendario: async (): Promise<Record<string, never>> => ({}) }));
vi.mock("../../../supabase/functions/_shared/withMetricsRapida.ts", () => ({
  serveConMetricheRapida: (_nome: string, gestore: (req: Request) => Promise<Response>): void => {
    (globalThis as unknown as { Deno: { serve(g: unknown): void } }).Deno.serve(gestore);
  },
}));

const FUNZIONE = "../../../supabase/functions/appuntamenti-promemoria/index";
const ADESSO = new Date("2026-12-28T16:27:00Z");
const appuntamento = (altro: Riga): Riga => ({
  id: "a1", company_id: "az", calendar_id: "cal", contact_id: "c1", status: "confermato", is_completed: false, title: "Presentazione",
  appointment_date: "2027-01-12", appointment_time: "17:10:00", booking_email: null, manage_token: null, meeting_url: null,
  created_at: "2026-12-28T16:20:00Z", conferma_inviata_at: null, riprogrammato_at: null, reminder_24h_at: null, reminder_1h_at: null, reminder_5m_at: null, ...altro,
});

async function giro(righe: Riga[], calendario: Riga = {}): Promise<DbFinto> {
  const db = new DbFinto({
    appointments: righe,
    marketing_calendars: [{ id: "cal", company_id: "az", name: "Videochiamata", duration_minutes: 30, messaggi_crm_dal: "2026-12-21T16:00:00Z", ...calendario }],
    marketing_contacts: [{ id: "c1", first_name: "Alberto", email: "cliente@prova.invalid", phone: null }],
  });
  condiviso.client = db.client;
  const finto = denoFinto({ SUPABASE_URL: "https://prova.invalid", SUPABASE_SERVICE_ROLE_KEY: "chiave-di-prova" });
  vi.stubGlobal("Deno", finto.deno);
  vi.resetModules();
  await import(/* @vite-ignore */ FUNZIONE);
  const risposta = await finto.gestore()(new Request("https://prova.invalid", { method: "POST", headers: { Authorization: "Bearer chiave-di-prova" } }));
  expect(await risposta.json()).toMatchObject({ errori: [] });
  expect(risposta.status).toBe(200);
  return db;
}
const oggetti = (): string[] => condiviso.email.mock.calls.map((c) => (c[0] as { subject: string }).subject);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(ADESSO);
  condiviso.email.mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("la conferma di un appuntamento lontano parte subito, con la data giusta", async () => {
  await giro([appuntamento({})]);
  expect(oggetti()).toEqual(["Appuntamento confermato: martedì 12 gennaio alle 17:10"]);
});

it("chi aveva ricevuto una data poi corretta riceve subito quella nuova, una volta sola", async () => {
  const db = await giro([appuntamento({ created_at: "2026-12-28T16:03:35Z", conferma_inviata_at: "2026-12-28T16:07:02Z", riprogrammato_at: "2026-12-28T16:23:44Z" })]);
  expect(condiviso.email).toHaveBeenCalledTimes(1);
  expect((condiviso.email.mock.calls[0][0] as { templateName: string }).templateName).toBe("appuntamento_spostato");
  expect(oggetti()[0]).toContain("12 gennaio");
  const riga = (db.client.from("appointments") as unknown as { select(c: string): PromiseLike<{ data: Riga[] }> }).select("*");
  expect((await riga).data[0]).toMatchObject({ riprogrammato_at: null });
});

it("un appuntamento lontano creato da più di un giorno aspetta gli ultimi due giorni, come prima", async () => {
  await giro([appuntamento({ created_at: "2026-12-22T09:32:00Z" })]);
  expect(condiviso.email).not.toHaveBeenCalled();
});

it("un calendario coi messaggi spenti, o accesi dopo la creazione, non scrive a nessuno", async () => {
  await giro([appuntamento({ riprogrammato_at: "2026-12-28T16:23:44Z" })], { messaggi_crm_dal: null });
  await giro([appuntamento({ riprogrammato_at: "2026-12-28T16:23:44Z" })], { messaggi_crm_dal: "2026-12-28T16:25:00Z" });
  expect(condiviso.email).not.toHaveBeenCalled();
});

it("un appuntamento vicino riceve ancora una sola conferma", async () => {
  await giro([appuntamento({ appointment_date: "2026-12-29", appointment_time: "22:00:00" })]);
  expect(oggetti()).toEqual(["Appuntamento confermato: martedì 29 dicembre alle 22:00"]);
});
