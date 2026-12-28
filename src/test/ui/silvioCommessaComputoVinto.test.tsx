/**
 * Silvio, fonte «Computo» (28/12/2026): se il computo ha un preventivo non vinto la commessa non nasce e si legge
 * perché; se è vinto la commessa nasce collegata al preventivo; se non ne ha è ancora una bozza, e si ferma anche lui.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Frammento } from "../../../shared/silvio-commessa/piano.ts";
import type { ServiziSilvioCommessa } from "@/components/silvio-commessa/servizi";
import type { PreventivoDelComputo } from "@/lib/silvio-commessa/preventivoDelComputo";

const db = vi.hoisted(() => ({
  quotes: [] as Record<string, unknown>[], orders: [] as Record<string, unknown>[], errore: null as null | { message: string },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: "quotes" | "orders") => {
      let righe = [...(db[t] ?? [])];
      const q: Record<string, unknown> = {};
      const esito = (data: unknown) => ({ data: db.errore ? null : data, error: db.errore });
      q.select = q.order = q.limit = () => q;
      q.eq = (c: string, v: unknown) => { righe = righe.filter((r) => r[c] === v); return q; };
      q.is = (c: string, v: unknown) => { righe = righe.filter((r) => (r[c] ?? null) === v); return q; };
      q.maybeSingle = async () => esito(righe[0] ?? null);
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(esito(righe)).then(ok);
      return q;
    },
  },
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewOrderAmounts: true, canViewMargins: true, canViewCosts: true }) }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [] as unknown[] }) }));

import { useBozzaSilvio } from "@/components/silvio-commessa/useBozzaSilvio";
import {
  COMPUTO_DA_COLLEGARE, COMPUTO_DI_UN_ALTRO, COMPUTO_GIA_USATO, eComputoDelProgramma, leggiPreventivoDelComputo, motivoFermoDelComputo,
} from "@/lib/silvio-commessa/preventivoDelComputo";
import { SOLO_DA_UN_VINTO } from "@/lib/preventivi/prefillPreventivo";

const A = "d2000000-0000-4000-a000-000000000002";
const COMPUTO = "c1000000-0000-4000-a000-000000000001";
const QUOTE = "f1000000-0000-4000-a000-000000000001";

const dalComputo: Frammento = {
  fonte: { tipo: "computo", id: COMPUTO, etichetta: "computo Via Verdi" },
  aree: { economia: { "economia.total_amount": { valore: 1000, fiducia: 1, stato: "fatto" } }, cliente: { "cliente.nome": { valore: { client_name: "Mario Rossi" }, fiducia: 1, stato: "fatto" } } },
};
const dalPreventivo: Frammento = {
  fonte: { tipo: "preventivo", id: QUOTE, etichetta: "preventivo P-1" },
  aree: { identita: { "identita.origine": { valore: { quote_id: QUOTE, quote_number: "P-1" }, fiducia: 1, stato: "fatto" } } },
};

function prepara(preventivo: PreventivoDelComputo | null, orderId: string | null = null) {
  const rpc = vi.fn(async () => ({ data: { order_id: "o1", colonne: 1, fasi: 0, voci: 0, rate: 0 }, error: null }));
  const riga = async () => ({ data: { id: "b1", updated_at: "t", stato: "bozza" }, error: null as unknown });
  const q: Record<string, unknown> = {};
  for (const k of ["select", "insert", "update", "eq", "neq", "gt", "order", "limit"]) q[k] = () => q;
  q.single = q.maybeSingle = riga;
  const s = {
    preventivoDelComputo: vi.fn(async () => preventivo),
    frammentoComputo: vi.fn(async () => dalComputo),
    frammentiPreventivo: vi.fn(async () => [dalPreventivo, dalComputo]),
    registraCorrezioni: vi.fn(async () => {}),
    contestoRisorse: vi.fn(async () => { throw new Error("non qui"); }),
    db: { rpc, from: () => q, storage: { from: () => ({}) } },
  };
  const qc = new QueryClient();
  const { result } = renderHook(
    () => useBozzaSilvio({ companyId: A, userId: "u1", orderId, servizi: s as unknown as ServiziSilvioCommessa } as Parameters<typeof useBozzaSilvio>[0]),
    { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> },
  );
  act(() => { result.current.aggiungi([{ tipo: "computo", id: COMPUTO }]); });
  return { s, rpc, result };
}

const errore = async (p: Promise<unknown>) => { let m = ""; await act(async () => { await p.catch((e: Error) => { m = e.message; }); }); return m; };

describe("Silvio: commessa da un computo", () => {
  it.each(["bozza", "inviata", "scaduta", "rifiutata"])("preventivo «%s»: il computo non entra e si legge la frase", async (status) => {
    const { s, result } = prepara({ id: QUOTE, status, usato: false });
    await waitFor(() => expect(result.current.fonti[0].stato).toBe("errore"));
    expect(result.current.fonti[0].errore).toBe(SOLO_DA_UN_VINTO);
    expect(s.frammentoComputo).not.toHaveBeenCalled();
    expect(result.current.piano.fonti).toEqual([]);
  });

  it("preventivo vinto: la commessa nasce collegata", async () => {
    const { rpc, result } = prepara({ id: QUOTE, status: "accettata", usato: false });
    await waitFor(() => expect(result.current.fonti[0].stato).toBe("fatta"));
    expect(result.current.scrittura.preventivo_id).toBe(QUOTE);
    await act(async () => { await result.current.crea(); });
    expect(rpc).toHaveBeenCalledWith("commessa_crea_con_silvio", expect.anything());
  });

  it("preventivo già diventato commessa: non se ne crea una seconda", async () => {
    const { result } = prepara({ id: QUOTE, status: "convertita", usato: true });
    await waitFor(() => expect(result.current.fonti[0].errore).toBe(COMPUTO_GIA_USATO));
  });

  it("senza preventivo è una bozza: si ferma con la stessa frase", async () => {
    const { s, result } = prepara(null);
    await waitFor(() => expect(result.current.fonti[0].errore).toBe(SOLO_DA_UN_VINTO));
    expect(s.frammentoComputo).not.toHaveBeenCalled();
    expect(result.current.piano.fonti).toEqual([]);
  });

  it("un file di computo caricato non è un computo del programma: non si cerca il suo preventivo", () => {
    expect(eComputoDelProgramma(COMPUTO)).toBe(true);
    expect(eComputoDelProgramma(`${A}/u1/computo.xpwe`)).toBe(false);
    expect(eComputoDelProgramma(null)).toBe(false);
  });

  it("alla creazione si riguarda: preventivo sparito, tornato indietro o vinto dopo la lettura", async () => {
    const { s, rpc, result } = prepara({ id: QUOTE, status: "accettata", usato: false });
    // Una bozza di prima della correzione: il computo c'è, il legame col preventivo no.
    s.frammentiPreventivo.mockResolvedValueOnce([dalComputo]);
    await waitFor(() => expect(result.current.fonti[0].stato).toBe("fatta"));
    s.preventivoDelComputo.mockResolvedValue(null);
    expect(await errore(result.current.crea())).toBe(SOLO_DA_UN_VINTO);
    s.preventivoDelComputo.mockResolvedValue({ id: QUOTE, status: "inviata", usato: false });
    expect(await errore(result.current.crea())).toBe(SOLO_DA_UN_VINTO);
    s.preventivoDelComputo.mockResolvedValue({ id: QUOTE, status: "accettata", usato: false });
    expect(await errore(result.current.crea())).toBe(COMPUTO_DA_COLLEGARE);
    expect(rpc).not.toHaveBeenCalledWith("commessa_crea_con_silvio", expect.anything());
    // Si segue la frase: il computo aggiunto di nuovo porta il legame, e la commessa nasce.
    act(() => { result.current.aggiungi([{ tipo: "computo", id: COMPUTO }]); });
    await waitFor(() => expect(result.current.scrittura.preventivo_id).toBe(QUOTE));
    await act(async () => { await result.current.crea(); });
    expect(rpc).toHaveBeenCalledWith("commessa_crea_con_silvio", expect.anything());
  });

  it("due computi di due preventivi vinti: la commessa non ne lascia uno libero di farne un'altra", async () => {
    const { s, rpc, result } = prepara({ id: QUOTE, status: "accettata", usato: false });
    await waitFor(() => expect(result.current.fonti[0].stato).toBe("fatta"));
    s.preventivoDelComputo.mockResolvedValue({ id: "f2000000-0000-4000-a000-000000000002", status: "accettata", usato: false });
    expect(await errore(result.current.crea())).toBe(COMPUTO_DI_UN_ALTRO);
    expect(rpc).not.toHaveBeenCalledWith("commessa_crea_con_silvio", expect.anything());
  });

  it("dentro una commessa che c'è già il computo si legge come prima", async () => {
    const { s, result } = prepara({ id: QUOTE, status: "bozza", usato: false }, "e1000000-0000-4000-a000-000000000001");
    await waitFor(() => expect(result.current.fonti.find((f) => f.tipo === "computo")?.stato).toBe("fatta"));
    expect(s.preventivoDelComputo).not.toHaveBeenCalled();
  });
});

describe("il preventivo di un computo", () => {
  beforeEach(() => { db.quotes = []; db.orders = []; db.errore = null; });
  const q = (x: Record<string, unknown>) => ({ id: QUOTE, company_id: A, source: `modulo:computo:${COMPUTO}`, status: "accettata", deleted_at: null as unknown, ...x });

  it("si trova dal legame, solo nell'azienda e non nel cestino", async () => {
    expect(await leggiPreventivoDelComputo(A, COMPUTO)).toBeNull();
    db.quotes = [q({ company_id: "altra" }), q({ deleted_at: "2026-12-01" }), q({ source: "modulo:computo:altro" })];
    expect(await leggiPreventivoDelComputo(A, COMPUTO)).toBeNull();
    db.quotes = [q({})];
    expect(await leggiPreventivoDelComputo(A, COMPUTO)).toEqual({ id: QUOTE, status: "accettata", usato: false });
    db.orders = [{ id: "o", company_id: A, quote_id: QUOTE, deleted_at: "2026-12-02" }];
    expect(motivoFermoDelComputo(await leggiPreventivoDelComputo(A, COMPUTO))).toBe(COMPUTO_GIA_USATO);
  });

  it("una lettura fallita ferma, non diventa «senza preventivo»", async () => {
    db.errore = { message: "boom" };
    await expect(leggiPreventivoDelComputo(A, COMPUTO)).rejects.toThrow("Non riesco a leggere il preventivo di questo computo");
  });
});
