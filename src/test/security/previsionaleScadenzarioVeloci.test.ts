/**
 * Previsionale e Scadenzario veloci anche con tanti dati, senza cambiare un numero né un permesso.
 *
 * Il 23/12/2026 il Previsionale dell'azienda con più dati si fermava agli 8 secondi concessi a una lettura e lo
 * Scadenzario ne impiegava da 3 a 5. Non era la quantità di dati: gli stessi conti e gli stessi controlli di accesso
 * si rifacevano più volte. Li corregge 20300118163700.
 *
 * Qui si tengono ferme due cose:
 *  - le funzioni nuove restituiscono le stesse righe, nello stesso ordine e con gli stessi rifiuti di quelle di prima
 *    (`fixtures/previsionale-veloce/prima.sql`), su righe inventate e con permessi diversi;
 *  - una `CREATE OR REPLACE` successiva non riporta il corpo vecchio: i numeri resterebbero giusti e la lentezza
 *    tornerebbe senza che nessuno se ne accorga.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Postgres dentro il test: su una macchina carica i 5 secondi predefiniti non bastano.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const CARTELLA = "supabase/migrations";
const MIGRAZIONE = "20300118163700_previsionale_scadenzario_veloci.sql";
const DATI = "src/test/fixtures/previsionale-veloce";
const migrazione = readFileSync(`${CARTELLA}/${MIGRAZIONE}`, "utf8");
const prima = readFileSync(`${DATI}/prima.sql`, "utf8");
/** Dove vivono davvero le funzioni che la fotografia tiene nello schema «prima». */
const SCHEMA: Record<string, string> = {
  fattura_riga_commerciale_visibile: "private",
  fattura_crediti_per_commessa_scope: "private",
  rate_importi: "public",
  rate_incassi: "public",
  rate_da_incassare: "public",
  scadenzario_rate_fornitori: "public",
  scadenza_saldo_native_read: "private",
  scadenze_saldi_autorizzati: "private",
  fatture_ricevute_netto_originario: "private",
  fornitore_quote_autorizzate: "private",
};
const originali = prima.replace(/\bprima\.(\w+)\(/g, (_, nome: string) => `${SCHEMA[nome]}.${nome}(`);

let db: PGlite;
let fonteDiPrima = "";
let periodoDiPrima = "";
const AZIENDA = "public.uid('azienda',1)";
const PERIODO = `select * from public.scadenzario_periodo(${AZIENDA},'2026-07-01','2026-11-10')`;
const FONTE = `select * from public.scadenzario_fonti(${AZIENDA})`;

const valore = async <T>(sql: string) => Object.values((await db.query<Record<string, T>>(sql)).rows[0])[0];
const esito = (lettura: string) => valore<string>(`select public.esito($lettura$${lettura}$lettura$)`);
const righe = (testo: string) => (testo === "(vuoto)" ? [] : testo.split("\n"));
/** Accende le impostazioni date e spegne tutte le altre. */
const imposta = async (accese: Record<string, string | number>) => {
  await db.exec("reset all");
  for (const [nome, v] of Object.entries(accese)) await db.query("select set_config($1,$2,false)", [`t.${nome}`, String(v)]);
};
/** La stessa chiamata alla funzione di prima e a quella nuova: devono dire la stessa cosa. */
const confronta = async (nome: string, argomenti: string) => {
  const vecchio = await esito(`select * from prima.${nome}(${argomenti})`);
  const nuovo = await esito(`select * from ${SCHEMA[nome]}.${nome}(${argomenti})`);
  return { vecchio, nuovo };
};
const chiamate = async (contatore: string, lettura: string) => {
  await db.exec(`alter sequence public.${contatore} restart`);
  await db.query(lettura);
  return Number(await valore(`select case when is_called then last_value else 0 end from public.${contatore}`));
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(`${DATI}/archivio.sql`, "utf8"));
  await db.exec(originali);
  await db.exec(prima);
  await db.exec("grant usage on schema prima to authenticated, service_role");
  fonteDiPrima = await esito(FONTE);
  periodoDiPrima = await esito(PERIODO);
  // La migrazione intera, due volte: la seconda non deve cambiare niente.
  await db.exec(migrazione);
  const impronte = () => valore<string>("select string_agg(p.oid::regprocedure||md5(p.prosrc)||coalesce(p.proacl::text,''),',' order by p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')");
  const una = await impronte();
  await db.exec(migrazione);
  expect(await impronte()).toBe(una);
});
afterAll(async () => { await db?.close(); });
beforeEach(async () => { await imposta({ utente: "90000000-0000-4000-a000-000000000001" }); });

describe("le funzioni nuove dicono quello che dicevano le vecchie", () => {
  it("rate dei fornitori: residui, stati, ordine, chi vede i pagamenti e chi viene rifiutato", async () => {
    const permessi: Record<string, string | number>[] = [
      {}, { servizio: "si" }, { bit: 4 }, { bit: 2 }, { bit: 8, amministratore: "si" }, { bit: 8, prima_nota: "si" }, { bit: 8 }, { amministratore: "si" },
      { servizio: "si", quote_negate: "si" }, { quote_negate: "si" }, { servizio: "si", anticipi_negati: "si" }, { anticipi_negati: "si" },
    ];
    const visti = new Set<string>();
    for (const p of permessi) {
      await imposta(p);
      const { vecchio, nuovo } = await confronta("scadenzario_rate_fornitori", AZIENDA);
      expect(nuovo, JSON.stringify(p)).toBe(vecchio);
      visti.add(nuovo);
      // Un'azienda senza rate visibili riceve un elenco vuoto, non il rifiuto di una lettura che non serviva.
      const vuota = await confronta("scadenzario_rate_fornitori", "public.uid('azienda',9)");
      expect(vuota.nuovo, JSON.stringify(p)).toBe(vuota.vecchio);
      expect(vuota.nuovo).toBe("(vuoto)");
    }
    await imposta({ servizio: "si" });
    expect(righe(await esito(`select * from public.scadenzario_rate_fornitori(${AZIENDA})`)).length).toBeGreaterThan(120);
    // Con i pagamenti, senza i pagamenti e due rifiuti diversi.
    expect(visti.size).toBeGreaterThanOrEqual(4);
  });

  it("crediti per commessa: per tutte, per alcune, per un documento, con e senza utente", async () => {
    const commesse = "(select array_agg(public.uid('commessa',n)) from generate_series(1,25) n)";
    const richieste = ["null,null", `${commesse},null`, "null,public.uid('documento',6)", "null,public.uid('documento',1)", `${commesse},public.uid('documento',6)`, "'{}',null"];
    let piene = 0;
    for (const utente of ["", "90000000-0000-4000-a000-000000000001"]) for (const fiscale of ["si", "no"]) for (const incerte of ["no", "si"]) {
      await imposta({ utente, fiscale, incerte });
      for (const r of richieste) {
        const { vecchio, nuovo } = await confronta("fattura_crediti_per_commessa_scope", `${AZIENDA},${r}`);
        expect(nuovo, `${utente}|${fiscale}|${incerte}|${r}`).toBe(vecchio);
        if (righe(nuovo).length > 15) piene++;
      }
    }
    expect(piene).toBeGreaterThan(4);
    await imposta({ incerte: "si" });
    expect(await esito(`select * from private.fattura_crediti_per_commessa_scope(${AZIENDA},null,null)`)).toBe("P0001 Le quote di una fattura tra commesse richiedono verifica");
  });

  it("crediti per commessa: un doppione o una nota riservata fermano la lettura come prima", async () => {
    const tutti = `${AZIENDA},null,null`;
    await imposta({ fiscale: "si", nota_riservata: "si" });
    const nota = await confronta("fattura_crediti_per_commessa_scope", tutti);
    expect(nota.nuovo).toBe("42501 Credito non disponibile con i permessi correnti");
    expect(nota.nuovo).toBe(nota.vecchio);
    // Le prime due coppie riguardano righe che questa lettura non mostra, le altre righe che mostra: sui due lati.
    let fermate = 0;
    for (const [archivio, n] of [["documenti_fiscali", 17], ["invoices", 23], ["documenti_fiscali", 1], ["documenti_fiscali", 21], ["invoices", 1], ["invoices", 8]] as const) for (const lato of ["a", "b"]) {
      const id = `public.uid('${archivio === "invoices" ? "importata" : "documento"}',${n})`;
      const altro = "'altro',public.uid('altro',1)";
      await db.exec("begin");
      await db.exec(`insert into private.fattura_collisioni_pendenti select ${AZIENDA},${lato === "a" ? `'${archivio}',${id},${altro}` : `${altro},'${archivio}',${id}`}`);
      await imposta({ fiscale: "si" });
      const doppione = await confronta("fattura_crediti_per_commessa_scope", tutti);
      await db.exec("rollback");
      expect(doppione.nuovo, `${archivio} ${n} ${lato}`).toBe(doppione.vecchio);
      if (doppione.nuovo.startsWith("P0001 Documenti potenzialmente sovrapposti")) fermate++;
    }
    expect(fermate).toBeGreaterThan(0);
    expect(fermate).toBeLessThan(12);
  });

  it("rate, incassi e da incassare", async () => {
    for (const nome of ["rate_importi", "rate_da_incassare"]) {
      const { vecchio, nuovo } = await confronta(nome, AZIENDA);
      expect(nuovo, nome).toBe(vecchio);
      expect(righe(nuovo).length, nome).toBeGreaterThan(80);
    }
    // Negli incassi le commesse a misura stanno in fondo: chi li legge li ordina o li somma, contano le righe.
    const incassi = await confronta("rate_incassi", AZIENDA);
    expect(righe(incassi.nuovo).sort()).toEqual(righe(incassi.vecchio).sort());
    expect(righe(incassi.nuovo).length).toBeGreaterThan(80);
    await imposta({ utente: "90000000-0000-4000-a000-000000000001", fuori: "si" });
    for (const nome of ["rate_importi", "rate_incassi", "rate_da_incassare"]) {
      const { vecchio, nuovo } = await confronta(nome, AZIENDA);
      expect(nuovo, nome).toBe("42501 Accesso non autorizzato a questa azienda.");
      expect(nuovo, nome).toBe(vecchio);
    }
  });

  it("netto di una fattura ricevuta: letta da sola o insieme a tutte", async () => {
    const elenco = `select f.id,f.company_id,extract(year from f.data_fattura)::int anno from public.fatture_ricevute f`;
    const diverse = await valore<number>(`select count(*)::int from (${elenco}) f
      left join lateral prima.fatture_ricevute_netto_originario(f.company_id,null,f.id) p on true
      left join lateral private.fatture_ricevute_netto_originario(f.company_id,null,f.id) d on true
      left join private.fatture_ricevute_netto_originario(${AZIENDA},null,null) t on t.id=f.id
      where d.id is null or d.dovuto is distinct from p.dovuto or (f.company_id=${AZIENDA} and d.dovuto is distinct from t.dovuto)`);
    expect(diverse).toBe(0);
    expect(await valore<number>(`select count(*)::int from private.fatture_ricevute_netto_originario(${AZIENDA},null,null) n where n.dovuto>0`)).toBeGreaterThan(40);
    const fuoriPosto = await valore<number>(`select count(*)::int from (${elenco}) f
      left join lateral private.fatture_ricevute_netto_originario(f.company_id,f.anno,f.id) giusto on true
      left join lateral private.fatture_ricevute_netto_originario(f.company_id,f.anno-1,f.id) sbagliato on true
      left join lateral private.fatture_ricevute_netto_originario(public.uid('azienda',9),null,f.id) altrui on true
      where giusto.id is null or sbagliato.id is not null or altrui.id is not null`);
    expect(fuoriPosto).toBe(0);
  });

  it("quote dei fornitori per chi le legge coi permessi di riga: tutte le combinazioni e gli elenchi sbagliati", async () => {
    const costi = (dove: string) => valore<string>(`select quote_literal(coalesce(array_agg(id order by id),'{}')::text)||'::uuid[]' from public.company_costs where ${dove}`);
    // I permessi in gioco: bloccato, super admin, commercialista, azienda, costi, amministratore, previsionale, acquisti, scadenze.
    const provaTutti = async (elenco: string) => {
      const chiamata = (schema: string) => `public.esito($q$select * from ${schema}.fornitore_quote_autorizzate(${AZIENDA},${elenco})$q$)`;
      await db.exec("set role authenticated");
      const r = (await db.query<{ diverse: number; concesse: number }>(`with b as materialized (
          select n,(select coalesce(sum(1<<bit),0) from unnest(array[0,1,2,3,5,9,10,11,12]) with ordinality u(bit,k) where (n>>(k-1)::int)&1=1) bit from generate_series(0,511) n
        ), prove as (select set_config('t.bit',bit::text,false) imposta,${chiamata("prima")} p,${chiamata("private")} d from b)
        select count(*) filter (where p is distinct from d)::int diverse,count(*) filter (where left(d,5) not in ('42501','42P01'))::int concesse from prove`)).rows[0];
      await db.exec("reset role");
      return r;
    };
    const chi = { utente: "90000000-0000-4000-a000-000000000001" };
    const miei = await costi(`company_id=${AZIENDA}`);
    await imposta(chi);
    const tutti = await provaTutti(miei);
    expect(tutti.diverse).toBe(0);
    expect(tutti.concesse).toBeGreaterThan(60);
    // Un costo di un'altra azienda, mai visto, nullo o negato dalla regola commerciale ferma tutto l'elenco, come prima.
    const altrui = await costi(`company_id=${AZIENDA} or id=public.uid('costo',21)`);
    for (const [elenco, impostazioni] of [[altrui, {}], ["array[public.uid('mai visto',1)]", {}], ["array[public.uid('costo',1),null]", {}], ["null", {}],
      [miei, { commerciale_negato: "si" }], [miei, { commerciale_nullo: "si" }]] as [string, Record<string, string>][]) {
      await imposta({ ...chi, ...impostazioni });
      expect(await provaTutti(elenco), `${elenco.slice(0, 40)} ${JSON.stringify(impostazioni)}`).toEqual({ diverse: 0, concesse: 0 });
    }
    // L'elenco vuoto passa, e con una regola commerciale che ne nega metà passa l'elenco dei soli concessi.
    await imposta({ ...chi, commerciale_negato: "si" });
    expect(await provaTutti("'{}'")).toEqual({ diverse: 0, concesse: tutti.concesse });
    expect(await provaTutti(await costi(`company_id=${AZIENDA} and public.caso(id::text,2)=0`))).toEqual({ diverse: 0, concesse: tutti.concesse });
  });

  it("chi legge i saldi delle scadenze: tutte le combinazioni di permesso", async () => {
    const r = (await db.query<{ provate: number; diverse: number; concesse: number; stipendi: number }>(`with tutte as (
        select b,s.auto_source,set_config('t.bit',b::text,true) imposta,prima.scadenza_saldo_native_read(s) p,private.scadenza_saldo_native_read(s) d
        from generate_series(0,511) b cross join lateral (select * from public.scadenze where company_id=${AZIENDA} and b>=0 order by coalesce(auto_source,'zz') desc,id limit 1) s
        union all
        select b,s.auto_source,set_config('t.bit',b::text,true),prima.scadenza_saldo_native_read(s),private.scadenza_saldo_native_read(s)
        from generate_series(0,511) b cross join lateral (select * from public.scadenze where company_id=${AZIENDA} and auto_source='stipendio_cedolino' and b>=0 order by id limit 1) s)
      select count(*)::int provate,count(*) filter (where p is distinct from d)::int diverse,count(*) filter (where d)::int concesse,
        count(*) filter (where d and auto_source='stipendio_cedolino')::int stipendi from tutte`)).rows[0];
    expect(r).toMatchObject({ provate: 1024, diverse: 0 });
    expect(r.stipendi).toBeGreaterThan(0);
    expect(r.concesse - r.stipendi).toBeGreaterThan(r.stipendi);
    for (const commerciale of ["commerciale_negato", "commerciale_nullo"]) {
      await imposta({ bit: 2, [commerciale]: "si" });
      expect(await valore<number>("select count(*)::int from public.scadenze s where prima.scadenza_saldo_native_read(s) is distinct from private.scadenza_saldo_native_read(s)")).toBe(0);
    }
  });

  it("saldi delle scadenze: stesse righe e stessi rifiuti, per ogni elenco", async () => {
    const elenco = (dove: string) => `${AZIENDA},(select array_agg(id order by id) from public.scadenze where ${dove})`;
    const mie = `company_id=${AZIENDA} and coalesce(notes,'')<>'senza saldo'`;
    const elenchi = [elenco(`${mie} and auto_source is distinct from 'stipendio_cedolino'`), elenco(mie), elenco(`${mie} and auto_source='stipendio_cedolino'`), elenco("true"),
      `${AZIENDA},array[public.uid('scadenza',1),public.uid('scadenza',1)]`, `${AZIENDA},array[public.uid('scadenza',1),null]`, `${AZIENDA},array[public.uid('mai vista',1)]`,
      `${AZIENDA},'{}'`, `${AZIENDA},null`, "null,'{}'", "public.uid('azienda',2),array[public.uid('scadenza',14)]"];
    await db.exec("grant select on all tables in schema public to authenticated, service_role");
    const visti = new Set<string>();
    for (const ruolo of ["authenticated", "service_role", "anon"]) for (const p of [{ bit: 2 }, { bit: 1 | 2 }, { bit: 4 }, { bit: 8 | 128 }, { bit: 8 | 128 | 256 }, { bit: 8 | 32 | 64 | 128 }, { bit: 8 | 16 | 128 | 256 }, { bit: 0 }, { bit: 2, commerciale_negato: "si" }, { bit: 2, commerciale_nullo: "si" }]) {
      await imposta({ utente: "90000000-0000-4000-a000-000000000001", ...p });
      if (ruolo !== "anon") await db.exec(`set role ${ruolo}`);
      for (const e of elenchi) {
        const { vecchio, nuovo } = await confronta("scadenze_saldi_autorizzati", e);
        expect(nuovo, `${ruolo} ${JSON.stringify(p)} ${e}`).toBe(vecchio);
        visti.add(nuovo.startsWith("(") ? "righe" : nuovo);
      }
      await db.exec("reset role");
    }
    expect([...visti].sort()).toEqual(["22023 Elenco scadenze non valido", "42501 Accesso negato", "42501 Fonte della scadenza non disponibile", "42501 Scadenza non disponibile", "righe"].filter(x => visti.has(x)));
    expect(visti.has("righe") && visti.has("42501 Scadenza non disponibile") && visti.has("42501 Accesso negato")).toBe(true);
  });

  it("fonte dello scadenzario e strada veloce per un periodo", async () => {
    // La fonte non promette un ordine (elenco e totali se lo danno da sé): contano le righe.
    const ordinate = (testo: string) => righe(testo).sort();
    expect(ordinate(await esito(FONTE))).toEqual(ordinate(fonteDiPrima));
    expect(righe(fonteDiPrima).length).toBeGreaterThan(100);
    // Se l'impronta non fosse aggiornata, scadenzario_periodo tornerebbe alla lettura di tutto («Strada lunga»).
    expect(ordinate(await esito(PERIODO))).toEqual(ordinate(periodoDiPrima));
    expect(righe(periodoDiPrima).length).toBeGreaterThan(20);
    // Nel periodo ci sono sia rate delle commesse sia quote dei costi.
    const costi = (testo: string) => righe(testo).filter((r) => r.includes(",uscita,")).length;
    expect(costi(periodoDiPrima)).toBeGreaterThan(10);
    expect(costi(periodoDiPrima)).toBeLessThan(costi(fonteDiPrima));
  });
});

describe("lo stesso conto si fa una volta sola", () => {
  it("i crediti a misura si calcolano una volta, non quattro", async () => {
    expect(await chiamate("conta_crediti", `select * from prima.rate_da_incassare(${AZIENDA})`)).toBe(4);
    expect(await chiamate("conta_crediti", `select * from public.rate_da_incassare(${AZIENDA})`)).toBe(1);
  });

  it("riga e valori si chiedono insieme, e la commessa non si ricontrolla per ogni fattura", async () => {
    const riga = "select {s}.fattura_riga_commerciale_visibile(company_id,to_jsonb(i)) from public.invoices i";
    const vecchie = await chiamate("conta_catena", riga.replace("{s}", "prima"));
    const nuove = await chiamate("conta_catena", riga.replace("{s}", "private"));
    expect(nuove).toBe(150);
    expect(vecchie).toBeGreaterThan(nuove);
    expect(await valore<number>("select count(*)::int from public.invoices i where prima.fattura_riga_commerciale_visibile(company_id,to_jsonb(i)) is distinct from private.fattura_riga_commerciale_visibile(company_id,to_jsonb(i))")).toBe(0);
    await imposta({ fiscale: "si", utente: "90000000-0000-4000-a000-000000000001" });
    const lettura = `select * from {s}.fattura_crediti_per_commessa_scope(${AZIENDA},null,null)`;
    // Restano le chiamate della verifica sulle quote incerte; nella lettura vera e propria è una per commessa.
    expect(await chiamate("conta_commessa", lettura.replace("{s}", "private"))).toBeLessThan(0.7 * await chiamate("conta_commessa", lettura.replace("{s}", "prima")));
  });

  it("il permesso sull'azienda non si ricalcola per ogni scadenza né per ogni costo", async () => {
    await db.exec("grant select on all tables in schema public to authenticated");
    await db.exec("grant usage, update, select on all sequences in schema public to authenticated");
    const conta = async (lettura: string) => {
      await db.exec("alter sequence public.conta_azienda restart; set role authenticated");
      await db.query(lettura);
      await db.exec("reset role");
      return Number(await valore("select last_value from public.conta_azienda"));
    };
    for (const [funzione, tabella, bit] of [["scadenze_saldi_autorizzati", "scadenze", 8 | 128 | 256], ["fornitore_quote_autorizzate", "company_costs", 8 | 1024 | 4096]] as const) {
      await imposta({ bit, utente: "90000000-0000-4000-a000-000000000001" });
      const lettura = (schema: string) => `select * from ${schema}.${funzione}(${AZIENDA},(select array_agg(id) from public.${tabella} where company_id=${AZIENDA}))`;
      expect(await conta(lettura("private")), funzione).toBeLessThanOrEqual(4);
      expect(await conta(lettura("prima")), funzione).toBeGreaterThan(80);
    }
  });
});

describe("la migrazione non cancella il lavoro di altri", () => {
  it("si ferma se una funzione è cambiata nel frattempo, e se manca la catena dei permessi", async () => {
    await db.exec("begin");
    await db.exec(`create or replace function public.rate_incassi(p_company uuid) returns table(order_id uuid,installment_id uuid,data date,importo numeric) language sql stable security definer set search_path to 'public' as $$ select null::uuid,null::uuid,null::date,0::numeric $$`);
    await expect(db.exec(migrazione)).rejects.toThrow("Testo inatteso di public.rate_incassi(uuid)");
    await db.exec("rollback");
    await db.exec("begin");
    await db.exec("create or replace function private.fornitore_quote_autorizzate(p_company uuid,p_ids uuid[]) returns table(costo_id uuid,rata_id uuid,importo numeric,rettifica_totale numeric) language plpgsql stable security definer as $$ begin return; end $$");
    await expect(db.exec(migrazione)).rejects.toThrow("Testo inatteso di private.fornitore_quote_autorizzate(uuid,uuid[])");
    await db.exec("rollback");
    await db.exec("begin");
    await db.exec("alter function private.commercial_ancestor_coppia(uuid,uuid,jsonb,text,integer,text[]) rename to altra");
    await expect(db.exec(migrazione)).rejects.toThrow("Manca il controllo commerciale");
    await db.exec("rollback");
  });

  it("si ferma se la fonte dello scadenzario non è quella che corregge", async () => {
    for (const [cerca, metti] of [["i.id::text=r.id", "i.id::text = r.id"], ["where q.importo>0;", "where q.importo<>0;"], ["with permesso_fonti as materialized (", "with permesso_costi as materialized ("]]) {
      await db.exec("begin");
      // Si torna alla fonte di partenza, con una riga scritta in un altro modo.
      await db.query("select public.rimetti_fonte($1,$2)", [cerca, metti]);
      await expect(db.exec(migrazione), cerca).rejects.toThrow("Fonte dello scadenzario cambiata: rivedere la correzione");
      await db.exec("rollback");
    }
  });

  it("le funzioni di appoggio non si chiamano da fuori", async () => {
    for (const f of ["private.rate_importi_del_piano(uuid)", "private.rate_incassi_del_piano(uuid)", "private.scadenze_saldi_lettura_azienda(uuid,boolean)"]) for (const ruolo of ["anon", "authenticated"]) {
      expect(await valore<boolean>(`select has_function_privilege('${ruolo}','${f}','execute')`), `${ruolo} ${f}`).toBe(false);
    }
  });
});

describe("nessuna migrazione successiva riporta la lentezza", () => {
  const FILE = readdirSync(CARTELLA).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort();
  /** L'ultima `CREATE OR REPLACE` della funzione, dall'intestazione alla chiusura del corpo. */
  const ultima = (nome: string) => {
    const inizio = new RegExp(`create\\s+or\\s+replace\\s+function\\s+${SCHEMA[nome]}\\.${nome}\\s*\\(`, "i");
    for (const file of [...FILE].reverse()) {
      const testo = readFileSync(`${CARTELLA}/${file}`, "utf8");
      const trovato = inizio.exec(testo);
      if (!trovato) continue;
      const apre = /\bas\s+(\$\w*\$)/i.exec(testo.slice(trovato.index))!;
      const corpo = trovato.index + apre.index + apre[0].length;
      return testo.slice(trovato.index, testo.indexOf(apre[1], corpo));
    }
    throw new Error(`nessuna migrazione definisce ${nome}`);
  };

  it("il piano su misura resta alle letture grandi, non a tutto ciò che chiamano", () => {
    for (const nome of ["fattura_crediti_per_commessa_scope", "scadenze_saldi_autorizzati"]) {
      const testo = ultima(nome);
      expect(testo.slice(0, testo.search(/\bas\s+\$/i)), nome).not.toMatch(/plan_cache_mode/i);
      expect(testo, nome).toMatch(/return query execute/i);
      // Nemmeno con un ALTER FUNCTION aggiunto dopo.
      const dopo = FILE.filter((f) => f > MIGRAZIONE).filter((f) => new RegExp(`alter\\s+function\\s+private\\.${nome}[^;]*plan_cache_mode`, "i").test(readFileSync(`${CARTELLA}/${f}`, "utf8")));
      expect(dopo, nome).toEqual([]);
    }
  });

  it("anche i costi dello scadenzario hanno sempre il piano dell'azienda che li chiede", async () => {
    for (const [funzione, argomenti] of [["public.scadenzario_fonti(uuid)", "p_company_id"], ["private.scadenzario_intervallo(uuid,date,date)", "p_company_id,p_dal,p_al"]]) {
      const corpo = await valore<string>(`select prosrc from pg_proc where oid='${funzione}'::regprocedure`);
      const [, istruzione, usa] = /return query execute \$costi\$([\s\S]*?)\$costi\$ using ([^;]+);/.exec(corpo)!;
      expect(usa).toBe(argomenti);
      expect(istruzione).toMatch(/with permesso_fonti as materialized[\s\S]*where q\.importo>0$/);
      expect(istruzione).not.toMatch(/\bp_\w+/);
      expect(corpo).toContain("rate_ordini as materialized");
    }
    // Chi in futuro riscrive per intero la fonte non deve ripartire dal testo di prima.
    for (const file of FILE.filter((f) => f > MIGRAZIONE)) {
      const testo = readFileSync(`${CARTELLA}/${file}`, "utf8");
      for (const m of testo.matchAll(/create\s+or\s+replace\s+function\s+(?:public\.scadenzario_fonti|private\.scadenzario_intervallo)\s*\([^)]*\)[\s\S]*?\bas\s+(\$\w*\$)([\s\S]*?)\1/gi)) {
        expect(m[2], file).toContain("rate_ordini as materialized");
        expect(m[2], file).toMatch(/return query execute[\s\S]*with permesso_fonti/);
      }
    }
  });

  it("i conti condivisi restano condivisi", () => {
    const daIncassare = ultima("rate_da_incassare");
    expect(daIncassare.match(/scadenzario_crediti_a_misura\(/g)).toHaveLength(1);
    expect(daIncassare).not.toMatch(/(public|private)\.rate_(importi|incassi)\(/);
    expect(ultima("fattura_riga_commerciale_visibile").match(/commercial_ancestor_\w+\(auth\.uid\(\)/g)).toHaveLength(1);
    expect(ultima("fatture_ricevute_netto_originario")).toMatch(/if p_fattura is not null then/);
    expect(ultima("scadenze_saldi_autorizzati")).toContain("lettura:=private.scadenze_saldi_lettura_azienda(p_company,false)");
    expect(ultima("scadenzario_rate_fornitori")).toMatch(/per_movimento as/);
  });
});
