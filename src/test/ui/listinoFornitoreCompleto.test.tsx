import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ fail: "", pages: [] as Array<{ table: string; from: number }>, listini: 1 }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/hooks/useDebounce", () => ({ useDebounce: (s: string) => s }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => {
 let from = 0, to = 499; let ids: string[] = [];
 const q: Record<string, (...args: unknown[]) => unknown> = {};
 for (const method of ["select", "eq", "order", "limit", "ilike", "abortSignal"]) q[method] = () => q;
 q.range = (a: number, b: number) => { from = a; to = b; return q; };
 q.in = (_: string, values: string[]) => { ids = values; return q; };
 q.then = (resolve: (r: unknown) => unknown) => {
  m.pages.push({ table, from });
  if (table === "suppliers") return Promise.resolve({ data: [{ id: "s", name: "Fornitore" }], error: null }).then(resolve);
  if (m.fail && table === m.fail && from === 500) return Promise.resolve({ data: null, error: { code: "42501", message: "Accesso negato" } }).then(resolve);
  const all = table === "listini_fornitore" ? Array.from({ length: m.listini }, (_, i) => ({ id: `l${i}`, attivo: true, valido_dal: null as string | null, valido_al: m.listini === 2 ? "2025-12-31" : null })) : Array.from({ length: 1001 }, (_, i) => ({ id: `v${i}`, codice: `C${i}`, descrizione: i === 1000 ? "Articolo finale" : `Materiale ${i}`, unita: "pz", prezzo: 5, sconto_pct: 0, listino_id: "l0" })).filter(r => ids.includes(r.listino_id));
  return Promise.resolve({ data: all.slice(from, to + 1), error: null }).then(resolve);
 }; return q;
} } }));
import ListinoFornitoreAnalisi from "@/components/quotes/ListinoFornitoreAnalisi";
afterEach(cleanup);
beforeEach(() => { m.fail = ""; m.pages = []; m.listini = 1; });
async function open() {
 const onAggiungi = vi.fn();
 render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><ListinoFornitoreAnalisi companyId="az" onAggiungi={onAggiungi} /></QueryClientProvider>);
 await screen.findByRole("option", { name: "Fornitore", hidden: true });
 fireEvent.change(document.getElementById("fornitore-analisi--native")!, { target: { value: "s" } });
 return onAggiungi;
}
describe("listino completo e recuperabile", () => {
 it("trova la voce1001 oltre il limite server e la aggiunge dal componente reale", async () => {
  const add = await open();
  fireEvent.change(await screen.findByPlaceholderText("Codice o descrizione"), { target: { value: "Articolo finale" } });
  await screen.findByText(/Articolo finale/);
  expect(m.pages).toContainEqual({ table: "listino_fornitore_voci", from: 1000 });
  fireEvent.click(screen.getByRole("button", { name: /Articolo finale/ }));
  expect(add).toHaveBeenCalledTimes(1);
 });
 it.each(["listino_fornitore_voci", "listini_fornitore"])("errore42501 su pagina successiva %s non diventa vuoto; retry recupera", async table => {
  m.listini = table === "listini_fornitore" ? 1001 : 1;
  m.fail = table;
  await open();
  expect(await screen.findByRole("alert")).toHaveTextContent("Listino non disponibile");
  expect(screen.queryByText("Nessuna voce utilizzabile in un listino in vigore.")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Articolo finale/ })).not.toBeInTheDocument();
  m.fail = "";
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  fireEvent.change(screen.getByPlaceholderText("Codice o descrizione"), { target: { value: "Articolo finale" } });
  await screen.findByText(/Articolo finale/);
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
 });
});

import { renderHook } from "@testing-library/react";
import { useVociListinoFornitore } from "@/hooks/useListinoFornitore";

it("confronta alla data fattura, scadenza inclusa e cache separata", async () => {
  m.listini = 2;
  const client = new QueryClient();
  const { result, rerender } = renderHook((data: string) => useVociListinoFornitore("s", data), {
    initialProps: "2025-12-31",
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.voci).toHaveLength(1001));
  rerender("2026-01-01");
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.error).toBeNull();
  expect(result.current.voci).toHaveLength(0);
});
