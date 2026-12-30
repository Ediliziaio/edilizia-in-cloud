import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { annullaLinkAltreVersioni } from "../../../supabase/functions/_shared/versioniPreventivo";

type Riga = Record<string, unknown>;

/** Il minimo di PostgREST che serve qui: select/update con eq, in, or. */
function dbFinto(tabelle: Record<string, Riga[]>) {
  return {
    from(nome: string) {
      const filtri: ((r: Riga) => boolean)[] = [];
      let patch: Riga | null = null;
      const q: Record<string, unknown> = {
        select: () => q,
        update: (p: Riga) => { patch = p; return q; },
        eq: (c: string, v: unknown) => { filtri.push((r) => r[c] === v); return q; },
        in: (c: string, v: unknown[]) => { filtri.push((r) => v.includes(r[c])); return q; },
        or: (espr: string) => {
          const parti = espr.split(",").map((p) => p.split(".eq."));
          filtri.push((r) => parti.some(([c, v]) => r[c] === v));
          return q;
        },
        then: (ok: (x: unknown) => unknown) => {
          const righe = tabelle[nome].filter((r) => filtri.every((f) => f(r)));
          if (patch) righe.forEach((r) => Object.assign(r, patch));
          return Promise.resolve(ok({ data: righe.map((r) => ({ ...r })), error: null }));
        },
      };
      return q;
    },
  };
}

const prev = (id: string, extra: Riga = {}): Riga =>
  ({ id, company_id: "c1", parent_quote_id: "v1", status: "inviata", signed_at: null, signature_token: `t-${id}`, ...extra });
const firma = (quote_id: string, status = "pending"): Riga => ({ company_id: "c1", quote_id, status });

describe("D03: una nuova versione annulla i link di firma delle precedenti", () => {
  it("annulla richieste e link delle altre versioni, non quelli della nuova", async () => {
    const t = {
      quotes: [prev("v1", { parent_quote_id: null }), prev("v2"), prev("altro", { parent_quote_id: null }),
        prev("estraneo", { company_id: "c2" })],
      signature_requests: [firma("v1"), firma("v2"), firma("altro")],
    };
    await annullaLinkAltreVersioni(dbFinto(t), { id: "v2", company_id: "c1", parent_quote_id: "v1" });
    expect(t.signature_requests.map((r) => r.status)).toEqual(["cancelled", "pending", "pending"]);
    expect(t.quotes.map((r) => r.signature_token)).toEqual([null, "t-v2", "t-altro", "t-estraneo"]);
  });

  it("una versione firmata (anche solo da un cointestatario) non si tocca", async () => {
    const t = {
      quotes: [prev("v1", { parent_quote_id: null, status: "accettata", signed_at: "2026-12-01" }), prev("v2"), prev("v3")],
      signature_requests: [firma("v1", "signed"), firma("v2", "signed"), firma("v2"), firma("v3")],
    };
    await annullaLinkAltreVersioni(dbFinto(t), { id: "v3", company_id: "c1", parent_quote_id: "v1" });
    expect(t.signature_requests.map((r) => r.status)).toEqual(["signed", "signed", "pending", "pending"]);
    expect(t.quotes.map((r) => r.signature_token)).toEqual(["t-v1", "t-v2", "t-v3"]);
  });

  it("la funzione d'invio annulla solo dopo che l'email è partita", () => {
    const sorgente = readFileSync("supabase/functions/send-quote-signature/index.ts", "utf8");
    const invio = sorgente.indexOf('templateName: "quote_signature"');
    const errore = sorgente.indexOf("if (!result.ok)", invio);
    expect(errore).toBeGreaterThan(invio);
    expect(sorgente.indexOf("await annullaLinkAltreVersioni(")).toBeGreaterThan(errore);
  });
});
