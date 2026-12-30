import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { motivoDocumentiCliente } from "../../../supabase/functions/_shared/documentiCliente";

type Riga = Record<string, unknown>;

function dbFinto(tabelle: Record<string, Riga[]>, rotta?: string) {
  return {
    from(nome: string) {
      const filtri: ((r: Riga) => boolean)[] = [];
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (c: string, v: unknown) => { filtri.push((r) => r[c] === v); return q; },
        is: (c: string, v: unknown) => { filtri.push((r) => (r[c] ?? null) === v); return q; },
        in: (c: string, v: unknown[]) => { filtri.push((r) => v.includes(r[c])); return q; },
        or: (espr: string) => {
          filtri.push((r) => espr.includes(`customer_id.eq.${r.customer_id}`) || (!!r.contact_id && espr.includes(String(r.contact_id))));
          return q;
        },
        then: (ok: (x: unknown) => unknown) => {
          const righe = (tabelle[nome] ?? []).filter((r) => filtri.every((f) => f(r)));
          return Promise.resolve(ok(nome === rotta
            ? { data: null, count: null, error: { code: "XX000" } }
            : { data: righe, count: righe.length, error: null }));
        },
      };
      return q;
    },
  };
}

describe("«Elimina cliente»: con fatture, preventivi o documenti si blocca", () => {
  it("senza niente si può eliminare; quello nel cestino non conta", async () => {
    const db = dbFinto({ quotes: [{ customer_id: "u", deleted_at: "2026-12-01" }], orders: [{ customer_id: "altro" }] });
    expect(await motivoDocumentiCliente(db, "u")).toBeNull();
  });

  it("dice che cosa c'è: fatture dall'anagrafica, preventivi dal contatto, documenti", async () => {
    const db = dbFinto({
      anagrafiche_native: [{ id: "an", cliente_id: "u" }],
      documenti_fiscali: [{ anagrafica_id: "an" }, { anagrafica_id: "an" }, { anagrafica_id: "x" }],
      marketing_contacts: [{ id: "co", customer_profile_id: "u" }],
      quotes: [{ contact_id: "co", customer_id: null }],
      customer_documents: [{ customer_id: "u" }],
    });
    expect(await motivoDocumentiCliente(db, "u")).toBe(
      "Non si può eliminare il cliente: ha 2 fatture o documenti fiscali, 1 preventivo e 1 documento caricato a suo nome. Sono documenti che devono restare con lui.",
    );
  });

  it("un preventivo di settore senza preventivo classico blocca", async () => {
    expect(await motivoDocumentiCliente(dbFinto({ fv_progetti: [{ cliente_id: "u" }] }), "u")).toContain("1 preventivo");
  });

  it("se non riesce a leggere non elimina", async () => {
    await expect(motivoDocumentiCliente(dbFinto({}, "invoices"), "u")).rejects.toThrow("Non riesco a controllare");
  });

  it("la funzione di eliminazione controlla prima di cancellare", () => {
    const s = readFileSync("supabase/functions/delete-company-user/index.ts", "utf8");
    expect(s.indexOf("await motivoDocumentiCliente(")).toBeGreaterThan(0);
    expect(s.indexOf("await motivoDocumentiCliente(")).toBeLessThan(s.indexOf('rpc("elimina_account_azienda"'));
  });
});
