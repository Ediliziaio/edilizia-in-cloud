import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { VerificaChiusuraCommessa } from "@/components/orders/VerificaChiusuraCommessa";

const mock = vi.hoisted(() => ({ materiali: vi.fn(), fatture: vi.fn() }));
vi.mock("@/hooks/useConsumiMateriali", () => ({ useConsumiMateriali: mock.materiali }));
vi.mock("@/components/orders/OrderDocumentiFornitore", () => ({ useFattureFornitoriCommessa: mock.fatture }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string, p?: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k) => p?.[k] ?? m) }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const props = {
  orderId: "o", magazzino: true, costi: true, apri: vi.fn(),
  articoli: [{ id: "a", name: "Piastrelle", unita_misura: "mq" }],
};

it("47 · segnala 15 mq e l’unità incerta, apre gli articoli senza disporre il rientro", () => {
  mock.materiali.mockReturnValue({ data: { saldi: new Map([
    ["a", { riga:"a", disponibili:15 }], ["b", { riga:"b", disponibili:null }], ["c", { riga:"c", disponibili:0 }],
  ]) } });
  mock.fatture.mockReturnValue({ data: [] });
  render(<VerificaChiusuraCommessa {...props} />);
  expect(screen.getByText(/Piastrelle · 15 mq/)).toBeVisible();
  expect(screen.getByText(/Saldo da verificare/)).toBeVisible();
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(mock.materiali).toHaveBeenCalledWith("o", true, true);
  fireEvent.click(screen.getByRole("button", { name: "Controlla i materiali" }));
  expect(props.apri).toHaveBeenCalledWith("articoli");
});

it("48 · distingue le fatture da verificare dai suggerimenti e dalle fatture già verificate", () => {
  mock.materiali.mockReturnValue({ data: { saldi: new Map() } });
  mock.fatture.mockReturnValue({ data: [
    { legame:"oda", verificata:false }, { legame:"costo", verificata:true, daControllare:"Scostamento" },
    { legame:"suggerita", verificata:false }, { legame:"costo", verificata:true },
  ] });
  render(<VerificaChiusuraCommessa {...props} />);
  expect(screen.getByText("Fatture fornitore da verificare (2)")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Controlla le fatture" }));
  expect(props.apri).toHaveBeenCalledWith("costi");
});

it("99 · esclude i dati in cache quando il ruolo non può consultarli", () => {
  mock.materiali.mockReturnValue({ data: { saldi: new Map([["a", {riga:"a", disponibili:15}]]) } });
  mock.fatture.mockReturnValue({ data: [{ legame:"oda", verificata:false }] });
  render(<VerificaChiusuraCommessa {...props} magazzino={false} costi={false} />);
  expect(mock.materiali).toHaveBeenCalledWith(null, false, true);
  expect(mock.fatture).toHaveBeenCalledWith("o", false, true);
  expect(screen.queryByRole("status")).toBeNull();
});

it("un errore non equivale a zero residui o zero fatture", () => {
  mock.materiali.mockReturnValue({ data: { saldi: new Map(), erroreSaldi:true } });
  mock.fatture.mockReturnValue({ isError:true });
  render(<VerificaChiusuraCommessa {...props} />);
  expect(screen.getByText(/Saldi di cantiere non disponibili/)).toBeVisible();
  expect(screen.getByText(/Verifica delle fatture non disponibile/)).toBeVisible();
});

it("47/48 · mostra prima gli scoperti anche dopo quattro saldi sospesi e conserva il dettaglio", () => {
  const saldi = new Map<string, {riga: string; disponibili: number | null}>();
  for (const riga of ["b","c","d","e"]) saldi.set(riga, { riga, disponibili:null });
  saldi.set("a", { riga:"a", disponibili:-1.25 });
  mock.materiali.mockReturnValue({ data: { saldi } });
  mock.fatture.mockReturnValue({ data: [] });
  render(<VerificaChiusuraCommessa {...props} />);
  expect(screen.getByText("Uscite superiori alle consegne registrate (1)")).toBeVisible();
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Piastrelle · 1,25 mq da riconciliare");
  expect(screen.getAllByText(/Saldo da verificare/)).toHaveLength(4);
  expect(saldi.get("a")?.disponibili).toBe(-1.25);
});

it("il cliente deve ancora pagare: la cifra, anche senza altro da controllare", () => {
  mock.materiali.mockReturnValue({ data: { saldi: new Map() } });
  mock.fatture.mockReturnValue({ data: [] });
  render(<VerificaChiusuraCommessa {...props} daIncassare={1250.5} />);
  expect(screen.getByRole("status")).toHaveTextContent(/Restano da incassare 1\.?250,50\s€, IVA inclusa\./);
});

it("senza importi si chiede di controllare, senza cifre né zeri", () => {
  mock.materiali.mockReturnValue({ data: { saldi: new Map() } });
  mock.fatture.mockReturnValue({ data: [] });
  render(<VerificaChiusuraCommessa {...props} daIncassare={null} />);
  expect(screen.getByRole("status")).toHaveTextContent("Controlla che il cliente abbia saldato prima di chiudere.");
  expect(screen.getByRole("status").textContent).not.toMatch(/\d|€/);
});

it("saldo a zero: nessun avviso sugli incassi", () => {
  mock.materiali.mockReturnValue({ data: { saldi: new Map() } });
  mock.fatture.mockReturnValue({ data: [] });
  render(<VerificaChiusuraCommessa {...props} daIncassare={0} />);
  expect(screen.queryByRole("status")).toBeNull();
});
