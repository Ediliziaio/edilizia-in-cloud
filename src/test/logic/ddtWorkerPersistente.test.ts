import { webcrypto } from "node:crypto";
import { Buffer } from "node:buffer";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ ai: vi.fn() }));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({
  aiRouterComplete: m.ai,
}));
import { processaDocumento } from "../../../supabase/functions/ddt-documenti-processa/worker";
const file = new TextEncoder().encode("%PDF-1.7 test scansione");
const sha = async (bytes: Uint8Array) =>
  Buffer.from(await webcrypto.subtle.digest("SHA-256", new Uint8Array(bytes))).toString("hex");
let job: Record<string, unknown>,
  updates: Record<string, unknown>[],
  tracciati: Record<string, unknown>[],
  sfondo: Promise<unknown>[],
  download: ReturnType<typeof vi.fn>,
  db: any,
  filtri: Record<string, unknown>;
beforeEach(async () => {
  vi.stubGlobal("crypto", webcrypto);
  updates = [];
  tracciati = [];
  sfondo = [];
  vi.stubGlobal("EdgeRuntime", { waitUntil: (p: Promise<unknown>) => sfondo.push(p) });
  filtri = {};
  job = {
    id: "job",
    company_id: "azienda",
    created_by: "utente",
    source: "campo",
    files: [
      {
        path: "azienda/utente/job/1-originale.pdf",
        name: "DDT.pdf",
        mime: "application/pdf",
        size: file.length,
      },
    ],
    file_hash: await sha(new TextEncoder().encode(await sha(file))),
    lease_id: "lease",
    attempts: 1,
  };
  download = vi.fn().mockResolvedValue({
    data: { arrayBuffer: async () => file.buffer },
    error: null as null,
  });
  db = {
    rpc: vi.fn().mockResolvedValue({ data: [job], error: null as null }),
    storage: { from: () => ({ download }) },
    from: vi.fn((tabella: string) => {
      if (tabella === "profiles") return { select: () => ({ eq: () => ({
        abortSignal: () => ({
          maybeSingle: async (): Promise<{ data: { first_name: string }; error: null }> => ({
            data: { first_name: "Paolo" }, error: null,
          }),
        }),
      }) }) };
      if (tabella === "ai_attivita_live") return { upsert: (p: Record<string, unknown>) => ({
        abortSignal: async (): Promise<{ error: null }> => { tracciati.push(p); return { error: null }; },
      }) };
      return { update: (p: Record<string, unknown>) => {
        updates.push(p);
        const chain: any = {
          eq: (k: string, v: unknown) => {
            filtri[k] = v;
            return chain;
          },
          select: async () => ({ data: [{ id: "job" }], error: null as null }),
          then: (resolve: any) => resolve({ error: null as null }),
        };
        return chain;
      } };
    }),
  };
  m.ai.mockReset().mockResolvedValue({
    content: JSON.stringify({
      intestazione: { numero_ddt: "42", data_ddt: "2026-11-10" },
      mittente: { ragione_sociale: "Fornitore" },
      righe_merce: [
        {
          descrizione: "Articolo nuovo",
          quantita: 2.5,
          unita_misura: "mq",
          prezzo_unitario_eur: null,
        },
      ],
      confidence: 0.8,
    }),
  });
});
afterEach(() => vi.unstubAllGlobals());
it("salva una lettura recuperabile senza creare DDT, materiali o costi e senza perdere il prezzo assente", async () => {
  expect(await processaDocumento(db, "job")).toEqual({
    id: "job",
    stato: "review",
  });
  expect(updates[0]).toMatchObject({
    status: "review",
    result: { righe_merce: [{ quantita: 2.5, prezzo_unitario_eur: null }] },
  });
  expect(db.from).toHaveBeenCalledWith("ddt_document_jobs");
  await Promise.all(sfondo);
  expect(db.from.mock.calls.map(([tabella]: [string]) => tabella)
    .filter((tabella: string) => tabella !== "profiles" && tabella !== "ai_attivita_live")).toEqual(["ddt_document_jobs"]);
  expect(tracciati.at(-1)).toMatchObject({
    attore: "Paolo", flusso: "ddt", stato: "in_attesa", fase: "lettura_pronta",
    passaggi: expect.arrayContaining([expect.objectContaining({ fase: "documento_in_lettura", durata_ms: expect.any(Number) })]),
  });
  expect(filtri).toMatchObject({
    id: "job",
    lease_id: "lease",
    status: "processing",
  });
  expect(m.ai.mock.calls[0][0].messages[1].content[2]).toMatchObject({
    type: "file",
  });
});
it("se il riferimento si legge dopo la scelta WhatsApp, evidenzia il cantiere discordante in ufficio", async () => {
  job.source = "whatsapp";
  (job.files as Array<Record<string, unknown>>)[0].origine_pdf = "pdf-origine";
  const queryBase = db.from.getMockImplementation();
  const corrente = {
    eq: () => corrente,
    maybeSingle: async () => ({ data: { destinazione: "cantiere", order_id: "primo" }, error: null as null }),
  };
  const odA = {
    eq: () => odA, ilike: () => odA, not: () => odA,
    limit: async () => ({ data: [{ order_id: "secondo" }], error: null as null }),
  };
  db.from.mockImplementation((tabella: string) => {
    if (tabella === "ddt_document_jobs") return { ...queryBase(tabella), select: () => corrente };
    if (tabella === "purchase_orders") return { select: () => odA };
    return queryBase(tabella);
  });
  m.ai.mockResolvedValueOnce({
    content: JSON.stringify({ riferimenti: { ordine_acquisto: "ODA-42" }, righe_merce: [{ descrizione: "Tubi", quantita: 2 }] }),
  });
  expect((await processaDocumento(db, "job")).stato).toBe("review");
  expect(updates[0].last_error).toMatch(/cantiere diverso/);
  expect(updates[0]).not.toHaveProperty("order_id");
});
it("non legge file di altre aziende o originali manomessi e non spende AI", async () => {
  (job.files as any[])[0].path = "altra/utente/job/file.pdf";
  expect((await processaDocumento(db)).stato).toBe("error");
  expect(download).not.toHaveBeenCalled();
  expect(m.ai).not.toHaveBeenCalled();
  (job.files as any[])[0].path = "azienda/utente/job/file.pdf";
  job.file_hash = "b".repeat(64);
  expect((await processaDocumento(db)).stato).toBe("error");
  expect(m.ai).not.toHaveBeenCalled();
});
it("rifiuta file camuffati e conversioni fuori cartella", async () => {
  download.mockResolvedValue({
    data: {
      arrayBuffer: async () => new TextEncoder().encode("MZ eseguibile").buffer,
    },
    error: null as null,
  });
  expect((await processaDocumento(db)).stato).toBe("error");
  expect(m.ai).not.toHaveBeenCalled();
});
it("rimette in coda gli errori temporanei con backoff, ma termina dopo cinque tentativi", async () => {
  m.ai.mockRejectedValue(new Error("503 temporary"));
  expect((await processaDocumento(db)).stato).toBe("queued");
  expect(updates[0]).toMatchObject({ status: "queued", lease_id: null });
  job.attempts = 5;
  expect((await processaDocumento(db)).stato).toBe("error");
});
it("senza lease disponibile non scarica file e non invoca il modello", async () => {
  db.rpc.mockResolvedValue({ data: [], error: null as null });
  expect(await processaDocumento(db)).toEqual({ stato: "nessun_lavoro" });
  expect(download).not.toHaveBeenCalled();
  expect(m.ai).not.toHaveBeenCalled();
});
const erroreRouter = (name: string, message: string) =>
  Object.assign(new Error(message), { name });
it("carta mancante (11/11/2026): errore subito, senza tentativi, con il messaggio vero", async () => {
  m.ai.mockRejectedValue(
    erroreRouter(
      "AiRouterError",
      "Registra una carta di pagamento aziendale per usare questo strumento (Impostazioni → Fatturazione).",
    ),
  );
  job.attempts = 0;
  expect((await processaDocumento(db)).stato).toBe("error");
  expect(updates[0]).toMatchObject({
    status: "error",
    last_error:
      "La lettura automatica richiede una carta registrata (Impostazioni → Abbonamento). Intanto compila la bolla a mano.",
  });
});
it("credito AI finito: errore subito con «Credito AI esaurito», anche se il testo contiene un timeout", async () => {
  m.ai.mockRejectedValue(
    erroreRouter("AiCompanyCreditError", "Credito insufficiente o bloccato: timeout del saldo"),
  );
  job.attempts = 0;
  expect((await processaDocumento(db)).stato).toBe("error");
  expect(String(updates[0].last_error)).toMatch(/^Credito AI esaurito/);
  expect(updates[0].status).toBe("error");
});
it("abbonamento sospeso: errore subito con un messaggio che non invita a riprovare", async () => {
  m.ai.mockRejectedValue(
    erroreRouter("AiRouterError", "Abbonamento sospeso o scaduto: rinnova per riattivare questo strumento."),
  );
  expect((await processaDocumento(db)).stato).toBe("error");
  expect(String(updates[0].last_error)).toMatch(/abbonamento è sospeso/);
  expect(String(updates[0].last_error)).not.toMatch(/riprovare/);
});
it("la scadenza condivisa dei fallback viene ritentata come un timeout, senza perdere l’originale", async () => {
  m.ai.mockRejectedValue(erroreRouter("AiTurnLimitError", "AI turn limit: time"));
  expect((await processaDocumento(db,"job")).stato).toBe("queued");
  expect(updates[0]).toMatchObject({status:"queued",lease_id:null});
  expect(updates[0]).not.toHaveProperty("files");
});
