import { mock } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
mock.module("@/integrations/supabase/client", () => ({ supabase: new Proxy({}, { get: () => { throw new Error("Network forbidden in PDF QA"); } }) }));
mock.module("@/hooks/useRistrutturazioneProgetto", () => ({ getRstTemplatePdf: () => { throw new Error("Template must be passed explicitly in QA"); } }));
mock.module("@/lib/pdf/votiOnline", () => ({ votiOnlineAzienda: async () => [] }));
mock.module("@/lib/serramenti/pdfImageUtils", () => ({ toDataUrl: async (url: string | null) => {
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  if (!url.startsWith("/")) throw new Error(`Remote image forbidden: ${url}`);
  return `data:image/${url.endsWith(".png") ? "png" : "jpeg"};base64,${(await readFile(path.resolve("public", url.slice(1)))).toString("base64")}`;
} }));
export const { createFullRstTemplate, isFullRstModuleId } = await import("../src/lib/moduli-vendita/fullRstModules");
export const { creaModelloPreventivo } = await import("../src/lib/moduli/modelloPreventivo");
export const { buildRstModulePreview } = await import("../src/lib/moduli-vendita/fullRstModules");
export const { enrichRistrutturazionePdf } = await import("../src/hooks/useRistrutturazionePDF");
export const { RistrutturazionePDF } = await import("../src/components/ristrutturazione/RistrutturazionePDF");
