import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Announcements from "@/pages/admin/Announcements";
import { AnnouncementBanner } from "@/components/company/AnnouncementBanner";

const base = { content: "", type: "banner", target_status: "all", is_active: true, created_at: "2026-12-01T10:00:00Z", expires_at: null as string | null };
const demo = vi.hoisted(() => ({
  role: "super_admin", stato: "active" as string | undefined, righe: [] as Record<string, unknown>[],
  insert: vi.fn(), update: vi.fn(), salvato: { id: "x" } as { id: string } | null,
  successo: vi.fn(), errore: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: demo.successo, error: demo.errore } }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u" }, role: demo.role, effectiveCompany: demo.stato ? { status: demo.stato } : null }),
}));
vi.mock("@/hooks/useSuperAdminPermissions", () => ({ useSuperAdminPermissions: () => ({ permissions: { can_view_platform_stats: true } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      let soloAttivi = false;
      const q = {
        select: () => q, order: () => q, or: () => q, limit: () => q, range: () => q, abortSignal: () => q,
        eq: (colonna: string) => { if (colonna === "is_active") soloAttivi = true; return q; },
        insert: (riga: unknown) => { demo.insert(riga); return Promise.resolve({ error: null }); },
        update: (riga: unknown) => { demo.update(riga); return q; },
        delete: () => q,
        maybeSingle: () => Promise.resolve({ data: demo.salvato, error: null }),
        then: (ok: (r: unknown) => void) => Promise.resolve({
          data: tabella === "companies"
            ? [{ id: "1", status: "active" }, { id: "2", status: "trial" }, { id: "3", status: "expired" }]
            : demo.righe.filter((r) => !soloAttivi || r.is_active),
          error: null,
        }).then(ok),
      };
      return q;
    },
  },
}));

const nuovoClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const apri = (figlio: React.ReactNode, client = nuovoClient()) =>
  render(<QueryClientProvider client={client}>{figlio}</QueryClientProvider>);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  localStorage.clear();
  demo.role = "super_admin"; demo.stato = "active"; demo.salvato = { id: "x" }; demo.righe = [];
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("pagina admin e banner non si scambiano i dati: lo spento resta invisibile all'azienda", async () => {
  demo.righe = [{ ...base, id: "a", title: "In onda" }, { ...base, id: "b", title: "Bozza spenta", is_active: false }];
  const client = nuovoClient();
  apri(<Announcements />, client);
  expect(await screen.findByText("Bozza spenta")).toBeTruthy();
  cleanup();
  apri(<AnnouncementBanner />, client);
  expect(await screen.findByText("In onda")).toBeTruthy();
  expect(screen.queryByText("Bozza spenta")).toBeNull();
});

it("il banner rispetta destinatari e scadenza, e chi lo chiude non lo rivede", async () => {
  demo.righe = [
    { ...base, id: "a", title: "Per tutti" },
    { ...base, id: "b", title: "Per le prove", target_status: "trial" },
    { ...base, id: "c", title: "Scaduto", expires_at: "2000-01-01T00:00:00Z" },
  ];
  apri(<AnnouncementBanner />);
  await screen.findByText("Per tutti");
  expect(screen.queryByText("Per le prove")).toBeNull();
  expect(screen.queryByText("Scaduto")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Chiudi avviso" }));
  expect(screen.queryByText("Per tutti")).toBeNull();
  cleanup();
  demo.righe.push({ ...base, id: "d", title: "Nuovo" });
  apri(<AnnouncementBanner />);
  await screen.findByText("Nuovo");
  expect(screen.queryByText("Per tutti")).toBeNull();
});

it("modificare il titolo non sposta la scadenza, e dice quante aziende raggiunge", async () => {
  const scadenza = "2099-06-15T16:30:45.000Z";
  demo.righe = [{ ...base, id: "a", title: "Vecchio", expires_at: scadenza, target_status: "trial" }];
  apri(<Announcements />);
  fireEvent.click(await screen.findByRole("button", { name: "Modifica Vecchio" }));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText(/per 1 azienda\./)).toBeTruthy();
  fireEvent.change(within(dialog).getByLabelText("Titolo"), { target: { value: "Nuovo" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(demo.update).toHaveBeenCalledWith(expect.objectContaining({ title: "Nuovo", expires_at: scadenza })));
});

it("non pubblica un annuncio già scaduto", async () => {
  apri(<Announcements />);
  fireEvent.click(await screen.findByRole("button", { name: "Nuovo annuncio" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Titolo"), { target: { value: "Prova" } });
  fireEvent.change(within(dialog).getByLabelText("Scadenza (facoltativa)"), { target: { value: "2001-01-01T10:00" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Pubblica annuncio" }));
  expect(demo.errore).toHaveBeenCalled();
  expect(demo.insert).not.toHaveBeenCalled();
});

it("se il database non modifica nessuna riga non dice «aggiornato»", async () => {
  demo.righe = [{ ...base, id: "a", title: "Avviso" }];
  demo.salvato = null;
  apri(<Announcements />);
  fireEvent.click(await screen.findByRole("switch", { name: "In onda Avviso" }));
  const conferma = await screen.findByRole("alertdialog");
  // Prima di salvare si legge a chi va; finché non si conferma non parte niente.
  expect(await within(conferma).findByText(/3 aziende/)).toBeTruthy();
  expect(demo.update).not.toHaveBeenCalled();
  fireEvent.click(within(conferma).getByRole("button", { name: "Spegni" }));
  await waitFor(() => expect(demo.errore).toHaveBeenCalled());
  expect(demo.successo).not.toHaveBeenCalled();
});

it("chi non è super admin legge soltanto", async () => {
  demo.role = "platform_support";
  demo.righe = [{ ...base, id: "a", title: "Avviso" }];
  apri(<Announcements />);
  await screen.findByText("Avviso");
  expect(screen.queryByRole("button", { name: "Nuovo annuncio" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Modifica Avviso" })).toBeNull();
});
