/**
 * Render infissi, «Correggi questo render (1ª correzione entro 10 min inclusa)»: la pagina salvava prima la
 * sessione come nuova (`status: "pending"`, `result_urls: null`) e il server, che riconosce la correzione dal
 * render ancora presente, rigenerava da capo scalando un credito.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import RenderNewV2 from "@/pages/azienda/RenderNewV2";
import { createFallbackWindowSceneAnalysis } from "@/modules/render/lib/windowSceneAnalysis";
import { correzioneInclusa, renderDaCorreggere } from "../../../supabase/functions/generate-render/correzione";

type Riga = Record<string, unknown>;
const finto = vi.hoisted(() => ({
  riga: {} as Record<string, unknown>,
  scritture: [] as Record<string, unknown>[],
  inviate: [] as Record<string, unknown>[],
  crediti: 0,
  daCapo: 0,
  avvisa: null as null | ((p: { new: Record<string, unknown> }) => void),
}));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/lib/render/preloadImage", () => ({ preloadImage: async () => true }));
vi.mock("@/components/render/RenderCrmLinker", () => ({ RenderCrmLinker: (): null => null }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" }, user: { id: "u1" } }) }));
vi.mock("@/components/render/BeforeAfterSlider", () => ({ BeforeAfterSlider: ({ afterUrl }: { afterUrl: string }) => <img alt="render" src={afterUrl} /> }));
vi.mock("@/integrations/supabase/client", () => {
  const query = (tabella: string) => {
    const q = {
      select: () => q, eq: () => q, order: () => q, limit: () => q, in: () => q,
      update: (dati: Record<string, unknown>) => {
        if (tabella === "render_sessions") { finto.scritture.push(dati); Object.assign(finto.riga, dati); }
        return q;
      },
      single: async () => ({ data: { ...finto.riga }, error: null as null }),
      maybeSingle: async () => ({ data: tabella === "render_sessions" ? { ...finto.riga } : { balance: 5 }, error: null as null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok),
    };
    return q;
  };
  const canale = { on: (_e: string, _f: unknown, avvisa: typeof finto.avvisa) => { finto.avvisa = avvisa; return canale; }, subscribe: () => canale };
  return {
    supabase: {
      from: query,
      auth: { getSession: async () => ({ data: { session: null as null } }) },
      storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "https://finto/foto.jpg" }, error: null as null }) }) },
      channel: () => canale,
      removeChannel: async () => { finto.avvisa = null; },
      functions: {
        // Come il server: la correzione si riconosce dal render ancora nella sessione.
        invoke: async (_nome: string, { body }: { body: Record<string, unknown> }) => {
          finto.inviate.push(body);
          const correzione = renderDaCorreggere(body.refine, finto.riga) !== null;
          if (!correzione) finto.daCapo += 1;
          if (!correzione || !correzioneInclusa(finto.riga, Date.now())) finto.crediti += 1;
          Object.assign(finto.riga, { status: "processing", processing_started_at: new Date().toISOString(), error_message: null });
          return { data: { success: true, status: "processing" }, error: null as null };
        },
      },
    },
  };
});

const BASE = "https://finto.supabase.co/storage/v1/object/public/render-results/az/s1/";
const VECCHIO = `${BASE}render_1.png`;
const NUOVO = `${BASE}render_2.png`;
const foto = { width: 800, height: 1000, orientation: "portrait" as const };
const analisi = createFallbackWindowSceneAnalysis(foto);
const scelte = {
  tipo: "F2A", profilo: "pvc", manigliaCentrale: false, coloreInfisso: "ral9016", tipoManiglia: "q_moderna", coloreHw: "cromo",
  cass: false, cassMat: "stesso_colore", cassCol: "", tapp: "no", tappCol: "stesso", traverso: "auto", cerniere: "visibili", nodo: "simmetrico",
};

function apri(extra: Riga = {}, istantanea: Riga = {}) {
  finto.riga = {
    id: "s1", status: "completed", result_urls: [VECCHIO], foto_analisi: analisi, error_message: null, meta: {},
    processing_started_at: new Date(Date.now() - 3 * 60_000).toISOString(), processing_completed_at: new Date(Date.now() - 2 * 60_000).toISOString(),
    ...extra,
  };
  sessionStorage.setItem("render-wizard-v2-resume", JSON.stringify({
    ts: Date.now(), sessionId: "s1", photoPath: "az/foto.jpg", step: 7, state: scelte, notes: "Maniglia più scura",
    selectedOpeningIds: analisi.openings.map((o) => o.id), photoMeta: foto, contactId: null, opportunityId: null, ...istantanea,
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><RenderNewV2 /></MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Riprendi" }));
}
const CORREGGI = { name: /Correggi questo render/ };
const immagine = () => screen.queryByRole("img", { name: "render" })?.getAttribute("src") ?? null;
/** Il server aggiorna la riga e il canale in diretta la consegna. */
const server = async (dati: Riga) => { Object.assign(finto.riga, dati); await act(async () => { finto.avvisa?.({ new: { ...finto.riga } }); }); };
const correggi = async () => {
  fireEvent.click(await screen.findByRole("button", CORREGGI));
  await waitFor(() => expect(finto.avvisa).not.toBeNull());
};

beforeEach(() => {
  Object.assign(finto, { scritture: [], inviate: [], crediti: 0, daCapo: 0, avvisa: null });
  sessionStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("correzione inclusa di un render infissi", () => {
  it("salva solo la configurazione, non scala crediti e tiene il render di prima finché non arriva il nuovo", async () => {
    apri();
    await correggi();
    expect(finto.scritture).toHaveLength(1);
    expect(Object.keys(finto.scritture[0])).toEqual(["config"]);
    expect(finto.inviate).toEqual([expect.objectContaining({ session_id: "s1", refine: true })]);
    expect({ crediti: finto.crediti, daCapo: finto.daCapo }).toEqual({ crediti: 0, daCapo: 0 });
    expect(immagine()).toBe(VECCHIO);

    // Una riga «completed» che è ancora quella di prima non chiude l'attesa.
    await act(async () => { finto.avvisa?.({ new: { ...finto.riga, status: "completed", processing_started_at: undefined } }); });
    expect(screen.queryByText("Render completato")).toBeNull();
    expect(immagine()).toBe(VECCHIO);

    await server({ status: "completed", result_urls: [NUOVO], processing_completed_at: new Date().toISOString() });
    expect(await screen.findByText("Render completato")).toBeInTheDocument();
    expect(immagine()).toBe(NUOVO);
  });

  it("se non riesce lo dice, lascia il render di prima e «Riprova» è ancora una correzione inclusa", async () => {
    apri();
    await correggi();
    await server({ status: "completed", error_message: "Il servizio immagini non risponde" });
    expect(await screen.findByText("Correzione non riuscita: il render di prima è rimasto")).toBeInTheDocument();
    expect(screen.getByText("Il servizio immagini non risponde")).toBeInTheDocument();
    expect(immagine()).toBe(VECCHIO);

    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await waitFor(() => expect(finto.inviate).toHaveLength(2));
    expect(finto.inviate[1]).toMatchObject({ refine: true });
    expect(finto.scritture.every((s) => Object.keys(s).join() === "config")).toBe(true);
    expect({ crediti: finto.crediti, daCapo: finto.daCapo }).toEqual({ crediti: 0, daCapo: 0 });
  });

  it("interrotta dal server («failed» col render dentro): alla ripresa il render di prima si vede", async () => {
    apri({ status: "failed", error_message: "Render interrotto dal sistema per timeout." });
    expect(await screen.findByRole("button", CORREGGI)).toBeInTheDocument();
    expect(immagine()).toBe(VECCHIO);
  });

  it("ripresa a metà di una correzione: si vede il render di prima e si aspetta quello nuovo", async () => {
    apri({ status: "processing", processing_started_at: new Date().toISOString() });
    await waitFor(() => expect(finto.avvisa).not.toBeNull());
    expect(immagine()).toBe(VECCHIO);
    await server({ status: "completed", result_urls: [NUOVO], processing_completed_at: new Date().toISOString() });
    expect(await screen.findByText("Render completato")).toBeInTheDocument();
    expect(immagine()).toBe(NUOVO);
  });

  it("con le scelte cambiate non è una correzione: lo dice e genera un render nuovo", async () => {
    apri({}, { scelteCambiate: true });
    const variante = await screen.findByRole("button", { name: "Genera variante" });
    expect(screen.queryByRole("button", CORREGGI)).toBeNull();
    expect(screen.getByText("Hai cambiato le scelte: si genera un render nuovo e si usa un credito.")).toBeInTheDocument();
    fireEvent.click(variante);
    await waitFor(() => expect(finto.inviate).toHaveLength(1));
    expect(finto.inviate[0]).toMatchObject({ refine: false });
    expect(finto.scritture[0]).toMatchObject({ status: "pending", result_urls: null });
  });
});
