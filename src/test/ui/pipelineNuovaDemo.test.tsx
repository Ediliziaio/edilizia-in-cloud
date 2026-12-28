import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { PipelinesConfig } from "@/components/settings/PipelinesConfig";

// Difetto 81: nelle aziende Demo l'interfaccia dà per accesi gli accessi avanzati, il server no.
const stato = vi.hoisted(() => ({ sulServer: false, rpc: [] as string[], inserite: [] as string[] }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditSettingsCustomization: true, isLoading: false, isAdmin: true }) }));
vi.mock("@/hooks/useFeatureFlags", () => ({ useFeatureFlags: () => ({ isFeatureEnabled: () => true }) }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [] as unknown[] }) }));
vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string) => {
    const q: unknown = new Proxy({}, {
      get(_t, m: string) {
        if (m === "then") return (ok: (v: unknown) => unknown) => Promise.resolve({ data: [] as unknown[], error: null as null, count: 0 }).then(ok);
        return () => {
          if (m === "insert") stato.inserite.push(tabella);
          if (m === "single") return Promise.resolve({ data: { id: "nuova" }, error: null as null });
          return q;
        };
      },
    });
    return q;
  };
  return { supabase: { from: catena, rpc: async (nome: string) => { stato.rpc.push(nome); return { data: nome === "commercial_feature_enabled" ? stato.sulServer : null, error: null as null }; } } };
});
afterEach(() => { cleanup(); stato.rpc.length = 0; stato.inserite.length = 0; });

it.each([false, true])("«Crea» segue il server (accessi avanzati: %s)", async (sulServer) => {
  stato.sulServer = sulServer;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PipelinesConfig /></QueryClientProvider>);
  fireEvent.click((await screen.findAllByRole("button", { name: /Nuova pipeline|Crea la prima|Crea pipeline/ }))[0]);
  fireEvent.change((await screen.findAllByRole("textbox"))[0], { target: { value: "Prova" } });
  fireEvent.click(await screen.findByRole("button", { name: /^Crea( pipeline)?$/ }));
  await vi.waitFor(() => {
    if (sulServer) expect(stato.rpc).toContain("commercial_create_pipeline");
    else expect(stato.inserite).toContain("marketing_pipelines");
  });
  if (!sulServer) expect(stato.rpc).not.toContain("commercial_create_pipeline");
  else expect(stato.inserite).not.toContain("marketing_pipelines");
});
