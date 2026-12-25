// Il promemoria del rapportino scrive a chi è davvero in cantiere, anche senza account (25/12/2026).
// Prima leggeva solo le assegnazioni dirette: le squadre delle commesse e chi non ha l'account restavano fuori.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbMinimo } from "../helpers/edgeFinto";

type Gestore = (req: Request) => Promise<Response>;
const m = vi.hoisted(() => ({ db: null as unknown, gestore: null as null | ((req: Request) => Promise<Response>) }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => m.db }));
vi.mock("../../../supabase/functions/_shared/withMetricsRapida.ts", () => ({
  serveConMetricheRapida: (_nome: string, gestore: Gestore) => { m.gestore = gestore; },
}));

// Percorso in una costante: la funzione è codice Deno e non deve entrare nel controllo dei tipi dell'app.
const FUNZIONE = "../../../supabase/functions/whatsapp-operational-reminders/index.ts";
const C = "azienda";
const invii: Array<{ to: string; text: string; idempotency_key: string }> = [];
let db: DbMinimo;
const dip = (id: string, nome: string, phone: string | null, user_id: string | null = null) =>
  ({ id, company_id: C, user_id, first_name: nome, last_name: "Demo", phone, phone_whatsapp: null as string | null, is_active: true });
const commessa = (id: string) => ({ id, company_id: C, order_code: id.toUpperCase(), description: "Posa", status: "in_corso", deleted_at: null as string | null, work_start_date: null as string | null, work_end_date: null as string | null });
const inviato = (order_id: string, employee_id: string) => ({ company_id: C, user_id: null as string | null, order_id, data_lavoro: "2026-12-09", stato: "inviato",
  source: "whatsapp", annullato_at: null as string | null, presenze: [{ employee_id, ore: 8 }], ufficio_employee_id: null as string | null, lavoro_completato: false, firma_cliente_url: null as string | null });
async function lancia() {
  const r = await m.gestore!(new Request("http://localhost/x", { method: "POST", headers: { Authorization: "Bearer servizio" }, body: JSON.stringify({ force: true }) }));
  return await r.json() as { sent: number; skipped: number; failed: number };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T17:00:00Z")); // mercoledì
  invii.length = 0;
  vi.stubGlobal("Deno", { env: { get: (k: string) => ({ SUPABASE_SERVICE_ROLE_KEY: "servizio", SUPABASE_URL: "http://db" } as Record<string, string>)[k] } });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => { invii.push(JSON.parse(init.body)); return new Response("{}", { status: 200 }); }));
  db = new DbMinimo(); m.db = db;
  db.tabelle.ai_whatsapp_numbers = [{ id: "n1", company_id: C, purpose: "bot_operativo", deleted_at: null, operational_settings: { daily_rapportino_enabled: true, daily_rapportino_time: "18:00" } }];
  db.tabelle.employees = [dip("e1", "Mario", "3331234501")];
  db.tabelle.orders = [commessa("o1"), commessa("o2")];
  if (!m.gestore) await import(/* @vite-ignore */ FUNZIONE);
}, 60_000);
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("promemoria del rapportino", () => {
  it("scrive a chi è in squadra sulla fase di oggi e non ha l'account, una volta sola", async () => {
    db.tabelle.order_work_phases = [{ id: "f1", company_id: C, order_id: "o1", name: "Massetto", start_date: "2026-12-08", end_date: null, status: "in_corso" }];
    db.tabelle.order_employees = [{ employee_id: "e1", order_id: "o1", phase_id: "f1" }];
    expect(await lancia()).toMatchObject({ sent: 1, failed: 0 });
    expect(invii[0]).toMatchObject({ to: "393331234501", text: expect.stringContaining("O1") });
    expect(db.tabelle.wa_operational_reminder_log).toMatchObject([{ employee_user_id: null, phone: "393331234501", status: "sent" }]);
    expect(await lancia()).toMatchObject({ sent: 0 });
    expect(invii).toHaveLength(1);
  });

  it("in squadra sulla commessa senza una fase: un solo messaggio anche con due cantieri", async () => {
    db.tabelle.order_employees = [{ employee_id: "e1", order_id: "o1", phase_id: null }, { employee_id: "e1", order_id: "o2", phase_id: null }];
    expect(await lancia()).toMatchObject({ sent: 1 });
    expect(invii[0].text).toMatch(/O1.* o O2/);
  });

  it("senza un giorno preciso basta un rapportino qualsiasi, e di domenica non si scrive", async () => {
    db.tabelle.order_employees = [{ employee_id: "e1", order_id: "o1", phase_id: null }, { employee_id: "e1", order_id: "o2", phase_id: null }];
    db.tabelle.campo_rapportini = [inviato("o2", "e1")];
    expect(await lancia()).toMatchObject({ sent: 0 });
    db.tabelle.campo_rapportini = [];
    vi.setSystemTime(new Date("2026-12-13T17:00:00Z"));
    expect(await lancia()).toMatchObject({ sent: 0 });
  });

  it("con due cantieri pianificati chiede solo quello che manca", async () => {
    db.tabelle.order_work_phases = ["o1", "o2"].map((o) => ({ id: `f-${o}`, company_id: C, order_id: o, name: "Posa", start_date: "2026-12-08", end_date: null as string | null, status: "in_corso" }));
    db.tabelle.order_employees = ["o1", "o2"].map((o) => ({ employee_id: "e1", order_id: o, phase_id: `f-${o}` }));
    db.tabelle.campo_rapportini = [inviato("o1", "e1")];
    expect(await lancia()).toMatchObject({ sent: 1 });
    expect(invii[0].text).toContain("O2");
    expect(invii[0].text).not.toContain("O1");
  });

  it("non scrive a chi non ha il telefono, con numero condiviso, sospeso, o se è accesa la routine della sera", async () => {
    db.tabelle.order_employees = [{ employee_id: "e1", order_id: "o1", phase_id: null }];
    db.tabelle.employees = [dip("e1", "Mario", null)];
    expect((await lancia()).sent).toBe(0);
    db.tabelle.employees = [dip("e1", "Mario", "3331234501"), dip("e2", "Luca", "3331234501")];
    expect((await lancia()).sent).toBe(0);
    db.tabelle.employees = [dip("e1", "Mario", "3331234501")];
    db.tabelle.wa_personale_accessi = [{ company_id: C, soggetto: "e:e1", modo: "sospeso" }];
    expect((await lancia()).sent).toBe(0);
    db.tabelle.wa_personale_accessi = [];
    db.tabelle.bot_routine = [{ id: "r", company_id: C, wa_number_id: "n1", tipo: "rapportino_sera", attiva: true }];
    expect((await lancia()).sent).toBe(0);
    db.tabelle.bot_routine = [];
    expect((await lancia()).sent).toBe(1);
  });

  it("se i rapportini non si leggono non scrive a nessuno", async () => {
    db.tabelle.order_employees = [{ employee_id: "e1", order_id: "o1", phase_id: null }];
    const vera = db.from.bind(db);
    m.db = { rpc: db.rpc.bind(db), from: (t: string) => {
      if (t !== "campo_rapportini") return vera(t);
      const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => ok({ data: null, error: { message: "guasto" } }) };
      for (const k of ["select", "eq", "is", "in"]) q[k] = () => q;
      return q;
    } };
    expect(await lancia()).toMatchObject({ sent: 0, failed: 1 });
    expect(invii).toHaveLength(0);
  });
});
