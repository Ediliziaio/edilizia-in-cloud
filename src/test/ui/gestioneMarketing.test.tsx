import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSocialManagerData } from "@/hooks/useSocialManagerData";
import { loadSocialPostsLocal } from "@/lib/social/storage";
import { ImpostazioniPubblicita, type StatoCollegamenti } from "@/components/ads/ImpostazioniPubblicita";

vi.mock("@/hooks/useAdAutomationRules", () => ({ useAdAutomationRules: () => ({ rules: [] as const }) }));
vi.mock("@/hooks/useMetaPixelConfig", () => ({ useMetaPixelConfig: () => ({ isLoading: true }) }));
vi.mock("@/hooks/useAdSpendGuard", () => ({ useAdSpendGuard: () => ({ config: { monthly_cap_cents: 0, daily_cap_cents: 0, campaign_approval_threshold_cents: 0 }, isLoading: true }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => {
    const missing = () => Promise.resolve({ error: new Error("table does not exist") });
    const risposta = missing();
    return { select() { return this; }, insert() { return this; }, eq() { return this; },
      order() { return this; }, then: risposta.then.bind(risposta), single: missing };
  } },
}));

const post = { id: "local-1", text: "Cantiere", contentType: "post", hashtags: [], platforms: ["facebook"],
  scheduled_at: "", created_at: "2026-01-01", status: "draft" } as const;
async function social() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useSocialManagerData("azienda"), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  return result;
}
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe("Gestione aziendale senza tabelle social", () => {
  it.each(["review", "scheduled"] as const)("non conferma %s nel browser", async status => {
    const s = await social();
    await act(async () => {
      await expect(s.current.addPost({ ...post, platforms: [], hashtags: [], status })).rejects.toThrow("servizio social");
    });
    expect(loadSocialPostsLocal("azienda")).toEqual([]);
  });
  it("recupera le vecchie programmazioni come bozze, senza ripristinarle dopo la cancellazione", async () => {
    localStorage.setItem("eic_social_connections_azienda_posts", JSON.stringify([{ ...post, status: "scheduled" }]));
    const s = await social();
    expect(s.current.posts[0].status).toBe("draft");
    await act(async () => {
      await expect(s.current.updatePost(post.id, { status: "scheduled" })).rejects.toThrow("solo su questo dispositivo");
      await s.current.deletePost(post.id);
    });
    expect(loadSocialPostsLocal("azienda")).toEqual([]);
  });
  it("non perde il testo confermando una bozza quando lo spazio è esaurito", async () => {
    const s = await social();
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("quota"); });
    await act(async () => {
      await expect(s.current.addPost({ ...post, platforms: [], hashtags: [] })).rejects.toThrow("spazio");
    });
    expect(s.current.posts).toHaveLength(0);
  });
});

it("consente di rileggere Google Ads senza perdere lo stato Facebook", () => {
  const riprova = vi.fn();
  const mostra = (google: StatoCollegamenti["google"]) => <MemoryRouter><ImpostazioniPubblicita
    companyId="azienda" puoCambiare={false} collegamenti={{ facebook: "si", pagine: ["Edile"], conto: "Conto Meta", contiTrovati: 1, riprova: vi.fn(), google }}
  /></MemoryRouter>;
  const { rerender } = render(mostra({ collegato: false, numeroCliente: null, nonLetto: true, riprova }));
  expect(screen.getByText("Conto Meta")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Riprova: Google Ads" }));
  expect(riprova).toHaveBeenCalledOnce();
  rerender(mostra({ collegato: true, numeroCliente: null }));
  expect(screen.getByText("Scegli il conto pubblicitario")).toBeTruthy();
  rerender(mostra({ collegato: true, numeroCliente: "123" }));
  expect(screen.getByText("Conto numero 123")).toBeTruthy();
});
