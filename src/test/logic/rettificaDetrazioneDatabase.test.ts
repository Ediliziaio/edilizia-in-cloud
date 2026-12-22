// La rettifica della detrazione IVA è scritta due volte: in TypeScript per la pagina, in SQL per la
// dichiarazione annuale. Qui si confrontano sugli stessi beni, col codice preso dalle migrazioni.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prospettoRettificheAnno, type BeneSorvegliato, type NaturaBene } from "@/lib/contabilita/rettificaDetrazione";

const migrazione = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8");
const AZIENDA = "11111111-1111-4111-8111-111111111111";
const DEFINITIVE: Record<number, number | null> = { 2022: 90, 2023: 100, 2024: 60, 2025: null, 2026: 40, 2027: 72.5 };
const PROVVISORIE: Record<number, number | null> = { 2022: 88, 2023: 90, 2024: 100, 2025: 60, 2026: 60, 2027: 40 };

let db: PGlite;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Ottanta beni diversi: nature, anni di acquisto e di uso, opzioni e vendite. */
function beniDiProva(): BeneSorvegliato[] {
  const nature: NaturaBene[] = ["ammortizzabile", "immateriale", "fabbricato", "area_fabbricabile"];
  return Array.from({ length: 80 }, (_, i) => {
    const natura = nature[i % 4];
    const acquisto = 2021 + (i % 5);
    const entrata = acquisto + (i % 3 === 0 ? 1 : 0);
    const venduto = i % 4 === 1 || i % 9 === 0;
    const uscita = Math.max(entrata, 2024 + (i % 3));
    const imponibile = i % 7 === 0 ? null : i % 2 === 0;
    const imposta = 1000 + i * 137.31;
    const origine = [100, 80, 62.5, 40, 0][i % 5];
    return {
      id: id(i + 1), descrizione: `Bene ${String(i).padStart(2, "0")}`, natura,
      dataAcquisto: `${acquisto}-05-10`,
      dataEntrataFunzione: natura === "fabbricato" || natura === "area_fabbricabile" ? null : `${entrata}-09-01`,
      dataUltimazione: natura === "area_fabbricabile" ? `${acquisto + 1}-03-01` : null,
      costoUnitario: imposta * 5, impostaAcquisto: Number(imposta.toFixed(2)),
      impostaDetratta: Number(((imposta * origine) / 100).toFixed(2)),
      percentualeDetrazioneOrigine: origine, coefficienteAmmortamento: 20,
      proRataApplicabile: i % 6 !== 0, opzioneSottoSoglia: i % 5 === 2,
      stato: venduto ? "ceduto" : "sorvegliato", dataUscita: venduto ? `${uscita}-07-15` : null,
      cessioneImponibile: venduto ? imponibile : null,
      impostaCessione: venduto && imponibile ? 150 + i * 20 : null,
    };
  });
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select '${AZIENDA}'::uuid $$;
    create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
    create function public.utente_bloccato() returns boolean language sql stable as $$ select false $$;
    create function public.contabilita_puo_leggere(uuid) returns boolean language sql stable as $$ select true $$;
    create function public.contabilita_puo_scrivere(uuid) returns boolean language sql stable as $$ select true $$;
    create table public.companies(id uuid primary key);
    create table public.fatture_ricevute(id uuid primary key, company_id uuid, unique(company_id, id));
    create table public.fiscalita_impostazioni_iva(company_id uuid, anno int, pro_rata_percentuale numeric, pro_rata_definitivo_percentuale numeric);
    insert into public.companies values ('${AZIENDA}');`);
  await db.exec(migrazione("20290722110000_iva_beni_sorvegliati_rettifica_detrazione"));
  // Due volte: la migrazione si può rilanciare.
  for (let i = 0; i < 2; i++) await db.exec(`begin;${migrazione("20300115095000_iva_beni_sorvegliati_pro_rata_e_vendita")};commit;`);
  for (const anno of Object.keys(DEFINITIVE).map(Number))
    await db.query("insert into fiscalita_impostazioni_iva values ($1,$2,$3,$4)", [AZIENDA, anno, PROVVISORIE[anno], DEFINITIVE[anno]]);
  for (const b of beniDiProva())
    await db.query(
      `insert into iva_beni_sorvegliati(id,company_id,descrizione,natura,data_acquisto,data_entrata_funzione,data_ultimazione,costo_unitario,
         imposta_acquisto,imposta_detratta,percentuale_detrazione_origine,coefficiente_ammortamento,pro_rata_applicabile,opzione_sotto_soglia,
         anni_sorveglianza,stato,data_uscita,cessione_imponibile,imposta_cessione)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,5,$15,$16,$17,$18)`,
      [b.id, AZIENDA, b.descrizione, b.natura, b.dataAcquisto, b.dataEntrataFunzione, b.dataUltimazione, b.costoUnitario, b.impostaAcquisto,
        b.impostaDetratta, b.percentualeDetrazioneOrigine, b.coefficienteAmmortamento, b.proRataApplicabile, b.opzioneSottoSoglia, b.stato,
        b.dataUscita, b.cessioneImponibile, b.impostaCessione]);
}, 60_000);
afterAll(async () => { await db.close(); });

describe("rettifica della detrazione: la pagina e il database dicono lo stesso numero", () => {
  it.each([2022, 2023, 2024, 2025, 2026, 2027])("anno %i", async (anno) => {
    const { rows } = await db.query<{ bene_id: string; variazione_detrazione: string | null; scostamento_punti: string | null; dovuta: boolean; tipo: string }>(
      "select * from iva_rettifica_detrazione_anno($1,$2)", [AZIENDA, anno]);
    const daDb = rows.map((r) => ({
      id: r.bene_id, variazione: r.variazione_detrazione === null ? null : Number(r.variazione_detrazione),
      punti: r.scostamento_punti === null ? null : Number(r.scostamento_punti), dovuta: r.dovuta, tipo: r.tipo,
    })).sort((a, b) => a.id.localeCompare(b.id));
    const p = prospettoRettificheAnno(beniDiProva(), anno, DEFINITIVE[anno] ?? PROVVISORIE[anno], (a) => DEFINITIVE[a] ?? null);
    const daPagina = p.righe.map((r) => ({
      id: r.beneId, variazione: r.variazioneDetrazione === null ? null : r.variazioneDetrazione + 0,
      punti: r.scostamentoPunti === null ? null : Number(r.scostamentoPunti.toFixed(2)), dovuta: r.dovuta, tipo: r.tipo,
    })).sort((a, b) => a.id.localeCompare(b.id));
    expect(daDb.length).toBeGreaterThan(10);
    expect(daPagina).toEqual(daDb);
    const { rows: [{ totale }] } = await db.query<{ totale: string }>("select iva_rettifica_detrazione_totale($1,$2) as totale", [AZIENDA, anno]);
    expect(p.totale).toBeCloseTo(Number(totale), 2);
  });

  it("l'uscita per vendita salva IVA sì o no e la sua imposta; la riapertura le toglie", async () => {
    const b = beniDiProva().find((x) => x.stato === "sorvegliato")!;
    const leggi = async () => (await db.query<Record<string, unknown>>(
      "select stato, cessione_imponibile, imposta_cessione::float8 as imposta from iva_beni_sorvegliati where id=$1", [b.id])).rows[0];
    const vendi = (data: string, imponibile: boolean | null, imposta: number | null) =>
      db.query("select iva_bene_sorvegliato_esci($1,'ceduto',$2::date,'Venduto',$3,$4)", [b.id, data, imponibile, imposta]);
    await vendi("2026-04-30", true, 500);
    expect(await leggi()).toEqual({ stato: "ceduto", cessione_imponibile: true, imposta: 500 });
    await db.query("select iva_bene_sorvegliato_riapri($1)", [b.id]);
    expect(await leggi()).toEqual({ stato: "sorvegliato", cessione_imponibile: null, imposta: null });
    await vendi("2026-04-30", false, 500);
    expect(await leggi()).toEqual({ stato: "ceduto", cessione_imponibile: false, imposta: null });
    await expect(vendi("2000-01-01", true, 1)).rejects.toThrow(/prima dell'acquisto/);
    await expect(vendi("2026-04-30", true, -1)).rejects.toThrow(/negativa/);
    // Chi chiama ancora con quattro parametri non riceve un errore.
    await db.query("select iva_bene_sorvegliato_esci($1,'dismesso','2026-05-01','Rottamato')", [b.id]);
    expect((await leggi()).stato).toBe("dismesso");
    await db.query("select iva_bene_sorvegliato_riapri($1)", [b.id]);
  });
});
