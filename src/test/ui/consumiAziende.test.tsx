import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import ConsumiAziendePage from "@/pages/admin/ConsumiAziendePage";
afterEach(() => { cleanup(); rpc.mockReset(); });
const base: { fonte: string; errori: number; durata_media_ms: number | null; costo_eur: number | null; tokens: number | null } =
  { fonte:"AI", errori:0,durata_media_ms:null,costo_eur:null,tokens:null };
function open(data: unknown, error: unknown = null) {
  rpc.mockReturnValue({ abortSignal: () => Promise.resolve({data,error}) });
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{gcTime:0}}})}><ConsumiAziendePage /></QueryClientProvider>);
}
it("ordina le aziende e separa categorie e misure non disponibili", async () => {
  open({dal:"2026-12-10T00:00:00Z",al:"2026-12-11T00:00:00Z",righe:[
    {...base,company_id:"a",azienda:"Alfa",operazioni:3,errori:2},
    {...base,company_id:"b",azienda:"Beta",operazioni:20},
    {...base,company_id:"c",azienda:"Gamma",fonte:"API integrazioni",operazioni:99},
  ]});
  const table = await screen.findByRole("table");
  expect(within(table).getAllByRole("rowheader").map(x=>x.textContent)).toEqual(["Beta","Alfa"]);
  expect(within(table).queryByText("Gamma")).not.toBeInTheDocument();
  expect(within(table).getAllByText("—").length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText("Ordina per"),{target:{value:"errori"}});
  expect(within(table).getAllByRole("rowheader").map(x=>x.textContent)).toEqual(["Alfa","Beta"]);
  fireEvent.change(screen.getByLabelText("Categoria"),{target:{value:"API integrazioni"}});
  expect(within(table).getAllByRole("rowheader").map(x=>x.textContent)).toEqual(["Gamma"]);
  expect(screen.getByText(/La copertura è parziale/)).toBeInTheDocument();
});
it("un errore non viene presentato come assenza di consumi", async () => {
  open(null,{message:"unavailable"});
  expect(await screen.findByRole("alert", {}, {timeout:4000})).toHaveTextContent("Impossibile aggiornare");
  expect(screen.queryByText(/Nessuna attività registrata/)).not.toBeInTheDocument();
});
