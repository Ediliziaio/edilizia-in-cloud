// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DbMinimo, denoFinto } from "../helpers/edgeFinto";
const env = vi.hoisted(() => ({ db: null as unknown as DbMinimo, send: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => env.db }));
vi.mock(
  "../../../supabase/functions/_shared/withMetrics.ts",
  () => ({ serveConMetriche: (_: string, fn: unknown) => Reflect.get(globalThis, "Deno").serve(fn) }),
);
vi.mock("../../../supabase/functions/_shared/cronAuth.ts", () => ({ cronSecretValido: () => false }));
let tick: () => Promise<Response>;
beforeEach(async () => {
  vi.resetModules();
  env.db = new DbMinimo();
  env.db.rpcs.authorization_email_sequence_execution_check = () => true;
  env.db.tabelle.sequenze = [{
    id: "s",
    company_id: "a",
    attiva: true,
    modalita_invio: "automatico",
    step: [{ oggetto: "Test", corpo_template: "Salve", offset_giorni: 0 }],
  }];
  env.db.tabelle.sequenze_esecuzioni = [{
    id: "e",
    company_id: "a",
    sequenza_id: "s",
    created_by: "u",
    stato: "attiva",
    step_corrente: 0,
    prossimo_invio_at: "2020-01-01",
    ancora_at: "2020-01-01",
    updated_at: "2020-01-01",
    destinatario: "test@example.invalid",
  }];
  env.db.tabelle.email_oauth_connections = [{
    id: "c",
    company_id: "a",
    user_id: "u",
    status: "active",
  }];
  const d = denoFinto({ SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE_KEY: "test" });
  vi.stubGlobal("Deno", d.finto);
  vi.stubGlobal(
    "fetch",
    env.send.mockReset().mockImplementation(async () => Response.json({ ok: true })),
  );
  const path = "../../../supabase/functions/email-sequenze-tick/index.ts";
  await import(/* @vite-ignore */ path);
  tick = async () =>
    await d.gestore()!(
      new Request("https://example.invalid", {
        method: "POST",
        headers: { Authorization: "Bearer test" },
      }),
    );
});
afterEach(() => vi.unstubAllGlobals());
it("due esecuzioni concorrenti preparano una sola email", async () => {
  await Promise.all([tick(), tick()]);
  expect(env.send).toHaveBeenCalledOnce();
  expect(env.db.tabelle.email_outbox).toHaveLength(1);
  expect(env.db.tabelle.sequenze_esecuzioni[0].stato).toBe("completata");
});
it("modalità conferma crea una sola bozza", async () => {
  env.db.tabelle.sequenze[0].modalita_invio = "conferma";
  await Promise.all([tick(), tick()]);
  expect(env.send).not.toHaveBeenCalled();
  expect(env.db.tabelle.email_outbox).toHaveLength(1);
  expect(env.db.tabelle.sequenze_esecuzioni[0].stato).toBe("in_attesa_conferma");
});
it.each(["incerto", "timeout", "rifiuto", "vuoto"])("niente seconda copia dopo %s", async (motivo) => {
  env.send.mockImplementationOnce(async () => {
    if (motivo === "timeout") throw Error("timeout");
    return Response.json(
      motivo === "vuoto" ? {} : { ok: false, commercial_delivery_unknown: motivo === "incerto" },
      { status: 500 },
    );
  });
  await tick();
  await tick();
  expect(env.send).toHaveBeenCalledOnce();
  expect(env.db.tabelle.sequenze_esecuzioni[0].stato).toBe("in_pausa");
  expect(env.db.tabelle.sequenze_invii[0].stato).toBe("errore");
});
it.each(["assente", "disattivata", "altra azienda", "più mittenti"])(
  "non cambia casella se %s",
  async (motivo) => {
    const c = env.db.tabelle.email_oauth_connections[0];
    if (motivo === "assente") env.db.tabelle.sequenze[0].oauth_connection_id = "altra";
    if (motivo === "disattivata") c.status = "disabled";
    if (motivo === "altra azienda") c.company_id = "b";
    if (motivo === "più mittenti") env.db.tabelle.email_oauth_connections.push({ ...c, id: "c2" });
    await tick();
    expect(env.send).not.toHaveBeenCalled();
    expect(env.db.tabelle.sequenze_esecuzioni[0].stato).toBe("in_pausa");
  },
);
