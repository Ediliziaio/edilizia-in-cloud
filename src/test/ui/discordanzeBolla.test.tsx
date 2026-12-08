import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { DecisioneDiscordanza, DiscordanzaBolla } from "@/hooks/useControlliBolle";

const m = vi.hoisted(() => ({
  righe: [] as DiscordanzaBolla[],
  decisioni: [] as DecisioneDiscordanza[],
  mutate: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useControlliBolle", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useControlliBolle")>()),
  useDiscordanzeBolle: () => ({ data: m.righe }),
  useDecisioniDiscordanze: () => ({ data: m.decisioni }),
  useDecidiDiscordanza: () => ({ mutate: m.mutate, isPending: false }),
}));
import { DiscordanzeBolla } from "@/components/ddt/DiscordanzeBolla";

const riga = (descrizione: string, euro: number, extra: Partial<DiscordanzaBolla> = {}): DiscordanzaBolla => ({
  fattura_id: "f1", numero_fattura: "FT-1", data_fattura: "2026-12-01", fornitore_id: "s1", fornitore: "Fornitore",
  ddt_ids: ["d1"], riga_ids: ["r1"], descrizione, unita: "pz", unita_presunta: false, tipo: "prezzo",
  quantita_bolla: 4, quantita_fattura: 4, prezzo_fattura: 27, prezzo_riferimento: 25, fonte_riferimento: "ordine",
  differenza_euro: euro, ...extra,
});
const mostra = () => render(<MemoryRouter><DiscordanzeBolla ddtId="d1" /></MemoryRouter>);
afterEach(() => { cleanup(); m.righe = []; m.decisioni = []; m.mutate.mockReset(); });

it("senza differenze né decisioni non mostra niente", () => {
  const { container } = mostra();
  expect(container).toBeEmptyDOMElement();
});

it("una fattura: il collegamento compare una volta sola, con il totale", () => {
  m.righe = [riga("Interruttore magnetotermico", 8), riga("Presa Schuko", 8)];
  mostra();
  expect(screen.getAllByRole("link", { name: "fattura FT-1" })).toHaveLength(1);
  expect(screen.getByText(/16,00\s€ in più/)).toBeInTheDocument();
});

it("«Accetta il rincaro» e «Nota chiesta» salvano la decisione", () => {
  m.righe = [riga("Presa Schuko", 8)];
  mostra();
  fireEvent.click(screen.getByRole("button", { name: /Accetta il rincaro/ }));
  expect(m.mutate.mock.calls[0][0]).toMatchObject({ fattura_id: "f1", tipo: "prezzo", descrizione: "Presa Schuko", esito: "accettata" });
  fireEvent.click(screen.getByRole("button", { name: /Nota chiesta/ }));
  expect(m.mutate.mock.calls[1][0]).toMatchObject({ esito: "nota_chiesta" });
});

it("con la nota chiesta la riga resta, segnata, e esce dal totale", () => {
  m.righe = [riga("Presa Schuko", 8)];
  m.decisioni = [{ fattura_id: "f1", numero_fattura: "FT-1", tipo: "prezzo", chiave: "presa schuko", descrizione: "Presa Schuko",
    esito: "nota_chiesta", nota: null, differenza_euro: 8, deciso_il: "2026-12-07T10:00:00Z", deciso_da_nome: null }];
  mostra();
  expect(screen.getByText(/Nota chiesta il/)).toBeInTheDocument();
  expect(screen.getByText("Bolla e fattura: in attesa della nota di credito")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Riapri/ }));
  expect(m.mutate.mock.calls[0][0]).toMatchObject({ esito: "riapri" });
});

it("le accettate restano consultabili e si riaprono", () => {
  m.decisioni = [{ fattura_id: "f1", numero_fattura: "FT-1", tipo: "prezzo", chiave: "presa schuko", descrizione: "Presa Schuko",
    esito: "accettata", nota: null, differenza_euro: 8, deciso_il: "2026-12-07T10:00:00Z", deciso_da_nome: "Utente Prova" }];
  mostra();
  fireEvent.click(screen.getByRole("button", { name: "1 differenza accettata" }));
  expect(screen.getByText(/accettata da Utente Prova/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Riapri/ }));
  expect(m.mutate.mock.calls[0][0]).toMatchObject({ descrizione: "Presa Schuko", esito: "riapri" });
});
