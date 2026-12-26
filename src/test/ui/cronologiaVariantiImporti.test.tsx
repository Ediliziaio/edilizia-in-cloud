/** La cronologia della commessa: la somma delle varianti approvate, e che cosa si legge quando gli importi non arrivano (24/12/2026). */
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ varianti: [] as unknown[] }));
vi.mock("@/hooks/useFileRiservati", () => ({ useFileRiservati: () => [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  const q: Record<string, unknown> = {};
  for (const passo of ["select", "eq", "not", "in", "is", "order", "limit"]) q[passo] = () => q;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: tabella === "ordini_variazione" ? mock.varianti : [], error: null }).then(ok);
  return q;
} } }));
import { TimelineCantiere } from "@/components/orders/TimelineCantiere";

const variante = (id: string, impatto_economico: number | null) => ({ id, titolo: `Variante ${id}`, impatto_economico, status: "approvato", firmato_il: "2026-12-01T09:00:00Z", richiesto_il: null as null });
const apri = async (...varianti: unknown[]) => {
  mock.varianti = varianti;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TimelineCantiere orderId="o" companyId="c" adminView /></QueryClientProvider>);
  await screen.findByText("Variante a");
  return screen.getByText("Lavori extra approvati (2)").parentElement!.textContent!.replace(/\u00a0/g, " ");
};
afterEach(cleanup);

it("con gli importi scrive la somma e il valore di ogni variante", async () => {
  expect(await apri(variante("a", 400), variante("b", -150))).toContain("+250,00 €");
  expect(screen.getAllByText(/Importo lavoro extra/)).toHaveLength(2);
});
it("senza importi scrive «—»: la variante resta, la cifra no", async () => {
  expect(await apri(variante("a", null), variante("b", null))).toBe("Lavori extra approvati (2)—");
  expect(screen.getByText("Variante b")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/€|0,00/);
});
