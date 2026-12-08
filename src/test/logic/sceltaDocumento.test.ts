// Computo o modello del modulo attivo per il preventivo chiesto su WhatsApp (07/12/2026).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sceltaDocumento } from "../../../supabase/functions/whatsapp-ai-processor/sceltaDocumento";

const AZ = "d2000000-0000-4000-a000-000000000002";
function db(opz: { attivi: string[]; chiavi: string[] }) {
  return {
    from(t: string) {
      const filtri: Record<string, string> = {}; let prefisso = "";
      const q: any = {
        select: () => q, limit: () => q,
        eq: (c: string, v: string) => { filtri[c] = v; return q; },
        like: (_c: string, v: string) => { prefisso = v.replace(/%$/, ""); return q; },
        maybeSingle: async () => {
          if (t === "company_feature_overrides") return { data: opz.attivi.includes(filtri.feature_key) ? { access_level: "enabled", is_enabled: true, expires_at: null as string | null } : { access_level: "disabled", is_enabled: false, expires_at: null as string | null }, error: null as unknown };
          if (t === "modelli_libreria_azienda") return { data: opz.chiavi.includes(filtri.chiave) ? { chiave: filtri.chiave } : null, error: null as unknown };
          return { data: null, error: null };
        },
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: opz.chiavi.filter((k) => k.startsWith(prefisso)).map((chiave) => ({ chiave })), error: null }).then(ok),
      };
      return q;
    },
  };
}
beforeEach(() => { vi.stubGlobal("Deno", { env: { get: (): string | undefined => undefined } }); });

describe("scelta del documento", () => {
  it("«computo» detto esplicitamente vince sempre", async () => {
    expect(await sceltaDocumento(db({ attivi: ["modulo_bagni_attivo"], chiavi: [`eic:full-bgn-module:v1:${AZ}:completo`] }), AZ,
      "Fammi il computo per Luca Ferri: bagno di 5 mq")).toEqual({ tipo: "computo" });
  });
  it("bagno, modulo attivo e modello pubblicato → modello Bagni", async () => {
    expect(await sceltaDocumento(db({ attivi: ["modulo_bagni_attivo"], chiavi: [`eic:full-bgn-module:v1:${AZ}:completo`] }), AZ,
      "Preparami un preventivo per il rifacimento del bagno di Mario Bianchi")).toEqual({ tipo: "bagni", modello: "completo" });
  });
  it("modulo Bagni spento → computo", async () => {
    expect(await sceltaDocumento(db({ attivi: [], chiavi: [`eic:full-bgn-module:v1:${AZ}:completo`] }), AZ, "preventivo rifacimento bagno"))
      .toEqual({ tipo: "computo" });
  });
  it("modello Bagni non pubblicato → computo, col modulo segnalato", async () => {
    expect(await sceltaDocumento(db({ attivi: ["modulo_bagni_attivo"], chiavi: [] }), AZ, "preventivo rifacimento bagno"))
      .toEqual({ tipo: "computo", modulo_suggerito: "bagni" });
  });
  it("tetto con modulo Tetti attivo → computo col link al modulo", async () => {
    expect(await sceltaDocumento(db({ attivi: ["modulo_tetti_attivo"], chiavi: [`eic:local-module-template:v1:${AZ}:tetti:rifacimento`] }), AZ,
      "preventivo per rifare il tetto con tegole nuove")).toMatchObject({ tipo: "computo", modulo_suggerito: "tetti", link_modulo: expect.stringContaining("area=tetti") });
  });
  it("lavoro generico → computo", async () => {
    expect(await sceltaDocumento(db({ attivi: ["modulo_bagni_attivo"], chiavi: [] }), AZ, "tinteggiatura appartamento")).toEqual({ tipo: "computo" });
  });
});
