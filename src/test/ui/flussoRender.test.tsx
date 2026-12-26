import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  righe: [] as Record<string, unknown>[],
  stato: { status: "processing", result_urls: null } as Record<string, unknown>,
  invoke: vi.fn(),
  carica: vi.fn(),
  salva: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      insert: (riga: Record<string, unknown>) => { db.righe.push(riga); return { select: () => ({ single: async () => ({ data: { id: "s1" }, error: null as unknown }) }) }; },
      select: () => ({ eq: () => ({ single: async () => ({ data: db.stato }) }) }),
      update: () => ({ eq: () => ({ eq: async () => ({ error: null as unknown }), then: (f: (x: unknown) => void) => f({ error: null }) }) }),
    }),
    functions: { invoke: db.invoke },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "utente" } }) }));
vi.mock("@/lib/render/renderStorage", () => ({ uploadRenderOriginal: db.carica }));
vi.mock("@/lib/render/preloadImage", () => ({ preloadImage: async (): Promise<void> => undefined }));
vi.mock("@/lib/render/salvaConfigurazioneSessione", () => ({ salvaConfigurazioneSessione: db.salva }));
vi.mock("@/lib/planimetrie/render/fotoDaPianta", () => ({ prendiDaPianta: (): unknown => null }));
vi.mock("@/components/render/guscio/useContattoSessione", () => ({ useContattoSessione: (): void => undefined }));
vi.mock("@/modules/render/lib/edgeFunctionClient", () => ({
  getEdgeFunctionAuthHeaders: async () => ({}),
  resolveEdgeFunctionErrorMessage: async ({ error, data }: { error?: { message?: string }; data?: { error?: string } }) => data?.error ?? error?.message ?? "",
}));

import { useFlussoRender, type ModuloRender } from "@/components/render/guscio/useFlussoRender";

interface Scelte { colore: string; note: string }
const MODULO: ModuloRender<Scelte, { aperture: number }> = {
  tabella: "render_tetto_sessions", bucket: "tetto-originals", percorso: (c, e) => `${c}/x.${e}`, funzione: "generate-roof-render",
  iniziale: { colore: "rosso", note: "" }, note: "note", attesaMax: 420, chiavi: () => [], colonne: { module_type: "prova" },
};
const META = { width: 1200, height: 800, orientation: "landscape" as const };

async function pronto(modulo: ModuloRender<Scelte, { aperture: number }> = MODULO) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useFlussoRender(modulo), { wrapper });
  act(() => result.current.nuovaFoto(new File(["x"], "casa.HEIC"), META));
  await act(() => result.current.vaiAlleScelte());
  return result;
}

beforeEach(() => {
  db.righe.length = 0;
  db.stato = { status: "processing", result_urls: null };
  db.invoke.mockReset();
  db.carica.mockReset().mockResolvedValue({ storagePath: "azienda/x.jpg" });
  db.salva.mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:foto", revokeObjectURL: (): void => undefined }));
});
afterEach(cleanup);

it("la foto apre una sola sessione, sotto l'azienda, e porta alle scelte", async () => {
  const f = await pronto();
  expect(f.current.fase).toBe("scelte");
  await act(() => f.current.vaiAlleScelte());
  expect(db.righe).toHaveLength(1);
  expect(db.righe[0]).toMatchObject({ company_id: "azienda", created_by: "utente", module_type: "prova", original_photo_url: "azienda/x.jpg" });
});

it("se la foto non parte si resta lì, con il motivo e la foto scelta", async () => {
  db.carica.mockRejectedValue(new Error("file troppo grande"));
  const f = await pronto();
  expect(f.current.fase).toBe("foto");
  expect(f.current.erroreCarico).toBeTruthy();
  expect(f.current.anteprima).toBe("blob:foto");
  expect(db.righe).toHaveLength(0);
});

it("«Genera» premuto due volte di fila chiede un render solo, con le scelte e le misure della foto", async () => {
  let rispondi: (x: unknown) => void = () => undefined;
  db.invoke.mockReturnValue(new Promise((r) => { rispondi = r; }));
  const f = await pronto();
  act(() => f.current.setConfig((c) => ({ ...c, colore: "nero" })));
  await act(async () => { void f.current.genera(); });
  await act(async () => { void f.current.genera(); });
  await waitFor(() => expect(db.invoke).toHaveBeenCalled());
  expect(db.invoke).toHaveBeenCalledTimes(1);
  expect(db.invoke).toHaveBeenCalledWith("generate-roof-render", expect.objectContaining({
    body: expect.objectContaining({ session_id: "s1", target_width: 1200, target_height: 800, config: expect.objectContaining({ colore: "nero" }) }),
  }));
  await act(async () => rispondi({ data: { result_urls: ["https://x/r.png"] }, error: null }));
  await waitFor(() => expect(f.current.risultato).toBe("https://x/r.png"));
  expect(f.current.generando).toBe(false);
});

it("un render fallito dice perché, lascia le scelte e il render di prima, e si può riprovare", async () => {
  db.invoke.mockResolvedValueOnce({ data: { result_urls: ["https://x/1.png"] }, error: null }).mockResolvedValueOnce({ data: { error: "Modello occupato" }, error: null });
  const f = await pronto();
  act(() => f.current.setConfig((c) => ({ ...c, colore: "nero" })));
  await act(() => f.current.genera());
  await act(() => f.current.genera());
  expect(f.current.fallito).toEqual({ messaggio: "Modello occupato" });
  expect(f.current.risultato).toBe("https://x/1.png");
  expect(f.current.config.colore).toBe("nero");
  expect(f.current.raggiungibili).toEqual(["foto", "scelte", "render"]);
});

it("se le scelte non si salvano il render non parte e non costa niente", async () => {
  db.salva.mockResolvedValue({ ok: false, messaggio: "Non salvato" });
  const f = await pronto();
  await act(() => f.current.genera());
  expect(db.invoke).not.toHaveBeenCalled();
  expect(f.current.fallito?.messaggio).toBe("Non salvato");
});

it("se il collegamento si chiude prima della fine si continua ad aspettare: il render arriva lo stesso", async () => {
  db.stato = { status: "completed", result_urls: ["https://x/tardi.png"] };
  db.invoke.mockResolvedValue({ data: null, error: { message: "idle timeout limit (150s)" } });
  const f = await pronto();
  await act(() => f.current.genera());
  await waitFor(() => expect(f.current.risultato).toBe("https://x/tardi.png"));
  expect(f.current.fallito).toBeNull();
});

it("la lettura non riuscita non blocca: si va avanti con il ripiego", async () => {
  const f = await pronto({ ...MODULO, leggi: async () => { throw new Error("illeggibile"); }, ripiego: () => ({ aperture: 0 }) });
  await waitFor(() => expect(f.current.erroreLettura).toBe("illeggibile"));
  expect(f.current.analisi).toEqual({ aperture: 0 });
  expect(f.current.attendeLettura).toBe(false);
});
