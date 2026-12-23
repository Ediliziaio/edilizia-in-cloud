import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const CLIENTE = "11111111-1111-4111-8111-111111111111";
const api = vi.hoisted(() => ({ elenco: vi.fn(), cerca: vi.fn(), contesto: vi.fn(), normalizza: vi.fn(), anteprima: vi.fn(), prepara: vi.fn(), foto: vi.fn(), editor: vi.fn(), invoke: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-test" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCustomers: true, canViewOrders: true }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: api.invoke } } }));
vi.mock("@/lib/planimetrie/archivio", async (o) => ({ ...await o<typeof import("@/lib/planimetrie/archivio")>(), useElencoPlanimetrie: api.elenco }));
vi.mock("@/lib/planimetrie/anteprime", async (o) => ({ ...await o<typeof import("@/lib/planimetrie/anteprime")>(), useAnteprimePlanimetrie: () => ({ data: {}, isLoading: false }) }));
vi.mock("@/lib/planimetrie/collegamenti", async (o) => ({ ...await o<typeof import("@/lib/planimetrie/collegamenti")>(), cercaCollegamentiPianta: api.cerca, caricaContestoCollegamenti: api.contesto }));
vi.mock("@/lib/planimetrie/qualitaFoto", () => ({ controllaFoto: api.foto }));
vi.mock("@/lib/planimetrie/documentoImmagine", async (o) => ({ ...await o<typeof import("@/lib/planimetrie/documentoImmagine")>(), normalizzaDocumento: api.normalizza }));
vi.mock("@/components/planimetrie/editor/generazione", async (o) => ({ ...await o<typeof import("@/components/planimetrie/editor/generazione")>(), anteprimaFoglio: api.anteprima, preparaImmagine: api.prepara }));
vi.mock("@/components/planimetrie/editor/EditorConSalvataggio", () => ({ EditorConSalvataggio: (props: unknown): null => { api.editor(props); return null; } }));
import RenderPlanimetriaNuova from "@/pages/azienda/RenderPlanimetriaNuova";

const riga = (n: number) => ({ id: `p${n}`, titolo: `Pianta ${n}`, versione_corrente: 1, updated_at: `2026-12-0${n}T10:00:00Z` });
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(URL, { createObjectURL: () => "blob:prova", revokeObjectURL: () => {} });
  api.elenco.mockReturnValue({ data: [riga(1), riga(5), riga(3), riga(2), riga(4)] });
  api.cerca.mockResolvedValue([{ id: CLIENTE, nome: "Cliente di prova" }]);
  api.contesto.mockResolvedValue({ cliente: { [CLIENTE]: { id: CLIENTE, nome: "Cliente di prova" } }, commessa: {} });
  api.normalizza.mockImplementation(async (f: File) => f);
  api.anteprima.mockResolvedValue({ file: new Blob(["x"], { type: "image/png" }), pagine: 1 });
  api.prepara.mockResolvedValue({ file: new Blob(["x"], { type: "image/png" }), mime: "image/png", larghezza: 900, altezza: 900 });
  api.foto.mockResolvedValue([]);
});
const monta = (query = "") => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[`/azienda/planimetrie/nuova${query}`]}><RenderPlanimetriaNuova /></MemoryRouter></QueryClientProvider>);

it("ripropone le quattro piante toccate per ultime e le riapre nell'editor", () => {
  monta();
  const voci = within(within(screen.getByRole("region", { name: "Riprendi una pianta" })).getByRole("list")).getAllByRole("link");
  expect(voci.map((v) => v.getAttribute("href"))).toEqual(["p5", "p4", "p3", "p2"].map((id) => `/azienda/planimetrie/${id}/modifica`));
});

it("senza piante salvate non mostra un riquadro vuoto", () => {
  api.elenco.mockReturnValue({ data: [] });
  monta();
  expect(screen.queryByRole("region", { name: "Riprendi una pianta" })).not.toBeInTheDocument();
});

it("il lavoro è facoltativo: si sceglie e si toglie senza bloccare le origini", () => {
  monta();
  const bagno = screen.getByRole("button", { name: "Bagno" });
  fireEvent.click(bagno);
  expect(screen.getByRole("button", { name: "Bagno" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "Bagno" }));
  expect(screen.getByRole("button", { name: "Bagno" })).toHaveAttribute("aria-pressed", "false");
});

it("il file trascinato resta quando si collega il cliente, e la pianta nasce collegata", async () => {
  monta("?da=documento");
  expect(screen.queryByRole("button", { name: "Leggi con l’AI" })).not.toBeInTheDocument();
  fireEvent.drop(screen.getByText("Trascina qui il file oppure sceglilo dal computer."), { dataTransfer: { files: [new File(["x"], "pianta.png", { type: "image/png" })] } });
  await screen.findByRole("img", { name: "Anteprima del foglio" });
  fireEvent.click(screen.getByRole("button", { name: "Collega un cliente" }));
  fireEvent.click(await screen.findByRole("button", { name: "Cliente di prova" }));
  expect(await screen.findByText(/Cliente di prova/)).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Anteprima del foglio" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Ricalca nell’editor" }));
  await waitFor(() => expect(api.editor).toHaveBeenCalled());
  expect(api.editor.mock.lastCall![0].collegamenti).toEqual({ customerId: CLIENTE });
});

it("avvisa della foto rovinata prima di spendere il credito, senza bloccare la lettura", async () => {
  api.foto.mockResolvedValue(["piccola", "storta"]);
  monta("?da=documento");
  fireEvent.change(screen.getByLabelText("PDF o foto della pianta"), { target: { files: [new File(["x"], "pianta.jpg", { type: "image/jpeg" })] } });
  expect(await screen.findByText(/È piccola/)).toBeInTheDocument();
  expect(screen.getByText(/È storta/)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "Leggi con l’AI" })).toBeEnabled());
  expect(api.invoke).not.toHaveBeenCalled();
});
