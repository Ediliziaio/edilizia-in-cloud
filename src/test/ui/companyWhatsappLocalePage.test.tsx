import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
const api = vi.hoisted(() => ({
  company: { id: "company-a", name: "Azienda A" },
  permissions: {
    isLoading: false,
    solaLettura: false,
    canViewCompanyWhatsappInbox: true,
    canManageCompanyWhatsappQueue: true,
    canSendCompanyWhatsapp: true,
    canViewMarketingContacts: true,
    canViewMarketing: true,
    canEditMarketing: true,
    canEditMarketingContacts: true,
    canViewSettingsIntegrations: true,
    canEditSettingsIntegrations: true,
    canViewAutomazioni: true,
    canViewMarketingAutomations: true,
  },
  status: {
    enabled: true,
    suspended: false,
    history_allowed: true,
    record_only: false,
    sessions: [{ state: "connected" }] as { state: string; purpose?: string }[],
  },
  error: false,
  refetch: vi.fn(),
}));
vi.mock(
  "@/contexts/AuthContext",
  () => ({ useAuth: () => ({ user: { id: "user-a" }, effectiveCompany: api.company }) }),
);
vi.mock(
  "@/hooks/usePermissions",
  () => ({ usePermissions: () => api.permissions }),
);
vi.mock(
  "@/hooks/useCompanyWhatsappLocale",
  () => ({
    useCompanyWhatsappLocale: () => ({
      data: api.status,
      isError: api.error,
      isLoading: false,
      isFetching: false,
      refetch: api.refetch,
    }),
  }),
);
vi.mock(
  "@/components/whatsapp-locale/CompanyWhatsappLocalePanel",
  () => ({
    default: (
      { companyId, canManage }: { companyId: string; canManage: boolean },
    ) => <div>Numero {companyId} gestione {String(canManage)}</div>,
  }),
);
vi.mock("@/components/whatsapp-locale/CompanyWhatsappLocaleInbox", () => ({
  default: function MockInbox(
    { companyId, canSend }: { companyId: string; canSend: boolean },
  ) {
    const [draft, setDraft] = useState("");
    return (
      <div>
        Inbox {companyId} invio {String(canSend)}
        <input
          aria-label="Bozza"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      </div>
    );
  },
}));
vi.mock(
  "@/components/whatsapp-locale/CompanyWhatsappLocaleQueue",
  () => ({
    CompanyWhatsappLocaleQueue: ({ companyId }: { companyId: string }) => (
      <div>Coda {companyId}</div>
    ),
  }),
);
vi.mock("@/pages/azienda/whatsapp/OperationalControlPage", () => ({
  default: ({ canale }: { canale?: string }) => <div>Regia {canale}</div>,
}));
vi.mock("@/components/whatsapp/AttivitaAiWhatsApp", () => ({
  default: () => <div>Attività AI del bot</div>,
}));
vi.mock("@/pages/azienda/whatsapp/AutomazioniBotPage", () => ({
  default: ({ canale }: { canale?: string }) => <div>Automazioni {canale}</div>,
}));
import CompanyWhatsappLocalePage from "@/pages/azienda/whatsapp/CompanyWhatsappLocalePage";
const view = (url = "/azienda/whatsapp-locale") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <CompanyWhatsappLocalePage />
    </MemoryRouter>,
  );
beforeEach(() => {
  api.company = { id: "company-a", name: "Azienda A" };
  Object.assign(api.permissions, {
    solaLettura: false,
    canViewCompanyWhatsappInbox: true,
    canManageCompanyWhatsappQueue: true,
    canSendCompanyWhatsapp: true,
  });
  Object.assign(api.status, {
    enabled: true,
    suspended: false,
    history_allowed: true,
    record_only: false,
  });
  api.error = false;
  api.refetch.mockClear();
});
afterEach(cleanup);
describe("Tenant WhatsApp QR Code workspace", () => {
  it("explains missing permissions without an empty tab bar or backend error", () => {
    Object.assign(api.permissions, {canViewCompanyWhatsappInbox: false, canManageCompanyWhatsappQueue: false, canViewSettingsIntegrations: false, canEditSettingsIntegrations: false});
    api.error = true;
    view();
    expect(screen.getByRole("status")).toHaveTextContent("Non hai i permessi");
    expect(screen.queryByRole("tablist")).toBeNull();
    Object.assign(api.permissions, {canViewSettingsIntegrations: true, canEditSettingsIntegrations: true});
  });
  it("groups inbox, queue and connection in a dedicated company page", () => {
    view();
    expect(screen.getByRole("heading", { name: "WhatsApp QR Code" }))
      .toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Numeri", "Conversazioni", "Regia", "Automazioni", "Attività AI", "Invii programmati",
    ]);
    expect(screen.getByText("Inbox company-a invio true")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "WhatsApp Business API" }))
      .toHaveAttribute("href", "/azienda/whatsapp");
  });
  it("does not infer global inbox or queue access from aggregate marketing permissions", () => {
    Object.assign(api.permissions, {
      canViewCompanyWhatsappInbox: false,
      canManageCompanyWhatsappQueue: false,
    });
    view();
    expect(screen.queryByRole("tab", { name: "Conversazioni" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Invii e automazioni" }))
      .toBeNull();
    expect(screen.getByText("Numero company-a gestione true"))
      .toBeInTheDocument();
  });
  it("opens the connection tab from a deep link", () => {
    view("/azienda/whatsapp-locale?tab=numeri");
    expect(screen.getByText("Numero company-a gestione true"))
      .toBeInTheDocument();
  });
  it("does not mount operational controls for an unauthorized company", () => {
    Object.assign(api.status, { enabled: false, history_allowed: false });
    view();
    expect(screen.getByText("WhatsApp QR Code non abilitato per questa azienda"))
      .toBeInTheDocument();
    expect(screen.queryByLabelText("Bozza")).toBeNull();
  });
  it("fails closed on unavailable backend and provides an explicit retry", () => {
    api.error = true;
    view();
    expect(screen.queryByLabelText("Bozza")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(api.refetch).toHaveBeenCalledOnce();
  });
  it("restricts assigned-record users to their native record actions", () => {
    api.status.record_only = true;
    view();
    expect(screen.queryByRole("tab", { name: "Conversazioni" })).toBeNull();
    expect(screen.queryByText("Coda company-a")).toBeNull();
    expect(screen.getByText(/dalle schede dei clienti/)).toBeInTheDocument();
  });
  it("keeps disabled history readable without allowing send", () => {
    api.status.enabled = false;
    view();
    expect(screen.getByText("Inbox company-a invio false")).toBeInTheDocument();
  });
  it("does not expose queue mutations or connection management for read-only staff", () => {
    api.permissions.solaLettura = true;
    view("/azienda/whatsapp-locale?tab=numeri");
    expect(screen.queryByRole("tab", { name: "Invii e automazioni" }))
      .toBeNull();
    expect(screen.getByText("Numero company-a gestione false"))
      .toBeInTheDocument();
  });
  it("shows the bot console on the Locale operational number, or explains how to get it", () => {
    view("/azienda/whatsapp-locale?tab=regia");
    expect(screen.getByText("Prima collega il numero dei cantieri")).toBeInTheDocument();
    api.status.sessions = [{ state: "connected", purpose: "operativo" }];
    cleanup();
    view("/azienda/whatsapp-locale?tab=regia");
    expect(screen.getByText("Regia openwa")).toBeInTheDocument();
    cleanup();
    view("/azienda/whatsapp-locale?tab=automazioni");
    expect(screen.getByText("Automazioni openwa")).toBeInTheDocument();
    api.status.sessions = [{ state: "connected" }];
  });
  it("shows the WhatsApp AI activity tab", () => {
    view("/azienda/whatsapp-locale?tab=attivita");
    expect(screen.getByText("Attività AI del bot")).toBeInTheDocument();
  });
  it("opens numbers first when nothing is connected, and keeps the old ?tab=numero link", () => {
    api.status.sessions = [{ state: "connecting" }];
    view();
    expect(screen.getByText("Numero company-a gestione true")).toBeInTheDocument();
    cleanup();
    api.status.sessions = [{ state: "connected" }];
    view("/azienda/whatsapp-locale?tab=numero");
    expect(screen.getByText("Numero company-a gestione true")).toBeInTheDocument();
  });
  it("remounts the workspace so drafts cannot follow a company switch", () => {
    const v = view();
    fireEvent.change(screen.getByLabelText("Bozza"), {
      target: { value: "Privato A" },
    });
    api.company = { id: "company-b", name: "Azienda B" };
    v.rerender(
      <MemoryRouter>
        <CompanyWhatsappLocalePage />
      </MemoryRouter>,
    );
    expect(screen.getByLabelText("Bozza")).toHaveValue("");
    expect(screen.getByText("Inbox company-b invio true")).toBeInTheDocument();
  });
});
