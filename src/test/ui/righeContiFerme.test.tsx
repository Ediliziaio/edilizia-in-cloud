/**
 * 29/12/2026: «la pagina fa su e giù» nelle fatture. La colonna «Conto» tornava a «Caricamento…» a ogni rilettura in
 * sottofondo e si svuotava per i gruppi fuori vista: la colonna si stringeva, le altre andavano a capo e le righe cambiavano altezza.
 */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), osserva: null as null | ((v: boolean) => void) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
import { ContoDocumentoCella } from "@/components/fatturazione/ContoDocumentoCella";
import { RigheContiVisibili } from "@/components/fatturazione/RigheContiVisibili";

const righe = [{ id: "f1" }];
let client: QueryClient;
const apri = () => render(<QueryClientProvider client={client}><table>
  <RigheContiVisibili righe={righe} azienda="c1" abilitato fonti={(r) => ({ ricevute: r.map((x) => x.id) })}>
    {(r, _i, conti) => <tr key={r.id}><td data-testid="conto">
      <ContoDocumentoCella documenti={(conti.data ?? []).filter((d) => d.id === r.id)} loading={conti.isLoading} error={conti.isError} retry={() => undefined} />
    </td></tr>}
  </RigheContiVisibili></table></QueryClientProvider>);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) { h.osserva = (v) => cb([{ isIntersecting: v }]); }
    observe() {} disconnect() {} unobserve() {}
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("il conto già letto resta a video mentre si rilegge e quando il gruppo esce dalla vista", async () => {
  h.rpc.mockResolvedValue({ data: [{ tipo: "ricevuta", id: "f1", categoria_storica: "Materiali" }], error: null });
  apri();
  act(() => h.osserva!(true));
  await waitFor(() => expect(screen.getByTestId("conto").textContent).toContain("Materiali"));
  const prima = screen.getByTestId("conto").textContent;
  h.rpc.mockImplementation(() => new Promise(() => undefined));
  act(() => { void client.invalidateQueries(); });
  await waitFor(() => expect(client.isFetching()).toBe(1));
  expect(screen.getByTestId("conto").textContent, "durante la rilettura").toBe(prima);
  act(() => h.osserva!(false));
  expect(screen.getByTestId("conto").textContent, "fuori vista").toBe(prima);
});
