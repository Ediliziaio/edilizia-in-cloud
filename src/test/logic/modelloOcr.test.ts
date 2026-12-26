import { beforeEach, describe, expect, it, vi } from "vitest";
const complete = vi.hoisted(() => vi.fn());
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({aiRouterComplete:complete}));
import { aiOcrComplete, chiaveModelloOcr, MODELLO_OCR } from "../../../supabase/functions/_shared/modelloOcr";

describe("Politica OCR Haiku esplicita", () => {
  beforeEach(() => complete.mockReset().mockResolvedValue({content:"{}",modelUsed:MODELLO_OCR}));
  it("forza Haiku anche su una rilettura che prima richiedeva Sonnet", async () => {
    await aiOcrComplete({supabase:{} as never,taskKey:"pdf_vision_extract",forceModel:"anthropic/claude-sonnet-5.5",disableModelFallback:false,
      messages:[{role:"user",content:"documento"}],params:{timeoutMs:12000,max_tokens:6000},companyId:"company",userId:"user",estimatedCostEur:.02});
    expect(complete).toHaveBeenCalledOnce();
    expect(complete.mock.calls[0][0]).toMatchObject({forceModel:MODELLO_OCR,disableModelFallback:true,modelloUnico:true,taskKey:"pdf_vision_extract",
      params:{timeoutMs:12000,max_tokens:6000},companyId:"company",userId:"user",estimatedCostEur:.02});
  });
  it("distingue vecchie cache/addebiti e conserva retry Haiku identici", async () => {
    const request = {supabase:{} as never,taskKey:"fattura_ricevuta_ocr",messages:[] as import("../../../supabase/functions/_shared/aiRouter").AiRouterMessage[],idempotencyKey:"file-attempt0",cacheKey:"file-content",cacheTtlDays:90,cacheSoloSeFinita:true};
    await aiOcrComplete(request); await aiOcrComplete(request);
    const a=complete.mock.calls[0][0],b=complete.mock.calls[1][0];
    expect(a.idempotencyKey).toBe("file-attempt0:ocr-haiku-5.5-v1");
    expect(a.cacheKey).toBe("file-content:ocr-haiku-5.5-v1");
    expect(a).toEqual(b);expect(a).toMatchObject({cacheTtlDays:90,cacheSoloSeFinita:true});
    expect(chiaveModelloOcr(a.cacheKey)).toBe(a.cacheKey);
    expect(request.cacheKey).toBe("file-content");
  });
  it("non aggiunge cache quando il chiamante l'ha disabilitata", async () => {
    await aiOcrComplete({supabase:{} as never,taskKey:"ddt_ocr",messages:[],cacheTtlDays:0});
    expect(complete.mock.calls[0][0]).not.toHaveProperty("cacheKey");
    expect(complete.mock.calls[0][0].cacheTtlDays).toBe(0);
  });
  it("lascia errori budget/credito al router senza un retry modello alternativo", async () => {
    const error = new Error("Budget aziendale esaurito"); complete.mockRejectedValueOnce(error);
    await expect(aiOcrComplete({supabase:{} as never,taskKey:"ddt_ocr",messages:[]})).rejects.toBe(error);
    expect(complete).toHaveBeenCalledOnce();
  });
});
