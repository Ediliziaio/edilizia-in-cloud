/**
 * Le funzioni che leggono tutto insieme non consegnano i costi a chi non li vede (22/12/2026).
 *
 * La regola `costi_solo_con_permesso` si apre quando la lettura passa da una funzione: chi scrive
 * una lettura d'insieme deve togliere i costi da sé. `scheda_commessa` mandava al browser il prezzo
 * d'acquisto di ogni articolo anche a chi a schermo non lo vedeva. Qui si guarda l'ultima
 * definizione: una CREATE OR REPLACE col corpo vecchio rimetterebbe la fuga in silenzio.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(__dirname, "../../..", "supabase/migrations");
const files = readdirSync(DIR).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort();

function ultimaDefinizione(nome: string): string {
  const inizio = new RegExp(`create\\s+(or\\s+replace\\s+)?function\\s+(public\\.)?${nome}\\s*\\(`, "gi");
  let corpo = "";
  for (const f of files) {
    const sql = readFileSync(join(DIR, f), "utf8");
    if (!sql.includes(nome)) continue;
    for (const m of sql.matchAll(inizio)) {
      const resto = sql.slice(m.index);
      const apre = resto.match(/\bas\s+(\$\w*\$)/i);
      if (!apre) continue;
      const da = apre.index! + apre[0].length;
      corpo = resto.slice(da, resto.indexOf(apre[1], da));
    }
  }
  return corpo.replace(/--[^\n]*/g, "");
}

// Ogni costo letto da una tabella deve stare dietro la condizione, sulla stessa espressione.
const COSTI = /(?<!case when not v_senza_costi then )\b(i|oe|ot|e|t)\.(purchase_price|total_cost|cost_preventivo|costo_stimato_iniziale)\b/;

describe("Letture d'insieme senza costi", () => {
  it("la scheda commessa legge i materiali dalla vista per chi non vede i costi", () => {
    const corpo = ultimaDefinizione("scheda_commessa");
    expect(corpo).toMatch(/v_senza_costi boolean := public\.utente_senza_costi_ufficio\(\)/);
    expect(corpo).toMatch(/'materiali', case when v_senza_costi\s+then[\s\S]*?order_items_senza_prezzi[\s\S]*?else/);
    expect(corpo).not.toMatch(COSTI);
  });

  it("l'elenco commesse non manda costi di materiali, personale e squadre", () => {
    const corpo = ultimaDefinizione("elenco_commesse_dettagli");
    expect(corpo).toMatch(/v_senza_costi boolean := public\.utente_senza_costi_ufficio\(\)/);
    expect(corpo).toContain("purchase_price");
    expect(corpo).not.toMatch(COSTI);
  });

  it("le righe del Magazzino hanno un costo solo, vuoto per chi non li vede", () => {
    const corpo = ultimaDefinizione("magazzino_righe");
    expect(corpo).toMatch(/case when \(select public\.utente_senza_costi_ufficio\(\)\) then null else oi\.purchase_price end/);
    expect(corpo.match(/purchase_price|\bstandard_cost|costo_stimato|deposit_amount|balance_amount|prezzo_prima_ordine|preparazione_prezzo|oi\.\*/g)).toEqual(["purchase_price"]);
  });

  it("il riepilogo di magazzino azzera i due valori", () => {
    const corpo = ultimaDefinizione("magazzino_riepilogo");
    expect(corpo.match(/case when \(select public\.utente_senza_costi_ufficio\(\)\) then 0/g)).toHaveLength(2);
  });
});
