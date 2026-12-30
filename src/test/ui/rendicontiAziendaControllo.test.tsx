import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { arretrato } from "@/test/fixtures/arretrati";
import type { RendicontoAzienda } from "@/lib/rendiconti/rendicontiAzienda";

const stato = vi.hoisted(() => ({ righe: [] as unknown[], voci: [] as unknown[], modifica: false, conferma: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" }, user: { id: "u" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewOrderAmounts: true, canEditOrders: stato.modifica }) }));
vi.mock("@/hooks/useCentroArretrati", async (orig) => ({ ...(await orig<object>()), useConteggiControllo: () => ({ data: [] as unknown[] }),
  useCentroArretrati: () => ({ togli: vi.fn(), voci: stato.voci, oggi: "2026-12-28", isError: false, isLoading: false, refetch: vi.fn() }) }));
vi.mock("@/lib/rendiconti/confermaMolti", () => ({ confermaScelto: stato.conferma }));
vi.mock("@/lib/campo/workDay", async (orig) => {
  const vero = await orig<typeof import("@/lib/campo/workDay")>();
  // Ferma solo «oggi»: una data passata a mano resta la sua.
  return { ...vero, campoWorkDay: (d?: Date) => (d ? vero.campoWorkDay(d) : "2026-12-28") };
});
vi.mock("@/lib/rendiconti/rendicontiAzienda", async (orig) => ({ ...(await orig<object>()), elencoRendicontiAzienda: async () => stato.righe }));
import { COLONNE_TESTATA, leggiTestata } from "@/lib/rendiconti/rendicontiGiornalieri";
import RendicontiAzienda from "@/components/orders/RendicontiAzienda";

const r = (id: string, o: Partial<RendicontoAzienda>): RendicontoAzienda => ({
  id, order_id: "o1", data: "2026-12-10", numero: 1, stato: "bozza", descrizione_lavori: null, note: null, rapportino_id: null, righe: 1, totale: 100, senza_prezzo: 0,
  sal_id: null, sal_stato: null, rapportini: 0, rapportini_nuovi: 0, rapportini_ritirati: 0, n_manodopera: 1, n_mezzi: 0, n_trasporti: 0, n_materiali: 0, n_voci: 0,
  commessa_nome: "Monza", commessa_codice: null, committente_id: "k1", committente_nome: "Alfa", ...o,
});
const Indirizzo = () => <output data-testid="indirizzo">{useLocation().search}</output>;
const indirizzo = () => screen.getByTestId("indirizzo").textContent ?? "";
let cache: QueryClient;
const apri = async (search = "?rap_sezione=rendiconti") => {
  cache = new QueryClient();
  render(<QueryClientProvider client={cache}><MemoryRouter initialEntries={["/azienda/ordini" + search]}><RendicontiAzienda /><Indirizzo /></MemoryRouter></QueryClientProvider>);
  await screen.findByRole("progressbar");
};
const menu = (nome: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: nome }), { key: "Enter", code: "Enter" });
  return screen.getAllByRole("option").map((o) => o.textContent);
};

beforeEach(() => {
  stato.voci = []; stato.modifica = false;
  stato.righe = [r("1", {}), r("2", { numero: 2 }), r("3", { order_id: "o2", commessa_nome: "Como", committente_id: "k2", committente_nome: "Beta", stato: "confermato" }),
    r("4", { order_id: "o2", commessa_nome: "Como", committente_id: "k2", committente_nome: "Beta", stato: "annullato" })];
});
afterEach(cleanup);

it("«Da controllare» sta nell'indirizzo, stringe le tendine e non riduce l'avanzamento", async () => {
  await apri();
  fireEvent.click(screen.getByRole("button", { name: "Da controllare (2)" }));
  expect(indirizzo()).toContain("rap_r_stato=bozza");
  expect(indirizzo(), "il controllo dei rapportini è un'altra cosa").not.toContain("rap_stato");
  expect(screen.getByRole("progressbar", { name: "1 di 3 confermati" })).toHaveAttribute("aria-valuenow", "33");
  expect(within(screen.getByRole("table")).queryByText("Como")).not.toBeInTheDocument();
  expect(menu("Cantiere")).toEqual(["Cantieri", "Monza (2)"]);
});

it("finito un cantiere propone il prossimo; cambiando committente il cantiere non resta appeso", async () => {
  await apri("?rap_r_stato=bozza&rap_r_cantiere=o2");
  expect(screen.getByText("Cantiere completato. Confermati: 1 di 1.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Passa a Monza (2)" }));
  expect(indirizzo()).toContain("rap_r_cantiere=o1");
  fireEvent.click(screen.getByRole("button", { name: /^Tutti/ }));
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Committente" }), { key: "Enter", code: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: "Beta" }));
  expect(indirizzo()).toContain("rap_r_committente=k2");
  expect(indirizzo()).not.toContain("rap_r_cantiere");
});

it("un filtro scritto male non svuota l'elenco", async () => {
  await apri("?rap_r_stato=inventato");
  expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(5);
});

it("conferma più bozze insieme: chiede col totale, non tocca le altre e dice chi è rimasto e perché", async () => {
  stato.modifica = true;
  stato.conferma.mockReset().mockImplementation(async (x: { id: string }) => x.id === "2" ? { id: "2", fatto: false, motivo: "3 senza prezzo" } : { id: x.id, fatto: true });
  await apri();
  expect(screen.getAllByRole("checkbox", { name: /Seleziona il rendiconto/ }), "confermati e annullati non si scelgono").toHaveLength(2);
  fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona tutti i rendiconti da confermare" }));
  fireEvent.click(screen.getByRole("button", { name: "Conferma 2 rendiconti" }));
  expect(screen.getByText(/Rendiconti da confermare: 2 · Cantieri: 1 · Totale: 200,00/)).toBeInTheDocument();
  expect(stato.conferma).not.toHaveBeenCalled();
  // Quando si finisce, l'elenco non ha più bozze: il riepilogo si legge lo stesso.
  stato.righe = [r("1", { stato: "confermato" }), r("2", { numero: 2 })];
  fireEvent.click(screen.getByRole("button", { name: "Sì, conferma" }));
  expect(await screen.findByText("1 confermati")).toBeInTheDocument();
  expect(within(screen.getByRole("list", { name: "Rendiconti lasciati in bozza" })).getByText("3 senza prezzo")).toBeInTheDocument();
  expect(stato.conferma.mock.calls.map(([x]) => x.id).sort()).toEqual(["1", "2"]);
  // Un collega sistema e conferma quello rimasto: esce anche dal riepilogo.
  stato.righe = [r("1", { stato: "confermato" }), r("2", { numero: 2, stato: "confermato" })];
  await act(async () => { await cache.invalidateQueries({ queryKey: ["rendiconti-azienda"] }); });
  await waitFor(() => expect(screen.queryByText("1 lasciati in attesa")).not.toBeInTheDocument());
  expect(screen.getByText("1 confermati")).toBeInTheDocument();
});

it("chi non può modificare non vede caselle", async () => {
  await apri();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});

it("finito un committente lo dice e propone il committente dopo", async () => {
  await apri("?rap_r_stato=bozza&rap_r_committente=k2");
  expect(screen.getByText("Committente completato. Confermati: 1 di 1.")).toBeInTheDocument();
  expect(screen.queryByText("Niente da confermare in questo periodo."), "gli altri committenti hanno ancora lavoro").not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Passa a Alfa (2)" }));
  expect(indirizzo()).toContain("rap_r_committente=k1");
});

it("finito il periodo propone gli arretrati, solo se ce ne sono", async () => {
  stato.righe = [r("1", { stato: "confermato" })];
  await apri("?rap_r_stato=bozza");
  expect(screen.queryByRole("button", { name: /Arretrati \([1-9]/ })).not.toBeInTheDocument();
  cleanup();
  stato.voci = [arretrato("a1", { data: "2026-10-03", importi: true }), arretrato("a2", { data: "2026-11-30", importi: true })];
  await apri("?rap_r_stato=bozza");
  fireEvent.click(screen.getByRole("button", { name: "Arretrati (2)" }));
  expect(indirizzo()).toContain("rap_r_ambito=arretrati");
  expect(indirizzo(), "il periodo e il filtro di prima restano per quando si torna").toContain("rap_r_stato=bozza");
  expect(within(screen.getByRole("table", { name: "Arretrati" })).getAllByRole("row")).toHaveLength(3);
});

it("il committente scelto nell'elenco resta aprendo gli arretrati", async () => {
  stato.voci = [arretrato("a1", { data: "2026-10-03", importi: true }), arretrato("a2", { data: "2026-11-30", importi: true })];
  await apri("?rap_r_committente=k2");
  fireEvent.click(screen.getByRole("button", { name: /^Arretrati/ }));
  expect(indirizzo()).toContain("rap_r_ambito=arretrati");
  expect(indirizzo()).toContain("arr_r_committente=k2");
});

it("le righe senza prezzo stanno sotto il totale, non in una voce in più", async () => {
  stato.righe = [r("1", { senza_prezzo: 2 })];
  await apri();
  expect(within(screen.getByRole("region", { name: "Rendiconti" })).getByText("2 senza prezzo")).toBeInTheDocument();
  expect(screen.queryByText("Righe senza prezzo")).not.toBeInTheDocument();
});

it("un rendiconto di un mese passato inserito dopo dice di quanti giorni è in ritardo", async () => {
  // La data di inserimento deve arrivare dalla lettura vera: senza colonna l'etichetta non compare mai.
  expect(COLONNE_TESTATA.split(", ")).toContain("created_at");
  expect(leggiTestata({ id: "1", created_at: "2026-12-10T09:00:00Z" }).created_at).toBe("2026-12-10T09:00:00Z");
  stato.righe = [r("1", { data: "2026-11-20", created_at: "2026-12-10T09:00:00Z" }), r("2", { numero: 2, created_at: "2026-12-12T09:00:00Z" })];
  await apri();
  expect(screen.getAllByText(/Inserito in ritardo/)).toHaveLength(1);
  expect(screen.getByText(/Inserito in ritardo/).textContent).toContain("20 giorni");
});
