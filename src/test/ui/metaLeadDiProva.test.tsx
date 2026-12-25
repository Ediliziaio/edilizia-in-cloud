import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Integration } from "@/types/integrations";
import { leggiEsitoProva, risposteDiProva, LEAD_DI_PROVA_BASE, type ProvaInviata } from "@/components/integrations/leadDiProva";
import { azioneVersoIlContatto, eLeadDiProva } from "../../../supabase/functions/_shared/leadDiProva";

const { db, proxy, errore } = vi.hoisted(() => ({ db: { evento: null as unknown, registro: null as unknown }, proxy: vi.fn(), errore: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const b: Record<string, unknown> = { maybeSingle: async () => ({ data: tabella === "integration_audit_log" ? db.registro : db.evento, error: null as unknown }) };
  for (const m of ["select", "eq", "limit"]) b[m] = () => b;
  return b;
} } }));
vi.mock("sonner", () => ({ toast: { error: errore, success: vi.fn() } }));
import { ActivationStep } from "@/components/integrations/steps/ActivationStep";

afterEach(() => { cleanup(); proxy.mockReset(); errore.mockReset(); db.evento = null; db.registro = null; });

function apri() {
  const hook = { companyId: "az", selectedPages: [], assets: [], callProxy: proxy, forms: [{ form_id: "m1", form_name: "Tetto", status: "active" }] } as unknown as Parameters<typeof ActivationStep>[0]["hook"];
  function Prova() {
    const [prova, setProva] = useState<ProvaInviata | null>(null);
    return <ActivationStep hook={hook} integration={{ id: "i", status: "connected" } as Integration} prova={prova} onProva={setProva} />;
  }
  render(<QueryClientProvider client={new QueryClient()}><Prova /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Invia lead di test" }));
}

describe("Lead di prova: quello che vede l'utente", () => {
  it("risponde alle domande vere del modulo e dice quando è arrivato, col collegamento al contatto", async () => {
    proxy.mockImplementation(async (azione: string) => azione === "get-form-fields"
      ? { form: { questions: [{ key: "nome_e_cognome", label: "Nome e cognome", type: "CUSTOM" }, { key: "lavoro", label: "Che lavoro?", type: "CUSTOM", options: [{ key: "a", value: "Finestre" }] }] } }
      : { test_lead_id: "test_1" });
    db.registro = { entity_id: "contatto", metadata: { opportunity_id: "opp" } };
    apri();
    expect(await screen.findByText(/il contatto e l'opportunità sono nel CRM/)).toBeInTheDocument();
    expect(proxy).toHaveBeenLastCalledWith("send-test-lead", { form_id: "m1", test_data: { nome_e_cognome: "Mario Rossi (TEST)", lavoro: "Finestre" } });
    expect(screen.getByRole("link", { name: /Apri il contatto/ })).toHaveAttribute("href", "/azienda/marketing/contatti/contatto");
  });
  it("mentre aspetta non si può mandare due volte", async () => {
    proxy.mockResolvedValue({ test_lead_id: "test_1" });
    db.evento = { status: "pending", fail_count: 0 };
    apri();
    expect(await screen.findByText(/Prova inviata per «Tetto»/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Invia lead di test" })).toBeDisabled();
  });
  it("se l'invio non riesce lo dice in parole semplici", async () => {
    proxy.mockRejectedValue(new Error("Rate limit reached"));
    apri();
    await waitFor(() => expect(errore).toHaveBeenCalledWith("La prova non è partita. Riprova."));
  });
});

describe("Lead di prova: regole", () => {
  it("legge ogni esito", () => {
    expect(leggiEsitoProva({ status: "pending", fail_count: 0 }, null).stato).toBe("attesa");
    expect(leggiEsitoProva({ status: "pending", fail_count: 1 }, null).stato).toBe("problema");
    expect(leggiEsitoProva({ status: "processed", fail_count: 0 }, null).stato).toBe("scartato");
    expect(leggiEsitoProva(null, { entity_id: "c", metadata: { opportunity_error: "no" } })).toMatchObject({ stato: "arrivato", opportunitaMancata: true });
  });
  it("senza domande usa nome, email e telefono", () => {
    expect(risposteDiProva(undefined)).toEqual(LEAD_DI_PROVA_BASE);
    expect(risposteDiProva([{ key: "tel", label: "Numero di telefono", type: "CUSTOM" }]).tel).toBe(LEAD_DI_PROVA_BASE.phone_number);
  });
  it("le automazioni non scrivono al contatto finto, ma un collega avvisato per nome sì", () => {
    expect(eLeadDiProva("test_1_a")).toBe(true);
    expect(eLeadDiProva("1234567")).toBe(false);
    expect(eLeadDiProva(null)).toBe(false);
    for (const azione of ["send_email", "send_whatsapp", "send_sms", "call_with_ai_agent"]) expect(azioneVersoIlContatto(azione, {})).toBe(true);
    expect(azioneVersoIlContatto("send_email", { email_to: "ufficio@azienda.it" })).toBe(false);
    expect(azioneVersoIlContatto("send_email", { email_to: "{{contatto.email}}" })).toBe(true);
    expect(azioneVersoIlContatto("create_opportunity", {})).toBe(false);
    expect(azioneVersoIlContatto("send_notification", {})).toBe(false);
  });
  it("la coda non riusa i contatti nel cestino e un lead di prova non dà il consenso", () => {
    const coda = readFileSync("supabase/functions/meta-process-leads/index.ts", "utf8");
    expect(coda.match(/\.from\("marketing_contacts"\)\s+\.select\("id"\)\s+\.eq\("company_id", company_id\)\s+\.is\("deleted_at", null\)/g)).toHaveLength(4);
    expect(coda).toContain("if (payload.is_test) return null;");
    expect(readFileSync("supabase/functions/process-automation/index.ts", "utf8")).toContain("eLeadDiProva(contattoDiProva?.meta_lead_id)");
    expect(readFileSync("supabase/functions/meta-crm-conversion-sync/index.ts", "utf8")).toContain('reason: "lead_di_prova"');
  });
});
