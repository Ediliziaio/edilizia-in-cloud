// Cartelle documenti: i numeri compaiono uno alla volta e, se si lascia la pagina a metà, al ritorno si riconta.
// Con React Query vero: con la lettura simulata il difetto (parziali presi per buoni un minuto) non si vede.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ fermaB: true, lette: [] as string[] }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "a1" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: () => ({ abortSignal: async () => ({ data: null as null, error: { code: "PGRST202" } }) }), from: () => {
  let cartella = "";
  const b = {
    select: () => b,
    eq: (c: string, v: string) => { if (c === "folder_id") cartella = v; return b; },
    abortSignal: (signal: AbortSignal) => new Promise((ok, no) => {
      stato.lette.push(cartella);
      if (cartella === "b" && stato.fermaB) signal.addEventListener("abort", () => no(new Error("annullata")));
      else ok({ count: cartella === "a" ? 4 : 7, error: null });
    }),
  };
  return b;
} } }));
import { useDocumentiPerCartella } from "@/hooks/useCartelleDocumenti";

afterEach(cleanup);

it("mostra subito il primo numero e, lasciata a metà, al ritorno conta anche il resto", async () => {
  const qc = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const prima = renderHook(() => useDocumentiPerCartella(["a", "b"]), { wrapper });
  await waitFor(() => expect(prima.result.current.data).toEqual({ a: 4 }));
  prima.unmount();
  await waitFor(() => expect(qc.isFetching()).toBe(0));

  stato.fermaB = false;
  const dopo = renderHook(() => useDocumentiPerCartella(["a", "b"]), { wrapper });
  await waitFor(() => expect(dopo.result.current.data).toEqual({ a: 4, b: 7 }));
  dopo.unmount();

  // Finito il giro i numeri sono buoni: rientrare subito non riconta.
  const quante = stato.lette.length;
  renderHook(() => useDocumentiPerCartella(["a", "b"]), { wrapper });
  expect(stato.lette).toHaveLength(quante);
});
