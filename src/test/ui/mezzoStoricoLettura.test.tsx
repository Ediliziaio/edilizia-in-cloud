import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { MezzoStoricoSection } from "@/components/mezzi/MezzoStoricoSection";

const storico = vi.hoisted(() => ({ leggi: vi.fn(), azienda: "azienda" }));
vi.mock("@/hooks/useMezzi", () => ({
  useMezzoAssegnazioni: (id: string) => useQuery({
    queryKey: ["mezzi", "storico", id],
    enabled: !!storico.azienda && !!id,
    queryFn: () => storico.leggi(id),
  }),
  useSalvaPeriodo: () => ({}),
  useEliminaPeriodo: () => ({}),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => storico.azienda }));
vi.mock("@/hooks/useOrganigramma", () => ({ useAllHrProfili: () => ({}) }));
vi.mock("@/components/warehouse/OrderSelectCombobox", () => ({ OrderSelectCombobox: (): null => null }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string, v?: Record<string, unknown>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v?.[k])),
}));

const giorno = "2024-01-03";
const assenza = /non risulta assegnato a nessuno/;
const vuoto = /Ancora nessun periodo/;
const errore = /Non riesco a caricare lo storico/;
const periodo = { id: "p", dal: "2024-01-02T08:00:00Z", al: "2024-01-03T17:00:00Z", persona: "Operatore prova" };

function apri(attrezzo = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  render(<QueryClientProvider client={client}>
    <MezzoStoricoSection mezzoId="prova" puoModificare={false} attrezzo={attrezzo} />
  </QueryClientProvider>);
  const data = screen.getByLabelText("Chi ce l'aveva il giorno…") as HTMLInputElement;
  fireEvent.change(data, { target: { value: giorno } });
  return { client, data };
}

afterEach(() => {
  cleanup();
  storico.leggi.mockReset();
  storico.azienda = "azienda";
});

it("attende il caricamento prima di concludere che nessuno aveva il mezzo", async () => {
  let completa!: (dati: unknown[]) => void;
  storico.leggi.mockReturnValueOnce(new Promise(resolve => { completa = resolve; }));
  apri();
  expect(screen.queryByText(assenza)).toBeNull();
  expect(screen.queryByText(vuoto)).toBeNull();
  completa([]);
  expect((await screen.findByText(assenza)).textContent).toContain("03/01/2024");
  expect(screen.getByText(vuoto)).toBeTruthy();
});

it.each([false, true])("mantiene la data dopo errore e riprova anche per attrezzo %s", async attrezzo => {
  storico.leggi.mockRejectedValueOnce(new Error("errore")).mockResolvedValueOnce([periodo]);
  const { data } = apri(attrezzo);
  await screen.findByText(errore);
  expect(screen.queryByText(assenza)).toBeNull();
  expect(screen.queryByText(vuoto)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  await screen.findByText("Operatore prova", { selector: "li" });
  expect(data.value).toBe(giorno);
  expect(screen.queryByText(errore)).toBeNull();
  expect(storico.leggi).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "Cancella la data" }));
  expect(data.value).toBe("");
  expect(screen.queryByText("Operatore prova", { selector: "li" })).toBeNull();
});

it("non deduce l'assenza di assegnazioni da una lettura disabilitata", () => {
  storico.azienda = "";
  apri();
  expect(storico.leggi).not.toHaveBeenCalled();
  expect(screen.getByText("Dati non disponibili")).toBeTruthy();
  expect(screen.queryByText(assenza)).toBeNull();
  expect(screen.queryByText(vuoto)).toBeNull();
});

it("ritira il risultato precedente mentre aggiorna e dopo un errore", async () => {
  let fallisci!: (errore: Error) => void;
  storico.leggi.mockResolvedValueOnce([]).mockReturnValueOnce(new Promise((_, reject) => { fallisci = reject; }));
  const { client } = apri();
  await screen.findByText(assenza);
  act(() => { void client.invalidateQueries({ queryKey: ["mezzi", "storico"] }); });
  await screen.findByRole("status");
  expect(screen.queryByText(assenza)).toBeNull();
  fallisci(new Error("errore"));
  await screen.findByText(errore);
  expect(screen.queryByText(assenza)).toBeNull();
});

it("distingue una data scoperta da più passaggi nello stesso giorno", async () => {
  storico.leggi.mockResolvedValueOnce([periodo, { ...periodo, id: "p2", persona: "Seconda prova" }]);
  const { data } = apri();
  await screen.findByText(/Quel giorno è passato di mano/);
  fireEvent.change(data, { target: { value: "2024-01-05" } });
  expect(screen.getByText(assenza).textContent).toContain("05/01/2024");
  expect(screen.queryByText(vuoto)).toBeNull();
});
