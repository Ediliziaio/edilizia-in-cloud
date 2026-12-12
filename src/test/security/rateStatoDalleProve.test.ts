/**
 * Una rata pagata dalla banca non deve più restare «da pagare» (11/12/2026).
 *
 * Su un'impresa cliente 70 rate pagate dalla banca risultavano aperte: lo stato della rata
 * veniva deciso una volta sola, nell'istante dell'abbinamento, e dipendeva dall'ordine degli
 * eventi (fattura registrata dopo il pagamento, rata divisa dopo, un centesimo di differenza,
 * «riapri» che cancellava anche i pagamenti veri). Da `20290901800000` lo stato si calcola
 * dalle prove (`private.rate_costo_copertura`) ogni volta che una prova o una rata cambia.
 *
 * Questo controllo tiene ferme le correzioni sull'ULTIMA definizione nelle migrazioni: una
 * `CREATE OR REPLACE` successiva col corpo vecchio rimetterebbe il difetto in silenzio.
 * Il controllo vivo è nel database: `private.v_rate_coperte_ma_aperte` deve restare vuota.
 * La logica completa: docs/pagamenti-fornitori-logica-di-avvio.md.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CARTELLA = join(__dirname, "../../../supabase/migrations");
const MIGRAZIONI = readdirSync(CARTELLA).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort();
const testo = (file: string) => readFileSync(join(CARTELLA, file), "utf8");

function ultimaDefinizione(qualificato: string): { file: string; corpo: string } {
  const inizio = new RegExp(`create\\s+or\\s+replace\\s+function\\s+${qualificato.replace(".", "\\.")}\\s*\\(`, "i");
  for (const file of [...MIGRAZIONI].reverse()) {
    const sql = testo(file);
    const trovato = inizio.exec(sql);
    if (!trovato) continue;
    const fine = sql.indexOf("$function$;", trovato.index);
    return { file, corpo: sql.slice(trovato.index, fine === -1 ? undefined : fine) };
  }
  throw new Error(`nessuna migrazione definisce ${qualificato}`);
}

/** L'ultima migrazione che crea o toglie il trigger, e cosa ne fa. */
function ultimoTrigger(nome: string, tabella: string): string {
  const crea = new RegExp(`create\\s+constraint\\s+trigger\\s+${nome}[^;]*?on\\s+public\\.${tabella}\\b`, "i");
  const togli = new RegExp(`drop\\s+trigger\\s+(if\\s+exists\\s+)?${nome}\\s+on\\s+public\\.${tabella}\\b`, "i");
  for (const file of [...MIGRAZIONI].reverse()) {
    const sql = testo(file);
    const c = sql.search(crea), d = sql.search(togli);
    if (c === -1 && d === -1) continue;
    return c > d ? "creato" : "tolto";
  }
  return "assente";
}

describe("lo stato delle rate dei fornitori viene dalle prove", () => {
  it("«riapri» non rimette da pagare una rata coperta dalla banca", () => {
    const { corpo } = ultimaDefinizione("public.costo_allinea_rate_fornitori");
    expect(corpo).toContain("private.rate_costo_copertura(new.id)");
    expect(corpo).toMatch(/scoperto\s*=\s*0\b/);
  });

  it("si chiude solo a saldo pieno, anche la rata da 0,00 €", () => {
    const { corpo } = ultimaDefinizione("private.rate_costo_chiudi_coperte");
    expect(corpo).toMatch(/scoperto\s*=\s*0\b/);
    expect(corpo).toContain("stato in ('da_pagare', 'avvisata')");
  });

  it("i movimenti sulla fattura contano per le rate che nascono dopo", () => {
    const interno = ultimaDefinizione("private.rate_costo_copertura").corpo;
    expect(interno).toContain("security definer");
    expect(interno).toContain("select * from private.rate_copertura_visibile(p_cost)");
    const comando = ultimaDefinizione("private.fornitore_residuo_rata").corpo;
    expect(comando).not.toMatch(/security\s+definer/i);
    expect(comando).toContain("private.rate_copertura_visibile(r.company_cost_id)");
    const { corpo } = ultimaDefinizione("private.rate_copertura_visibile");
    expect(corpo).toContain("security invoker");
    expect(corpo).toContain("'prova','ricevuta','quota_fornitore'");
    expect(corpo).toContain("q.transaction_id=m.tx");
    expect(corpo).toContain("l.prima_nota_id=p.id");
    expect(corpo).toContain("coalesce(l.transaction_id,p.bank_transaction_id)");
    expect(corpo).not.toContain("matched_amount = p.amount");
  });

  it("il ricalcolo scatta quando cambia una rata o arriva un abbinamento", () => {
    expect(ultimoTrigger("zz_rate_ricalcola_da_prova", "rate_fornitori")).toBe("creato");
    expect(ultimoTrigger("zz_rate_ricalcola_da_prova", "bank_reconciliations")).toBe("creato");
  });

  it("«Segna pagata» chiede il conto quando l'azienda ne ha", () => {
    const { corpo } = ultimaDefinizione("private.saldo_ricevuta_conto_valida");
    expect(corpo).toContain("Scegli il conto da cui è partito il pagamento.");
  });

  it("«Segna pagata» con il conto abbina da sé il movimento, se è uno solo, e «Togli» lo scollega", () => {
    const { corpo } = ultimaDefinizione("public.registra_saldo_fattura_ricevuta_con_conto");
    expect(corpo).toContain("private.saldo_ricevuta_movimento_candidato");
    expect(corpo).toContain("'prova_ricevuta'");
    expect(ultimaDefinizione("private.saldo_ricevuta_movimento_candidato").corpo).toMatch(/count\(\*\)\s*=\s*1/);
    expect(ultimaDefinizione("public.annulla_saldo_fattura_ricevuta_con_banca").corpo)
      .toContain("private.saldo_ricevuta_scollega_abbinamento");
  });
});
