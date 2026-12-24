/**
 * «Genera dal computo» (14/11/2026): le voci rivedute diventano il computo della
 * commessa, e lo stesso file caricato una seconda volta non crea un doppione.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { webcrypto } from "node:crypto";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { improntaVoci, rigaDaVoce, tipoArchivio } from "@/lib/computo/computoDaVoci";
import type { VoceImportata } from "@/lib/computo/importaVoci";
import { voceVuota } from "@/lib/computo/editorNativo";

/** Contratto RPC simulato per il wiring UI; integrità e transazioni sono nei test SQL separati. */
const db = vi.hoisted(() => ({
  uploads: [] as Record<string, unknown>[], voci: [] as Record<string, unknown>[], misure: [] as Record<string, unknown>[],
  file: [] as string[], prenotati: [] as string[], calls: [] as { nome: string; args: Record<string, unknown> }[],
  fail: null as { code?: string; message: string } | null,
  uncertain: false,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => { throw new Error("Il salvataggio non deve scrivere direttamente nelle tabelle"); },
  rpc: async (nome: string, args: Record<string, unknown>) => {
    // Dal 02/12/2026 ogni file si prenota prima di caricarlo: qui interessa solo il salvataggio del computo.
    if (nome === "commercial_storage_stage") { db.prenotati.push(args.p_path as string); return { data: `prenotazione-${db.prenotati.length}`, error: null as { message: string } | null }; }
    db.calls.push({ nome, args });
    if (db.fail) return { data: null as unknown, error: db.fail };
    const testata = args.p_testata as Record<string, unknown>;
    const righe = args.p_righe as { voce: Record<string, unknown>; misure: Record<string, unknown>[] }[];
    let esistente = db.uploads.find(u => u.id === args.p_request);
    const riusato = !!esistente;
    if (!esistente) {
      esistente = { id: args.p_request, order_id: args.p_order, company_id: args.p_company, ...testata,
        stato: "bozza", extraction_status: "completed", raw_extracted_json: testata };
      db.uploads.push(esistente);
      db.voci.push(...righe.map(r => r.voce));db.misure.push(...righe.flatMap(r => r.misure));
    }
    if (db.uncertain) { db.uncertain = false; throw new Error("Risposta persa dopo il commit"); }
    return { data: { id: esistente.id, riusato, righe: righe.length, misure: righe.flatMap(r => r.misure).length, impronta: "server" }, error: null as { message: string; code?: string } | null };
  },
  storage: { from: () => ({ upload: async (p: string, _f: File, o?: { contentType?: string }) => {
    db.file.push(`${p}|${o?.contentType}`);return { error: null as { message: string } | null };
  } }) },
} }));

import { useSalvaComputoImportato } from "@/hooks/useComputoCommessa";

const voce = (p: Partial<VoceImportata>): VoceImportata => ({ ...voceVuota(), avvisi: [], origine: "prova.csv", ...p } as VoceImportata);
const VOCI = [
  voce({ id: "a", capitolo: "Opere murarie", tariffa: "01.A10", descrizione: "Intonaco civile\nspessore 2 cm", unita: "mq", quantita: "100", prezzo: "24" }),
  voce({ id: "b", capitolo: "Bagni", descrizione: "Fornitura e posa in opera di piatto doccia", unita: "cad", quantita: "2", prezzo: "300",
    misure: [{ id: "m1", descrizione: "Bagno 1", parti: "1", lunghezza: "", larghezza: "", altezza: "", formula: "" }, { id: "m2", descrizione: "Bagno 2", parti: "1", lunghezza: "", larghezza: "", altezza: "", formula: "" }] }),
];

const wrapper = ({ children }: { children: ReactNode }) =>
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

beforeEach(() => {
  vi.restoreAllMocks();vi.stubGlobal("crypto", webcrypto);sessionStorage.clear();
  db.uploads = []; db.voci = []; db.misure = []; db.file = [];db.prenotati = [];db.calls = [];db.fail = null;db.uncertain = false;
});

describe("computo dalle voci importate", () => {
  it("le righe del computo della commessa: codici, capitolo, misure", () => {
    const { voce: r, misure } = rigaDaVoce(VOCI[0], 0);
    expect(r).toMatchObject({ codice_prezzario: "01.A10", descrizione_breve: "Intonaco civile", descrizione_estesa: "spessore 2 cm", unita_misura: "mq", quantita: 100, importo_computo: 2400, super_categoria: "Opere murarie" });
    expect(misure).toEqual([]);
    expect(rigaDaVoce(VOCI[1], 1).misure.map((m) => m.quantita)).toEqual([1, 1]);
  });

  it("l'impronta è la stessa per le stesse voci e cambia se una voce cambia", () => {
    expect(improntaVoci(VOCI)).toBe(improntaVoci(VOCI.map((v) => ({ ...v, id: `${v.id}-bis` }))));
    expect(improntaVoci(VOCI)).not.toBe(improntaVoci([{ ...VOCI[0], quantita: "101" }, VOCI[1]]));
  });

  it("al secondo import dello stesso file riusa il computo: nessun doppione", async () => {
    const { result } = renderHook(() => useSalvaComputoImportato("o1", "c1", "u1"), { wrapper });
    const file = [{ file: new File(["x"], "prova.xlsx"), formato: "Excel", via: "browser" as const }];
    const primo = await result.current.mutateAsync({ voci: VOCI, file, totaleDocumento: 3000 });
    expect(primo).toMatchObject({ riusato: false, nonArchiviati: [] });
    expect(db.file[0]).toMatch(/prova\.xlsx\|application\/vnd\.openxml/);
    expect(db.prenotati).toEqual([db.file[0].split("|")[0]]);
    expect(db.uploads).toHaveLength(1);
    expect(db.uploads[0]).toMatchObject({ order_id: "o1", stato: "bozza", extraction_status: "completed", extraction_method: "xlsx_parse", file_type: "xlsx", titolo: "prova", storage_path: db.file[0].split("|")[0] });
    expect(db.voci).toHaveLength(2);
    expect(db.misure).toHaveLength(2);

    const secondo = await result.current.mutateAsync({ voci: VOCI, file, totaleDocumento: 3000 });
    await waitFor(() => expect(secondo).toEqual({ id: primo.id, riusato: true, nonArchiviati: [] }));
    expect(db.uploads).toHaveLength(1);
    expect(db.voci).toHaveLength(2);
    expect(db.file).toHaveLength(1);
  });

  it("un CSV, che il bucket non accetta, non ferma il salvataggio: le voci si salvano, il file no", async () => {
    // 14/11/2026, prova nel browser: «mime type text/csv is not supported» e il computo andava perso.
    expect(tipoArchivio("computo.csv")).toBeNull();
    expect(tipoArchivio("lavori.XPWE")).toBe("application/xml");
    const { result } = renderHook(() => useSalvaComputoImportato("o1", "c1", "u1"), { wrapper });
    const file = [{ file: new File(["x"], "computo.csv", { type: "text/csv" }), formato: "CSV", via: "browser" as const }];
    const esito = await result.current.mutateAsync({ voci: VOCI, file, totaleDocumento: null });
    expect(esito).toMatchObject({ riusato: false, nonArchiviati: ["computo.csv"] });
    expect(db.file).toHaveLength(0);
    expect(db.uploads[0]).toMatchObject({ storage_path: "", file_name: "computo.csv", extraction_status: "completed" });
    expect(db.voci).toHaveLength(2);
  });
  it("una risposta persa riprende la stessa UUID senza riarchiviare file né appendere righe", async () => {
    const { result } = renderHook(() => useSalvaComputoImportato("o-retry", "c-retry", "u-retry"), { wrapper });
    const dati = { voci: VOCI, file: [{file:new File(["x"],"prova.xlsx"),formato:"Excel",via:"browser" as const}], totaleDocumento:3000 };
    db.uncertain = true;await expect(result.current.mutateAsync(dati)).rejects.toThrow(/persa/);
    expect(await result.current.mutateAsync(dati)).toMatchObject({riusato:true});
    expect(db.calls[0].args).toEqual(db.calls[1].args);expect(db.file).toHaveLength(1);expect(db.uploads).toHaveLength(1);
    expect(db.calls[0].nome).toBe("computo_importa_commessa_atomico");
  });
  it("SQL non installato è errore esplicito, non un fallback non atomico", async () => {
    const { result } = renderHook(() => useSalvaComputoImportato("o1", "c1", "u1"), { wrapper });
    db.fail={code:"PGRST202",message:"missing function"};
    await expect(result.current.mutateAsync({voci:VOCI,file:[],totaleDocumento:null})).rejects.toThrow(/non ancora attivata/);
    expect(db.uploads).toHaveLength(0);
  });
  it("conserva locator reali nel contratto RPC senza inventare pagina o coordinate", async () => {
    const { result } = renderHook(() => useSalvaComputoImportato("o1", "c1", "u1"), { wrapper });
    await result.current.mutateAsync({voci:[{...VOCI[0],provenienza_documentale:{foglio:"Foglio1",cella:"D18"}}],file:[],totaleDocumento:null});
    const testata=db.calls[0].args.p_testata as {provenienze:unknown[]};
    expect(testata.provenienze).toEqual([{ordine:0,documento_ref:"prova.csv",posizione_ref:"1",provenienza_documentale:{foglio:"Foglio1",cella:"D18"}}]);
  });

  it("storage bloccato usa il journal in memoria e riprende la stessa richiesta nella pagina", async () => {
    vi.spyOn(Storage.prototype,"getItem").mockImplementation(()=>{throw new Error("Bloccato");});
    vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new Error("Bloccato");});
    const {result}=renderHook(()=>useSalvaComputoImportato("o-private","c-private","u-private"),{wrapper});
    const dati={voci:VOCI,file:[{file:new File(["x"],"privato.xlsx"),formato:"Excel",via:"browser" as const}],totaleDocumento:null as number | null};
    db.uncertain=true;await expect(result.current.mutateAsync(dati)).rejects.toThrow(/persa/);
    expect(await result.current.mutateAsync(dati)).toMatchObject({riusato:true});
    expect(db.calls[0].args).toEqual(db.calls[1].args);expect(db.file).toHaveLength(1);
  });
  it("file con stesso nome e dimensione ma byte diversi hanno SHA e richieste diverse",async()=>{
    const {result}=renderHook(()=>useSalvaComputoImportato("o1","c1","u1"),{wrapper});
    for(const contenuto of ['uno','due'])await result.current.mutateAsync({voci:VOCI,file:[{file:new File([contenuto],"uguale.xlsx"),formato:"Excel",via:"browser" as const}],totaleDocumento:null});
    const files=db.calls.map(c=>(c.args.p_testata as {file:{sha256:string}[]}).file[0]);
    expect(files[0].sha256).toMatch(/^[a-f0-9]{64}$/);expect(files[0].sha256).not.toBe(files[1].sha256);
    expect(db.calls[0].args.p_request).not.toBe(db.calls[1].args.p_request);
  });
  it("quota storage esaurita con letture ancora possibili non perde il retry in memoria", async () => {
    vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new Error("Quota esaurita");});
    const {result}=renderHook(()=>useSalvaComputoImportato("o-quota","c-quota","u-quota"),{wrapper});
    const dati={voci:VOCI,file:[{file:new File(["x"],"quota.xlsx"),formato:"Excel",via:"browser" as const}],totaleDocumento:null as number | null};
    db.uncertain=true;await expect(result.current.mutateAsync(dati)).rejects.toThrow(/persa/);
    expect(await result.current.mutateAsync(dati)).toMatchObject({riusato:true});
    expect(db.calls[0].args).toEqual(db.calls[1].args);expect(db.file).toHaveLength(1);
  });

});
