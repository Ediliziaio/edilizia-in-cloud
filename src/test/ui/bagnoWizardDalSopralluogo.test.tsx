/**
 * «Crea preventivo bagno» dal sopralluogo, a pagina intera: il wizard vero coi suoi hook
 * veri (finto solo il database) nasce coi dati del locale, li scrive nel preventivo creato
 * e salva il collegamento a parte, senza passare dal salvataggio del modulo.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";

vi.setConfig({ testTimeout: 30_000 });

const SOP = "11111111-1111-4111-8111-111111111111";
const PIANTA = "22222222-2222-4222-8222-222222222222";
const finti = vi.hoisted(() => ({ salvaCollegamento: vi.fn(), chiesto: [] as unknown[] }));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn(), dismiss: vi.fn() }) }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", email: "titolare@example.it" }, profile: { id: "u1", company_id: "c1" }, effectiveCompany: { id: "c1", name: "Impresa di prova" }, companyId: "c1", loading: false }),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => new Proxy({}, { get: (_t, p) => (typeof p === "string" && p.startsWith("can") ? true : undefined) }),
}));
vi.mock("@/hooks/useSupportoModelliPreventivo", () => ({ useSupportoModelloPreventivo: () => ({ supported: true, isLoading: false }) }));
vi.mock("@/lib/bagni/collegamentoBagno", async (vero) => {
  const modulo = await vero<typeof import("@/lib/bagni/collegamentoBagno")>();
  const misure = {
    livelloId: "piano", localeId: "bagno-1", nome: "Bagno", superficieMq: 5.04, perimetroMl: 9, altezzaM: 2.7, larghezzaM: 2.1, profonditaM: 2.4,
    aperture: [{ tipo: "porta", larghezzaCm: 80, altezzaCm: 210, davanzaleCm: 0, stimata: false }], elementi: [] as never[], stimate: { contorno: false, altezza: false },
  };
  return {
    ...modulo,
    salvaCollegamentoBagno: finti.salvaCollegamento,
    useRilievoDelBagno: (c: unknown) => {
      finti.chiesto.push(c);
      return { data: c ? {
        codice: "SOP-TEST-001", titoloPianta: "Bagno", misure, foto: [] as never[],
        dati: { immobile_superficie_mq: 5.04, perimetro_ml: 9, altezza_rivestimento_m: 2.1, numero_bagni: 1, note: "Scarico a parete",
          cantiere_indirizzo: "Via Roma 12", cantiere_citta: "Torino", cantiere_provincia: "TO", cantiere_cap: "10100", cliente_id: null as never, opportunita_id: null as never },
        collegamento: { survey_id: "11111111-1111-4111-8111-111111111111", survey_area_id: null as never, planimetria_id: "22222222-2222-4222-8222-222222222222", planimetria_locale_id: "bagno-1" },
      } : undefined };
    },
  };
});
vi.mock("@/integrations/supabase/client", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).__inserimentiBagno = [] as Array<{ tabella: string; riga: Record<string, unknown> }>;
  const catena = (tabella: string): unknown => {
    let singolo = false;
    let inserita: Record<string, unknown> | null = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p: any = new Proxy(function () {}, {
      get: (_t, nome) => {
        if (nome === "then") return (ok: (v: unknown) => unknown) => Promise.resolve({
          data: inserita ? { id: "p1", company_id: "c1", code: "BGN-2026-0001", stato: "bozza", ...inserita } : singolo ? null : [], error: null as null, count: 0,
        }).then(ok);
        if (nome === "maybeSingle" || nome === "single") return () => { singolo = true; return p; };
        if (nome === "insert" || nome === "upsert") {
          return (riga: Record<string, unknown>) => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (globalThis as any).__inserimentiBagno.push({ tabella, riga });
            inserita = riga;
            return p;
          };
        }
        return () => p;
      },
    });
    return p;
  };
  const nulla = () => Promise.resolve({ data: null as null, error: null as null });
  type Canale = { on: () => Canale; subscribe: () => Canale; unsubscribe: () => void };
  const canale: Canale = { on: () => canale, subscribe: () => canale, unsubscribe: (): void => undefined };
  return {
    supabase: {
      from: (t: string) => catena(t),
      rpc: (nome: string) => (nome === "genera_codice_progetto" ? Promise.resolve({ data: "BGN-2026-0001", error: null as null }) : nulla()),
      functions: { invoke: nulla },
      storage: { from: () => ({ upload: nulla, download: nulla, remove: nulla, list: () => Promise.resolve({ data: [], error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }), createSignedUrl: () => Promise.resolve({ data: { signedUrl: "" }, error: null }), createSignedUrls: () => Promise.resolve({ data: [], error: null }) }) },
      auth: { getSession: () => Promise.resolve({ data: { session: null } }), getUser: () => Promise.resolve({ data: { user: { id: "u1" } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: (): void => undefined } } }) },
      channel: () => canale, removeChannel: (): void => undefined,
    },
  };
});

import BagniWizard from "@/pages/azienda/bagni/BagniWizard";

const inserimenti = () => (globalThis as unknown as { __inserimentiBagno: Array<{ tabella: string; riga: Record<string, unknown> }> }).__inserimentiBagno;

function monta(indirizzo: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[indirizzo]}>
          <Routes>
            <Route path="/azienda/bagni/nuovo" element={<BagniWizard />} />
            <Route path="/azienda/bagni/:id/modifica" element={<div>preventivo creato</div>} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return screen.findByRole("navigation", { name: /Fasi del preventivo/ }, { timeout: 8000 });
}

beforeEach(() => { inserimenti().length = 0; finti.salvaCollegamento.mockReset(); finti.salvaCollegamento.mockResolvedValue("browser"); finti.chiesto.length = 0; localStorage.clear(); });
afterEach(cleanup);

describe("Wizard bagni aperto da «Crea preventivo bagno»", () => {
  it("nasce coi dati del locale e del cantiere, e salva il collegamento a parte", async () => {
    await monta(`/azienda/bagni/nuovo?sopralluogo=${SOP}&pianta=${PIANTA}&locale=bagno-1`);
    expect(finti.chiesto.at(-1)).toEqual({ survey_id: SOP, survey_area_id: null, planimetria_id: PIANTA, planimetria_locale_id: "bagno-1" });
    fireEvent.change(screen.getByPlaceholderText("Mario"), { target: { value: "Anna" } });
    fireEvent.change(screen.getByPlaceholderText("Rossi"), { target: { value: "Verdi" } });
    fireEvent.change(screen.getByPlaceholderText("+39 333 1234567"), { target: { value: "347 765 4321" } });
    fireEvent.click(await screen.findByRole("button", { name: /Crea e continua/ }));
    await waitFor(() => expect(inserimenti().some((i) => i.tabella === "bgn_progetti")).toBe(true), { timeout: 5000 });
    const riga = inserimenti().find((i) => i.tabella === "bgn_progetti")!.riga;
    expect(riga).toMatchObject({
      cliente_nome: "Anna", immobile_superficie_mq: 5.04, perimetro_ml: 9, altezza_rivestimento_m: 2.1, numero_bagni: 1,
      note: "Scarico a parete", cantiere_indirizzo: "Via Roma 12", cantiere_citta: "Torino",
    });
    // Le colonne di collegamento possono non esserci ancora: non passano mai dal salvataggio del modulo.
    for (const colonna of ["survey_id", "survey_area_id", "planimetria_id", "planimetria_locale_id"]) expect(riga).not.toHaveProperty(colonna);
    await waitFor(() => expect(finti.salvaCollegamento).toHaveBeenCalledWith("p1", "c1", expect.objectContaining({ survey_id: SOP, planimetria_id: PIANTA, planimetria_locale_id: "bagno-1" })));
    expect(await screen.findByText("preventivo creato")).toBeTruthy();
  });

  it("aperto senza sopralluogo non chiede niente e non collega niente", async () => {
    await monta("/azienda/bagni/nuovo");
    expect(finti.chiesto.every((c) => c === null)).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("Mario"), { target: { value: "Anna" } });
    fireEvent.change(screen.getByPlaceholderText("Rossi"), { target: { value: "Verdi" } });
    fireEvent.change(screen.getByPlaceholderText("+39 333 1234567"), { target: { value: "347 765 4321" } });
    fireEvent.click(await screen.findByRole("button", { name: /Crea e continua/ }));
    await waitFor(() => expect(inserimenti().some((i) => i.tabella === "bgn_progetti")).toBe(true), { timeout: 5000 });
    const riga = inserimenti().find((i) => i.tabella === "bgn_progetti")!.riga;
    expect(riga.immobile_superficie_mq ?? null).toBeNull();
    expect(await screen.findByText("preventivo creato")).toBeTruthy();
    expect(finti.salvaCollegamento).not.toHaveBeenCalled();
  });
});
