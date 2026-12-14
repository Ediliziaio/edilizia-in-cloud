// L14 — Lo split payment (scissione dei pagamenti, art. 17-ter DPR 633/72) resta fuori
// dall'imposta dovuta, e nel registro si vede.
//
// Il codice SQL arriva dalle migrazioni, non da una copia: se una migrazione cambia,
// questa prova cambia con lei.
//   20290726100000  la regola col suo nome, il motore, la colonna del registro
//   20290726110000  il credito da incassare al netto dell'IVA in scissione
//
// Il motore `liquidazione_iva_periodo` non si monta qui: l'impianto PGlite ne ha una
// versione del 2028, e le migrazioni lo correggono per sostituzione testuale sul corpo
// di produzione (si vede in src/test/logic/ivaRegoleAcquisti.test.ts, stessa ragione).
// Del motore si prova quindi ciò che si può provare sul testo vero della sostituzione —
// che il totale che alimenta il VP4 passi dalla regola e che il VP2 non filtri
// l'esigibilità — e il resto è misurato dal vivo in una transazione annullata, scritto
// in docs/iva-split-payment-pro-rata-20261130.md:
//   Edilizia Scavolo, dicembre 2026: fattura PA 10.000 + 2.200 in scissione e una
//   ordinaria 1.000 + 220 → VP2 +11.000,00, VP4 +220,00, escluso 2.200,00.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

const migrazione = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8");

/** Il blocco `CREATE OR REPLACE FUNCTION public.<nome>(…) AS $function$ … $function$;`. */
function funzione(file: string, nome: string): string {
  const sql = migrazione(file);
  const inizio = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${nome}(`);
  if (inizio < 0) throw new Error(`${nome} non è in ${file}`);
  const fine = sql.indexOf("$function$;", sql.indexOf("$function$", inizio) + 10);
  if (fine < 0) throw new Error(`${nome}: corpo non delimitato da $function$`);
  return sql.slice(inizio, fine + 11);
}

/** Un blocco `DO $tag$ … END $tag$;` di una migrazione. */
function blocco(file: string, tag: string): string {
  const sql = migrazione(file);
  const inizio = sql.indexOf(`DO $${tag}$`);
  const fine = sql.indexOf(`END $${tag}$;`, inizio);
  if (inizio < 0 || fine < 0) throw new Error(`il blocco ${tag} non è in ${file}`);
  return sql.slice(inizio, fine + `END $${tag}$;`.length);
}

const SPLIT = "20290726100000_iva_split_payment_fuori_dal_vp4";
const CREDITO = "20290726110000_split_payment_credito_senza_iva";

const uuid = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const company = uuid(1);
const utente = uuid(2);
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec(readFileSync("src/test/fixtures/iva_registri_base.sql", "utf8"));
  for (const f of [
    "20290720100000_iva_codici_anagrafica.sql",
    "20290720110000_iva_riepilogo_registri.sql",
    "20290725100000_iva_riepilogo_registri_aliquota_reverse_charge.sql",
    "20290725100100_iva_riepilogo_registri_documenti_senza_riepilogo.sql",
  ]) {
    const sql = readFileSync(`supabase/migrations/${f}`, "utf8");
    // Le migrazioni sono idempotenti: si applicano due volte, come in produzione.
    await db.exec(sql);
    await db.exec(sql);
  }
  // Le mie due, nei soli pezzi che qui hanno un senso: il motore della liquidazione e
  // il trigger delle scadenze non esistono in questo impianto, e i loro blocchi
  // `DO` si fermerebbero sul cast a `regprocedure`.
  for (const sql of [
    funzione(SPLIT, "iva_imposta_versata_dal_cessionario"),
    funzione(CREDITO, "iva_split_payment_imposta"),
    blocco(SPLIT, "registri"),
    blocco(SPLIT, "registri"), // due volte: la guardia di idempotenza deve tenere
  ]) {
    await db.exec(sql);
  }
  await db.exec(`select set_config('test.user', '${utente}', false), set_config('test.company', '${company}', false);
    insert into companies values ('${company}');
    insert into fiscalita_impostazioni_iva values ('${company}', 2026, 'mensile');`);
  await db.query("select iva_codici_precarica($1)", [company]);
}, 60000);

const uno = async <T>(q: string, p: unknown[] = []) =>
  (await db.query<Record<string, T>>(q, p)).rows[0];

describe("La regola: chi versa l'imposta", () => {
  const versata = async (esigibilita: string | null) =>
    (await uno<boolean>("select iva_imposta_versata_dal_cessionario($1) as v", [esigibilita])).v;

  it("«S» è la scissione dei pagamenti: l'imposta la versa il cessionario", async () => {
    expect(await versata("S")).toBe(true);
  });
  it("non guarda le maiuscole né gli spazi: viene da un XML", async () => {
    expect(await versata("s")).toBe(true);
    expect(await versata(" S ")).toBe(true);
  });
  it("immediata e differita restano nostre: la «D» entra nel VP4, non è esclusa", async () => {
    expect(await versata("I")).toBe(false);
    expect(await versata("D")).toBe(false);
  });
  it("esigibilità assente o vuota non è una scissione: il prudente è che l'imposta sia nostra", async () => {
    expect(await versata(null)).toBe(false);
    expect(await versata("")).toBe(false);
  });
});

describe("Quanta imposta, su una fattura, la versa il committente", () => {
  const somma = async (righe: object[]) =>
    Number((await uno<string>("select iva_split_payment_imposta($1::jsonb)::text as s", [JSON.stringify(righe)])).s);

  it("somma le sole righe in scissione", async () => {
    expect(await somma([
      { aliquota: "22", imposta: "2200", esigibilita: "S" },
      { aliquota: "10", imposta: "150", esigibilita: "S" },
      { aliquota: "22", imposta: "220", esigibilita: "I" },
    ])).toBe(2350);
  });
  it("una fattura senza scissione non toglie niente al credito", async () => {
    expect(await somma([{ aliquota: "22", imposta: "220", esigibilita: "I" }])).toBe(0);
  });
  it("un riepilogo assente o che non è una lista vale zero, non un errore", async () => {
    expect(Number((await uno<string>("select iva_split_payment_imposta(null)::text as s")).s)).toBe(0);
    expect(Number((await uno<string>("select iva_split_payment_imposta('{}'::jsonb)::text as s")).s)).toBe(0);
  });
});

describe("Il motore: l'imposta in scissione non entra nel VP4, l'imponibile sì nel VP2", () => {
  // Non una copia della regola: il testo vero della sostituzione che la migrazione
  // esegue sul corpo di produzione di `liquidazione_iva_periodo`.
  const sostituzione = blocco(SPLIT, "motore");

  it("il totale che alimenta il VP4 esclude le righe in scissione, passando dalla regola", () => {
    expect(sostituzione).toContain(
      "(SELECT coalesce(sum(imposta)    FILTER (WHERE NOT public.iva_imposta_versata_dal_cessionario(esigibilita)), 0) FROM vend_tutte) AS iva_vendite,",
    );
  });

  it("l'imposta esclusa viene detta, con il suo imponibile", () => {
    expect(sostituzione).toContain(
      "(SELECT coalesce(sum(imposta)    FILTER (WHERE public.iva_imposta_versata_dal_cessionario(esigibilita)), 0) FROM vend_tutte) AS iva_split,",
    );
    expect(sostituzione).toContain("''imponibile_split_payment'', round(t.imp_split, 2),");
  });

  it("nessun letterale «S» resta nel punto sostituito: la regola sta in un posto solo", () => {
    const dopo = sostituzione.slice(sostituzione.indexOf("n := replace(d, a1,"));
    expect(dopo).not.toContain("esigibilita <> ''S''");
    expect(dopo).not.toContain("esigibilita =  ''S''");
  });

  it("il VP2 non filtra l'esigibilità: l'operazione concorre al volume d'affari", () => {
    // Il VP2 del motore si legge nella migrazione che lo ha scritto: il rigo e le due
    // righe che lo completano. Nessuna migrazione successiva lo ha toccato.
    const sql = migrazione("20290422213539_lipe_tracciato_e_registri").split("\n");
    const i = sql.findIndex((l) => l.includes("'vp2', round("));
    expect(i, "il rigo VP2 non è più in 20290422213539: rileggere il motore").toBeGreaterThan(0);
    const rigo = sql.slice(i, i + 2).join("\n");
    expect(rigo).toContain("FROM vend_righe");
    expect(rigo).not.toContain("esigibilita");
  });
});

describe("Il riepilogo per registri isola l'imposta in scissione", () => {
  interface Totale {
    imponibile: string; imposta: string; imposta_split_payment: string;
    imposta_differita: string; non_imponibile_esente: string;
  }
  interface Riepilogo {
    calcolabile: boolean;
    registri: { chiave: string; totale: Totale; righe: { codice: string; imposta_split_payment: string }[] }[];
    totali_lato: Record<string, Totale>;
  }

  beforeAll(async () => {
    // I numeri di accettazione del perimetro: una fattura PA da 10.000 + 2.200 in
    // scissione dei pagamenti e una ordinaria da 1.000 + 220.
    await db.query(
      `insert into documenti_fiscali (id, company_id, tipo, stato, numero, data_emissione, esigibilita_iva, riepilogo_iva)
       values ($1, $2, 'fattura_pa', 'emessa', 'PA-1', '2026-07-10', 'S', $3::jsonb),
              ($4, $2, 'fattura', 'emessa', 'ORD-1', '2026-07-10', 'I', $5::jsonb)`,
      [uuid(101), company,
       JSON.stringify([{ aliquota: "22", imponibile: "10000", imposta: "2200", esigibilita: "S" }]),
       uuid(102),
       JSON.stringify([{ aliquota: "22", imponibile: "1000", imposta: "220", esigibilita: "I" }])],
    );
  });

  const luglio = async (): Promise<Riepilogo> =>
    (await db.query<{ r: Riepilogo }>("select iva_riepilogo_registri($1, 2026, 7) as r", [company])).rows[0].r;

  it("l'imponibile sta tutto nel registro vendite: concorre al volume d'affari", async () => {
    const r = await luglio();
    const vendite = r.registri.find((x) => x.chiave === "vendite_1")!;
    expect(Number(vendite.totale.imponibile)).toBe(11000);
  });

  it("l'imposta è lorda nel registro, ma la quota in scissione è detta a parte", async () => {
    const vendite = (await luglio()).registri.find((x) => x.chiave === "vendite_1")!;
    // `imposta` resta il totale annotato (DM 23/1/2015 art. 2 c. 2: la fattura si
    // registra ex artt. 23-24); `imposta_split_payment` ne è un sottoinsieme, come
    // `imposta_differita`: non si somma, si legge accanto.
    expect(Number(vendite.totale.imposta)).toBe(2420);
    expect(Number(vendite.totale.imposta_split_payment)).toBe(2200);
  });

  it("la differenza fra l'imposta del registro vendite e il VP4 è esattamente quella colonna", async () => {
    const vendite = (await luglio()).registri.find((x) => x.chiave === "vendite_1")!;
    const vp4 = 220; // misurato dal vivo: l'unica imposta dovuta del periodo
    expect(Number(vendite.totale.imposta) - Number(vendite.totale.imposta_split_payment)).toBe(vp4);
  });

  it("il totale del lato vendite porta la colonna, e i registri che non la usano stanno a zero", async () => {
    const r = await luglio();
    expect(Number(r.totali_lato.vendite.imposta_split_payment)).toBe(2200);
    expect(Number(r.totali_lato.acquisti.imposta_split_payment)).toBe(0);
    for (const chiave of ["acquisti_1", "vendite_2", "vendite_3"]) {
      const reg = r.registri.find((x) => x.chiave === chiave)!;
      expect(Number(reg.totale.imposta_split_payment), chiave).toBe(0);
    }
  });

  it("l'imposta in scissione non è imposta differita: sono due colonne diverse", async () => {
    const vendite = (await luglio()).registri.find((x) => x.chiave === "vendite_1")!;
    expect(Number(vendite.totale.imposta_differita)).toBe(0);
  });
});

it("giornale e incasso rispettano le righe XML anche con destinatario discordante o IVA mista", async () => {
  const fix = migrazione("20291214173502_contabilita_split_da_riepilogo");
  const originale = readFileSync("src/test/fixtures/bancaQuote/commercial_raw_rpc_1159044.sql","utf8");
  await db.exec("begin");
  try {
    await db.exec("create table contabilita_scritture(id uuid); create table invoices(id uuid,company_id uuid,total numeric,tax_amount numeric,client_sdi_code text,external_tax_summary jsonb);");
    await db.exec(originale);
    await db.exec(fix);
    await db.exec(fix);
    const { rows } = await db.query<{prosrc:string}>("select prosrc from pg_proc where proname='contabilita_genera_da_documenti'");
    const [emessa,incasso] = ["$b$","$d$"].map(tag=>fix.split(tag)[1]);
    expect(rows[0].prosrc).toContain(emessa);
    expect(rows[0].prosrc).toContain(incasso);
    await db.exec(`
      create function verifica(p_company uuid, documento uuid, pagato numeric) returns numeric[] language plpgsql as $$
      declare r record; e record; tot numeric; iva numeric; v_split boolean; credito numeric; debito numeric;
      begin
        select documento as id into e;
        select 'I' as esigibilita_iva,'importata' as origine into r;
        select total,tax_amount into tot,iva from invoices where id=documento;
        ${emessa}
        credito:=tot; debito:=iva; tot:=pagato;
        ${incasso}
        return array[credito,debito,tot];
      end $$;`);
    const verifica = async (codice:string, righe:unknown, pagato=122, segno=1) => {
      await db.query("delete from invoices");
      await db.query("insert into invoices values($1,$2,$3,$4,$5,$6)",[uuid(100),company,122*segno,22*segno,codice,JSON.stringify(righe)]);
      const result = await db.query<{v:string[]}>("select verifica($1,$2,$3) v",[company,uuid(100),pagato*segno]);
      return result.rows[0].v.map(Number);
    };
    expect(await verifica("ABCDEF",[{esigibilita:"I",imposta:22}])).toEqual([122,22,122]);
    expect(await verifica("ABCDEFG",[{esigibilita:"S",imposta:22}])).toEqual([100,0,100]);
    const miste=[{esigibilita:"S",imposta:8},{esigibilita:"I",imposta:14}];
    expect(await verifica("ABCDEF",miste)).toEqual([114,14,114]);
    expect(await verifica("ABCDEF",miste,70)).toEqual([114,14,70]);
    expect(await verifica("ABCDEFG",miste,122,-1)).toEqual([-114,-14,-114]);
    expect(await verifica("ABCDEF",null)).toEqual([100,0,100]);
    await db.exec("savepoint incompleta");
    await expect(verifica("ABCDEFG",[{esigibilita:"S"}])).rejects.toThrow(/mancante/);
    await db.exec("rollback to incompleta");
    await expect(verifica("ABCDEFG",[{esigibilita:"S",imposta:25}])).rejects.toThrow(/superiore/);
  } finally { await db.exec("rollback"); }
},30000);
