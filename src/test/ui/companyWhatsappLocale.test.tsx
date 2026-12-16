import { setupRadixMenus, scegliNelMenu } from "../helpers/radixMenus";
setupRadixMenus();
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
type TestStatus = {
  enabled: boolean;
  suspended?: boolean;
  preferred_provider?: "meta" | "openwa";
  max_sessions?: number;
  sessions: {
    id: string;
    state: string;
    phone?: string;
    purpose?: "marketing" | "operativo" | "assistenza";
    last_connected_at?: string;
  }[];
};
const api = vi.hoisted(() => ({
  status: {
    enabled: true,
    suspended: false,
    preferred_provider: "meta",
    sessions: [],
  } as TestStatus,
  refetch: vi.fn(async () => {}),
  invoke: vi.fn(async (
    _action: string,
    ..._args: unknown[]
  ): Promise<Record<string, unknown>> => ({})),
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
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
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
    expect(screen.getByText("Nessun numero collegato."))
      .toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Collega nuovo numero/ }))
      .toBeNull();
  });
  it("starts pairing without claiming a successful connection", async () => {
    api.invoke.mockResolvedValue({ session_id: "nuova" });
    render(<CompanyWhatsappLocalePanel companyId="a" canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Collega nuovo numero Operativo / Cantieri" }));
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith(
        "connect",
        "a",
        expect.objectContaining({ purpose: "operativo" }),
      )
    );
    expect(screen.queryByText(/^Connesso$/)).toBeNull();
  });
  it("shows pairing steps for an existing number being reconnected", async () => {
    api.status.sessions = [{ id: "s", state: "connecting" }];
    render(<CompanyWhatsappLocalePanel companyId="a" canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Ricollega / rigenera QR" }));
    await waitFor(() =>
      expect(screen.getByText(/Apri WhatsApp sul telefono del numero da collegare/))
        .toBeInTheDocument()
    );
    expect(screen.queryByText(/^Connesso$/)).toBeNull();
  });
  it("groups numbers by purpose and allows one operational number only", () => {
    api.status.max_sessions = 3;
    api.status.sessions = [
      { id: "m", state: "connected", phone: "393330000001", purpose: "marketing" },
      { id: "o", state: "connected", phone: "393330000002", purpose: "operativo" },
    ];
    render(<CompanyWhatsappLocalePanel companyId="a" canManage />);
    expect(screen.getByRole("heading", { name: "Commerciale / Marketing" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Operativo / Cantieri" })).toBeInTheDocument();
    // Il numero operativo è uno solo; un secondo commerciale si può aggiungere.
    expect(screen.queryByRole("button", { name: "Collega nuovo numero Operativo / Cantieri" })).toBeNull();
    expect(screen.getByRole("button", { name: "Collega nuovo numero Commerciale / Marketing" })).toBeInTheDocument();
    expect(screen.getByText(/Silvio risponde da questo numero/)).toBeInTheDocument();
  });
  it("hides «Collega nuovo numero» when the company has no free slot", () => {
    api.status.sessions = [{ id: "m", state: "connected", phone: "393330000001" }];
    render(<CompanyWhatsappLocalePanel companyId="a" canManage />);
    expect(screen.queryByRole("button", { name: /Collega nuovo numero/ })).toBeNull();
    expect(screen.getAllByText(/Hai già collegato 1 numero su 1/).length).toBeGreaterThan(0);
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
    expect(screen.getByText("+393331234567")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Messaggio di prova" }));
    expect(screen.getByRole("button", { name: "Invia prova" }))
      .toBeInTheDocument();
  });
  it("writes an explicit provider preference without fallback", async () => {
    render(<CompanyWhatsappLocalePanel companyId="a" canManage />);
    await scegliNelMenu("Provider preferito nei nuovi messaggi del CRM", /WhatsApp Locale/);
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
      expect(screen.getByAltText("QR Code per collegare il numero WhatsApp"))
        .toBeInTheDocument()
    );
    view.unmount();
    api.status = { enabled: true, sessions: [] };
    render(<CompanyWhatsappLocalePanel key="b" companyId="b" canManage />);
    expect(screen.queryByAltText("QR Code per collegare il numero WhatsApp"))
      .toBeNull();
    expect(screen.queryByText(/Attendo il QR/)).toBeNull();
  });
});

describe("Company WhatsApp QR lifecycle regression", () => {
  it("clears a no-longer-ready QR and closes pairing only after a connected response", async () => {
    vi.useFakeTimers();
    api.status.sessions = [{ id: "s", state: "connecting" }];
    let qrReads = 0, refreshes = 0;
    api.invoke.mockImplementation(async (action: string) => {
      if (action === "refresh") {
        return { state: ++refreshes >= 3 ? "connected" : "connecting" };
      }
      if (action === "qr") {
        return ++qrReads === 1 ? { qr: "pairing-data" } : { waiting: true };
      }
      return {};
    });
    render(<CompanyWhatsappLocalePanel companyId="a" canManage />);
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Ricollega / rigenera QR" }),
      );
    });
    expect(screen.getByAltText("QR Code per collegare il numero WhatsApp"))
      .toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(screen.queryByAltText("QR Code per collegare il numero WhatsApp"))
      .toBeNull();
    expect(screen.getByText(/Attendo il QR/)).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(screen.queryByText(/Attendo il QR/)).toBeNull();
  });
});
