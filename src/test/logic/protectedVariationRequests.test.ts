/**
 * Varianti: gli importi solo dalla vista (24/12/2026). Il browser legge da `ordini_variazione_visibili`; le scritture
 * restano sulla tabella, dove importo, descrizione e link di firma sono chiusi (`importi_varianti_colonne`): un RETURNING che li chiede
 * fallirebbe per tutti, amministratori compresi.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { protectedOrderUrl } from "@/lib/orders/protectedOrderRequests";
import { protectedPhaseUrl } from "@/lib/orders/protectedPhaseRequests";
import { protectedSalUrl } from "@/lib/orders/protectedSalRequests";
import { protectedVariationSelect, protectedVariationUrl } from "@/lib/orders/protectedVariationRequests";

// Si leggono tutto `src` e le funzioni edge: con altri lavori in corso i 5 secondi di serie non bastano.
vi.setConfig({ testTimeout: 60_000 });

const base = "https://example.supabase.co/rest/v1/";
const select = (url: string) => new URL(url).searchParams.get("select");

describe("Varianti: importi solo dalla vista", () => {
  it("le letture vanno alla vista, le scritture restano sulla tabella", () => {
    for (const m of ["GET", "HEAD", "get"]) expect(new URL(protectedVariationUrl(`${base}ordini_variazione?select=*&order_id=eq.1`, m)).pathname).toBe("/rest/v1/ordini_variazione_visibili");
    for (const m of ["POST", "PATCH", "DELETE"]) expect(new URL(protectedVariationUrl(`${base}ordini_variazione?id=eq.1`, m)).pathname).toBe("/rest/v1/ordini_variazione");
    const u = new URL(protectedVariationUrl(`${base}ordini_variazione?select=id,impatto_economico&order_id=eq.abc&status=eq.approvato`));
    expect([u.searchParams.get("order_id"), u.searchParams.get("status"), u.searchParams.get("select")]).toEqual(["eq.abc", "eq.approvato", "id,impatto_economico"]);
  });

  it("riscrive gli embed con alias e hint, anche nel RETURNING di una scrittura", () => {
    // Gli embed che l'app usa davvero: elenco commesse, provvigioni, ordini d'acquisto.
    expect(protectedVariationSelect("id,variazioni:ordini_variazione(impatto_economico,status)")).toBe("id,variazioni:ordini_variazione_visibili(impatto_economico,status)");
    expect(protectedVariationSelect("id,ordini_variazione(*)")).toBe("id,ordini_variazione:ordini_variazione_visibili(*)");
    expect(protectedVariationSelect("id,v:ordini_variazione!ordini_variazione_order_id_fkey!inner(id)")).toBe("id,v:ordini_variazione_visibili!ordini_variazione_order_id_fkey!inner(id)");
    const scrittura = new URL(protectedVariationUrl(`${base}orders?select=id,variazioni:ordini_variazione(id,impatto_economico)`, "PATCH"));
    expect([scrittura.pathname, scrittura.searchParams.get("select")]).toEqual(["/rest/v1/orders", "id,variazioni:ordini_variazione_visibili(id,impatto_economico)"]);
  });

  it("è idempotente e lascia stare RPC, modelli e nomi che somigliano", () => {
    const una = protectedVariationUrl(`${base}ordini_variazione?select=*`);
    expect(protectedVariationUrl(una)).toBe(una);
    const embed = protectedVariationSelect("id,ordini_variazione(id)");
    expect(protectedVariationSelect(embed)).toBe(embed);
    for (const altra of ["rpc/ordini_variazione", "order_variation_templates?select=*", "order_variation_evidence?select=id"]) expect(protectedVariationUrl(base + altra)).toBe(base + altra);
    expect(protectedVariationSelect("id,note_ordini_variazione(id),ordini_variazione_note(id)")).toBe("id,note_ordini_variazione(id),ordini_variazione_note(id)");
    expect(protectedVariationUrl("https://example.supabase.co/functions/v1/variante-commessa")).toBe("https://example.supabase.co/functions/v1/variante-commessa");
  });

  it("si combina con commesse, fasi e SAL come nel client", () => {
    const tutte = (url: string) => protectedVariationUrl(protectedSalUrl(protectedPhaseUrl(protectedOrderUrl(url))));
    const elenco = tutte(`${base}orders?select=id,total_amount,variazioni:ordini_variazione(impatto_economico,status),order_work_phases(id)`);
    expect(new URL(elenco).pathname).toBe("/rest/v1/orders_visibili");
    expect(select(elenco)).toBe("id,total_amount,variazioni:ordini_variazione_visibili(impatto_economico,status),order_work_phases:order_work_phases_visibili(id)");
    const venduto = tutte(`${base}ordini_variazione?select=order_id,impatto_economico,orders!inner(created_at,deleted_at)&orders.deleted_at=is.null`);
    expect(new URL(venduto).pathname).toBe("/rest/v1/ordini_variazione_visibili");
    expect(select(venduto)).toBe("order_id,impatto_economico,orders:orders_visibili!inner(created_at,deleted_at)");
    expect(tutte(elenco)).toBe(elenco);
  });

  it("il client del browser la applica a ogni richiesta", () => {
    expect(readFileSync("src/integrations/supabase/client.ts", "utf8")).toMatch(/const projected = [^;]*protectedVariationUrl\([^;]*metodo\)/);
  });
});

const PROTETTE: [string, RegExp][] = [
  ["ordini_variazione", /impatto_economico|descrizione|firma_token/],
  ["order_variation_workspaces", /content|context/],
  ["order_variation_documents", /public_terms|context/],
];

describe("chi scrive o legge le tabelle grezze non chiede le colonne chiuse", () => {
  const file: string[] = [];
  const giro = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) { if (n !== "test" && n !== "node_modules") giro(p); }
      else if (/\.(ts|tsx)$/.test(n) && !/\.test\./.test(n)) file.push(p);
    }
  };
  giro(join(process.cwd(), "src"));

  it("nessuna insert/update/upsert/delete sulle varianti restituisce importo, descrizione o link", () => {
    const errati: string[] = [];
    for (const f of file) {
      const s = readFileSync(f, "utf8");
      for (const [tabella, vietate] of PROTETTE) {
        for (const m of s.matchAll(new RegExp(`from\\(\\s*["']${tabella}["']\\s*\\)\\s*\\.(insert|update|upsert|delete)\\(`, "g"))) {
          const resto = s.slice(m.index! + m[0].length, m.index! + m[0].length + 1500);
          const fine = resto.search(/;\s*\n/);
          const catena = fine >= 0 ? resto.slice(0, fine) : resto;
          for (const sel of catena.matchAll(/\.select\(\s*(?:["'`]([^"'`]*)["'`])?\s*\)/g)) {
            const cols = sel[1];
            if (cols === undefined || cols.includes("*") || vietate.test(cols)) errati.push(`${f}: ${sel[0]}`);
          }
        }
      }
    }
    expect(errati).toEqual([]);
  });

  it("bozze e documenti non si leggono dal browser: li dà la funzione, coi filtri", () => {
    const lettori = file.filter(f => /from\(\s*["']order_variation_(workspaces|documents)["']/.test(readFileSync(f, "utf8")));
    expect(lettori).toEqual([]);
  });
});
