/** I salvataggi dei documenti della ditta: niente file orfani, niente «fatto» quando non è cambiato niente. */
import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";

type Risposta = { data: unknown; error: unknown };
const s = vi.hoisted(() => ({
  risposte: [] as Risposta[], filtri: [] as unknown[][], tolti: [] as string[], caricati: [] as string[],
  rpc: vi.fn(), ok: vi.fn(), errore: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: s.ok, error: s.errore } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const q: unknown = new Proxy({}, {
        get: (_, k: string) => k === "then"
          ? (fatto: (r: Risposta) => void) => fatto(s.risposte.shift() ?? { data: null, error: null })
          : (...a: unknown[]) => { s.filtri.push([k, ...a]); return q; },
      });
      return q;
    },
    rpc: s.rpc,
    storage: { from: () => ({
      upload: async (p: string) => { s.caricati.push(p); return { error: null as unknown }; },
      remove: async (p: string[]) => { s.tolti.push(...p); return { error: null as unknown }; },
    }) },
  },
}));
import {
  useAllegaFileInBlocco, useApplicaLettureDocumenti, useEliminaDocumentoAzienda, useRinnovaDocumentoAzienda, useSalvaDocumentoAzienda,
} from "@/hooks/useDocumentiAzienda";
import type { DocumentoAzienda } from "@/types/documentiAzienda";

const client = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const precedente = { id: "d1", file_path: "az/vecchio.pdf", updated_at: "t1" };
const dati = { categoria: "altro" as const, titolo: "DURC", file_path: "az/nuovo.pdf", file_name: "nuovo.pdf" };
beforeEach(() => { s.risposte = []; s.filtri = []; s.tolti = []; s.caricati = []; vi.clearAllMocks(); });

it("cambiato il file dalla finestra di modifica, quello di prima se ne va", async () => {
  s.risposte = [{ data: { id: "d1" }, error: null }];
  const { result } = renderHook(() => useSalvaDocumentoAzienda(), { wrapper });
  await act(async () => { await result.current.mutateAsync({ id: "d1", dati, precedente }); });
  expect(s.tolti).toEqual(["az/vecchio.pdf"]);
  expect(s.filtri).toContainEqual(["eq", "updated_at", "t1"]);
});

it("se intanto il documento è cambiato non dice «aggiornato» e non tocca il file", async () => {
  s.risposte = [{ data: null, error: null }];
  const { result } = renderHook(() => useSalvaDocumentoAzienda(), { wrapper });
  await act(async () => { await expect(result.current.mutateAsync({ id: "d1", dati, precedente })).rejects.toThrow("è cambiato"); });
  expect(s.tolti).toEqual([]);
  expect(s.ok).not.toHaveBeenCalled();
});

it("se il documento nuovo non si crea, il file appena caricato non resta orfano", async () => {
  s.risposte = [{ data: null, error: { code: "42501", message: "rifiutato" } }];
  const { result } = renderHook(() => useAllegaFileInBlocco(), { wrapper });
  await act(async () => { await result.current.mutateAsync({ righe: [{ file: new File(["x"], "a.pdf"), titoloNuovo: "A" }] }); });
  expect(s.caricati).toHaveLength(1);
  expect(s.tolti).toEqual(s.caricati);
});

it("con la risposta persa il file caricato si tiene: il salvataggio può essere riuscito", async () => {
  s.risposte = [{ data: null, error: { code: "", message: "Failed to fetch" } }];
  const { result } = renderHook(() => useAllegaFileInBlocco(), { wrapper });
  await act(async () => { await result.current.mutateAsync({ righe: [{ file: new File(["x"], "a.pdf"), titoloNuovo: "A" }] }); });
  expect(s.caricati).toHaveLength(1);
  expect(s.tolti).toEqual([]);
});

it("eliminazione non permessa: nessuna riga tolta, i file restano", async () => {
  s.risposte = [{ data: { id: "d1", file_path: "az/a.pdf", sostituisce_id: null }, error: null }, { data: [], error: null }];
  const { result } = renderHook(() => useEliminaDocumentoAzienda(), { wrapper });
  await act(async () => { await expect(result.current.mutateAsync({ id: "d1", file_path: "az/a.pdf" })).rejects.toThrow("non si è eliminato"); });
  expect(s.tolti).toEqual([]);
});

it("il numero cancellato nel rinnovo resta cancellato", async () => {
  s.rpc.mockResolvedValue({ data: "d2", error: null });
  const { result } = renderHook(() => useRinnovaDocumentoAzienda(), { wrapper });
  await act(async () => { await result.current.mutateAsync({ documentoId: "d1", dataDocumento: "2026-12-01", numero: "" }); });
  expect(s.rpc).toHaveBeenCalledWith("azienda_documento_rinnova", expect.objectContaining({ p_numero: "" }));
});

const scaduta = {
  id: "d1", titolo: "DURC", categoria: "appalti_pubblici", ente: "INPS", numero: "V-1", data_documento: "2026-08-14",
  data_scadenza: "2026-12-12", rinnovo_mesi: 4, file_path: "az/vecchio.pdf", updated_at: "t1", stato: "scaduto",
} as DocumentoAzienda;
const confermato = {
  documentoId: "d1", dati: { data_documento: "2026-12-10", data_scadenza: "2027-04-09" },
  file: { modo: "rinnova" as const, path: "az/nuovo.pdf", name: "nuovo.pdf", fileAttuale: "az/vecchio.pdf", vistaIl: "t1" },
};

it("un rinnovo caricato in blocco non tocca la carta finché la data non è confermata", async () => {
  const { result } = renderHook(() => useAllegaFileInBlocco(), { wrapper });
  let esito: Awaited<ReturnType<typeof result.current.mutateAsync>>;
  await act(async () => { esito = await result.current.mutateAsync({ righe: [{ file: new File(["x"], "durc.pdf"), documento: scaduta, rinnovo: true }] }); });
  expect(s.filtri).toEqual([]);
  expect(s.tolti).toEqual([]);
  expect(esito!.caricati).toBe(0);
  expect(esito!.daLeggere[0]).toMatchObject({ documentoId: "d1", numero: null, rinnovo: { scadenzaAttuale: "2026-12-12", fileAttuale: "az/vecchio.pdf" } });
});

it("alla conferma il rinnovo si registra e il file vecchio resta nello storico", async () => {
  s.rpc.mockResolvedValue({ data: "d2", error: null });
  const { result } = renderHook(() => useApplicaLettureDocumenti(), { wrapper });
  await act(async () => { expect(await result.current.mutateAsync([confermato])).toEqual({ messe: 0, rinnovate: 1, errori: 0 }); });
  expect(s.rpc).toHaveBeenCalledWith("azienda_documento_rinnova", expect.objectContaining({
    p_documento_id: "d1", p_data_documento: "2026-12-10", p_data_scadenza: "2027-04-09", p_file_path: "az/nuovo.pdf",
  }));
  expect(s.tolti).toEqual([]);
});

it("rinnovo rifiutato: si dice, e il file nuovo non resta orfano", async () => {
  s.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "già rinnovato" } });
  const { result } = renderHook(() => useApplicaLettureDocumenti(), { wrapper });
  await act(async () => { expect(await result.current.mutateAsync([confermato])).toEqual({ messe: 0, rinnovate: 0, errori: 1 }); });
  expect(s.tolti).toEqual(["az/nuovo.pdf"]);
});

it("«Completa le carte»: la data da sola si scrive, e con il file va insieme in un colpo", async () => {
  const senza = { ...scaduta, data_scadenza: null, file_path: null, stato: "senza_scadenza" } as DocumentoAzienda;
  s.risposte = [{ data: { id: "d1" }, error: null }, { data: { id: "d2" }, error: null }];
  const { result } = renderHook(() => useAllegaFileInBlocco(), { wrapper });
  let esito: Awaited<ReturnType<typeof result.current.mutateAsync>>;
  await act(async () => {
    esito = await result.current.mutateAsync({ righe: [
      { documento: senza, scadenza: "2027-05-01" },
      { documento: { ...senza, id: "d2" }, scadenza: "2027-06-01", file: new File(["x"], "b.pdf") },
    ] });
  });
  expect(esito!).toMatchObject({ date: 2, caricati: 1, daLeggere: [], errori: [] });
  const scritte = s.filtri.filter(([k]) => k === "update").map(([, v]) => v);
  expect(scritte[0]).toEqual({ data_scadenza: "2027-05-01" });
  expect(scritte[1]).toMatchObject({ data_scadenza: "2027-06-01", file_name: "b.pdf" });
});

it("«Completa le carte»: la carta cambiata nel frattempo è un errore con il suo nome", async () => {
  s.risposte = [{ data: null, error: null }];
  const { result } = renderHook(() => useAllegaFileInBlocco(), { wrapper });
  let esito: Awaited<ReturnType<typeof result.current.mutateAsync>>;
  await act(async () => { esito = await result.current.mutateAsync({ righe: [{ documento: scaduta, scadenza: "2027-05-01" }] }); });
  expect(esito!.date).toBe(0);
  expect(esito!.errori).toEqual([expect.objectContaining({ nome: "DURC", documentoId: "d1" })]);
});
