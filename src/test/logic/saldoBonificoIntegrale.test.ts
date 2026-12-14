// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const leggi = (file: string) => readFileSync(file, "utf8");

it("una riconciliazione integrale vale una volta sola e non sostituisce le prove mancanti", async () => {
  const db = new PGlite();
  try {
    const corpo = leggi("supabase/migrations/20290811130000_ricevute_saldo_prove_effettive.sql").split("$after$")[1];
    await db.exec(leggi("src/test/helpers/saldoBonificoIntegrale.sql"));
    await db.exec(`create function private.fatture_ricevute_calcola_saldi(p_company_id uuid,p_anno integer,p_fattura uuid)
      returns TABLE(id uuid,dovuto numeric,pagato numeric,residuo numeric,iva_split numeric,pagata_il date,data_saldo date,
        rate_pagate integer,rate_totali integer,stornata boolean)
      language plpgsql security definer set search_path='' set plan_cache_mode=force_custom_plan as $$${corpo}$$;`);
    const saldi = async () => (await db.query<{k:number, pagato:number|null}>(
      "select k,pagato::integer from private.fatture_ricevute_calcola_saldi(md5('test')::uuid,null,null) s join prova on f=s.id order by k"
    )).rows.map(r=>r.pagato);
    expect(await saldi()).toEqual([0,0,0,0,0,0,0,0,0,null,100]);
    await db.exec("begin;"+leggi("supabase/migrations/20291214143000_ricevute_saldo_bonifico_integrale.sql")+"commit;");
    // Prova, nessun link, frazione, altra azienda, link annullato, duplicato,
    // rata scoperta, ricevuta, rata, nota di credito, prima nota esistente.
    expect(await saldi()).toEqual([100,0,0,0,0,0,0,100,100,null,100]);
    await db.exec("update bank_reconciliations set unmatched_at=current_date");
    expect(await saldi()).toEqual([0,0,0,0,0,0,0,0,0,null,100]);
  } finally { await db.close(); }
}, 30000);
