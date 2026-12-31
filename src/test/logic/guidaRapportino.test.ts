import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { propostaRapportino } from "@/lib/campo/guidaRapportino";
import { PRESET_RAPPORTINO } from "@/lib/campo/moduliPreset";
import { leggiSchema, SCHEMA_COME_OGGI } from "../../../supabase/functions/_shared/moduliCantiere";

const serramenti = PRESET_RAPPORTINO.find(m => m.id === "serramenti")!;
it.each(PRESET_RAPPORTINO)("aggiunge $nome senza duplicare campi o alterare le personalizzazioni", modello => {
  const personalizzato = { ...serramenti.schema.campi[0], chiave: "misura_locale", etichetta: "Misura aziendale" };
  const base = { ...SCHEMA_COME_OGGI, campi: [personalizzato] };
  const prima = propostaRapportino(base, modello);
  expect(prima.errori).toEqual([]);
  expect(prima.schema.campi[0]).toBe(personalizzato);
  expect(base.campi).toEqual([personalizzato]);
  expect(propostaRapportino(prima.schema, modello).schema).toBe(prima.schema);
});
it("segnala campi archiviati, chiavi incompatibili e blocchi spenti", () => {
  const primo = serramenti.schema.campi[0];
  for (const campo of [{...primo, archiviato: true}, {...primo, unita:"kg"}]) {
    expect(propostaRapportino({...SCHEMA_COME_OGGI, campi:[campo]}, serramenti).errori).not.toEqual([]);
  }
  const base = {...SCHEMA_COME_OGGI, blocchi:{...SCHEMA_COME_OGGI.blocchi, fasi:false, mezzi:false}};
  expect(propostaRapportino(base, serramenti).errori.join()).toContain("Fasi");
  expect(propostaRapportino(base, PRESET_RAPPORTINO.find(m=>m.id==="trasporti")).errori.join()).toContain("Mezzi");
});
it("la migrazione è ripetibile e rispetta le modifiche della libreria", async () => {
  const db = new PGlite();
  try {
    const file = (nome:string) => readFileSync(resolve(__dirname, "../../../supabase/migrations", nome), "utf8");
    const originale = file("20290826160000_moduli_cantiere_libreria_proposta.sql");
    await db.exec("create schema auth; create table auth.users(id uuid primary key);");
    const tabella = originale.match(/create table if not exists public\.moduli_cantiere_libreria [\s\S]*?\n\);/);
    expect(tabella).not.toBeNull();
    await db.exec(tabella![0]);
    const sql = file("20291213214000_modelli_rapportino_interventi.sql");
    await db.exec(sql);
    const { rows } = await db.query<{codice:string;schema:unknown}>("select codice,schema from public.moduli_cantiere_libreria");
    expect(rows).toHaveLength(2);
    for(const r of rows) expect(leggiSchema(r.schema)).toEqual(leggiSchema(PRESET_RAPPORTINO.find(p=>p.id===r.codice)?.schema));
    await db.exec("update public.moduli_cantiere_libreria set attivo=false where codice='trasporti'");
    await db.exec(sql);
    expect((await db.query("select codice from public.moduli_cantiere_libreria where attivo")).rows).toEqual([{codice:"manutenzioni"}]);
  } finally { await db.close(); }
},120_000);
