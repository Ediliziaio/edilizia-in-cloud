import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RapportiniPerSettimana } from "@/components/orders/RapportiniPerSettimana";

const m = vi.hoisted(() => ({ dati: undefined as unknown, refetch: vi.fn(), approva: vi.fn(), deciso: null as null | (() => void), mio: "" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: false, canViewPersone: true }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" }, effectiveCompany: { id: "az" } }) }));
vi.mock("@/hooks/usePuoApprovareRapportini", () => ({ usePuoApprovareRapportini: () => ({ canApprove: true, puoDecidereSu: (a: string) => a !== "io" }) }));
vi.mock("@/hooks/useRapportiniDaApprovare", () => ({ useRapportiniDaApprovare: () => ({ data: m.dati, isError: false, isLoading: false, isFetching: false, refetch: m.refetch }) }));
vi.mock("@/lib/campo/approvaMolti", () => ({ approvaRapportini: m.approva }));
vi.mock("@/lib/orders/refreshWorkQueries", () => ({ refreshWorkQueries: vi.fn() }));
vi.mock("@/components/orders/DecisioneRapportino", () => ({ ApprovaRapportinoPopup: ({ reportId, testata, onDeciso }: { reportId: string; testata: React.ReactNode; onDeciso: () => void }) =>
  { m.deciso = onDeciso; return <div data-testid="aperto">{reportId}{testata}</div>; } }));

const r = (id: string, data: string, ore: number, user = "capo") => ({ id, company_id: "az", order_id: `o-${id}`, user_id: user, data_lavoro: data, stato: "inviato", updated_at: "t", ore_lavorate: 0,
  presenze: [{ employee_id: "e", nome: "x", ore }], order: { client_name: `Cantiere ${id}` } });
const dai = (righe: ReturnType<typeof r>[]) => { m.dati = { inAttesa: righe, contesto: { giornate: righe, dipendenti: [{ id: "e", user_id: null, first_name: "Mario", last_name: "Rossi" }], mostraCosti: false, parametri: null, festivita: [], assenze: new Map() } }; };
const mostra = (dal?: string) => { const chiudi = vi.fn(); const qc = new QueryClient(); const x = () => <QueryClientProvider client={qc}><RapportiniPerSettimana dal={dal} onClose={chiudi} /></QueryClientProvider>; const v = render(x()); return { chiudi, rifai: () => v.rerender(x()) }; };

beforeEach(() => { m.refetch.mockReset(); m.approva.mockReset(); m.deciso = null; m.approva.mockImplementation(async (_: unknown, [x]: { id: string }[]) => [{ id: x.id, esito: "approvato" }]);
  dai([r("a", "2026-11-02", 8), r("b", "2026-11-03", 8), r("lungo", "2026-11-04", 12), r("lungo2", "2026-11-05", 11), r("mio", "2026-11-06", 8, "io"), r("dopo", "2026-11-10", 8)]); });
afterEach(cleanup);

it("divide la settimana, approva solo quelli in regola scelti e passa alla settimana dopo", async () => {
  const { rifai } = mostra();
  expect(screen.getByText(/6 in attesa in 2 settimane/)).toBeTruthy();
  const strani = screen.getByRole("region", { name: "Da guardare" });
  expect(within(strani).getByText("Mario Rossi: 12 ore quel giorno")).toBeTruthy();
  // Il proprio non si apre: lo decide un altro.
  expect(within(strani).getAllByRole("button", { name: /^Apri/ })).toHaveLength(2);
  expect(within(strani).getByText("È tuo: lo approva un altro dell'ufficio")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: /Cantiere b/ }));
  fireEvent.click(screen.getByRole("button", { name: "Approva 1 rapportino" }));
  expect(await screen.findByText("1 approvati")).toBeTruthy();
  expect(m.approva.mock.calls.map((c) => c[1][0].id)).toEqual(["a"]);
  expect(m.refetch).toHaveBeenCalledTimes(1);
  // Finita la settimana si vede quella dopo, con l'esito ancora lì.
  dai([r("dopo", "2026-11-10", 8)]); rifai();
  expect(screen.getByText(/Cantiere dopo/)).toBeTruthy(); expect(screen.getByText("1 approvati")).toBeTruthy();
  dai([]); rifai();
  expect(screen.getByText("Nessun rapportino da approvare.")).toBeTruthy();
});

it("deciso uno strano si apre il prossimo, col motivo in testa, e poi si torna all'elenco", () => {
  mostra();
  fireEvent.click(screen.getAllByRole("button", { name: /^Apri/ })[0]);
  expect(screen.getByTestId("aperto").textContent).toBe("lungoMario Rossi: 12 ore quel giorno");
  act(() => m.deciso!());
  expect(screen.getByTestId("aperto").textContent).toContain("lungo2");
  act(() => m.deciso!());
  expect(screen.queryByTestId("aperto")).toBeNull();
});

it("a metà lotto non si chiude e non si cambiano le scelte; «Ferma» lascia gli altri in attesa", async () => {
  let libera = () => undefined as void;
  m.approva.mockImplementation((_: unknown, [x]: { id: string }[]) => new Promise((ok) => { libera = () => ok([{ id: x.id, esito: "approvato" }]); }));
  const { chiudi } = mostra();
  fireEvent.click(screen.getByRole("button", { name: "Approva 2 rapportini" }));
  await screen.findByText("Fatti 0 di 2");
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(chiudi).not.toHaveBeenCalled();
  expect((screen.getByRole("checkbox", { name: /Cantiere a/ }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Ferma" }));
  await act(async () => { libera(); });
  await waitFor(() => expect(screen.getByText("Approvazione fermata")).toBeTruthy());
  expect(m.approva).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(chiudi).toHaveBeenCalledTimes(1);
});

it("dal mese da chiudere si parte dalla sua prima settimana", () => {
  mostra("2026-11-10");
  expect(screen.getByText(/Cantiere dopo/)).toBeTruthy();
});
