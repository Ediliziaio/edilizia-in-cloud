// Il numero «consegnato, non ancora fatturato» esiste nel database e sta fuori dal margine.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CARTELLA = join(process.cwd(), "supabase/migrations");
const MIGRAZIONI = readdirSync(CARTELLA).filter((f) => f.endsWith(".sql")).sort();

/** L'ultimo file che nomina questa cosa. All'indietro, e ci si ferma: i file sono migliaia. */
function ultimoFileCon(cercato: RegExp): string {
  for (const file of [...MIGRAZIONI].reverse()) {
    const testo = readFileSync(join(CARTELLA, file), "utf8");
    if (cercato.test(testo)) return testo;
  }
  throw new Error(`Nessuna migrazione nomina ${cercato}`);
}

describe("merce consegnata e non ancora fatturata", () => {
  // «create» o «create or replace»: il 09/12/2026 la funzione è stata rifatta da capo
  // (il tipo di ritorno è cambiato) e cercando solo «or replace» la prova leggeva il file vecchio.
  const sql = ultimoFileCon(/create (or replace )?function public\.commessa_merce_da_fatturare/);

  it("chiede il permesso dei costi, non solo di vedere la commessa", () => {
    expect(sql).toMatch(/puo_vedere_commessa\(p_order_id\)/);
    expect(sql).toMatch(/puo_vedere_costi\(v_company\)/);
  });

  it("è chiusa ad anon e aperta solo a chi ha fatto l'accesso", () => {
    expect(sql).toMatch(/revoke all on function public\.commessa_merce_da_fatturare\(uuid\) from public, anon/);
    expect(sql).toMatch(/grant execute on function public\.commessa_merce_da_fatturare\(uuid\) to authenticated/);
  });

  it("salta le bolle che un costo ce l'hanno già o che stanno dietro a un ordine", () => {
    expect(sql).toMatch(/d\.purchase_order_id is null/);
    expect(sql).toMatch(/d\.company_cost_id is null/);
    expect(sql).toMatch(/r\.purchase_order_item_id is not null/);
  });

  it("salta le bolle con una fattura viva collegata", () => {
    expect(sql).toMatch(/from public\.fattura_ddt l/);
    expect(sql).toMatch(/not in \('annullata', 'rifiutata'\)/);
  });

  // La fattura che arriva senza portare il costo su QUESTA commessa non chiude niente:
  // prima faceva sparire il materiale da tutte e due le parti (09/12/2026).
  it("tiene separata la fattura il cui costo non è su questa commessa", () => {
    expect(sql).toMatch(/join public\.company_costs cc on cc\.id = f\.company_cost_id/);
    expect(sql).toMatch(/cc\.order_id = p_order_id\) as costo_qui/);
    expect(sql).toMatch(/filter \(where c\.ha_fattura and not c\.costo_qui\)/);
    // E ciò che aspetta la fattura resta contato solo quando una fattura non c'è.
    expect(sql).toMatch(/filter \(where not c\.ha_fattura\)/);
  });

  // Il margine è il conto ufficiale: questo numero gli sta accanto, non dentro. Si guarda il
  // corpo, non i commenti, che il conto lo nominano apposta per dire che non lo toccano.
  it("non tocca il conto della commessa", () => {
    const corpo = sql.slice(sql.indexOf("as $fn$"), sql.indexOf("$fn$;"));
    expect(corpo).not.toMatch(/office_order_economics_projection|v_ordine_marginalita/);
    expect(corpo).toMatch(/from public\.ddt_righe r/);
  });
});
