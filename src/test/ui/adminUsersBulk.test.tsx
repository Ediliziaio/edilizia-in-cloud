import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import UsersList from "@/pages/admin/UsersList";
import { eseguiInsieme, type AdminUserRow } from "@/hooks/superadmin/useAdminUsers";
import { motivoEsclusione } from "@/lib/admin/userDirectory";

const qa = vi.hoisted(() => ({ ruolo: "super_admin", telefono: false, righe: [] as unknown[], blocco: vi.fn(), invoke: vi.fn(), copia: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/velocity/sentry", () => ({ captureVelocityError: vi.fn() }));
vi.mock("@/components/admin/users/copiaTesto", () => ({ copiaTesto: qa.copia }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => qa.telefono }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" }, role: qa.ruolo, profile: null as unknown, refreshAuth: vi.fn() }) }));
vi.mock("@/hooks/superadmin/useCompanyGroups", () => ({ useCompanyGroups: () => ({ data: [] as unknown[] }), useAccountsOverview: () => ({ data: undefined as unknown }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async (nome: string, p: Record<string, unknown>) => {
    if (nome === "admin_set_user_blocked") return qa.blocco(p);
    const righe = (qa.righe as AdminUserRow[]).filter((u) => p.p_stato !== "attivi" || !u.bloccato);
    return { data: righe.map((r) => ({ ...r, totale: righe.length })), error: null };
  },
  functions: { invoke: qa.invoke },
} }));

const persona = (id: string, nome: string, extra: Partial<AdminUserRow> = {}) => ({
  id, nome, email: `${id}@example.test`, telefono: null, azienda_id: null, azienda_nome: null, ruoli: ["company_admin"], bloccato: false, motivo_blocco: null,
  bloccato_fino: null, tentativi_falliti: 0, ultimo_accesso: "2026-12-01T10:00:00Z", sessioni_attive: 0, creato_il: "2026-01-01T10:00:00Z", totale: 0, ...extra,
}) as AdminUserRow;
const mostra = async (indirizzo = "/admin/utenti") => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[indirizzo]}><UsersList /></MemoryRouter></QueryClientProvider>);
  await screen.findByRole("button", { name: /^Apri scheda di Anna/ });
};
const scegli = (nome: string) => fireEvent.click(screen.getByRole("checkbox", { name: nome }));
const barra = () => within(screen.getByRole("toolbar", { name: "Azioni sulle persone selezionate" }));
const finestra = () => screen.findByRole("alertdialog");

beforeAll(() => {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  qa.ruolo = "super_admin"; qa.telefono = false;
  qa.righe = [persona("a", "Anna"), persona("b", "Bruno"), persona("c", "Carla", { ultimo_accesso: null }), persona("d", "Dario", { bloccato: true }), persona("io", "Io Stesso")];
  qa.blocco.mockReset(); qa.invoke.mockReset(); qa.copia.mockReset();
  qa.blocco.mockImplementation(async (p) => { (qa.righe as AdminUserRow[]).find((r) => r.id === p.p_user_id)!.bloccato = p.p_blocked; return { data: { ok: true }, error: null }; });
  qa.invoke.mockResolvedValue({ data: {}, error: null });
});
afterEach(cleanup);

describe("Utenti: azioni su più persone", () => {
  it("blocca solo chi si può bloccare e dice chi resta fuori e perché", async () => {
    await mostra();
    scegli("Seleziona tutti in questa pagina");
    fireEvent.click(barra().getByRole("button", { name: "Blocca (3)" }));
    const d = within(await finestra());
    expect(d.getByText("2 restano fuori:")).toBeInTheDocument();
    expect(d.getByText(/è il tuo account/)).toBeInTheDocument();
    expect(d.getByText(/è già bloccata/)).toBeInTheDocument();
    expect(d.getByRole("button", { name: "Annulla" })).toHaveFocus();
    expect(qa.blocco).not.toHaveBeenCalled();
    fireEvent.change(d.getByLabelText(/Motivo/), { target: { value: "Fine contratto" } });
    fireEvent.click(d.getByRole("button", { name: "Blocca 3 persone" }));
    expect(await d.findByText("Accesso bloccato a 3 persone")).toBeInTheDocument();
    expect(qa.blocco.mock.calls.map(([p]) => [p.p_user_id, p.p_reason])).toEqual([["a", "Fine contratto"], ["b", "Fine contratto"], ["c", "Fine contratto"]]);
    fireEvent.click(d.getByRole("button", { name: "Chiudi" }));
    await waitFor(() => expect(screen.queryByRole("toolbar")).not.toBeInTheDocument());
  });
  it("l'esito resta leggibile anche se tutti escono dalla vista", async () => {
    qa.righe = [persona("a", "Anna")];
    await mostra("/admin/utenti?vista=attivi");
    scegli("Seleziona Anna");
    fireEvent.click(barra().getByRole("button", { name: "Blocca" }));
    fireEvent.click(within(await finestra()).getByRole("button", { name: "Blocca 1 persona" }));
    await screen.findByText("Accesso bloccato a 1 persona");
    await waitFor(() => expect(screen.queryByText("Anna", { selector: "table *" })).not.toBeInTheDocument());
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Tutto fatto.");
  });
  it("dopo un errore si riprova solo con chi non è riuscito", async () => {
    qa.righe = [persona("a", "Anna", { ultimo_accesso: null }), persona("b", "Bruno", { ultimo_accesso: null })];
    qa.invoke.mockResolvedValueOnce({ data: {}, error: null }).mockResolvedValueOnce({ data: null, error: { context: { json: async () => ({ error: "Email rifiutata" }) } } });
    await mostra();
    scegli("Seleziona tutti in questa pagina");
    fireEvent.click(barra().getByRole("button", { name: "Rimanda accesso" }));
    const d = within(await finestra());
    fireEvent.click(d.getByRole("button", { name: "Rimanda a 2 persone" }));
    expect(await d.findByText(/Email rifiutata/)).toBeInTheDocument();
    fireEvent.click(d.getByRole("button", { name: "Riprova con 1 persona" }));
    fireEvent.click(d.getByRole("button", { name: "Rimanda a 1 persona" }));
    expect(await d.findByText("Tutto fatto.")).toBeInTheDocument();
    expect(qa.invoke.mock.calls.map(([, o]) => o.body)).toEqual([{ userId: "a", rimanda_accesso: true }, { userId: "b", rimanda_accesso: true }, { userId: "b", rimanda_accesso: true }]);
  });
  it("cambiando vista la selezione riparte da zero, e selezionare non apre la scheda", async () => {
    await mostra();
    scegli("Seleziona Anna");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(barra().getByRole("button", { name: "Copia email" }));
    expect(qa.copia).toHaveBeenCalledWith("a@example.test", expect.anything());
    fireEvent.keyDown(screen.getByRole("button", { name: /^Vista utenti/ }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /^Attivi/ }));
    await screen.findByRole("button", { name: /^Apri scheda di Anna/ });
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
  });
  it("solo il Superadmin seleziona, e mai da telefono", async () => {
    qa.ruolo = "platform_support"; await mostra();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    cleanup(); qa.ruolo = "super_admin"; qa.telefono = true; await mostra();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });
  it("si ferma a richiesta o dopo tre errori di fila, senza toccare gli altri", async () => {
    const utenti = ["1", "2", "3", "4", "5"].map((id) => persona(id, id));
    let fatti = 0;
    qa.blocco.mockResolvedValue({ data: { ok: true }, error: null });
    const fermato = await eseguiInsieme({ azione: "blocca", utenti, motivo: "", onPasso: (n) => { fatti = n; }, fermato: () => fatti >= 2 });
    expect([fermato.riusciti, fermato.saltati.length]).toEqual([2, 3]);
    qa.blocco.mockReset(); qa.blocco.mockResolvedValue({ data: null, error: Error("giù") });
    const rotto = await eseguiInsieme({ azione: "blocca", utenti, motivo: "", onPasso: () => {}, fermato: () => false });
    expect([rotto.riusciti, rotto.falliti.length, rotto.saltati.map((u) => u.id)]).toEqual([0, 3, ["4", "5"]]);
    expect(qa.blocco).toHaveBeenCalledTimes(3);
  });
  it("un Superadmin non si blocca in gruppo e chi è già entrato non riceve credenziali", () => {
    expect(motivoEsclusione("blocca", persona("x", "X", { ruoli: ["super_admin"] }), false)).toMatch(/Superadmin/);
    expect(motivoEsclusione("rimanda", persona("x", "X"), false)).toBe("è già entrata");
    expect(motivoEsclusione("rimanda", persona("x", "X", { ultimo_accesso: null, email: null }), false)).toMatch(/email/);
    expect(motivoEsclusione("sblocca", persona("x", "X"), false)).toBe("non è bloccata");
  });
});
