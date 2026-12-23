import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { costoOpenAIDaConsumi } from "../../../supabase/functions/_shared/registroCostoRender";

/** Ogni render salvava 0,039 € fissi, anche in qualità alta (0,15 €) e anche dopo tentativi ripetuti. */
const CONSUMI = { input_tokens: 3_500, input_tokens_details: { text_tokens: 1_500, image_tokens: 2_000 }, output_tokens: 5_000 };
const USD = (1_500 * 5 + 2_000 * 8 + 5_000 * 30) / 1e6; // 0,1735 $

describe("costo di un'immagine OpenAI dai consumi", () => {
  it("applica il listino, anche al modello con la data di versione", () => {
    expect(costoOpenAIDaConsumi("gpt-image-2", CONSUMI)).toBeCloseTo(USD, 8);
    expect(costoOpenAIDaConsumi("gpt-image-2-2026-04-21", CONSUMI)).toBeCloseTo(USD, 8);
  });
  it("non inventa: modello fuori listino o consumi incompleti restano una stima", () => {
    expect(costoOpenAIDaConsumi("gpt-image-3", CONSUMI)).toBeUndefined();
    expect(costoOpenAIDaConsumi("gpt-image-2-mini", CONSUMI)).toBeUndefined();
    for (const u of [undefined, null, {}, { output_tokens: 10 }, { ...CONSUMI, output_tokens: 0 }, { ...CONSUMI, output_tokens: "5000" }]) {
      expect(costoOpenAIDaConsumi("gpt-image-2", u)).toBeUndefined();
    }
  });
});

describe("editImage registra ogni immagine pagata", () => {
  const env: Record<string, string> = { OPENAI_API_KEY: "sk-test", OPENROUTER_API_KEY: "sk-or", OPENAI_IMAGE_MODEL: "gpt-image-2", SUPABASE_URL: "http://db.test", SUPABASE_SERVICE_ROLE_KEY: "k" };
  const META = { task_kind: "render_image_edit", company_id: "d3a00000-0000-4000-a000-000000000030", session_id: "d3a00000-0000-4000-a000-000000000031" };
  let righe: Array<Record<string, unknown>>;
  beforeEach(() => {
    righe = [];
    vi.resetModules();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    (globalThis as Record<string, unknown>).Deno = { env: { get: (k: string) => env[k] } };
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); delete (globalThis as Record<string, unknown>).Deno; });

  type Prova = { usage?: unknown; metadata?: typeof META | { task_kind: string }; registro?: () => Promise<Response>; openaiGiu?: boolean };
  const genera = async ({ usage, metadata = META, registro, openaiGiu }: Prova) => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (String(url).startsWith("http://db.test/rest/v1/render_costi")) {
        righe.push(JSON.parse(String(init.body)));
        return registro ? registro() : new Response(null, { status: 201 });
      }
      if (String(url).startsWith("http://db.test")) return new Response("{}", { status: 200 });
      if (String(url).includes("openrouter")) return new Response(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: "data:image/png;base64,BBBB" } }] } }], usage }), { status: 200 });
      if (openaiGiu) return new Response("giù", { status: 500 });
      return new Response(JSON.stringify({ data: [{ b64_json: "AAAA" }], usage }), { status: 200 });
    }));
    const { editImage } = await import("../../../supabase/functions/_shared/ai-provider/image");
    return editImage({ prompt: "x", sourceImageBlob: new Blob(["x"], { type: "image/jpeg" }), openaiQuality: "high", maxRetries: 0, metadata });
  };

  it("scrive il costo vero con azienda, sessione e qualità", async () => {
    const r = await genera({ usage: CONSUMI });
    expect(r.costUsd).toBeUndefined(); // finirebbe in cost_real, che il cliente può leggere
    expect(righe).toEqual([{ id: expect.any(String), company_id: META.company_id, session_id: META.session_id, fornitore: "openai_direct", modello: "gpt-image-2", qualita: "high", costo_usd: expect.closeTo(USD, 8), stimato: false }]);
  });
  it("due immagini sulla stessa sessione sono due righe", async () => {
    await genera({ usage: CONSUMI }); await genera({ usage: CONSUMI });
    expect(righe).toHaveLength(2);
  });
  it("senza consumi usa il prezzo della qualità scelta e dichiara la stima", async () => {
    await genera({});
    expect(righe[0]).toMatchObject({ costo_usd: 0.165, stimato: true });
  });
  it("col ripiego registra solo chi ha consegnato, al costo che dichiara", async () => {
    await genera({ usage: { cost: 0.4213 }, openaiGiu: true });
    expect(righe).toHaveLength(1);
    expect(righe[0]).toMatchObject({ fornitore: "openrouter", costo_usd: 0.4213, stimato: false });
  });
  it("se la scrittura cade riprova una volta con lo stesso id", async () => {
    let giri = 0;
    await genera({ usage: CONSUMI, registro: async () => { if (++giri === 1) throw new Error("rete"); return new Response(null, { status: 201 }); } });
    await vi.waitFor(() => expect(righe).toHaveLength(2));
    expect(righe[1].id).toBe(righe[0].id);
  });
  it("il registro rotto o mancante non ferma il render", async () => {
    expect((await genera({ usage: CONSUMI, registro: () => Promise.reject(new Error("rete")) })).imageDataUrl).toContain("AAAA");
    expect((await genera({ usage: CONSUMI, registro: async () => new Response("no", { status: 404 }) })).imageDataUrl).toContain("AAAA");
  });
  it("le prove senza sessione non finiscono nei costi di un'azienda", async () => {
    await genera({ usage: CONSUMI, metadata: { task_kind: "render_image_edit" } });
    expect(righe).toEqual([]);
  });
});

it("le dieci funzioni dei render passano azienda e sessione a editImage", () => {
  const funzioni = readdirSync(resolve("supabase/functions")).filter((f) => /^generate-(\w+-)?render$/.test(f));
  expect(funzioni).toHaveLength(10);
  for (const f of funzioni) {
    const s = readFileSync(resolve(`supabase/functions/${f}/index.ts`), "utf8");
    expect(s, f).toMatch(/editImage\(\{[\s\S]*?task_kind: "render_image_edit",\s*company_id: [^\n]+\s*session_id\b/);
  }
});
