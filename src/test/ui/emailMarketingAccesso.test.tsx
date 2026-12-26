import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import EmailMarketing from "@/pages/azienda/marketing/EmailMarketing";

const gate = vi.hoisted(() => ({
  allowed: false,
  isLoading: false,
  isError: false,
  retry: vi.fn(),
}));
vi.mock(
  "@/hooks/useMarketingDomainGate",
  () => ({ useMarketingDomainGate: () => gate }),
);
vi.mock(
  "@/contexts/AuthContext",
  () => ({ useAuth: () => ({ effectiveCompany: { id: "a" }, user: { id: "u" } }) }),
);
vi.mock(
  "@/hooks/useSubscriptionLimits",
  () => ({ useSubscriptionLimits: () => ({ isScopriPlan: false }) }),
);
vi.mock(
  "@/components/subscription/UpgradeScopriBanner",
  () => ({ UpgradeScopriWall: (): null => null }),
);
vi.mock(
  "@/components/marketing/ApiHealthBanner",
  () => ({ ApiHealthBanner: (): null => null }),
);
vi.mock(
  "@/components/email-marketing/EmailCreditsBanner",
  () => ({ EmailCreditsBanner: (): null => null }),
);
vi.mock(
  "@/components/email-marketing/EmailCampaignsTab",
  () => ({ EmailCampaignsTab: () => <div>Azioni invio</div> }),
);
vi.mock(
  "@/components/email-marketing/EmailStatsTab",
  () => ({ EmailStatsTab: () => <div>Report azienda</div> }),
);
vi.mock(
  "@/components/email-marketing/EmailTemplatesTab",
  () => ({ EmailTemplatesTab: () => <div>Editor modelli</div> }),
);
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
// I permessi di oggi, senza azioni configurate: le autorizzazioni vere devono dare lo stesso risultato di prima.
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, canViewMarketingEmail: true }) }));
vi.mock(
  "@/lib/campo/lingua/LinguaCampo",
  () => ({ useT: () => (s: string) => s }),
);
afterEach(() => {
  cleanup();
  gate.allowed = false;
  gate.isError = false;
});
function open(tab = "campagne") {
  render(
    <MemoryRouter initialEntries={["/?tab=" + tab]}>
      <EmailMarketing />
    </MemoryRouter>,
  );
}
it("senza dominio permette modelli e blocca campagne anche da link", () => {
  open();
  expect(screen.getByText("Editor modelli")).toBeTruthy();
  expect(screen.queryByText("Azioni invio")).toBeNull();
});
it("senza dominio mantiene lo storico", () => {
  open("statistiche");
  expect(screen.getByText("Report azienda")).toBeTruthy();
});
it("con dominio verificato apre le campagne", () => {
  gate.allowed = true;
  open();
  expect(screen.getByText("Azioni invio")).toBeTruthy();
});
it("errore verifica anche con cache positiva non mostra azioni", () => {
  gate.allowed = true;
  gate.isError = true;
  open();
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Azioni invio")).toBeNull();
});
