import { beforeEach, describe, expect, it, vi } from "vitest";
import { computiNonInElenco, leggiComputiDelCliente, righeComputi } from "@/lib/preventivi/computiDelCliente";
import { statoCommittente } from "@/lib/preventivi/preventiviCommittente";
import { linkDallaScheda } from "@/lib/preventivi/linkPreventivo";

const stato = vi.hoisted(() => ({ chiamate: [] as unknown[][], errore: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "or", "is", "in", "order", "limit"]) q[m] = (...a: unknown[]) => { stato.chiamate.push([t, m, ...a]); return q; };
  q.then = (si: (r: unknown) => unknown) => Promise.resolve({ error: stato.errore,
    data: stato.errore ? null : t === "quotes" ? [] : [{ id: "c1", title: "Bagno", total: "100.5", updated_at: "2026-12-28T10:00:00Z", numero: "" }] }).then(si);
  return q;
} } }));
beforeEach(() => { stato.chiamate = []; stato.errore = null; });

const bozza = { id: "c1", title: "Ristrutturazione", total: 34650, updated_at: "2026-12-21T17:28:13Z", numero: "12/2026" };
const firma = { id: "q1", source: "modulo:computo:c1", quote_number: "PRV/1", status: "inviata", total: 30000, updated_at: "2026-12-22T09:00:00Z" };

describe("i preventivi fatti col computo nella scheda cliente", () => {
  it("una bozza mai mandata compare con titolo, importo e stato", () => {
    expect(righeComputi([bozza], [])[0]).toMatchObject({ quote_number: "12/2026 · Ristrutturazione", total: 34650, status: "bozza", firmaId: null });
  });
  it("col documento di firma comandano il suo numero, stato e importo", () => {
    expect(righeComputi([bozza], [firma])[0]).toMatchObject({ quote_number: "PRV/1 · Ristrutturazione", total: 30000, status: "inviata" });
  });
  it("non si conta due volte se il documento di firma è già in elenco", () => {
    const righe = righeComputi([bozza], [firma]);
    expect(computiNonInElenco(righe, [{ id: "q1" }])).toEqual([]);
    expect(computiNonInElenco(righe, [{ id: "altro" }])).toHaveLength(1);
  });
  it("si apre nel computo, non nel preventivatore classico", () => {
    expect(linkDallaScheda({ id: "c1", title: "computo", status: "bozza" }, true)).toBe("/azienda/marketing/preventivi/computo?bozza=c1&esistente=1");
  });
  it("cerca per cliente dell'anagrafica e, se c'è, per contatto CRM", async () => {
    expect((await leggiComputiDelCliente("az", "cli"))[0].total).toBe(100.5);
    expect(stato.chiamate).toContainEqual(["computo_preventivo_drafts", "eq", "company_id", "az"]);
    expect(stato.chiamate).toContainEqual(["computo_preventivo_drafts", "eq", "payload->>clienteAnagraficaId", "cli"]);
    await leggiComputiDelCliente("az", "cli", "con");
    expect(stato.chiamate).toContainEqual(["computo_preventivo_drafts", "or", "payload->>clienteAnagraficaId.eq.cli,payload->>clienteId.eq.con"]);
  });
  it("una lettura fallita è un errore, non «nessun preventivo»", async () => {
    stato.errore = { message: "giù" };
    await expect(leggiComputiDelCliente("az", "cli")).rejects.toBeTruthy();
  });
  it("dalla scheda contatto cerca solo per contatto", async () => {
    await leggiComputiDelCliente("az", null, "con");
    expect(stato.chiamate).toContainEqual(["computo_preventivo_drafts", "eq", "payload->>clienteId", "con"]);
  });
  it.each([
    ["bozza", "bozza"], ["inviata", "inviato"], ["in_corso", "inviato"], ["vinto", "accettato"], ["convertita", "accettato"],
    ["perso", "perso"], ["annullata", "annullato"], ["scaduta", "scaduto"], ["rifiutata", "rifiutato"],
  ])("stato %s → %s", (status, atteso) => { expect(statoCommittente({ status }, "2026-12-28")).toBe(atteso); });
  it("inviato oltre la validità è scaduto", () => {
    expect(statoCommittente({ status: "inviata", expires_at: "2026-12-27" }, "2026-12-28")).toBe("scaduto");
  });
});
