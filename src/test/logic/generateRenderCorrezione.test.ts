/**
 * La «1ª correzione entro 10 minuti inclusa» dei render infissi, col gestore VERO di generate-render: quanti
 * crediti si scalano, quanti se ne restituiscono e cosa resta nella sessione. Provider, storage e database finti.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbFinto, denoFinto, type Riga } from "../helpers/dbFinto";
import { createFallbackWindowSceneAnalysis } from "@/modules/render/lib/windowSceneAnalysis";
import { mapWizardToConfig, type WizardState } from "@/modules/render/lib/configMapper";

const finto = vi.hoisted(() => ({ client: null as unknown, editImage: vi.fn(), prepara: vi.fn() }));
const EDGE = "../../../supabase/functions";

vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => finto.client }));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({ requireAuth: async () => ({ userId: "u1", supabaseAdmin: finto.client }) }));
vi.mock("../../../supabase/functions/_shared/effectiveCompany.ts", () => ({ canAccessCompany: async () => true }));
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts", () => ({ checkPaymentMethod: async () => ({ allowed: true }), PAYMENT_METHOD_REQUIRED_MESSAGE: "" }));
vi.mock("../../../supabase/functions/_shared/renderImage.ts", () => ({ prepareInputImage: finto.prepara }));
vi.mock("../../../supabase/functions/_shared/renderCost.ts", () => ({ captureRealCost: async () => ({ cost_eur: 0.04, usage: {}, request_id: "r" }) }));
vi.mock("../../../supabase/functions/_shared/ai-provider/image.ts", () => ({ editImage: finto.editImage }));
vi.mock("../../../supabase/functions/_shared/ai-provider/visionQa.ts", () => ({ callVisionQa: async () => ({ checked: false, pass: true, issues: [] as string[] }) }));
vi.mock("../../../supabase/functions/_shared/ai-provider/metaPromptRewriter.ts", () => ({ rewriteToMetaPrompt: async (): Promise<null> => null }));

const BASE = "https://finto.supabase.co/storage/v1/object/public/render-results/";
const PRIMO = `${BASE}az/s1/render_1.png`;
const scelte: WizardState = {
  tipo: "F2A", profilo: "pvc", manigliaCentrale: false, coloreInfisso: "ral9016", tipoManiglia: "q_moderna", coloreHw: "cromo",
  cass: false, cassMat: "stesso_colore", cassCol: "", tapp: "no", tappCol: "stesso", traverso: "auto", cerniere: "visibili", nodo: "simmetrico",
};
const foto = { width: 800, height: 1000, orientation: "portrait" as const };
const analisi = createFallbackWindowSceneAnalysis(foto);
const config = mapWizardToConfig(scelte, "Maniglia più scura", { sceneAnalysis: analisi, selectedOpeningIds: analisi.openings.map((o) => o.id), photoMeta: foto });
const minutiFa = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

let db: DbFinto;
let lavori: Promise<unknown>[];
let credito: boolean;

/** claim_render_session come nella migrazione 20260716123000: decide lo stato della riga, sotto lock. */
function prendi(args: Record<string, unknown>) {
  const s = db.righe("render_sessions")[0];
  if (s.status === "completed" && !args._allow_completed) return { claimed: false, reason: "completed" };
  if (s.status === "processing" && Date.now() - Date.parse(String(s.processing_started_at)) < Number(args._stale_seconds) * 1000) {
    return { claimed: false, reason: "in_flight", age_sec: 1 };
  }
  Object.assign(s, { status: "processing", processing_started_at: new Date().toISOString(), error_message: null });
  return { claimed: true };
}

async function chiama(extra: Riga = {}): Promise<Response> {
  const { deno, gestore } = denoFinto({ SUPABASE_URL: "https://finto.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" });
  vi.stubGlobal("Deno", deno);
  vi.resetModules();
  const percorso = `${EDGE}/generate-render/index.ts`;
  await import(/* @vite-ignore */ percorso);
  return gestore()(new Request("https://finto/generate-render", {
    method: "POST", body: JSON.stringify({ session_id: "s1", config, refine: true, target_width: 800, target_height: 1000, ...extra }),
  }));
}
const finito = async () => { while (lavori.length) await lavori.shift(); };
const sessione = () => db.righe("render_sessions")[0];
const rpc = (nome: string) => db.chiamateRpc.filter((c) => c.nome === nome).length;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  lavori = [];
  credito = true;
  db = new DbFinto({
    render_sessions: [{
      id: "s1", company_id: "az", status: "completed", result_urls: [PRIMO], original_photo_url: "az/foto.jpg", config: {}, foto_analisi: analisi,
      processing_started_at: minutiFa(4), processing_completed_at: minutiFa(3), error_message: null, idempotency_key: "chiave-1", meta: { refinements_used: 0 },
    }],
  });
  const base = db.client;
  finto.client = {
    from: base.from,
    rpc: async (nome: string, args: Record<string, unknown>) => {
      db.chiamateRpc.push({ nome, args });
      if (nome === "claim_render_session") return { data: prendi(args), error: null as null };
      if (nome === "deduct_render_credit_v3") return { data: { status: credito ? "ok" : "insufficient", revenue_eur: 1 }, error: null as null };
      return { data: null as null, error: null as null };
    },
    storage: { from: (bucket: string) => ({ upload: async () => ({ error: null as null }), getPublicUrl: (p: string) => ({ data: { publicUrl: `${BASE.replace("render-results", bucket)}${p}` } }) }) },
  };
  finto.prepara.mockReset().mockResolvedValue({ url: "https://finto/partenza.png", meta: {}, effective_width: 800, effective_height: 1000 });
  finto.editImage.mockReset().mockResolvedValue({ imageDataUrl: "data:image/png;base64,AAAA", providerUsed: "openai", modelUsed: "m", latencyMs: 1, attempts: 1, costUsd: 0.04 });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Blob([new Uint8Array(8)], { type: "image/png" }))));
  vi.stubGlobal("EdgeRuntime", { waitUntil: (p: Promise<unknown>) => { lavori.push(p); } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("correzione inclusa dei render infissi", () => {
  it("la prima entro 10 minuti parte dal render di prima e non scala crediti; la seconda sì", async () => {
    const r = await chiama();
    expect(r.status).toBe(202);
    // Mentre si lavora il render di prima è ancora nella sessione.
    expect(sessione().result_urls).toEqual([PRIMO]);
    await finito();
    expect(finto.prepara).toHaveBeenCalledWith(expect.objectContaining({ bucket: "render-results", originalPath: "az/s1/render_1.png" }));
    expect(rpc("deduct_render_credit_v3")).toBe(0);
    expect(sessione()).toMatchObject({ status: "completed", meta: expect.objectContaining({ refinements_used: 1 }) });
    expect(sessione().result_urls).not.toEqual([PRIMO]);

    await chiama();
    await finito();
    expect(rpc("deduct_render_credit_v3")).toBe(1);
  });

  it("se non riesce torna il render di prima, senza restituire il credito già speso per quello, e si può riprovare", async () => {
    const prima = { ...sessione() };
    finto.editImage.mockRejectedValue(new Error("provider fermo"));
    await chiama();
    await finito();
    expect(sessione()).toMatchObject({
      status: "completed", result_urls: [PRIMO], processing_completed_at: prima.processing_completed_at,
      idempotency_key: "chiave-1", meta: { refinements_used: 0 }, error_message: expect.stringContaining("provider fermo"),
    });
    expect(rpc("refund_render_credit_all")).toBe(0);

    finto.editImage.mockResolvedValue({ imageDataUrl: "data:image/png;base64,AAAA", providerUsed: "openai", modelUsed: "m", latencyMs: 1, attempts: 1, costUsd: 0.04 });
    await chiama();
    await finito();
    expect(rpc("deduct_render_credit_v3")).toBe(0);
    expect(finto.prepara).toHaveBeenLastCalledWith(expect.objectContaining({ bucket: "render-results" }));
  });

  it("interrotta dal server (sessione «failed» col render dentro): riprovare è ancora una correzione", async () => {
    Object.assign(sessione(), { status: "failed", processing_completed_at: minutiFa(1), meta: { stage: "generazione" } });
    await chiama();
    await finito();
    expect(finto.prepara).toHaveBeenCalledWith(expect.objectContaining({ bucket: "render-results" }));
    expect(rpc("deduct_render_credit_v3")).toBe(0);
  });

  it("a pagamento e senza crediti: la sessione resta pronta col render di prima", async () => {
    credito = false;
    Object.assign(sessione(), { processing_completed_at: minutiFa(30) });
    const r = await chiama();
    expect(r.status).toBe(402);
    expect(sessione()).toMatchObject({ status: "completed", result_urls: [PRIMO] });
    expect(finto.editImage).not.toHaveBeenCalled();
  });

  it("due invii insieme: uno solo lavora, senza bisogno dello stato «pending»", async () => {
    let consegna: (v: unknown) => void = () => {};
    finto.editImage.mockReturnValue(new Promise((ok) => { consegna = ok; }));
    const primo = await chiama();
    const secondo = await chiama();
    expect([primo.status, secondo.status]).toEqual([202, 409]);
    consegna({ imageDataUrl: "data:image/png;base64,AAAA", providerUsed: "openai", modelUsed: "m", latencyMs: 1, attempts: 1, costUsd: 0.04 });
    await finito();
    expect(sessione().status).toBe("completed");
    expect(finto.editImage).toHaveBeenCalledTimes(1);
  });

  it("una generazione normale fallita resta «failed» e il credito torna", async () => {
    Object.assign(sessione(), { status: "pending", result_urls: null });
    finto.editImage.mockRejectedValue(new Error("provider fermo"));
    await chiama({ refine: false });
    await finito();
    expect(sessione()).toMatchObject({ status: "failed", result_urls: null });
    expect(rpc("deduct_render_credit_v3")).toBe(1);
    expect(rpc("refund_render_credit_all")).toBe(1);
  });
});
