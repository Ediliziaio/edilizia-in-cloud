import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "azienda-1" } }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-1" }));
vi.mock("@/contexts/BillingModeContext", () => ({ useBillingMode: () => ({ isNative: true }) }));
vi.mock("@/hooks/warehouse/useShipmentDDTPDF", () => ({ useShipmentDDTPDF: () => ({ generate: vi.fn() }) }));

import { CreaDdtDaUscitaDialog } from "@/components/warehouse/CreaDdtDaUscitaDialog";

const apri = (reso_fornitore: boolean) => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>
      <CreaDdtDaUscitaDialog uscita={{ id: "u1", numero: "U-1", destinatario_tipo: "libero", destinatario: "Fornitore", righe: 1, reso_fornitore }} onOpenChange={() => {}} />
    </MemoryRouter>
  </QueryClientProvider>,
);

describe("Bolla di un'uscita verso un fornitore (difetto 92)", () => {
  it("propone «Reso», non «Vendita»", () => {
    apri(true);
    expect(screen.getAllByRole("combobox").map((c) => c.textContent)).toContain("Reso");
    cleanup();
    apri(false);
    expect(screen.getAllByRole("combobox").map((c) => c.textContent)).toContain("Vendita");
  });
});
