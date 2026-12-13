import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fontiNonVerificate, type ProntezzaCommessa as Valutazione } from "@/lib/operations/readiness";
import ProntezzaCommessa from "@/components/orders/ProntezzaCommessa";

const C = "d2000000-0000-4000-a000-000000000002", O = "d2000000-0000-4000-a000-000000000020", OTHER = "d2000000-0000-4000-a000-000000000021", DAY = "2026-12-04";
const mocks = vi.hoisted(() => ({
  auth: { user: { id: "admin" }, effectiveCompany: { id: "d2000000-0000-4000-a000-000000000002" }, role: "company_admin", viewAsUserId: null as string | null, viewAsRole: null as string | null },
  permissions: { canViewOrders: true, isLoading: false, loadError: null as Error | null, solaLettura: false },
  hook: vi.fn(), refresh: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => mocks.permissions }));
vi.mock("@/hooks/useProntezzaOperativa", () => ({ useProntezzaOperativa: (args: unknown) => mocks.hook(args) }));
function result(giorno = DAY, orderId = O) {
  const value: Valutazione = {
    companyId: C, orderId, giorno, stato: "bloccato", ruleVersion: "operations-readiness-v1", evaluatedAt: "2026-12-04T10:00:00Z", completa: false,
    fonti: { ...fontiNonVerificate(), risorse: { stato: "ready", updatedAt: "2026-12-04T10:00:00Z" } },
    motivi: [{ codice: "mezzo_non_disponibile", fonte: "risorse", livello: "blocco", testo: "Mezzo dimostrativo fuori servizio" }],
  };
  return { byOrder: { [orderId]: value }, orderIdsConfermati: [orderId], ordiniConfermati: { [orderId]: { codice: "CORRENTE", descrizione: "Nome autorizzato corrente" } }, isPending: false, error: null as unknown, refetch: mocks.refresh };
}
function Shell({ orderId = O, companyId = C, initial = `?tab=panoramica&giorno=${DAY}` }: { orderId?: string; companyId?: string; initial?: string }) {
  return <MemoryRouter initialEntries={[`/azienda/ordini/${orderId}${initial}`]}><ProntezzaCommessa companyId={companyId} orderId={orderId} /></MemoryRouter>;
}
async function open() {
  fireEvent.click(screen.getByText("Prima di partire"));
  await waitFor(() => expect(mocks.hook).toHaveBeenCalled());
}
beforeEach(() => {
  mocks.auth.user.id = "admin"; mocks.auth.effectiveCompany.id = C; mocks.auth.viewAsUserId = null; mocks.auth.viewAsRole = null;
  mocks.permissions.canViewOrders = true; mocks.permissions.isLoading = false; mocks.permissions.loadError = null; mocks.permissions.solaLettura = false;
  mocks.hook.mockReset(); mocks.hook.mockReturnValue(result()); mocks.refresh.mockReset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Prontezza monocommessa riusa il contratto condiviso", () => {
  it("mostra il giorno prima di aprire e non legge dati con sezione chiusa", () => {
    render(<Shell />);
    expect(screen.getByText("4 dicembre 2026")).toHaveAttribute("datetime", DAY);
    expect(mocks.hook).not.toHaveBeenCalled();
    expect(screen.queryByText("Bloccato")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Filtra per prontezza" })).not.toBeInTheDocument();
  });
  it("legge solo la commessa richiesta e mostra i motivi/fonti comuni correnti", async () => {
    render(<Shell />); await open();
    expect(mocks.hook).toHaveBeenLastCalledWith({ companyId: C, giorno: DAY, orderIds: [O] });
    expect(screen.getByText("CORRENTE")).toBeInTheDocument();
    expect(screen.getByText("Bloccato")).toBeInTheDocument();
    expect(screen.getByText("Mezzo dimostrativo fuori servizio")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Motivi della valutazione" })).toHaveTextContent("Mezzo dimostrativo fuori servizio");
    fireEvent.click(screen.getByRole("button", { name: "Rivaluta" }));
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });
  it("Programmazione e Mappa puntano alla stessa giornata selezionata e cambiano insieme", async () => {
    render(<Shell />); await open();
    expect(screen.getByRole("link", { name: "Apri Programmazione del giorno" })).toHaveAttribute("href", `/azienda/ordini?tab=programmazione&giorno=${DAY}&vista_programmazione=cantieri`);
    expect(screen.getByRole("link", { name: "Apri Mappa del giorno" })).toHaveAttribute("href", `/azienda/ordini?tab=programmazione&giorno=${DAY}&vista_programmazione=mappa`);
    mocks.hook.mockReturnValue(result("2026-12-05"));
    fireEvent.change(screen.getByLabelText("Giorno da verificare"), { target: { value: "2026-12-05" } });
    expect(mocks.hook).toHaveBeenLastCalledWith({ companyId: C, giorno: "2026-12-05", orderIds: [O] });
    expect(screen.getByRole("link", { name: "Apri Mappa del giorno" })).toHaveAttribute("href", "/azienda/ordini?tab=programmazione&giorno=2026-12-05&vista_programmazione=mappa");
    expect(screen.getByText("5 dicembre 2026")).toBeInTheDocument();
  });
  it.each(["pending", "error", "unconfirmed", "wrongCompany", "wrongOrder", "wrongDay"])("nasconde badge, nomi e motivi precedenti con %s", async state => {
    const app = render(<Shell />); await open();
    const r = result();
    if (state === "pending") r.isPending = true;
    if (state === "error") r.error = new Error("negato");
    if (state === "unconfirmed") r.orderIdsConfermati = [];
    if (state === "wrongCompany") r.byOrder[O].companyId = OTHER;
    if (state === "wrongOrder") r.byOrder[O].orderId = OTHER;
    if (state === "wrongDay") r.byOrder[O].giorno = "2026-12-03";
    mocks.hook.mockReturnValue(r); app.rerender(<Shell />);
    expect(screen.queryByText("CORRENTE")).not.toBeInTheDocument();
    expect(screen.queryByText("Bloccato")).not.toBeInTheDocument();
    expect(screen.queryByText("Mezzo dimostrativo fuori servizio")).not.toBeInTheDocument();
  });
  it("la chiusura smonta il reader: nessun polling nascosto", async () => {
    render(<Shell />); await open(); mocks.hook.mockClear();
    fireEvent.click(screen.getByText("Prima di partire"));
    await waitFor(() => expect(screen.queryByLabelText("Giorno da verificare")).not.toBeInTheDocument());
    expect(mocks.hook).not.toHaveBeenCalled();
  });
  it("cambiare commessa chiude il dettaglio e non riusa la precedente valutazione", async () => {
    const app = render(<Shell />); await open(); mocks.hook.mockClear(); app.rerender(<Shell orderId={OTHER} />);
    expect(screen.queryByText("CORRENTE")).not.toBeInTheDocument(); expect(mocks.hook).not.toHaveBeenCalled();
    mocks.hook.mockReturnValue(result(DAY, OTHER)); await open();
    expect(mocks.hook).toHaveBeenLastCalledWith({ companyId: C, giorno: DAY, orderIds: [OTHER] });
  });
  it.each(["revoked", "pendingPermissions", "errorPermissions", "wrongTenant", "otherActor", "viewAs"])("rimuove la lettura al cambio autorità %s", async state => {
    const app = render(<Shell />); await open(); mocks.hook.mockClear();
    if (state === "revoked") mocks.permissions.canViewOrders = false;
    if (state === "pendingPermissions") mocks.permissions.isLoading = true;
    if (state === "errorPermissions") mocks.permissions.loadError = new Error("permessi");
    if (state === "wrongTenant") mocks.auth.effectiveCompany.id = OTHER;
    if (state === "otherActor") mocks.auth.user.id = "different";
    if (state === "viewAs") mocks.auth.viewAsUserId = "different";
    app.rerender(<Shell />);
    expect(screen.queryByText("CORRENTE")).not.toBeInTheDocument(); expect(mocks.hook).not.toHaveBeenCalled();
  });
  it("ripristinare un permesso non riapre il reader precedente", async () => {
    const app = render(<Shell />); await open(); mocks.hook.mockClear();
    mocks.permissions.canViewOrders = false; app.rerender(<Shell />);
    mocks.permissions.canViewOrders = true; app.rerender(<Shell />);
    expect(screen.queryByText("CORRENTE")).not.toBeInTheDocument(); expect(mocks.hook).not.toHaveBeenCalled();
    expect(screen.getByText("Verifica")).toBeInTheDocument();
  });
  it("fonti negate e nessuna prova non diventano pronto, neanche in sola lettura", async () => {
    const r = result(); r.byOrder[O].stato = "dati_insufficienti"; r.byOrder[O].fonti = fontiNonVerificate("denied"); r.byOrder[O].motivi = [];
    mocks.permissions.solaLettura = true; mocks.hook.mockReturnValue(r); render(<Shell />); await open();
    expect(screen.getByText("Dati insufficienti")).toBeInTheDocument();
    expect(screen.getAllByText("Non disponibile per il tuo profilo")).toHaveLength(5);
    expect(screen.queryByText("Pronto", { exact: true })).not.toBeInTheDocument();
  });
  it("lo scadere della lease nel core ritira etichette e vecchi motivi dal consumer", async () => {
    const app = render(<Shell />); await open();
    const r = result(); r.orderIdsConfermati = []; r.ordiniConfermati = {}; r.byOrder[O].motivi = []; r.byOrder[O].evaluatedAt = null;
    mocks.hook.mockReturnValue(r); app.rerender(<Shell />);
    expect(screen.queryByText("CORRENTE")).not.toBeInTheDocument(); expect(screen.queryByText("Bloccato")).not.toBeInTheDocument();
  });
  it("fallback giornata Roma per URL non valido, anche con browser UTC vicino a mezzanotte", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-03T23:30:00Z"));
    render(<Shell initial="?giorno=2026-02-30" />);
    expect(screen.getByText("4 dicembre 2026")).toHaveAttribute("datetime", DAY);
    expect(mocks.hook).not.toHaveBeenCalled();
  });
});
