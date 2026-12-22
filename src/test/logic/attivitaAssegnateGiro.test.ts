/** Il giro vero di system-emails-tick sulle attività assegnate, con database e invii finti (22/12/2026). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbFinto, denoFinto, type Riga } from "../helpers/dbFinto";

interface Invio { to: string; subject: string; html: string; viaMarketingProvider?: boolean; templateName?: string }
const condiviso = vi.hoisted(() => ({ client: null as unknown, invii: [] as unknown[], esito: { ok: true, status: 200 } }));

vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => condiviso.client }));
vi.mock("../../../supabase/functions/_shared/cronAuth.ts", () => ({ cronSecretValido: () => true }));
vi.mock("../../../supabase/functions/_shared/getPlatformSetting.ts", () => ({ getPlatformSetting: async () => "https://app.example" }));
vi.mock("../../../supabase/functions/_shared/systemEmail.ts", () => ({ getCompanyAdminContact: async (): Promise<unknown> => null }));
vi.mock("../../../supabase/functions/_shared/renderTemplate.ts", () => ({
  renderEmailTemplate: async (a: { props: { taskName: string } }) => ({ subject: `singola: ${a.props.taskName}`, html: "<p></p>", text: "" }),
  loadBranding: async () => ({ footerText: "" }),
}));
vi.mock("../../../supabase/functions/_shared/sendEmailUnified.ts", () => ({
  sendEmailUnified: async (a: unknown) => { condiviso.invii.push(a); return condiviso.esito; },
}));

const ORA = new Date().toISOString();
const DOMANI = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const attivita = (id: string, p: Riga = {}): Riga => ({
  id, title: `Chiama ${id}`, due_date: DOMANI, company_id: "az1", created_by: "capo", assigned_to: "luca",
  status: "da_fare", created_at: ORA, updated_at: ORA, ...p,
});
const invii = () => condiviso.invii as Invio[];

function prepara(righe: Riga[]): DbFinto {
  const db = new DbFinto({
    tasks: righe,
    profiles: [
      { id: "luca", first_name: "Luca", last_name: "C" },
      { id: "sara", first_name: "Sara", last_name: "B" },
      { id: "capo", first_name: "Anna", last_name: "Verdi" },
    ],
    system_email_sends: [],
  });
  condiviso.client = {
    ...db.client,
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@esempio.it` } } }) } },
  };
  return db;
}

async function giro(): Promise<{ task_assigned: number; errors: string[] }> {
  vi.resetModules();
  const finto = denoFinto({ SUPABASE_URL: "https://x", SUPABASE_SERVICE_ROLE_KEY: "k" });
  vi.stubGlobal("Deno", finto.deno);
  const percorso = "../../../supabase/functions/system-emails-tick/index.ts";
  await import(/* @vite-ignore */ percorso);
  const risposta = await finto.gestore()(new Request("https://x/system-emails-tick", { method: "POST" }));
  return await risposta.json() as { task_assigned: number; errors: string[] };
}

beforeEach(() => {
  condiviso.invii = [];
  condiviso.esito = { ok: true, status: 200 };
});
afterEach(() => vi.unstubAllGlobals());

describe("giro orario delle attività assegnate", () => {
  it("un import di 120 attività: una email a persona, da Elastic, e il giro dopo niente", async () => {
    const db = prepara([
      ...Array.from({ length: 119 }, (_, i) => attivita(`t${i}`)),
      attivita("m1", { assigned_to: "sara" }),
      attivita("vecchia", { due_date: "2024-11-04" }),
    ]);
    const primo = await giro();
    expect(primo.errors).toEqual([]);
    expect(invii().map((i) => [i.to, i.subject, i.viaMarketingProvider, i.templateName])).toEqual([
      ["luca@esempio.it", "119 nuove attività da Anna Verdi", true, "task_assigned"],
      ["sara@esempio.it", "singola: Chiama m1", true, "task_assigned"],
    ]);
    expect(db.righe("system_email_sends")).toHaveLength(120);

    expect((await giro()).task_assigned).toBe(0);
    expect(invii()).toHaveLength(2);
  });

  it("le attività già annunciate non si ripetono: parte solo la nuova", async () => {
    const db = prepara([attivita("a"), attivita("b")]);
    db.righe("system_email_sends").push({ id: "s1", email_key: "task_assigned", ref_id: "a:luca" });
    await giro();
    expect(invii().map((i) => i.subject)).toEqual(["singola: Chiama b"]);
  });

  it("se il provider rifiuta, il guard si toglie e il giro dopo ritenta con le stesse", async () => {
    const db = prepara(Array.from({ length: 70 }, (_, i) => attivita(`t${i}`)));
    condiviso.esito = { ok: false, status: 429 };
    expect((await giro()).errors).toHaveLength(1);
    expect(db.righe("system_email_sends")).toEqual([]);
    condiviso.esito = { ok: true, status: 200 };
    await giro();
    expect(invii().map((i) => i.subject)).toEqual(["70 nuove attività da Anna Verdi", "70 nuove attività da Anna Verdi"]);
  });
});
