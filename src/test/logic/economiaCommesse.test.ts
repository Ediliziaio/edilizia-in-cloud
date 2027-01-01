import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const trasporto = vi.hoisted(() => ({ fetch: vi.fn<typeof fetch>() }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return { supabase: createClient("https://economia-collaudo.invalid", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: trasporto.fetch },
  }) };
});

import { COLONNE_MARGINI_COMMESSE, leggiEconomiaAzienda, leggiEconomiaCommesse } from "@/lib/economiaCommesse";

describe("Lettura dei margini per commessa", () => {
  beforeEach(() => {
    trasporto.fetch.mockReset();
  });

  it("seleziona l'azienda e le colonne e non rilegge gli stessi ID", async () => {
    const ids = Array.from({ length: 121 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    trasporto.fetch.mockImplementation(async (_, init) => {
      const { p_ids } = JSON.parse(String(init?.body)) as { p_ids: string[] };
      return Response.json(p_ids.map(id => ({ id, margine: 150 })));
    });
    const dati = await leggiEconomiaCommesse([...ids, ids[5], ""], {
      companyId: "azienda-collaudo",
      colonne: COLONNE_MARGINI_COMMESSE,
    });

    expect(dati.map(riga => riga.id)).toEqual(ids);
    expect(trasporto.fetch).toHaveBeenCalledTimes(2);
    for (const [input, init] of trasporto.fetch.mock.calls) {
      const url = new URL(String(input));
      expect(url.pathname).toBe("/rest/v1/rpc/economia_commesse");
      expect(url.searchParams.get("company_id")).toBe("eq.azienda-collaudo");
      expect(url.searchParams.get("select")).toBe("id,preventivo_totale,consuntivo,costo_provvigioni,margine,margine_perc");
      expect(JSON.parse(String(init?.body)).p_ids.length).toBeLessThanOrEqual(100);
    }
  });

  it("evita richieste senza commesse e interrompe la lettura cancellata", async () => {
    expect(await leggiEconomiaCommesse([])).toEqual([]);
    const controller = new AbortController();
    controller.abort();
    await expect(leggiEconomiaCommesse(["o1"], { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(trasporto.fetch).not.toHaveBeenCalled();
  });

  it("non restituisce un risultato parziale se un lotto successivo fallisce", async () => {
    trasporto.fetch
      .mockResolvedValueOnce(Response.json([{ id: "o0", margine: 100 }]))
      .mockResolvedValueOnce(Response.json({ code: "57014", message: "statement timeout" }, { status: 500 }));
    const ids = Array.from({ length: 101 }, (_, i) => `o${i}`);
    await expect(leggiEconomiaCommesse(ids)).rejects.toMatchObject({ code: "57014" });
    expect(trasporto.fetch).toHaveBeenCalledTimes(2);
  });
});

describe("Lettura dei margini di tutta un'azienda", () => {
  const richieste = () => trasporto.fetch.mock.calls.map(([input, init]) => {
    const url = new URL(String(input));
    return { percorso: url.pathname, corpo: JSON.parse(String(init?.body)) as unknown, parametri: Object.fromEntries(url.searchParams), prefer: new Headers(init?.headers).get("prefer") ?? "" };
  });

  beforeEach(() => { trasporto.fetch.mockReset(); });

  it("la scelta delle commesse la fa il database, e non le conta una seconda volta", async () => {
    trasporto.fetch.mockImplementation(async () => Response.json([{ id: "o1" }]));
    await leggiEconomiaAzienda("azienda", { interne: false, ultime: 1000, colonne: "id, margine, created_at" });
    await leggiEconomiaAzienda("azienda", { dal: new Date("2025-12-24T00:00:00Z"), colonne: "consuntivo" });
    await leggiEconomiaAzienda("azienda", { ids: ["o1", "o1", "o2"] });
    // Un elenco vuoto resta un elenco vuoto: nessuna commessa, non tutte.
    await leggiEconomiaAzienda("azienda", { ids: [] });
    await leggiEconomiaAzienda("azienda", { ultime: 5, colonne: "margine" });
    const [cantieri, costi, uscita, nessuna, ultime] = richieste();
    expect(cantieri).toMatchObject({ corpo: { p_company_id: "azienda", p_interne: false }, parametri: { select: "id,margine,created_at", order: "created_at.desc", limit: "1000" } });
    expect(costi).toMatchObject({ corpo: { p_company_id: "azienda", p_dal: "2025-12-24T00:00:00.000Z" }, parametri: { select: "id,consuntivo", order: "id.asc" } });
    expect(uscita.corpo).toEqual({ p_company_id: "azienda", p_ids: ["o1", "o2"] });
    expect(nessuna.corpo).toEqual({ p_company_id: "azienda", p_ids: [] });
    expect(ultime.parametri).toMatchObject({ select: "created_at,margine", order: "created_at.desc", limit: "5" });
    for (const { percorso, prefer, parametri } of richieste()) {
      expect(percorso).toBe("/rest/v1/rpc/economia_commesse_azienda");
      expect(prefer).not.toContain("count");
      // Da una funzione PostgREST restituisce le sole colonne chieste: ordinare per un'altra dà 42703, e la pagina resta senza dati.
      if (parametri.select !== "*") expect(parametri.select.split(",")).toContain(parametri.order.split(".")[0]);
    }
  });

  it("oltre le mille commesse legge anche le altre", async () => {
    trasporto.fetch.mockImplementation(async (input) => {
      const da = Number(new URL(String(input)).searchParams.get("offset") ?? 0);
      return Response.json(Array.from({ length: da ? 5 : 1000 }, (_, i) => ({ id: `o${da + i}` })));
    });
    const righe = await leggiEconomiaAzienda<{ id: string }>("azienda");
    expect(new Set(righe.map((r) => r.id)).size).toBe(1005);
    expect(trasporto.fetch).toHaveBeenCalledTimes(2);
  });

  it.each([["le ultime", { ultime: 1000 }], ["tutte", {}]])("una lettura non riuscita è un errore, non un elenco vuoto: %s", async (_, scelta) => {
    trasporto.fetch.mockImplementation(async () => Response.json({ code: "57014", message: "statement timeout" }, { status: 500 }));
    await expect(leggiEconomiaAzienda("azienda", scelta)).rejects.toMatchObject({ code: "57014" });
  });

  it("nessuna schermata legge la vista che passa dalle commesse di tutte le aziende", () => {
    const chiLaLegge = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && !/^test\/|\/dizionari\//.test(f) && /\bfrom\(\s*["'`]v_ordine_marginalita["'`]/.test(readFileSync(`src/${f}`, "utf8")));
    // Il dossier ne legge una sola, per id: è un'altra strada.
    expect(chiLaLegge).toEqual(["lib/orders/dossierEconomico.ts"]);
  }, 60_000);
});
