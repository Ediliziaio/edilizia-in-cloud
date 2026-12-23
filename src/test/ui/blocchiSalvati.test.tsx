/**
 * La disposizione di una scheda del Cruscotto: vale la mia, poi quella dell'azienda, poi quella di
 * partenza. Chi amministra può salvarla per tutti; tornare indietro è un gesto solo.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBlocchiSalvati, useSalvaScheda } from "@/hooks/useBlocchiSalvati";
import { blocchiStandard, disegnoStandard, type Blocco } from "@/lib/cruscotto/blocchi";

const m = vi.hoisted(() => ({ righe: [] as unknown[], attesa: null as Promise<unknown> | null, salvate: [] as Record<string, unknown>[], eliminate: [] as string[] }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" } }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/lib/dashboardBuilder/api", () => ({ saveDashboard: async (x: Record<string, unknown>) => { m.salvate.push(x); return { dashboard_id: "nuova" }; } }));
vi.mock("@/integrations/supabase/client", () => {
  const lettura = { select: () => lettura, eq: () => lettura, like: () => lettura, then: (ok: (x: unknown) => unknown) => (m.attesa ?? Promise.resolve()).then(() => ok({ data: m.righe, error: null as string | null })) };
  return { supabase: { from: () => ({ ...lettura, delete: () => ({ eq: async (_: string, id: string) => { m.eliminate.push(id); return { error: null as string | null }; } }) }) } };
});

const riga = (id: string, scope: string, blocchi: Blocco[], owner = "io") => ({
  id, icon: "standard:marketing", scope, owner_id: owner, updated_at: "2026-12-23T10:00:00Z", dashboard_versions: [{ layout: disegnoStandard("marketing", blocchi) }],
});
const solo = (riquadro: string): Blocco[] => [{ tipo: "area", id: `marketing:${riquadro}`, area: "marketing", riquadro }];
function involucro() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => { m.righe = []; m.attesa = null; m.salvate = []; m.eliminate = []; localStorage.clear(); });
afterEach(cleanup);

describe("la disposizione di una scheda", () => {
  it("senza niente di salvato è quella di partenza, sempre lo stesso elenco", async () => {
    const { result, rerender } = renderHook(() => useBlocchiSalvati("marketing"), { wrapper: involucro() });
    expect(result.current).toEqual(blocchiStandard("marketing"));
    await waitFor(() => expect(localStorage.length).toBe(1));
    const prima = result.current;
    rerender();
    expect(result.current).toBe(prima);
  });

  it("vale la mia, poi quella dell'azienda; la volta dopo si apre già così, prima della risposta", async () => {
    m.righe = [riga("a", "company", solo("canali"), "capo"), riga("b", "personal", solo("persone"))];
    const { result } = renderHook(() => useBlocchiSalvati("marketing"), { wrapper: involucro() });
    await waitFor(() => expect(result.current.map((b) => b.id)).toEqual(["marketing:persone"]));
    cleanup();
    m.attesa = new Promise(() => {});
    const { result: dopo } = renderHook(() => useBlocchiSalvati("marketing"), { wrapper: involucro() });
    expect(dopo.current.map((b) => b.id)).toEqual(["marketing:persone"]);
  });

  it("una copia vecchia con un riquadro che non esiste più si apre lo stesso", () => {
    const vecchia = riga("b", "personal", solo("canali"));
    vecchia.dashboard_versions[0].layout.widgets.push({ id: "marketing:sparito", type: "text_markdown", x: 0, y: 9, w: 6, h: 4, config: { area: "marketing", riquadro: "sparito" } });
    localStorage.setItem("cruscotti-blocchi:azienda:io", JSON.stringify([vecchia]));
    m.attesa = new Promise(() => {});
    const { result } = renderHook(() => useBlocchiSalvati("marketing"), { wrapper: involucro() });
    expect(result.current.map((b) => b.id)).toEqual(["marketing:canali"]);
  });

  it("si salva sulla mia riga; per tutti si scrive quella dell'azienda e la mia lascia il posto", async () => {
    m.righe = [riga("a", "company", solo("canali"), "capo"), riga("b", "personal", solo("persone"))];
    const { result } = renderHook(() => useSalvaScheda("marketing"), { wrapper: involucro() });
    await waitFor(() => expect(result.current.riga?.personale).toBe("b"));
    await act(async () => { await result.current.salva.mutateAsync({ blocchi: solo("fasi"), ambito: "personal" }); });
    expect(m.salvate[0]).toMatchObject({ dashboardId: "b", scope: "personal", icon: "standard:marketing", name: "Marketing" });
    expect(m.salvate[0].layout).toEqual(disegnoStandard("marketing", solo("fasi")));
    expect(m.eliminate).toEqual([]);
    await act(async () => { await result.current.salva.mutateAsync({ blocchi: solo("fasi"), ambito: "company" }); });
    expect(m.salvate[1]).toMatchObject({ dashboardId: "a", scope: "company" });
    expect(m.eliminate).toEqual(["b"]);
  });

  it("tornare indietro toglie la mia; per tutti anche quella dell'azienda", async () => {
    m.righe = [riga("a", "company", solo("canali"), "capo"), riga("b", "personal", solo("persone"))];
    const { result } = renderHook(() => useSalvaScheda("marketing"), { wrapper: involucro() });
    await waitFor(() => expect(result.current.riga?.personale).toBe("b"));
    await act(async () => { await result.current.ripristina.mutateAsync("personal"); });
    expect(m.eliminate).toEqual(["b"]);
    await act(async () => { await result.current.ripristina.mutateAsync("company"); });
    expect(m.eliminate).toEqual(["b", "b", "a"]);
  });
});
