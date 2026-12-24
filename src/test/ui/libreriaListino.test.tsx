import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const finto = vi.hoisted(() => ({ modelli: [] as unknown[], prodotti: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/listino/loadCatalogPages", () => ({ loadCatalogPages: async () => finto.prodotti }));
vi.mock("@/hooks/useModelliArea", () => ({
  useModelliArea: () => ({ data: finto.modelli, isLoading: false, isError: false }),
  useModelliAreaMutations: () => ({ rifaiFotografia: {}, modifica: {}, elimina: {} }),
}));
vi.mock("@/hooks/useLibreriaMarche", () => ({
  useLibreriaMarche: () => ({
    data: {
      marche: [{ id: "m1", nome: "Rehau", slug: "rehau", paese: "DE", materiali: ["pvc"], is_active: true, sort_order: 1 }],
      serie: [{ id: "s1", marca_id: "m1", nome: "Synego", slug: "synego", materiale: "pvc", fascia: "top", differenza_pct: 5, is_active: true, sort_order: 1 }],
    },
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
}));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/components/admin/GlobalPhotoLibraryPicker", () => ({ GlobalPhotoLibraryPicker: (): null => null }));

import AdminArticleTemplates from "@/pages/admin/AdminArticleTemplates";

// Quello che jsdom non ha e che la tendina Radix chiama aprendosi.
Object.assign(Element.prototype, { hasPointerCapture: () => false, releasePointerCapture: () => {}, setPointerCapture: () => {}, scrollIntoView: () => {} });

const apri = (scheda = "") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[`/admin/template-articoli${scheda && `?scheda=${scheda}`}`]}><AdminArticleTemplates /></MemoryRouter>
  </QueryClientProvider>,
);

describe("Libreria listino", () => {
  beforeEach(() => {
    finto.modelli = [];
    finto.prodotti = [
      { id: "p1", nome: "Finestra 1 Anta", vertical_slug: "serramenti", categoria_slug: "infissi", tipologia: "infisso", tags: ["1anta"], modalita_prezzo_base: "griglia", image_url: null, is_active: true, sort_order: 1 },
      { id: "p2", nome: "Zanzariera", vertical_slug: "serramenti", categoria_slug: "zanzariere", tipologia: null, tags: [], modalita_prezzo_base: "mq", image_url: null, is_active: false, sort_order: 2 },
    ];
  });

  it("i numeri in testata sono quelli veri, qualunque scheda sia aperta", async () => {
    apri("marche");
    const testata = screen.getByRole("region", { name: "Riepilogo" });
    expect(await within(testata).findByText("2")).toBeInTheDocument();
    expect(within(testata).getByText("0")).toBeInTheDocument();
    expect(within(testata).getAllByText("1")).toHaveLength(2);
  });

  it("un catalogo già trasformato in modello non si prepara due volte", () => {
    finto.modelli = [{
      id: "x", nome: "Fotovoltaico", descrizione: null, area: "fotovoltaico", immagine_url: null, pubblicato: false, con_prezzi_vendita: false,
      origine_company_id: null, origine_nome: "Cataloghi base", riepilogo: null, fotografato_il: "2026-12-22T10:00:00Z", installazioni: [],
    }];
    apri();
    expect(screen.getByRole("button", { name: /Fotovoltaico\s*Già tra i modelli/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Tetti e lattoneria/ })).toBeEnabled();
    expect(screen.getByRole("switch", { name: "Fotovoltaico: visibile alle aziende" })).not.toBeChecked();
  });

  it("i prodotti si filtrano per categoria e con «Nascosti»", async () => {
    apri("prodotti");
    expect(await screen.findByText("Finestra 1 Anta")).toBeInTheDocument();
    expect(screen.queryByLabelText("Settore del prodotto")).toBeNull();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Visibilità del prodotto" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Nascosti (1)" }));
    expect(screen.queryByText("Finestra 1 Anta")).toBeNull();
    expect(screen.getByText("Zanzariera")).toBeInTheDocument();
  });
});
