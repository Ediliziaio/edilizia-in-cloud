import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const s = vi.hoisted(() => ({ admin: true, creata: "", controlli: {} as Record<string, boolean>, stretto: false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az", created_at: s.creata }, user: { id: "u" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: s.admin, isLoading: false }) }));
vi.mock("@/hooks/useOnboardingAutoComplete", () => ({ useOnboardingAutoComplete: () => ({ controlli: s.controlli, inLettura: false }) }));
vi.mock("@/hooks/useSubscriptionLimits", () => ({ useSubscriptionLimits: () => ({ isModuleEnabled: () => true, isLoading: false }) }));
vi.mock("@/hooks/useFeatureFlags", () => ({ useFeatureFlags: () => ({ getFeatureAccessLevel: () => "full", isLoading: false }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => s.stretto }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) q[m] = () => q;
  q.maybeSingle = async () => ({ data: null as unknown });
  q.then = (ok: (v: unknown) => void) => ok({ data: [] });
  return { supabase: { from: () => q } };
});
import { OnboardingChecklist } from "@/components/onboarding/OnboardingChecklist";

const apri = (via = "/azienda/attivita") => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[via]}><OnboardingChecklist /></MemoryRouter></QueryClientProvider>);

describe("guida «Primi passi»", () => {
  beforeEach(() => { localStorage.clear(); Object.assign(s, { admin: true, creata: new Date().toISOString(), controlli: {}, stretto: false }); });

  it("propone un solo passo, quello che viene adesso", async () => {
    s.controlli = { has_company_profile: true };
    apri();
    expect(await screen.findByRole("link", { name: "Aggiungi un cliente" })).toHaveAttribute("href", "/azienda/clienti/nuovo");
    expect(screen.getByText("1 di 5 fatti")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Crea la commessa" })).toBeNull();
  });

  it("si chiude, resta chiusa, e si riapre dalle Impostazioni", async () => {
    const prima = apri();
    fireEvent.click(await screen.findByRole("button", { name: "Chiudi la guida" }));
    expect(screen.queryByRole("region", { name: "Primi passi" })).toBeNull();
    prima.unmount();
    const dopo = apri();
    expect(screen.queryByRole("region", { name: "Primi passi" })).toBeNull();
    dopo.unmount();
    apri("/azienda/attivita?tab=attivita&guida=1");
    expect(await screen.findByRole("region", { name: "Primi passi" })).toBeInTheDocument();
  });

  it("da telefono è una riga sola che si apre", async () => {
    s.stretto = true;
    apri();
    const riga = await screen.findByRole("button", { expanded: false });
    expect(riga).toHaveTextContent("Adesso: Dati dell'azienda");
    fireEvent.click(riga);
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
  });

  it.each([["chi non è amministratore", { admin: false }], ["un'azienda avviata", { creata: "2024-01-01T00:00:00Z" }]])("non si mostra a %s", (_, come) => {
    Object.assign(s, come);
    apri();
    expect(screen.queryByRole("region", { name: "Primi passi" })).toBeNull();
  });
});
