import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({
  status: {
    enabled: true,
    suspended: false,
    preferred_provider: "meta",
    sessions: [],
  } as any,
  refetch: vi.fn(async () => {}),
  invoke: vi.fn(async () => ({})),
}));
vi.mock(
  "@/hooks/useCompanyWhatsappLocale",
  () => ({
    useCompanyWhatsappLocale: () => ({
      data: api.status,
      refetch: api.refetch,
      isLoading: false,
    }),
    companyWaInvoke: api.invoke,
  }),
);
vi.mock(
  "qrcode",
  () => ({
    default: { toDataURL: vi.fn(async () => "data:image/png;base64,dGVzdA==") },
  }),
);
import CompanyWhatsappLocalePanel from "@/components/whatsapp-locale/CompanyWhatsappLocalePanel";
afterEach(cleanup);
beforeEach(() => {
  api.status = {
    enabled: true,
    suspended: false,
    preferred_provider: "meta",
    sessions: [],
  };
  api.invoke.mockReset();
  api.invoke.mockResolvedValue({});
  api.refetch.mockClear();
});
describe("Company WhatsApp UI", () => {
  it("does not render the integration for an unauthorized company", () => {
    api.status.enabled = false;
    render(<CompanyWhatsappLocalePanel companyId="a" canManage />);
    expect(screen.queryByText("WhatsApp Locale")).toBeNull();
  });
  it("shows connection state but no session controls to read-only users", () => {
    render(<CompanyWhatsappLocalePanel companyId="a" canManage={false} />);
    expect(screen.getByText("Abilitato, nessun account collegato"))
      .toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Collega WhatsApp" }))
      .toBeNull();
  });
  it("starts pairing without claiming a successful connection", async () => {
    render(<CompanyWhatsappLocalePanel companyId="a" canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Collega WhatsApp" }));
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith(
        "connect",
        "a",
        expect.any(Object),
      )
    );
    expect(screen.queryByText(/^Connesso$/)).toBeNull();
    expect(screen.getByText(/Apri WhatsApp sullo smartphone/))
      .toBeInTheDocument();
  });
  it("displays the number only after the backend confirms connected", () => {
    api.status.sessions = [{
      id: "s",
      state: "connected",
      phone: "393331234567",
      last_connected_at: "2026-12-01T10:00:00Z",
    }];
    render(<CompanyWhatsappLocalePanel companyId="a" canManage />);
    expect(screen.getByText("Connesso")).toBeInTheDocument();
    expect(screen.getByText("Numero: +393331234567")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Invia prova" }))
      .toBeInTheDocument();
  });
  it("writes an explicit provider preference without fallback", async () => {
    render(<CompanyWhatsappLocalePanel companyId="a" canManage />);
    fireEvent.change(
      screen.getByLabelText("Provider preferito nei nuovi messaggi del CRM"),
      { target: { value: "openwa" } },
    );
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith(
        "set_provider",
        "a",
        expect.objectContaining({ provider: "openwa" }),
      )
    );
  });
  it("polls QR and status and removes the QR when connected", async () => {
    api.status.sessions = [{ id: "s", state: "connecting" }];
    api.invoke.mockImplementation(async (action: string) =>
      action === "refresh"
        ? { state: "connecting" }
        : action === "qr"
        ? { qr: "pairing-data" }
        : {}
    );
    const view = render(<CompanyWhatsappLocalePanel companyId="a" canManage />);
    fireEvent.click(
      screen.getByRole("button", { name: "Ricollega / rigenera QR" }),
    );
    await waitFor(() =>
      expect(screen.getByAltText("QR Code per collegare WhatsApp dell’azienda"))
        .toBeInTheDocument()
    );
    view.unmount();
    api.status = { enabled: true, sessions: [] };
    render(<CompanyWhatsappLocalePanel key="b" companyId="b" canManage />);
    expect(screen.queryByAltText("QR Code per collegare WhatsApp dell’azienda"))
      .toBeNull();
    expect(screen.queryByText(/Attendo il QR/)).toBeNull();
  });
});
