import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { A, Q, moduleConversionSchema, moduleMigration, seedModules } from "../fixtures/moduleConversionDatabase";

/**
 * Fotovoltaico, dalla firma alla commessa: la migrazione in attesa provata su PostgreSQL locale con le
 * funzioni vere, prima nude e poi dentro l'involucro di sicurezza com'è in produzione (due copie private
 * e il registro dei lettori di importi).
 */
const leggi = (f: string) => readFileSync(f, "utf8");
const PENDENTE = leggi("supabase/migrations-pending/20291231350000_fv_firma_copia_commessa.sql");
const pezzo = (sql: string, nome: string, fine: string) => {
  const i = sql.indexOf(`create or replace function public.${nome}(`);
  const f = sql.indexOf(fine, i);
  if (i < 0 || f < 0) throw new Error(`Funzione di prova mancante: ${nome}`);
  return sql.slice(i, f + fine.length);
};
const ARG = "text,uuid,boolean,boolean,text,uuid[]";
const TRANCHE = [{ label: "Acconto alla firma", pct: 30 }, { label: "All'avvio dei lavori", pct: 40 }, { label: "Saldo a fine lavori", pct: 30 }];

async function prepara(involucro: boolean) {
  const db = new PGlite();
  await db.exec(moduleConversionSchema);
  await db.exec(moduleMigration);
  await db.exec(`create role service_role;
    alter table fv_progetti add deleted_at timestamptz, add firmato_il timestamptz, add emesso_il timestamptz, add firma_modo text, add firmato_da text,
      add contratto_firmato jsonb, add modalita_pagamento jsonb, add scenario_finanziamento text, add economia_azienda jsonb, add cliente_tipo text,
      add cliente_ragione_sociale text, add finanziamento_rata_eur numeric, add finanziamento_durata_mesi integer, add versione integer default 1,
      add versione_padre_id uuid, add updated_by uuid, add ultima_modifica_by uuid, add created_at timestamptz, add updated_at timestamptz,
      add annullato_il timestamptz, add annullato_motivo text, add pdf_vendita_url text, add pdf_tecnico_url text, add pdf_mobile_url text,
      add pdf_vendita_con_condizioni boolean, add opportunita_crm_id uuid,
      add column if not exists sconto_valore numeric, add column if not exists sconto_eur_applicato numeric;
    alter table rst_progetti add deleted_at timestamptz, add copia_di uuid;
    create table quotes(id uuid primary key default gen_random_uuid(),company_id uuid,source text,deleted_at timestamptz,created_at timestamptz,status text,
      quote_number text,signed_at timestamptz,signed_by_name text,firma_modo text,signed_by_ip text,contratto_firmato jsonb,updated_at timestamptz);
    alter table orders add quote_id uuid, add quote_number text, add deleted_at timestamptz, add opportunity_id uuid;
    alter table order_items add gruppo_id uuid, add riferimento text;
    create table marketing_opportunities(id uuid, company_id uuid);
    create table order_work_subphases(phase_id uuid,name text,position int,peso int,fatta boolean);
    create table order_work_phase_voci(company_id uuid,order_id uuid,phase_id uuid,position int,descrizione text,unita text,quantita numeric,
      costo_manodopera numeric,costo_materiali numeric,importo numeric,tariffa_id uuid,origine text,origine_id uuid,origine_codice text);
    create schema storage; create table storage.objects(bucket_id text,name text);
    create table articoli_native(id uuid primary key, company_id uuid); create table tariffe_aziendali(id uuid primary key, company_id uuid);
    create sequence numeri_qa;
    create function fv_genera_numero_progetto(uuid) returns text language sql as $$select 'FV-COPIA-'||nextval('numeri_qa')$$;
    create function puo_vedere_costi(uuid,uuid) returns boolean language sql as $$select true$$;
    create table signature_requests(id uuid primary key default gen_random_uuid(),company_id uuid,fv_progetto_id uuid,quote_id uuid,tipo_documento text,
      gruppo_firma_id uuid,status text,signer_name text,signed_at timestamptz,updated_at timestamptz,firma_ip text,firma_user_agent text,firma_lat numeric,
      firma_lng numeric,documento_hash_firma text,firmatario_id uuid,clausole_approvate jsonb,clausole_approvate_ts timestamptz,b2c_recesso boolean,
      b2c_recesso_ts timestamptz,b2c_clausole jsonb,sessione_firma_hash text,sessione_firma_scadenza timestamptz,expires_at timestamptz);
    create function fea_gruppo_dopo_firma(uuid) returns table(completo boolean,chiude boolean,firmati int,richiesti int,nomi text)
      language sql as $$select true,true,2,2,'Andrea e Lucia'::text$$;
    create table company_fasi_settings(company_id uuid,modello_fasi_predefinito uuid);
    create table company_pagamenti_settings(company_id uuid,modello_predefinito uuid);
    create table work_phase_template_phases(id uuid,template_id uuid,name text,position int);
    create table work_phase_template_subphases(template_phase_id uuid,name text,peso int,giorni int,in_parallelo boolean,position int);
    create function get_order_company_id(uuid) returns uuid language sql as $$select company_id from orders where id=$1$$;
    create function aggiungi_fasi_commessa(uuid,jsonb) returns integer language sql as $$select 0$$;
    create function rate_da_modello(uuid,numeric) returns jsonb language sql as $$select '[{"label":"Modello azienda"}]'::jsonb$$;
    create function order_rate_sostituisci(uuid,jsonb) returns integer language sql as $$
      insert into order_installments(order_id,label,amount) values($1,'Modello azienda',1); select 1$$;
    insert into company_pagamenti_settings values('${A}',gen_random_uuid());
    drop function converti_modulo_commessa_atomic(text,uuid,boolean,boolean,text);
    drop table fv_componenti_progetto; drop table fv_servizi_progetto; drop table fv_manodopera_progetto;
    create table fv_calcolo_finanziario(id uuid,progetto_id uuid,attivo boolean,created_at timestamptz,scenario_completo jsonb);`);
  const contratti = leggi("supabase/migrations/20281231220000_contratti_dei_preventivatori.sql");
  for (const n of ["modulo_chiave", "modulo_tabella"]) await db.exec(pezzo(contratti, n, "\n$$;"));
  for (const n of ["modulo_contratto_di", "modulo_famiglia_in_commessa", "modulo_progetto_accessibile", "modulo_contratto"]) await db.exec(pezzo(contratti, n, "end $$;"));
  await db.exec(leggi("supabase/migrations/20290402150000_rate_preventivatori_a_misura.sql"));
  // In produzione la conversione ha un parametro in più (le varianti).
  await db.exec(pezzo(contratti, "converti_modulo_commessa_atomic", "$function$;").replace("p_impronta text DEFAULT NULL::text)", "p_impronta text DEFAULT NULL::text, p_varianti uuid[] DEFAULT NULL::uuid[])"));
  const avvia = leggi("supabase/migrations/20281007170000_modelli_pagamento.sql");
  await db.exec(avvia.slice(avvia.indexOf("create or replace function public.commessa_avvia("), avvia.indexOf("$$;", avvia.indexOf("$$", avvia.indexOf("create or replace function public.commessa_avvia(")) + 2) + 3));
  const base = leggi("supabase/migrations/20261027120000_fv_modulo_wave1.sql");
  for (const t of ["fv_componenti_progetto", "fv_manodopera_progetto", "fv_servizi_progetto", "fv_pannelli_layout"])
    await db.exec(base.match(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${t} \\([\\s\\S]*?\\n\\);`))![0]);
  await db.exec(leggi("supabase/migrations/20290423122100_firma_congiunta_atomica.sql"));
  await db.exec(leggi("supabase/migrations/20280916950000_fv_duplica_progetto.sql"));
  if (involucro) {
    await db.exec(`create schema private;
      create table private.commessa_importi_lettori_verificati(funzione text primary key,motivo text,verificato_il date,body_md5 text);
      create view private.commessa_importi_lettori_scoperti as select v.funzione from private.commessa_importi_lettori_verificati v
        join pg_proc p on p.pronamespace='private'::regnamespace and 'private.'||p.proname=v.funzione where v.body_md5<>md5(p.prosrc);
      do $$
      declare v record; def text;
      begin
        for v in select * from (values ('converti_modulo_commessa_atomic','${ARG}','111','$1,$2,$3,$4,$5,$6'),('commessa_avvia','uuid','222','$1')) x(nome,arg,n,par) loop
          def := pg_get_functiondef(('public.'||v.nome||'('||v.arg||')')::regprocedure);
          execute replace(def,'public.'||v.nome||'(','private.commercial_raw_rpc_'||v.n||'(');
          execute replace(replace(def,'public.'||v.nome||'(','private.commercial_rls_rpc_'||v.n||'('),' SECURITY DEFINER','');
          execute replace(def,(select prosrc from pg_proc where oid=('public.'||v.nome||'('||v.arg||')')::regprocedure),
            ' BEGIN IF false THEN RETURN private.commercial_rls_rpc_'||v.n||'('||v.par||'); ELSE RETURN private.commercial_raw_rpc_'||v.n||'('||v.par||'); END IF;END ');
          insert into private.commessa_importi_lettori_verificati select 'private.'||proname,'prova',current_date,md5(prosrc) from pg_proc where proname='commercial_rls_rpc_'||v.n;
        end loop;
      end $$;`);
  }
  await db.exec(PENDENTE);
  await db.exec(PENDENTE); // si può rilanciare
  return db;
}

describe.each([["funzioni nude", false], ["involucro di produzione", true]] as const)("fotovoltaico, firma copia e commessa (%s)", (_nome, involucro) => {
  let db: PGlite;
  const righe = async <T = Record<string, unknown>>(s: string, p: unknown[] = []) => (await db.query<T>(s, p)).rows;
  const fv = (set: Record<string, unknown>) => {
    const k = Object.keys(set);
    return db.query(`update fv_progetti set ${k.map((c, i) => `${c}=$${i + 1}`).join(",")} where id='${Q}'`, k.map((c) => set[c] && typeof set[c] === "object" ? JSON.stringify(set[c]) : set[c]));
  };
  const converti = async (id: string = Q) => {
    const p = (await righe<{ r: { impronta: string } }>("select converti_modulo_commessa_atomic('fv',$1,false,true,null) r", [id]))[0].r;
    return (await righe<{ r: { id: string; rate: { label: string; amount: number; type: string }[] } }>("select converti_modulo_commessa_atomic('fv',$1,false,false,$2) r", [id, p.impronta]))[0].r;
  };
  const rate = async () => (await converti()).rate.map((x) => [x.label, Number(x.amount), x.type]);

  beforeAll(async () => { db = await prepara(involucro); }, 90_000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec("begin;" + seedModules.replace("'pratica'", "'altro'").replace("'modulo'", "'pannello'"));
    await fv({ stato: "firmato", firmato_il: "2026-12-01", scenario_finanziamento: "cash", modalita_pagamento: { tranche: TRANCHE, anticipo_pct: 0 } });
  });
  afterEach(async () => { await db.exec("rollback"); });

  it("contanti: le tranche come prima, somma esatta anche coi centesimi", async () => {
    await fv({ prezzo_vendita_iva_inclusa: 12345.67 });
    expect(await rate()).toEqual([["Acconto alla firma", 3703.7, "deposit"], ["All'avvio dei lavori", 4938.27, "deposit"], ["Saldo a fine lavori", 3703.7, "balance"]]);
  });
  it("contanti: se le tranche non fanno 100 la differenza va sull'ultima", async () => {
    await fv({ modalita_pagamento: { tranche: [{ label: "Acconto", pct: 30 }, { label: "Saldo", pct: 50 }] } });
    expect((await rate()).map((r) => r[1])).toEqual([3300, 7700]);
  });
  it.each([
    ["rate senza anticipo", { scenario_finanziamento: "rate", finanziamento_rata_eur: 120, finanziamento_durata_mesi: 120 }, 0, [["Finanziamento", 11000, "financing"]]],
    ["tasso zero con anticipo", { scenario_finanziamento: "zero", finanziamento_rata_eur: 120, finanziamento_durata_mesi: 60 }, 20, [["Anticipo", 2200, "deposit"], ["Finanziamento", 8800, "financing"]]],
  ])("finanziato, %s: niente tranche mai viste dal cliente", async (_n, dati, anticipo_pct, attese) => {
    await fv({ ...dati, modalita_pagamento: { tranche: TRANCHE, anticipo_pct } });
    expect(await rate()).toEqual(attese);
  });
  it("azienda a rate: si finanzia l'imponibile, anticipo e IVA li paga il cliente", async () => {
    await fv({ cliente_tipo: "azienda", economia_azienda: { parametri: { modo: "rate", anticipoFinanziamentoPct: 10 } } });
    expect(await rate()).toEqual([["Anticipo e IVA", 2000, "deposit"], ["Finanziamento", 9000, "financing"]]);
  });
  it("noleggio: nessuna rata, nemmeno quelle di partenza dell'azienda", async () => {
    await fv({ scenario_finanziamento: "noleggio" });
    const r = await converti();
    expect(r.rate).toEqual([]);
    await db.query("select commessa_avvia($1)", [r.id]);
    expect(await righe("select * from order_installments")).toHaveLength(0);
  });
  it("una commessa senza piano prende ancora le rate di partenza dell'azienda", async () => {
    await fv({ modalita_pagamento: null });
    const r = await converti();
    await db.query("select commessa_avvia($1)", [r.id]);
    expect(await righe("select * from order_installments")).toHaveLength(1);
  });
  it("azienda ed ente: la commessa porta la ragione sociale; il privato nome e cognome", async () => {
    await fv({ cliente_tipo: "pa", cliente_nome: null, cliente_ragione_sociale: "Comune di Prova" });
    await converti();
    expect((await righe("select client_name from orders"))[0]).toEqual({ client_name: "Comune di Prova" });
  });
  it("servizi e manodopera hanno il costo previsto; il venduto solo se le righe fanno il prezzo", async () => {
    // 12 × 140 + 200 + 7,5 × 45 = 2.217,50 di imponibile.
    await fv({ prezzo_vendita_manuale: 2217.5 });
    await converti();
    expect(await righe("select unita, quantita::float8 q, costo_manodopera::float8 c, importo::float8 i, origine from order_work_phase_voci order by unita nulls first")).toEqual([
      { unita: null, q: 1, c: 120, i: 200, origine: "preventivo" }, { unita: "h", q: 7.5, c: 25, i: 337.5, origine: "preventivo" }]);
    expect((await righe<{ v: number }>("select importo_venduto::float8 v from order_work_phases order by position")).map((x) => x.v)).toEqual([200, 337.5]);
  });
  it("prezzo scritto a mano con sconto: la commessa vale il prezzo già scontato", async () => {
    await fv({ prezzo_vendita_manuale: 10000, sconto_valore: 5, sconto_eur_applicato: 500, prezzo_vendita_iva_inclusa: 10450 });
    expect((await rate()).reduce((t, x) => t + Number(x[1]), 0)).toBeCloseTo(10450, 2);
  });
  it("sconto scritto ma mai applicato (preventivi di prima): vale il prezzo a mano", async () => {
    await fv({ prezzo_vendita_manuale: 10000, sconto_valore: 5, sconto_eur_applicato: 0 });
    expect((await rate()).reduce((t, x) => t + Number(x[1]), 0)).toBeCloseTo(11000, 2);
  });
  it("con lo sconto il venduto delle lavorazioni resta vuoto, i costi no", async () => {
    await converti();
    expect((await righe<{ v: number | null }>("select importo_venduto v from order_work_phases")).every((x) => x.v === null)).toBe(true);
    expect(await righe("select 1 from order_work_phase_voci")).toHaveLength(2);
  });

  const duplica = async (come?: boolean) => (await righe<{ id: string }>(come === undefined ? "select fv_duplica_progetto(p_progetto_id => $1) id" : `select fv_duplica_progetto(p_progetto_id => $1, p_come_revisione => ${come}) id`, [Q]))[0].id;
  it("la copia non eredita la firma su carta", async () => {
    await fv({ firma_modo: "carta", firmato_da: "Mario Rossi", contratto_firmato: { path: "vecchia.pdf" }, emesso_il: "2026-11-01", pdf_vendita_con_condizioni: true });
    for (const id of [await duplica(), await duplica(false)])
      expect((await righe("select stato,firmato_il,firma_modo,firmato_da,contratto_firmato,emesso_il,pdf_vendita_con_condizioni from fv_progetti where id=$1", [id]))[0])
        .toEqual({ stato: "bozza", firmato_il: null, firma_modo: null, firmato_da: null, contratto_firmato: null, emesso_il: null, pdf_vendita_con_condizioni: null });
  });
  it("copia nuova: slegata, diventa la sua commessa; revisione (anche con la vecchia chiamata): resta legata", async () => {
    const [revisione, nuova] = [await duplica(), await duplica(false)];
    expect(await righe("select versione, versione_padre_id from fv_progetti where id=$1", [revisione])).toEqual([{ versione: 2, versione_padre_id: Q }]);
    expect(await righe("select versione, versione_padre_id from fv_progetti where id=$1", [nuova])).toEqual([{ versione: 1, versione_padre_id: null }]);
    await db.query("update fv_progetti set stato='firmato', firmato_il=now() where id=any($1)", [[revisione, nuova]]);
    await converti();
    expect((await converti(nuova)).id).toBeTruthy();
    await expect(converti(revisione)).rejects.toThrow(/è già la commessa/);
  });
  it("chi non è collegato non può duplicare, e resta una sola funzione", async () => {
    expect(await righe("select has_function_privilege('anon',oid,'execute') a, has_function_privilege('authenticated',oid,'execute') b from pg_proc where proname='fv_duplica_progetto'")).toEqual([{ a: false, b: true }]);
  });

  const G = "40000000-0000-0000-0000-000000000001", S = "40000000-0000-0000-0000-000000000002";
  const richiesta = () => db.exec(`insert into signature_requests(id,company_id,fv_progetto_id,tipo_documento,gruppo_firma_id,status,sessione_firma_hash,sessione_firma_scadenza,expires_at)
    values('${S}','${A}','${Q}','fv','${G}','otp_verified','hash',now()+interval '10 minutes','2099-01-01'),('${G}','${A}','${Q}','fv','${G}','signed',null,null,'2099-01-01')`);
  const statoFirme = async () => (await righe<{ status: string }>("select status from signature_requests order by id")).map((x) => x.status);
  it.each([["annullato", { stato: "annullato", annullato: true }], ["firmato su carta", { firma_modo: "carta" }]])("%s: i link aperti si chiudono, le firme già date restano", async (_n, set) => {
    await fv({ stato: "emesso" });
    await richiesta();
    await fv(set);
    expect(await statoFirme()).toEqual(["signed", "cancelled"]);
  });
  it("un salvataggio normale non tocca i link di firma", async () => {
    await richiesta();
    await fv({ titolo: "Nuovo titolo" });
    expect(await statoFirme()).toEqual(["signed", "otp_verified"]);
  });
  it("firma congiunta: passa sul preventivo valido, rifiutata in italiano su quello annullato", async () => {
    const firma = () => righe("select * from fea_registra_firma_congiunta($1,'hash','2099-01-01',$2)", [S, JSON.stringify({ signed_at: "2026-12-23T10:00:00Z" })]);
    await fv({ stato: "annullato", annullato: true });
    await richiesta();
    await db.exec("savepoint prova");
    await expect(firma()).rejects.toMatchObject({ code: "PT409", message: expect.stringContaining("annullato dall'impresa") });
    await db.exec("rollback to prova");
    await fv({ stato: "emesso", annullato: false });
    expect(await firma()).toHaveLength(1);
    expect(await righe(`select stato from fv_progetti where id='${Q}'`)).toEqual([{ stato: "firmato" }]);
  });
  if (involucro) it("il registro dei lettori di importi resta allineato", async () => {
    expect(await righe("select * from private.commessa_importi_lettori_scoperti")).toEqual([]);
    expect(await righe("select funzione from private.commessa_importi_lettori_verificati where motivo like '20291231350000%'")).toHaveLength(2);
  });
});
