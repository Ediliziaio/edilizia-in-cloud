import { MovimentoDialog } from "@/components/orders/generali/investitori/MovimentoDialog";
import type { Fonte } from "@/lib/orders/generali/investitoriConti";
import { expect, it, vi } from "vitest";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAggiungiMovimento } from "@/hooks/useGeneraleInvestitori";

const db = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("@/hooks/useGeneralePiano", () => ({ useGeneralePianoNumeri: vi.fn() }));

it("gestisce la risposta persa, distingue una rettifica e accetta un secondo versamento identico", async () => {
  const righe = new Map<string, Record<string, unknown>>();
  let chiave = "";
  const query = {
    select: () => query,
    eq: (campo: string, valore: string) => {
      if (campo === "id") chiave = valore;
      return query;
    },
    single: () => ({ data: { company_id: "azienda" } }),
    maybeSingle: () => ({ data: righe.get(chiave) }),
    insert: (r: Record<string, unknown> & { id: string }) => {
      if (righe.has(r.id)) return { error: { code: "23505" } };
      righe.set(r.id, r);
      if (righe.size === 1) throw new Error("Risposta persa");
      return { error: null };
    },
  };
  db.from.mockReturnValue(query);
  const client = new QueryClient();
  const { result } = renderHook(() => useAggiungiMovimento("operazione"), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  const registra = result.current.mutateAsync;
  const m = { id: "primo", fonteId: "socio", tipo: "versamento" as const, data: "2025-01-01", importo: 100000, nota: null as string | null };
  await expect(registra(m)).rejects.toThrow("Risposta persa");
  await registra(m);
  await expect(registra({ ...m, importo: 150000 })).rejects.toThrow("dati diversi");
  expect(righe.size).toBe(1);
  expect(righe.get(m.id)?.importo).toBe(100000);
  await registra({ ...m, id: "secondo" });
  expect(righe.size).toBe(2);
});

it("riusa l’identificativo nello stesso modulo e lo rinnova quando si riapre", async () => {
  const chiudi = vi.fn();
  const ids: string[] = [];
  const query = {
    select: () => query,
    eq: () => query,
    single: () => ({ data: { company_id: "azienda" } }),
    insert: ({ id }: { id: string }) => {
      ids.push(id);
      return { error: ids.length === 1 ? new Error("Offline") : null };
    },
  };
  db.from.mockReturnValue(query);
  const fonte: Fonte = {
    id: "socio", tipo: "capitale", nome: "Socio", soggetto: "persona",
    clienteId: null, email: null, impegno: 100000, quotaUtilePct: 25,
    tassoPct: null, dataInizio: null, scadenza: null, nota: null, ordine: 0,
  };
  const client = new QueryClient();
  const dialogo = (open: boolean) => (
    <QueryClientProvider client={client}>
      <MovimentoDialog open={open} onOpenChange={chiudi} generaleId="operazione" fonte={fonte} oggi="2025-01-01" />
    </QueryClientProvider>
  );
  const { rerender } = render(dialogo(true));
  const salva = () => {
    fireEvent.change(screen.getByLabelText("Importo (€)"), { target: { value: "50000" } });
    fireEvent.click(screen.getByRole("button", { name: "Registra" }));
  };
  salva();
  await waitFor(() => expect(ids).toHaveLength(1));
  expect(chiudi).not.toHaveBeenCalled();
  salva();
  await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
  rerender(dialogo(false));
  rerender(dialogo(true));
  salva();
  await waitFor(() => expect(ids).toHaveLength(3));
  expect(ids[0]).toBeTruthy();
  expect(ids[0]).toBe(ids[1]);
  expect(ids[2]).not.toBe(ids[1]);
});
