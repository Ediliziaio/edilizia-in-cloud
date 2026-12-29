import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import ComponentiFv from "@/pages/azienda/fotovoltaico/ComponentiFv";

const { leggi } = vi.hoisted(() => ({ leggi: vi.fn() }));
vi.mock("@/lib/fotovoltaico/queries", () => ({
  useArticoliFvCatalogo: () => useQuery({ queryKey: ["catalogo"], queryFn: leggi }),
  useUpsertArticoloFv: () => ({}),
  useToggleArticoloFv: () => ({}),
  useListinoPerFv: () => ({}),
}));
vi.mock("@/lib/fotovoltaico/collegaListino", () => ({
  useSyncListinoFv: () => ({}),
  useMacroListinoFv: () => ({}),
  useCollegaMacroFv: () => ({}),
  TIPOLOGIE_LISTINO: [],
  CATEGORIE_FV_LISTINO: [],
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/fotovoltaico/SchedeTecnicheFvSection", () => ({ SchedeTecnicheFvSection: (): null => null }));
vi.mock("@/components/orders/TestataScheda", () => ({ TestataScheda: (): null => null }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: "company_admin" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({}) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s, intlCampo: () => "it-IT" }));

const riga = { id: "demo", descrizione: "Pannello di prova", categoria_fv: "pannello", attivo: true };
function apri(cache = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (cache) client.setQueryData(["catalogo"], [riga]);
  render(<QueryClientProvider client={client}><MemoryRouter><ComponentiFv /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => { leggi.mockReset(); });

it("mostra l’errore senza zeri né inviti ad aggiungere, poi rilegge il catalogo", async () => {
  leggi.mockRejectedValueOnce(new Error("dettaglio tecnico")).mockResolvedValueOnce([riga]);
  apri();
  expect(screen.getByText("Caricamento…")).toBeInTheDocument();
  expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a caricare il catalogo dei componenti FV.");
  expect(screen.queryByText(/dettaglio tecnico|Nessun componente|Aggiungine uno|\(0\)/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText(riga.descrizione)).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(leggi).toHaveBeenCalledTimes(2);
});

it("nasconde i componenti precedenti se fallisce l’aggiornamento", async () => {
  leggi.mockRejectedValue(new Error("errore"));
  apri(true);
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.queryByText(riga.descrizione)).toBeNull();
  expect(screen.queryByText(/Nessun componente/)).toBeNull();
});

it("mantiene le categorie vuote dopo una lettura riuscita senza componenti", async () => {
  leggi.mockResolvedValue([]);
  apri();
  expect(await screen.findAllByText(/Nessun componente/)).toHaveLength(7);
  expect(screen.queryByRole("alert")).toBeNull();
});
