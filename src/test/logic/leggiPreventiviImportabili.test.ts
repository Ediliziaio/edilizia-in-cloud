import { beforeEach, describe, expect, it, vi } from "vitest";

type Riga = Record<string, unknown>;
const tabelle = vi.hoisted(() => ({ quotes: [] as Record<string, unknown>[], orders: [] as Record<string, unknown>[], errore: null as null | { message: string } }));

/** Applica davvero i filtri chiesti: se la lettura ne perde uno, la riga sbagliata esce. */
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: "quotes" | "orders") => {
      let righe: Riga[] = [...tabelle[tabella]];
      const ordini: Array<[string, boolean]> = [];
      const esito = (d: unknown) => ({ data: tabelle.errore ? null : d, error: tabelle.errore });
      const q: Record<string, unknown> = {};
      const catena = (f: () => void) => { f(); return q; };
      q.select = () => q;
      q.eq = (c: string, v: unknown) => catena(() => { righe = righe.filter((r) => r[c] === v); });
      q.is = (c: string, v: unknown) => catena(() => { righe = righe.filter((r) => (r[c] ?? null) === v); });
      q.in = (c: string, v: unknown[]) => catena(() => { righe = righe.filter((r) => v.includes(r[c])); });
      q.or = (testo: string) => catena(() => {
        const prove = testo.split(",").map((pezzo) => {
          const m = /^(\w+)\.(is\.null|not\.like|like)(?:\."(.*)\*")?$/.exec(pezzo);
          if (!m) throw new Error(`Filtro non capito: ${pezzo}`);
          const [, c, op, inizio] = m;
          return (r: Riga) => {
            const v = (r[c] ?? null) as string | null;
            return op === "is.null" ? v === null : v !== null && v.startsWith(inizio) === (op === "like");
          };
        });
        righe = righe.filter((r) => prove.some((va) => va(r)));
      });
      q.order = (c: string, o: { ascending: boolean }) => catena(() => { ordini.push([c, o.ascending]); });
      const ordinate = () => [...righe].sort((a, b) => {
        for (const [c, asc] of ordini) { const x = String(a[c]).localeCompare(String(b[c])); if (x) return asc ? x : -x; }
        return 0;
      });
      q.range = async (da: number, a: number) => esito(ordinate().slice(da, a + 1));
      q.maybeSingle = async () => esito(righe[0] ?? null);
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(esito(righe)).then(ok);
      return q;
    },
  },
}));

import { leggiPreventiviImportabili } from "@/lib/preventivi/leggiPreventiviImportabili";
import { diventaVintoConLaCommessa } from "@/lib/preventivi/prefillPreventivo";

const A = "azienda-a", B = "azienda-b";
const p = (id: string, status: string, altro: Riga = {}): Riga =>
  ({ id, quote_number: id, status, company_id: A, created_at: "2026-06-01", deleted_at: null, variante_id: null, customer_id: null, ...altro });
const ids = async (...a: Parameters<typeof leggiPreventiviImportabili>) => (await leggiPreventiviImportabili(...a)).map((r) => r.id);

beforeEach(() => { tabelle.quotes = []; tabelle.orders = []; tabelle.errore = null; });

describe("preventivi da importare in una commessa", () => {
  it("escono solo i vinti mai usati di questa azienda", async () => {
    tabelle.quotes = [
      ...["bozza", "inviata", "scaduta", "rifiutata", "convertita", "annullata"].map((s) => p(s, s)),
      p("vinto", "accettata"), p("vinto-vecchio", "accettato"), p("usato", "accettata"), p("usato-cestino", "accettata"),
      p("extra", "accettata", { variante_id: "v1" }), p("eliminato", "accettata", { deleted_at: "2026-07-01" }),
      p("altrui", "accettata", { company_id: B }),
    ];
    tabelle.orders = [
      { id: "o1", company_id: A, quote_id: "usato", deleted_at: null },
      { id: "o2", company_id: A, quote_id: "usato-cestino", deleted_at: "2026-08-01" },
    ];
    expect((await ids(A)).sort()).toEqual(["vinto", "vinto-vecchio"]);
  });

  it("un vinto vecchio si trova anche dietro a centinaia di bozze e di vinti già usati", async () => {
    tabelle.quotes = [
      ...Array.from({ length: 120 }, (_, i) => p(`b${i}`, "bozza", { created_at: "2026-12-01" })),
      ...Array.from({ length: 130 }, (_, i) => p(`u${i}`, "accettata", { created_at: "2026-11-01" })),
      p("vecchio", "accettata", { created_at: "2025-01-01" }),
    ];
    tabelle.orders = Array.from({ length: 130 }, (_, i) => ({ id: `o${i}`, company_id: A, quote_id: `u${i}` }));
    expect(await ids(A)).toEqual(["vecchio"]);
  });

  it("col cliente scelto escono solo i suoi", async () => {
    tabelle.quotes = [p("suo", "accettata", { customer_id: "c1" }), p("altro", "accettata", { customer_id: "c2" }), p("bozza-sua", "bozza", { customer_id: "c1" })];
    expect(await ids(A, { customerId: "c1" })).toEqual(["suo"]);
  });

  it("le copie di firma dei preventivi di settore restano fuori; il computo esce solo per la commessa normale", async () => {
    tabelle.quotes = [
      p("libero", "accettata", { customer_id: "c1", source: null }), p("a-mano", "accettata", { customer_id: "c1", source: "manual" }),
      p("infissi", "accettata", { customer_id: "c1", source: "modulo:serramenti:x" }), p("computo", "accettata", { customer_id: "c1", source: "modulo:computo:y" }),
    ];
    expect((await ids(A)).sort()).toEqual(["a-mano", "computo", "libero"]);
    expect((await ids(A, { customerId: "c1" })).sort()).toEqual(["a-mano", "libero"]);
  });

  it("dentro una commessa resta anche il preventivo da cui è nata, non quelli delle altre", async () => {
    tabelle.quotes = [p("origine", "convertita"), p("di-altra", "convertita"), p("libero", "accettata")];
    tabelle.orders = [{ id: "o1", company_id: A, quote_id: "origine" }, { id: "o2", company_id: A, quote_id: "di-altra" }];
    expect(await ids(A, { orderId: "o1" })).toEqual(["origine", "libero"]);
  });

  it("una lettura fallita è un errore, non un elenco vuoto", async () => {
    tabelle.errore = { message: "timeout" };
    await expect(leggiPreventiviImportabili(A)).rejects.toMatchObject({ message: "timeout" });
  });

  it("«accettato», la forma vecchia, si riscrive prima di creare la commessa", () => {
    expect(diventaVintoConLaCommessa("accettato", null)).toBe(true);
    expect(diventaVintoConLaCommessa("accettata", null)).toBe(false);
    expect(diventaVintoConLaCommessa("convertita", null)).toBe(false);
  });
});
