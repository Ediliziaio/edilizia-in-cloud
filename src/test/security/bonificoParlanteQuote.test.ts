/** La porta del bonifico parlante con le quote (27/12/2026): stessi controlli di prima, chiusa a chi non è entrato. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20300131082000_bonifico_parlante_quote_e_fatture_da_ddt.sql", "utf8");
const firma = "public.registra_bonifico_parlante_quote(uuid,uuid,numeric,numeric,numeric,numeric,date,text,text,uuid,boolean,jsonb)";

it("controlla diritto fiscale, azienda e incassi prima di scrivere", () => {
  const corpo = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.registra_bonifico_parlante_quote"));
  const scrive = corpo.indexOf("private.fiscale_parlante_quote_interno(");
  for (const controllo of ["fiscalita_verifica_scrittura(p_company)", "user_can_access_company(p_company) is not true", "puo_incassare_fatture(p_company) is not true", "jsonb_array_length(p_quote)=0"]) {
    expect(corpo.indexOf(controllo), controllo).toBeGreaterThan(0);
    expect(corpo.indexOf(controllo), controllo).toBeLessThan(scrive);
  }
});
it("è chiusa a PUBLIC e anon, aperta solo a chi è entrato", () => {
  expect(sql).toContain(`REVOKE ALL ON FUNCTION ${firma} FROM PUBLIC, anon, service_role;`);
  expect(sql).toContain(`GRANT EXECUTE ON FUNCTION ${firma} TO authenticated;`);
});
it("non corregge righe già registrate", () => {
  expect(sql).not.toMatch(/^\s*(update|delete from|insert into)\s/im);
});
