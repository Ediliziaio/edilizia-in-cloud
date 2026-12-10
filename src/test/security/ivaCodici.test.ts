/**
 * Lotto 1 della liquidazione IVA — prova permanente sui permessi dei codici IVA
 * (30/11/2026), nello stile di `liquidazioneIva.test.ts`.
 *
 * `iva_codici` si legge solo con `contabilita_puo_leggere` e si scrive solo
 * passando dalle funzioni SECURITY DEFINER, che chiedono
 * `contabilita_puo_scrivere` e rifiutano l'utente bloccato. Nessuna funzione
 * resta eseguibile da `anon`.
 *
 * Le verifiche statiche girano sempre; la sonda dal vivo (opt-in, con
 * SUPABASE_URL + SUPABASE_ANON_KEY) controlla che da anonimo non si legga la
 * tabella né si chiami la precarica. Non scrive una riga.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const RADICE = resolve(__dirname, "../../..");

const sql = (() => {
  const dir = resolve(RADICE, "supabase/migrations");
  const nome = readdirSync(dir).find((f) => f.includes("iva_codici_anagrafica"));
  if (!nome) throw new Error("migrazione iva_codici_anagrafica non trovata");
  return readFileSync(resolve(dir, nome), "utf8");
})();

const hook = readFileSync(resolve(RADICE, "src/hooks/useIvaCodici.ts"), "utf8");

describe("codici IVA · la tabella non si scrive dal browser", () => {
  it("nasce con RLS e la lettura passa da contabilita_puo_leggere", () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.iva_codici/);
    expect(sql).toMatch(/ALTER TABLE public\.iva_codici ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/CREATE POLICY iva_codici_leggi ON public\.iva_codici FOR SELECT TO authenticated/);
    expect(sql).toMatch(/USING \(\(SELECT public\.contabilita_puo_leggere\(company_id\)\)\)/);
  });

  it("ad authenticated resta solo la SELECT, ad anon niente", () => {
    expect(sql).toMatch(/REVOKE ALL ON public\.iva_codici FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/GRANT SELECT ON public\.iva_codici TO authenticated/);
    expect(sql).not.toMatch(/GRANT [^;]*\b(INSERT|UPDATE|DELETE)\b[^;]*iva_codici/);
  });

  it("il client non prova nemmeno a scrivere sulla tabella", () => {
    expect(hook).not.toMatch(/\.insert\(|\.upsert\(|\.update\(|\.delete\(/);
    for (const f of ["iva_codice_salva", "iva_codice_attiva", "iva_codici_precarica"])
      expect(hook, f).toContain(f);
  });
});

describe("codici IVA · le funzioni chiedono il permesso, non lo danno per scontato", () => {
  it("le tre funzioni di scrittura ci sono e sono definer con search_path fisso", () => {
    for (const f of ["iva_codici_precarica", "iva_codice_salva", "iva_codice_attiva"])
      expect(sql, f).toContain(`FUNCTION public.${f}`);
    expect(sql.match(/SECURITY DEFINER SET search_path TO 'public'/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
  });

  it("ognuna controlla utente_bloccato e contabilita_puo_scrivere, e nega con 42501", () => {
    expect(sql.match(/public\.utente_bloccato\(\)/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(sql.match(/public\.contabilita_puo_scrivere\(/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(sql.match(/ERRCODE = '42501'/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
  });

  it("modificare un codice di un'altra azienda non si può passando il proprio company_id", () => {
    expect(sql).toMatch(/SELECT company_id INTO v_azienda FROM public\.iva_codici WHERE id = p_id/);
    expect(sql).toMatch(/v_azienda IS NULL OR v_azienda <> p_company/);
  });

  it("niente resta aperto ad anon", () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION[\s\S]*?FROM PUBLIC, anon;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION[\s\S]*?TO authenticated, service_role;/);
    expect(sql).not.toMatch(/GRANT EXECUTE[^;]*\banon\b/);
  });
});

describe("codici IVA · l'insieme standard e la deduzione", () => {
  it("precarica è idempotente e porta tutti i codici del prospetto dello studio", () => {
    expect(sql).toMatch(/ON CONFLICT \(company_id, codice\) DO NOTHING/);
    for (const c of ["'4'", "'10'", "'22'", "'4RE'", "'10RE'", "'22RE'", "'CE22'", "'CS22'", "'ES10'", "'EL15'", "'FCI'", "'ND4'", "'ND10'", "'ND22'"])
      expect(sql, c).toContain(c);
  });

  it("la deduzione SQL ha gli stessi rami di quella TypeScript", () => {
    expect(sql).toMatch(/FUNCTION public\.iva_codice_deduci/);
    expect(sql).toMatch(/'CE' \|\| al_txt/);
    expect(sql).toMatch(/'CS' \|\| al_txt/);
    expect(sql).toMatch(/al_txt \|\| 'RE'/);
    expect(sql).toMatch(/'ND' \|\| al_txt/);
    for (const c of ["'ES10'", "'EL15'", "'FCI'"]) expect(sql, c).toContain(c);
  });

  it("la deduzione è pura: non legge tabelle e non ne scrive", () => {
    const corpo = sql.slice(
      sql.indexOf("FUNCTION public.iva_codice_deduci"),
      sql.indexOf("FUNCTION public.iva_codici_precarica"),
    );
    expect(corpo).toContain("IMMUTABLE");
    expect(corpo).not.toMatch(/INSERT|UPDATE|DELETE|FROM public\./);
  });

  it("lo storico non viene riscritto da una migrazione di dati", () => {
    expect(sql).not.toMatch(/UPDATE public\.(fatture_ricevute|documenti_fiscali|fatture_vendite_iva)/);
    expect(sql).toMatch(/SET LOCAL lock_timeout/);
    expect(sql).toMatch(/SET LOCAL statement_timeout/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────

const URL_BASE = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "";
const CHIAVE = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "";
const ATTIVA = URL_BASE.startsWith("https://") && CHIAVE.length > 40;

describe.runIf(ATTIVA)("codici IVA · sonda dal vivo da anonimo", () => {
  const h = { apikey: CHIAVE, "Content-Type": "application/json" };

  it("da anonimo la tabella non si legge", async () => {
    const r = await fetch(`${URL_BASE}/rest/v1/iva_codici?select=codice&limit=1`, { headers: h });
    expect(r.ok, "anon non deve leggere i codici IVA").toBe(false);
  }, 30_000);

  it("da anonimo la precarica non si chiama", async () => {
    const r = await fetch(`${URL_BASE}/rest/v1/rpc/iva_codici_precarica`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({ p_company: "00000000-0000-0000-0000-000000000001" }),
    });
    expect(r.ok, "anon non deve poter precaricare i codici IVA").toBe(false);
  }, 30_000);
});

describe.runIf(!ATTIVA)("codici IVA · sonda dal vivo", () => {
  it("saltata: servono SUPABASE_URL e SUPABASE_ANON_KEY", () => {
    expect(ATTIVA).toBe(false);
  });
});
